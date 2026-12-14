// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or (at your
// option) any later version. See LICENSE for details.

// The pixel art starfield behind the app. This is the "Glints" style from
// prototypes/starfield/ with its settings fixed; try out changes there.
//
// The canvas has one pixel per art pixel and CSS scales it up, so a phone
// shades tens of thousands of pixels per frame instead of millions. Left alone
// it draws ten frames a second for the twinkling, and only runs at the
// display's full rate while parallax is moving the stars. Nothing runs while
// the page is hidden, or when the system asks for reduced motion.

const PIXEL_SIZE = 2; // CSS pixels per art pixel
const TWINKLE_MS = 100; // Time between twinkle steps
const TWINKLE_STEP = 0.2; // How far each one moves uTime
// uTime wraps here. Twinkle rates are all multiples of 1/8, so it's seamless.
const TIME_WRAP = Math.PI * 16;

// CSS pixels the nearest layer shifts at full deflection. Tilting a phone needs
// a bigger shift than moving a mouse to be noticeable.
const PARALLAX = window.matchMedia("(pointer: coarse)").matches ? 32 : 16;
const SMOOTHING = 0.5; // Seconds for parallax to mostly catch up

// How far each star layer moves relative to the nearest one, far to near.
const DEPTHS = [0.25, 0.5, 0.75, 1];

// Background, four star levels from faintest to brightest, then two tints for
// a few of the bright stars. The backgrounds match --bg in styles.css.
const DARK = ["#000000", "#3a3a3a", "#6e6e6e", "#b4b4b4", "#ffffff", "#dcdcdc", "#ffffff"];
const LIGHT = ["#ffffff", "#c5c5c5", "#919191", "#4b4b4b", "#000000", "#232323", "#000000"];

