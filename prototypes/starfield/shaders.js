// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// Palettes and GLSL for the starfield.
//
// Everything in the shader is worked out per *art pixel* using integers, so
// the result is identical on every GPU and doesn't degrade over time the way
// sin()-based hashes and ever-growing float offsets do on mobile.

// `stars` runs from faintest to brightest, `accents` tint a few bright stars,
// and `dust` is the cloud ramp, from barely there to strongest.
export const PALETTES = {
    mono: {
        label: "Mono",
        tone: "dark",
        bg: "#000000",
        stars: ["#3a3a3a", "#6e6e6e", "#b4b4b4", "#ffffff"],
        accents: ["#dcdcdc", "#ffffff"],
        dust: ["#0e0e0e", "#1a1a1a", "#292929"],
    },
    dusk: {
        label: "Dusk",
        tone: "dark",
        bg: "#0b0a1a",
        stars: ["#3b3663", "#6f67a8", "#b3a9e0", "#fff4e6"],
        accents: ["#ff9e8a", "#8ad1ff"],
        dust: ["#15122e", "#231b47", "#3a2760"],
    },
    ice: {
        label: "Ice",
        tone: "dark",
        bg: "#030b14",
        stars: ["#1f3f57", "#3f7896", "#8cc6dc", "#f0fcff"],
        accents: ["#7df0e0", "#b8c6ff"],
        dust: ["#061726", "#0a263b", "#0f3a52"],
    },
    ember: {
        label: "Ember",
        tone: "dark",
        bg: "#0f0706",
        stars: ["#4d2a22", "#8c4a35", "#d98a5c", "#fff0d6"],
        accents: ["#ffd166", "#ff6b5e"],
        dust: ["#1c0c0a", "#30130f", "#4a1d14"],
    },
    // Mono with every colour inverted.
    paper: {
        label: "Paper",
        tone: "light",
        bg: "#ffffff",
        stars: ["#c5c5c5", "#919191", "#4b4b4b", "#000000"],
        accents: ["#232323", "#000000"],
        dust: ["#f1f1f1", "#e5e5e5", "#d6d6d6"],
    },
};

export const MAX_LAYERS = 6;

// Slots in the uOff array: one per star layer, then these two.
export const DUST_SLOT = MAX_LAYERS;
export const FIGURE_SLOT = MAX_LAYERS + 1;
export const SLOTS = MAX_LAYERS + 2;

// uTime wraps here. Twinkle rates are all multiples of 1/8, so the wrap is
// seamless.
export const TIME_WRAP = Math.PI * 16;

// Each style is compiled as its own program, on first use.
const STYLE_IDS = { quiet: 0, glints: 1, nebula: 2, milkyway: 3, constellations: 4 };

export const VERTEX_SHADER = `#version 300 es
void main() {
    // One triangle that covers the screen; no vertex buffers needed.
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export function fragmentShader(style) {
    return `#version 300 es
#define STYLE ${STYLE_IDS[style]}
#define QUIET 0
#define GLINTS 1
#define NEBULA 2
#define MILKYWAY 3
#define CONSTELLATIONS 4

precision highp float;
precision highp int;

uniform ivec2 uSize;            // Framebuffer size in pixels
uniform int uSub;               // Framebuffer pixels per art pixel
uniform ivec4 uOff[${SLOTS}];   // Per layer: whole art pixels (xy), leftover framebuffer pixels (zw)
uniform int uLayers;
uniform vec2 uLayer[${MAX_LAYERS}]; // Per layer: cell size, base brightness
uniform uint uSeed;
uniform float uTime;
uniform float uDensity;
uniform float uSparkles;        // Density of the larger sprites in Glints
uniform float uTwinkle;
uniform float uIntensity;
uniform ivec2 uEvolve;          // Slow relative motion between cloud octaves
uniform vec2 uBand;             // Milky Way parallax shift, in art pixels
uniform vec3 uPal[10];          // 0 background, 1-4 stars, 5-6 accents, 7-9 dust

out vec4 outColor;

ivec2 gFrag;

