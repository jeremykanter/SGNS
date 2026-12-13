// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// A pixel art starfield that fills `container`.
//
// The canvas has one pixel per art pixel and CSS scales it up, so a phone
// shades tens of thousands of pixels per frame instead of millions. A frame is
// only drawn when something in it would change, and nothing runs at all while
// the page is hidden or the field is still.

import {
    DUST_SLOT,
    FIGURE_SLOT,
    MAX_LAYERS,
    PALETTES,
    SLOTS,
    TIME_WRAP,
    VERTEX_SHADER,
    fragmentShader,
} from "./shaders.js";
import { createTiles } from "./tiles.js";

export const STYLES = {
    quiet: "Quiet",
    glints: "Glints",
    nebula: "Nebula",
    milkyway: "Milky Way",
    constellations: "Constellations",
    tiles: "Tiles",
};

// Phones and tablets: the main way of pointing is a finger.
const touchDevice = window.matchMedia("(pointer: coarse)");

export const DEFAULTS = {
    style: "glints",
    palette: "auto", // A key of PALETTES, or "auto": mono in dark mode, paper in light
    pixelSize: 2, // CSS pixels per art pixel
    density: 0.15, // 0-1
    layers: 4, // 1-6
    intensity: 0.5, // 0-1; what it affects depends on the style
    seed: 699749859,
    motion: "auto", // "auto" follows prefers-reduced-motion; or "on", "off"
    movement: "locked", // "locked" to the art pixel grid, or "glide"
    driftSpeed: 0, // CSS pixels per second, for the nearest layer
    driftAngle: 90, // Degrees clockwise; 0 moves the stars right
    twinkle: 0.5, // 0-1
    twinkleSpeed: 2,
    fps: 60, // Upper limit
    // CSS pixels the nearest layer shifts at full deflection. Tilting a phone
    // needs a bigger shift than moving a mouse to be noticeable.
    parallax: touchDevice.matches ? 32 : 16,
    smoothing: 0.5, // Seconds for parallax to mostly catch up
    invert: false,
};

// Twinkle advances in steps. Stars change brightness in steps anyway, and this
// leaves most frames identical to the last, so they can be skipped.
const TWINKLE_HZ = 10;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const darkMode = window.matchMedia("(prefers-color-scheme: dark)");

export function resolvePalette(name) {
    return PALETTES[name === "auto" ? (darkMode.matches ? "mono" : "paper") : name];
}

// How far a layer moves relative to the nearest one.
function layerDepth(i, count) {
    return count === 1 ? 1 : 0.25 + (0.75 * i) / (count - 1);
}

function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// The shader's uPal: every colour of a palette, in a fixed order.
export function paletteUniform({ bg, stars, accents, dust }) {
    return new Float32Array([bg, ...stars, ...accents, ...dust].flatMap(hexToRgb));
}

// The shader's uLayer: the cell size and base brightness of each star layer.
export function layerUniform(count) {
    const data = new Float32Array(MAX_LAYERS * 2);
    for (let i = 0; i < count; i++) {
        const near = count === 1 ? 1 : i / (count - 1);
        data[i * 2] = Math.round(11 + 15 * near);
        data[i * 2 + 1] = 1.3 + 2.4 * near;
    }
    return data;
}