const VERTEX_SHADER = `#version 300 es
void main() {
    // One triangle that covers the screen; no vertex buffers needed.
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Everything is worked out per art pixel using integers, so the result is the
// same on every GPU and doesn't degrade over time.
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;

const uint SEED = 699749859u;
const float DENSITY = 0.15;

// Per star layer, far to near: cell size in art pixels, and base brightness
const int LAYERS = 4;
const int CELL[LAYERS] = int[](11, 16, 21, 26);
const float BRIGHTNESS[LAYERS] = float[](1.3, 2.1, 2.9, 3.7);

// The larger, sparser sprites on the two nearest layers
const int GLINT_CELL = 37;
const int GLINT_MARGIN = 5;

uniform int uHeight;            // Canvas height in art pixels
uniform ivec2 uOffset[LAYERS];  // Parallax shift of each layer, in art pixels
uniform float uTime;
uniform vec3 uPalette[7];       // 0 background, 1-4 stars, 5-6 tints

out vec4 outColor;

// pcg3d (Jarzynski & Olano, "Hash Functions for GPU Rendering", 2020)
uvec3 hash(ivec2 p, uint salt) {
    uvec3 v = uvec3(uvec2(p), salt ^ SEED);
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
}

float byteAt(uint h, int shift) {
    return float((h >> shift) & 255u) / 256.0;
}

// Integer division rounding down, so cells tile correctly below zero.
int fdiv(int a, int b) {
    return a >= 0 ? a / b : -((b - 1 - a) / b);
}
ivec2 fdiv(ivec2 a, int b) {
    return ivec2(fdiv(a.x, b), fdiv(a.y, b));
}

// 0..1, at a rate and phase that differ per star.
float pulse(uint h) {
    float rate = float(5u + ((h >> 8u) & 7u)) / 8.0;
    float phase = float(h >> 16u) * (6.2831853 / 65536.0);
    return 0.5 + 0.5 * sin(uTime * rate + phase);
}

vec3 starColor(int level, uint h) {
    uint tint = h & 255u;
    if (level >= 3 && tint < 26u) return uPalette[5];
    if (level >= 3 && tint < 46u) return uPalette[6];
    return uPalette[level];
}

// Single-pixel stars. Each cell holds at most one, so one lookup will do.
vec3 star(vec3 col, ivec2 p, int layer) {
    int cell = CELL[layer];
    ivec2 c = fdiv(p, cell);
    uvec3 h = hash(c, 100u + uint(layer));
    ivec2 at = ivec2(uvec2(h.x & 0xffffu, h.x >> 16u) % uint(cell));
    if (p - c * cell != at || byteAt(h.y, 0) >= DENSITY) return col;

    float base = BRIGHTNESS[layer] + byteAt(h.y, 16) * 1.2 - 0.6;
    float wave = pulse(h.z);
    int level = int(round(clamp(base, 0.0, 4.0) - 1.5 * wave * wave * wave));
    return level > 0 ? starColor(level, h.z) : col;
}

// Symmetrical sprites that grow and shrink a whole pixel at a time.
vec3 glint(vec3 col, ivec2 p, int layer) {
    ivec2 c = fdiv(p, GLINT_CELL);
    uvec3 h = hash(c, 300u + uint(layer));
    if (byteAt(h.y, 0) >= DENSITY * 0.9) return col;

    ivec2 at = GLINT_MARGIN
        + ivec2(uvec2(h.x & 0xffffu, h.x >> 16u) % uint(GLINT_CELL - 2 * GLINT_MARGIN));
    ivec2 d = abs(p - c * GLINT_CELL - at);
    int far = max(d.x, d.y);
    if (far > 2) return col;

    float biggest = byteAt(h.y, 8) > 0.5 ? 2.0 : 1.0;
    float wave = pulse(h.z);
    int size = int(round(biggest * (0.5 + 0.5 * wave * wave)));
    uint kind = (h.y >> 16u) & 3u;
    int level = 0;

    if (far == 0) {
        level = 4;
    } else if (kind == 2u) {
        // Diamond outline
        if (d.x + d.y == size) level = 3;
    } else {
        // Four points, some with faint corners
        if (min(d.x, d.y) == 0 && far <= size) level = 4 - (far * 3) / (size + 1);
        else if (kind == 3u && size == 2 && d == ivec2(2)) level = 1;
    }
    return level > 0 ? starColor(level, h.z) : col;
}

void main() {
    ivec2 at = ivec2(int(gl_FragCoord.x), uHeight - 1 - int(gl_FragCoord.y));
    vec3 col = uPalette[0];
    for (int i = 0; i < LAYERS; i++) col = star(col, at + uOffset[i], i);
    for (int i = LAYERS - 2; i < LAYERS; i++) col = glint(col, at + uOffset[i], i);
    outColor = vec4(col, 1.0);
}`;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const darkMode = window.matchMedia("(prefers-color-scheme: dark)");

function toRgb(colors) {
    return new Float32Array(
        colors.flatMap((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)),
    );
}
const darkPalette = toRgb(DARK);
const lightPalette = toRgb(LIGHT);