// pcg3d (Jarzynski & Olano, "Hash Functions for GPU Rendering", 2020)
uvec3 hash(ivec2 p, uint salt) {
    uvec3 v = uvec3(uvec2(p), salt ^ uSeed);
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

// This fragment's art pixel within a layer.
ivec2 layerPos(int slot) {
    return (gFrag + uOff[slot].zw) / uSub + uOff[slot].xy;
}

// 0..1, at a rate and phase that differ per star.
float pulse(uint h) {
    float rate = float(5u + ((h >> 8u) & 7u)) / 8.0;
    float phase = float(h >> 16u) * (6.2831853 / 65536.0);
    return 0.5 + 0.5 * sin(uTime * rate + phase);
}

vec3 starColor(int level, uint h) {
    uint tint = h & 255u;
    if (level >= 3 && tint < 26u) return uPal[5];
    if (level >= 3 && tint < 46u) return uPal[6];
    return uPal[min(level, 4)];
}

#if STYLE == NEBULA || STYLE == MILKYWAY
// 4x4 ordered dither threshold, 0..1
float bayer(ivec2 p) {
    int y = p.y & 3;
    int z = (p.x & 3) ^ y;
    int v = ((z & 1) << 3) | ((y & 1) << 2) | (z & 2) | ((y & 2) >> 1);
    return (float(v) + 0.5) / 16.0;
}

float valueNoise(ivec2 p, int scale, uint salt) {
    ivec2 c = fdiv(p, scale);
    vec2 f = vec2(p - c * scale) / float(scale);
    f = f * f * (3.0 - 2.0 * f);
    float a = byteAt(hash(c, salt).x, 8);
    float b = byteAt(hash(c + ivec2(1, 0), salt).x, 8);
    float d = byteAt(hash(c + ivec2(0, 1), salt).x, 8);
    float e = byteAt(hash(c + ivec2(1, 1), salt).x, 8);
    return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}

// The octaves slide past each other, so the clouds change shape slowly.
float clouds(ivec2 p) {
    return valueNoise(p, 89, 901u) * 0.55
         + valueNoise(p + uEvolve, 41, 902u) * 0.3
         + valueNoise(p - uEvolve, 17, 903u) * 0.15;
}

vec3 ditherDust(vec3 col, float amount, ivec2 p) {
    int level = int(floor(clamp(amount, 0.0, 1.0) * 3.0 + bayer(p)));
    return level > 0 ? uPal[6 + min(level, 3)] : col;
}
#endif

#if STYLE == MILKYWAY
// 1 along the middle of the band, falling to 0 either side.
float band(vec2 screen) {
    vec2 size = vec2(uSize) / float(uSub);
    vec2 dir = normalize(vec2(size.x, -size.y));
    float d = dot(screen + uBand - size * 0.5, vec2(-dir.y, dir.x));
    d /= 0.2 * min(size.x, size.y) + 12.0;
    return exp(-d * d);
}
#endif

#if STYLE == GLINTS
// Symmetrical sprites that grow and shrink a whole pixel at a time.
vec3 glints(vec3 col, int slot) {
    const int CELL = 37;
    const int MARGIN = 5;
    ivec2 p = layerPos(slot);
    ivec2 c = fdiv(p, CELL);
    uvec3 h = hash(c, 300u + uint(slot));
    if (byteAt(h.y, 0) >= uSparkles * 0.9) return col;

    ivec2 at = MARGIN + ivec2(uvec2(h.x & 0xffffu, h.x >> 16u) % uint(CELL - 2 * MARGIN));
    ivec2 d = abs(p - c * CELL - at);
    if (max(d.x, d.y) > 4) return col;

    float biggest = 1.0 + floor(uIntensity * 3.99 * byteAt(h.y, 8));
    float wave = pulse(h.z);
    int size = int(round(biggest * mix(1.0, wave * wave, uTwinkle)));
    uint kind = (h.y >> 16u) & 3u;
    int far = max(d.x, d.y);
    int level = 0;

    if (far == 0) {
        level = size > 0 ? 4 : 2;
    } else if (kind == 2u) {
        // Diamond outline
        if (d.x + d.y == size) level = 3;
    } else {
        // Four points, plus a small diagonal core on the largest
        if (min(d.x, d.y) == 0 && far <= size) level = 4 - (far * 3) / (size + 1);
        else if (size >= 3 && d == ivec2(1)) level = 2;
        else if (kind == 3u && size >= 2 && d == ivec2(2)) level = 1;
    }
    return level > 0 ? starColor(level, h.z) : col;
}
#endif

#if STYLE == CONSTELLATIONS
const int FIG_CELL = 34;

// Cells are grouped into staggered blocks; lines never leave their block, so
// the sky has separate figures instead of one endless net.
ivec2 figureBlock(ivec2 c) {
    int y = fdiv(c.y, 3);
    return ivec2(fdiv(c.x + 2 * (y & 1), 4), y);
}

// Whether p is on a dotted, one-pixel-wide line from a to b.
bool onLine(ivec2 p, ivec2 a, ivec2 b) {
    ivec2 d = b - a;
    ivec2 q = p - a;
    if (abs(d.y) > abs(d.x)) { d = d.yx; q = q.yx; }
    if (d.x < 0) { d.x = -d.x; q.x = -q.x; }
    if (q.x < 3 || q.x > d.x - 3 || (q.x & 1) == 0) return false;
    return q.y == int(round(float(d.y * q.x) / float(d.x)));
}

vec3 constellations(vec3 col) {
    ivec2 p = layerPos(${FIGURE_SLOT});
    ivec2 k = fdiv(p, FIG_CELL);

    ivec2 at[9];
    uvec3 hs[9];
    ivec2 blocks[9];
    bool live[9];
    for (int i = 0; i < 9; i++) {
        ivec2 c = k + ivec2(i % 3, i / 3) - 1;
        hs[i] = hash(c, 500u);
        at[i] = c * FIG_CELL + 5 + ivec2(uvec2(hs[i].x & 0xffffu, hs[i].x >> 16u) % uint(FIG_CELL - 10));
        blocks[i] = figureBlock(c);
        live[i] = byteAt(hash(blocks[i], 501u).x, 8) < 0.2 + 0.75 * uDensity;
    }

    // Lines. Any line crossing this cell starts here, or one cell up or left.
    // Each star picks one neighbour further along, which makes branching
    // figures without closed loops. Intensity adds a few extra links.
    for (int j = 0; j < 4; j++) {
        int a = (j & 1) + 3 * (j >> 1);
        if (!live[a]) continue;
        int pick = int(hs[a].y >> 24u) % 3;
        for (int e = 0; e < 3; e++) {
            int b = a + (e == 0 ? 1 : e == 1 ? 3 : 4);
            float odds = e == pick ? 0.6 + 0.4 * uIntensity : 0.3 * uIntensity * uIntensity;
            if (byteAt(hs[a].y, e * 8) >= odds || blocks[a] != blocks[b]) continue;
            if (onLine(p, at[a], at[b])) {
                float glow = pulse(hash(blocks[a], 502u).z);
                col = uPal[glow * uTwinkle > 0.6 ? 1 : 2];
            }
        }
    }

    // Stars
    if (live[4]) {
        ivec2 d = abs(p - at[4]);
        bool big = (hs[4].z & 3u) == 0u;
        int dip = int(round(uTwinkle * 1.5 * pow(pulse(hs[4].z), 4.0)));
        if (d == ivec2(0)) col = starColor(4 - dip, hs[4].z >> 3u);
        else if (big && d.x + d.y == 1) col = uPal[3 - dip];
    }
    return col;
}
#endif

void main() {
    gFrag = ivec2(int(gl_FragCoord.x), uSize.y - 1 - int(gl_FragCoord.y));
    vec3 col = uPal[0];

#if STYLE == NEBULA
    {
        ivec2 p = layerPos(${DUST_SLOT});
        float low = mix(0.62, 0.3, uIntensity);
        col = ditherDust(col, smoothstep(low, low + 0.42, clouds(p)), p);
    }
#elif STYLE == MILKYWAY
    {
        ivec2 p = layerPos(${DUST_SLOT});
        float b = band(vec2(gFrag) / float(uSub));
        float n = clouds(p);
        // A darker rift wanders along the middle.
        float rift = b * b * smoothstep(0.5, 0.75, valueNoise(p, 53, 904u)) * 0.7;
        col = ditherDust(col, (b * (0.35 + n) - rift) * (0.35 + uIntensity), p);
    }
#endif

    // Stars, far to near. Each cell holds at most one, so one lookup will do.
    for (int i = 0; i < uLayers; i++) {
        ivec2 p = layerPos(i);
        int cell = int(uLayer[i].x);
        ivec2 c = fdiv(p, cell);
        uvec3 h = hash(c, 100u + uint(i));
        ivec2 at = ivec2(uvec2(h.x & 0xffffu, h.x >> 16u) % uint(cell));
        if (p - c * cell != at) continue;

        float odds = uDensity * ${style === "quiet" ? "0.6" : "1.0"};
        float base = uLayer[i].y + byteAt(h.y, 16) * 1.2 - 0.6;
#if STYLE == MILKYWAY
        // Stars step down in brightness as they leave the band.
        odds *= 0.3 + 1.5 * band(vec2(p - uOff[i].xy));
        base = min(base, (odds - byteAt(h.y, 0)) * 24.0 + 0.5);
#elif STYLE == CONSTELLATIONS
        // Keep the background quieter than the figures.
        odds *= 0.6;
        base *= 0.65;
#endif
        if (byteAt(h.y, 0) >= odds) continue;

        float wave = pulse(h.z);
        int level = int(round(clamp(base, 0.0, 4.0) - uTwinkle * 3.0 * wave * wave * wave));
        if (level > 0) col = starColor(level, h.z);
    }

#if STYLE == GLINTS
    for (int i = max(0, uLayers - 2); i < uLayers; i++) col = glints(col, i);
#elif STYLE == CONSTELLATIONS
    col = constellations(col);
#endif

    outColor = vec4(col, 1.0);
}`;
}