// Draws single frames. Also used by ../starfield-icon/.
export function createWebGL(canvas) {
    const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
    });
    if (!gl) return null;

    let programs = {};

    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
    }

    function getProgram(style) {
        if (programs[style]) return programs[style];
        const program = gl.createProgram();
        const shaders = [
            compile(gl.VERTEX_SHADER, VERTEX_SHADER),
            compile(gl.FRAGMENT_SHADER, fragmentShader(style)),
        ];
        for (const shader of shaders) gl.attachShader(program, shader);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
            const log = shaders.map((s) => gl.getShaderInfoLog(s)).join("\n");
            throw new Error(`Starfield shader "${style}" failed: ${log}`);
        }
        for (const shader of shaders) gl.deleteShader(shader);

        const uniforms = {};
        const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0;
        for (let i = 0; i < count; i++) {
            const name = gl.getActiveUniform(program, i).name.replace("[0]", "");
            uniforms[name] = gl.getUniformLocation(program, name);
        }
        return (programs[style] = { program, uniforms });
    }

    return {
        // Programs don't survive a lost context.
        reset() {
            programs = {};
        },
        draw(style, u) {
            const { program, uniforms } = getProgram(style);
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.useProgram(program);
            // Uniforms a style doesn't use have no location; WebGL ignores those.
            gl.uniform2i(uniforms.uSize ?? null, canvas.width, canvas.height);
            gl.uniform1i(uniforms.uSub ?? null, u.sub);
            gl.uniform4iv(uniforms.uOff ?? null, u.offsets);
            gl.uniform1i(uniforms.uLayers ?? null, u.layers);
            gl.uniform2fv(uniforms.uLayer ?? null, u.layerInfo);
            gl.uniform1ui(uniforms.uSeed ?? null, u.seed);
            gl.uniform1f(uniforms.uTime ?? null, u.time);
            gl.uniform1f(uniforms.uDensity ?? null, u.density);
            gl.uniform1f(uniforms.uSparkles ?? null, u.sparkles ?? u.density);
            gl.uniform1f(uniforms.uTwinkle ?? null, u.twinkle);
            gl.uniform1f(uniforms.uIntensity ?? null, u.intensity);
            gl.uniform2i(uniforms.uEvolve ?? null, u.evolve[0], u.evolve[1]);
            gl.uniform2f(uniforms.uBand ?? null, u.band[0], u.band[1]);
            gl.uniform3fv(uniforms.uPal ?? null, u.palette);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        destroy() {
            gl.getExtension("WEBGL_lose_context")?.loseContext();
        },
    };
}