function createProgram(gl) {
    const program = gl.createProgram();
    const shaders = [
        [gl.VERTEX_SHADER, VERTEX_SHADER],
        [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
    ].map(([type, source]) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        const log = shaders.map((shader) => gl.getShaderInfoLog(shader)).join("\n");
        throw new Error(`Starfield shader failed: ${log}`);
    }
    for (const shader of shaders) gl.deleteShader(shader);
    gl.useProgram(program);
    return Object.fromEntries(
        ["uHeight", "uOffset", "uTime", "uPalette"].map((name) => [
            name,
            gl.getUniformLocation(program, name),
        ]),
    );
}

// Fills `container` with stars. Returns null, leaving the page's plain
// background, if the browser can't draw them.
export function createStarfield(container) {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;top:0;left:0;image-rendering:pixelated";
    const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
    });
    if (!gl) return null;

    let uniforms;
    try {
        uniforms = createProgram(gl);
    } catch (error) {
        console.error(error);
        return null;
    }
    container.append(canvas);

    let dpr = 0;
    let pixel = 1; // CSS pixels per art pixel, after rounding to device pixels
    let time = 0;
    const target = [0, 0]; // Where the viewer is looking from, -1 to 1
    const view = [0, 0]; // The same, smoothed
    const offsets = new Int32Array(DEPTHS.length * 2);

    let dirty = true; // Something other than the offsets has changed
    let lost = false;
    let frame = 0;
    let lastFrame = 0; // 0 unless the previous frame was part of a movement
    let timer = 0;

    // Returns whether the canvas changed size, which also clears it.
    function measure() {
        dpr = window.devicePixelRatio || 1;
        // Art pixels are always a whole number of device pixels, so they stay
        // crisp and even on screens with a fractional pixel ratio.
        pixel = Math.max(1, Math.round(PIXEL_SIZE * dpr)) / dpr;
        const cols = Math.max(1, Math.ceil(container.clientWidth / pixel));
        const rows = Math.max(1, Math.ceil(container.clientHeight / pixel));
        canvas.style.width = `${cols * pixel}px`;
        canvas.style.height = `${rows * pixel}px`;
        if (canvas.width === cols && canvas.height === rows) return false;
        canvas.width = cols;
        canvas.height = rows;
        return true;
    }

    function draw() {
        if (lost) return;
        DEPTHS.forEach((depth, layer) => {
            for (let axis = 0; axis < 2; axis++) {
                const offset = Math.round((view[axis] * PARALLAX * depth) / pixel);
                if (offsets[layer * 2 + axis] === offset) continue;
                offsets[layer * 2 + axis] = offset;
                dirty = true;
            }
        });
        if (!dirty) return;
        dirty = false;

        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1i(uniforms.uHeight, canvas.height);
        gl.uniform2iv(uniforms.uOffset, offsets);
        gl.uniform1f(uniforms.uTime, time);
        gl.uniform3fv(uniforms.uPalette, darkMode.matches ? darkPalette : lightPalette);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Ease the view towards the target. Returns whether it's still moving.
    function moveView(dt) {
        const ease = 1 - Math.exp((-dt * 2.5) / SMOOTHING);
        let moving = false;
        for (let axis = 0; axis < 2; axis++) {
            const goal = reducedMotion.matches ? 0 : target[axis];
            const gap = goal - view[axis];
            if (Math.abs(gap) * PARALLAX < 0.05) {
                view[axis] = goal;
            } else {
                view[axis] += gap * ease;
                moving = true;
            }
        }
        return moving;
    }

    function onFrame(now) {
        frame = 0;
        // The window may have moved to a screen with a different pixel ratio.
        if (window.devicePixelRatio !== dpr && measure()) dirty = true;
        const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) : 1 / 60;
        const moving = moveView(dt);
        draw();
        lastFrame = moving ? now : 0;
        if (moving) requestFrame();
    }

    function requestFrame() {
        if (!frame && !document.hidden) frame = requestAnimationFrame(onFrame);
    }

    function twinkle() {
        time = (time + TWINKLE_STEP) % TIME_WRAP;
        dirty = true;
        requestFrame();
    }

    // Start or stop everything to suit the current state of the page.
    function update() {
        clearInterval(timer);
        cancelAnimationFrame(frame);
        frame = lastFrame = 0;
        if (document.hidden || lost) return;
        if (!reducedMotion.matches) timer = setInterval(twinkle, TWINKLE_MS);
        dirty = true;
        requestFrame();
    }

    // iOS can drop the context while the app is in the background.
    canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        lost = true;
        canvas.hidden = true; // Show the plain background instead
        update();
    });
    canvas.addEventListener("webglcontextrestored", () => {
        uniforms = createProgram(gl);
        lost = false;
        canvas.hidden = false;
        update();
    });
    document.addEventListener("visibilitychange", update);
    reducedMotion.addEventListener("change", update);
    darkMode.addEventListener("change", update);

    // Draw right away: the canvas is solid black until the first frame, which
    // would show in light mode.
    measure();
    draw();
    new ResizeObserver(() => {
        if (!measure()) return;
        // Redraw before the browser paints the cleared canvas.
        dirty = true;
        draw();
    }).observe(container);
    update();

    return {
        // Where the viewer is looking from: -1 to 1 on each axis, 0 is centered.
        setPointer(x, y) {
            target[0] = x;
            target[1] = y;
            if (!reducedMotion.matches) requestFrame();
        },
        // Or move the stars directly: how far the nearest ones shift right and
        // down, in CSS pixels. There's no limit, as the sky has no edges.
        setShift(x, y) {
            this.setPointer(-x / PARALLAX, -y / PARALLAX);
        },
    };
}