export function createStarfield(container, options = {}) {
    const opts = { ...DEFAULTS, ...options };

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
        "position:absolute;top:0;left:0;image-rendering:pixelated;pointer-events:none";
    container.append(canvas);

    let webgl = createWebGL(canvas);
    const tiles = createTiles(container);

    let dpr = 0;
    let pixel = 1; // CSS pixels per art pixel, after rounding to device pixels
    let sub = 1; // Canvas pixels per art pixel

    // Motion state. These are doubles in CSS pixels or seconds, and only become
    // small integers when handed to the shader.
    const drift = [0, 0];
    const target = [0, 0];
    const view = [0, 0];
    let evolve = 0;
    let time = 0;
    let twinkleClock = 0;

    let frame = 0;
    let lastTick = 0;
    let due = 0; // When the next frame is allowed
    let dirty = true;
    let lost = false;
    let destroyed = false;

    const offsets = new Int32Array(SLOTS * 4);
    const lastOffsets = new Int32Array(SLOTS * 4);
    let layerInfo;
    let paletteData;
    let lastTime = -1;
    let lastEvolve = 0;

    const counters = { ticks: 0, draws: 0, ms: 0, since: performance.now() };

    const isStill = () =>
        opts.motion === "off" || (opts.motion === "auto" && reducedMotion.matches);
    const usesTiles = () => opts.style === "tiles" || !webgl;

    function measure() {
        dpr = window.devicePixelRatio || 1;
        // Art pixels are always a whole number of device pixels, so they stay
        // crisp and even on screens with a fractional pixel ratio.
        const devicePixels = Math.max(1, Math.round(opts.pixelSize * dpr));
        pixel = devicePixels / dpr;
        sub = 1;
        if (opts.movement === "glide") {
            // Up to quarter-pixel steps, still scaling by a whole number.
            for (const n of [4, 3, 2]) {
                if (devicePixels % n === 0) {
                    sub = n;
                    break;
                }
            }
            if (sub === 1) sub = devicePixels;
        }
        const cols = Math.max(1, Math.ceil(container.clientWidth / pixel));
        const rows = Math.max(1, Math.ceil(container.clientHeight / pixel));
        if (canvas.width !== cols * sub || canvas.height !== rows * sub) {
            canvas.width = cols * sub;
            canvas.height = rows * sub;
        }
        canvas.style.width = `${cols * pixel}px`;
        canvas.style.height = `${rows * pixel}px`;
    }

    // Everything that only changes when an option or the size does.
    function refresh() {
        measure();
        const palette = resolvePalette(opts.palette);
        paletteData = paletteUniform(palette);
        layerInfo = layerUniform(opts.layers);
        container.style.backgroundColor = palette.bg;

        canvas.hidden = usesTiles();
        if (usesTiles()) {
            tiles.build({ ...opts, pixel, dpr, colors: palette, still: isStill() });
        } else {
            tiles.clear();
        }
        dirty = true;
        wake();
    }

    function setOffset(slot, depth) {
        for (let axis = 0; axis < 2; axis++) {
            const css = (drift[axis] + view[axis] * opts.parallax) * depth;
            const steps = Math.round((css / pixel) * sub);
            const whole = Math.floor(steps / sub);
            offsets[slot * 4 + axis] = whole;
            offsets[slot * 4 + 2 + axis] = steps - whole * sub;
        }
    }

    function draw() {
        const { layers } = opts;
        offsets.fill(0);
        for (let i = 0; i < layers; i++) setOffset(i, layerDepth(i, layers));
        setOffset(DUST_SLOT, 0.15);
        setOffset(FIGURE_SLOT, 0.6);
        const slide = Math.round(evolve / pixel);

        const same =
            !dirty &&
            time === lastTime &&
            slide === lastEvolve &&
            offsets.every((v, i) => v === lastOffsets[i]);
        if (same) return;

        webgl.draw(opts.style, {
            sub,
            offsets,
            layers,
            layerInfo,
            seed: opts.seed >>> 0,
            time,
            density: opts.density,
            twinkle: opts.twinkle,
            intensity: opts.intensity,
            evolve: [slide, slide >> 1],
            band: [
                (view[0] * opts.parallax * 0.15) / pixel,
                (view[1] * opts.parallax * 0.15) / pixel,
            ],
            palette: paletteData,
        });
        lastOffsets.set(offsets);
        lastTime = time;
        lastEvolve = slide;
        dirty = false;
        counters.draws++;
    }

    function render() {
        if (usesTiles()) {
            tiles.setView(view[0] * opts.parallax, view[1] * opts.parallax);
            dirty = false;
            return;
        }
        if (lost) return;
        try {
            draw();
        } catch (error) {
            // Better a plain starfield than none.
            console.error(error);
            webgl = null;
            refresh();
        }
    }

    // Move everything on by dt seconds. Returns whether there's more to come.
    function step(dt) {
        const goal = isStill() ? [0, 0] : target;
        const ease = opts.smoothing > 0 ? 1 - Math.exp((-dt * 2.5) / opts.smoothing) : 1;
        let moving = false;
        for (let axis = 0; axis < 2; axis++) {
            const gap = goal[axis] - view[axis];
            if (Math.abs(gap) * Math.max(1, opts.parallax) < 0.05) {
                view[axis] = goal[axis];
            } else {
                view[axis] += gap * ease;
                moving = true;
            }
        }
        // The browser's compositor runs the drift and twinkle for tiles.
        if (isStill() || usesTiles()) return moving;

        if (opts.driftSpeed > 0) {
            const angle = (opts.driftAngle * Math.PI) / 180;
            // Moving the view one way moves the stars the other.
            drift[0] -= Math.cos(angle) * opts.driftSpeed * dt;
            drift[1] -= Math.sin(angle) * opts.driftSpeed * dt;
            evolve += opts.driftSpeed * 0.12 * dt;
            moving = true;
        }
        if (opts.twinkle > 0 && opts.twinkleSpeed > 0) {
            twinkleClock += dt;
            const steps = Math.floor(twinkleClock * TWINKLE_HZ);
            twinkleClock -= steps / TWINKLE_HZ;
            time = (time + (steps / TWINKLE_HZ) * opts.twinkleSpeed) % TIME_WRAP;
            moving = true;
        }
        return moving;
    }

    function tick(now) {
        frame = 0;
        if (window.devicePixelRatio !== dpr) refresh();
        // Keep to a schedule so that limits which don't divide evenly into the
        // display's refresh rate still average out. The slack is for jitter.
        if (now < due - 2) {
            frame = requestAnimationFrame(tick);
            return;
        }
        due = Math.max(due + 1000 / opts.fps, now);
        // After a pause, carry on from where it stopped instead of jumping.
        const dt = lastTick ? Math.min((now - lastTick) / 1000, 0.1) : 0;
        lastTick = now;

        const started = performance.now();
        const moving = step(dt);
        render();
        counters.ms += performance.now() - started;
        counters.ticks++;

        if (moving && !destroyed) frame = requestAnimationFrame(tick);
        else lastTick = 0;
    }

    function wake() {
        if (frame || destroyed || document.hidden) return;
        frame = requestAnimationFrame(tick);
    }

    function sleep() {
        cancelAnimationFrame(frame);
        frame = 0;
        lastTick = 0;
    }

    function onVisibility() {
        tiles.setPaused(document.hidden);
        if (document.hidden) sleep();
        else wake();
    }

    // iOS can drop the context while a PWA is in the background.
    function onLost(event) {
        event.preventDefault();
        lost = true;
    }
    function onRestored() {
        lost = false;
        webgl?.reset();
        dirty = true;
        wake();
    }

    const resizeObserver = new ResizeObserver(() => {
        const { width, height } = canvas;
        measure();
        if (usesTiles()) return; // Tiles size themselves with CSS.
        // Resizing clears the canvas, so redraw before the browser paints.
        if (canvas.width !== width || canvas.height !== height) {
            dirty = true;
            render();
        }
    });

    resizeObserver.observe(container);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    document.addEventListener("visibilitychange", onVisibility);
    reducedMotion.addEventListener("change", refresh);
    darkMode.addEventListener("change", refresh);
    refresh();

    return {
        // Change any of the options in DEFAULTS.
        set(changes) {
            Object.assign(opts, changes);
            refresh();
        },
        // Where the viewer is looking from: -1 to 1 on each axis, 0 is centred.
        setPointer(x, y) {
            const sign = opts.invert ? -1 : 1;
            target[0] = x * sign;
            target[1] = y * sign;
            if (!isStill()) wake();
        },
        // Averages since the last call.
        stats() {
            const now = performance.now();
            const seconds = (now - counters.since) / 1000;
            const result = {
                renderer: usesTiles() ? "css" : "webgl2",
                fps: counters.ticks / seconds,
                draws: counters.draws / seconds,
                ms: counters.ticks ? counters.ms / counters.ticks : 0,
                width: canvas.width,
                height: canvas.height,
                running: frame !== 0,
            };
            Object.assign(counters, { ticks: 0, draws: 0, ms: 0, since: now });
            return result;
        },
        destroy() {
            destroyed = true;
            sleep();
            resizeObserver.disconnect();
            canvas.removeEventListener("webglcontextlost", onLost);
            canvas.removeEventListener("webglcontextrestored", onRestored);
            document.removeEventListener("visibilitychange", onVisibility);
            reducedMotion.removeEventListener("change", refresh);
            darkMode.removeEventListener("change", refresh);
            webgl?.destroy();
            tiles.clear();
            canvas.remove();
        },
    };
}
