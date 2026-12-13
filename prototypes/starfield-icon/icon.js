// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// Makes the app's icons from the starfield. The stars come from the same
// shader and settings as the starfield test page, whose defaults are the ones
// the app uses.
//
// Each size is drawn separately with a whole number of image pixels per art
// pixel, so every star stays sharp. That means sizes that don't divide evenly
// show slightly more or less sky around the same center.

import { PALETTES, SLOTS, TIME_WRAP } from "../starfield/shaders.js";
import {
    DEFAULTS,
    createWebGL,
    layerUniform,
    paletteUniform,
} from "../starfield/starfield.js";
import { createIco, createZip } from "./files.js";

const STORAGE_KEY = "sgns-starfield-icon-test";
const CANDIDATES = 12;

// Art pixels across the icon, from the smallest stars to the largest
const SCALES = [128, 112, 96, 80, 72, 64, 56, 48, 40, 32, 24, 16];

const EXPORTS = [
    { size: 512, name: "icon-512.png", use: "Install screen, maskable", folder: "icons/" },
    { size: 192, name: "icon-192.png", use: "Android home screen", folder: "icons/" },
    { size: 180, name: "apple-touch-icon.png", use: "iOS home screen", folder: "icons/" },
    { size: 48, name: "icon-48.png", use: "Also in favicon.ico" },
];
const ICO_SIZES = [16, 32, 48];

const SHAPES = { square: "Square", ios: "iOS", circle: "Circle" };

const percent = (v) => `${Math.round(v * 100)}%`;
const CONTROLS = [
    {
        key: "scale",
        label: "Scale",
        min: 0,
        max: SCALES.length - 1,
        step: 1,
        format: (v) => `${SCALES[v]} wide`,
    },
    { key: "density", label: "Stars", min: 0, max: 1, step: 0.01, format: percent },
    { key: "sparkles", label: "Sparkles", min: 0, max: 1, step: 0.01, format: percent },
    { key: "intensity", label: "Sparkle size", min: 0, max: 1, step: 0.01, format: percent },
    { key: "layers", label: "Layers", min: 1, max: 6, step: 1, format: String },
    { key: "twinkle", label: "Twinkle", min: 0, max: 1, step: 0.01, format: percent },
    {
        // Which stars are bright at the moment the picture is taken
        key: "moment",
        label: "Moment",
        min: 0,
        max: 100,
        step: 1,
        format: String,
    },
];

// The settings the app uses
const appSettings = {
    density: DEFAULTS.density,
    sparkles: DEFAULTS.density,
    intensity: DEFAULTS.intensity,
    layers: DEFAULTS.layers,
    twinkle: DEFAULTS.twinkle,
};

const defaults = {
    ...appSettings,
    // An icon shows so little sky that at the app's density it's often empty.
    density: 0.35,
    sparkles: 0.6,
    // The one scale where 512, 192, 180 and 48 all fit a whole number of art
    // pixels, so none are cut off at the edges.
    scale: SCALES.indexOf(64),
    moment: 0,
    x: 0, // Position of the icon's center, in art pixels
    y: 0,
};

const $ = (id) => document.getElementById(id);

function element(tag, props = {}, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
const randomSeeds = (count) => Array.from({ length: count }, randomSeed);

function load() {
    const state = {
        ...defaults,
        seeds: [DEFAULTS.seed, ...randomSeeds(CANDIDATES - 1)],
        seed: DEFAULTS.seed,
        shape: "square",
    };
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
        return state;
    }
    if (!saved || typeof saved !== "object") return state;
    for (const { key, min, max } of CONTROLS) {
        if (saved[key] >= min && saved[key] <= max) state[key] = saved[key];
    }
    for (const key of ["x", "y", "seed"]) {
        if (Number.isInteger(saved[key])) state[key] = saved[key];
    }
    if (Array.isArray(saved.seeds) && saved.seeds.every(Number.isInteger)) {
        if (saved.seeds.length === CANDIDATES) state.seeds = saved.seeds;
    }
    if (Object.hasOwn(SHAPES, saved.shape)) state.shape = saved.shape;
    return state;
}

const state = load();

function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Private browsing or storage is full; the page still works.
    }
}

// Drawing. One hidden WebGL canvas draws everything, and each picture is
// copied out to an ordinary canvas.
const glCanvas = document.createElement("canvas");
const webgl = createWebGL(glCanvas);
const palette = paletteUniform(PALETTES.mono); // The app's dark mode colours

// Image pixels per art pixel
function pixelSize(size) {
    return Math.max(1, Math.round(size / SCALES[state.scale]));
}

function drawIcon(canvas, seed) {
    const size = canvas.width;
    const sub = pixelSize(size);
    if (glCanvas.width !== size) glCanvas.width = glCanvas.height = size;

    // Keep the same art pixel in the middle at every size.
    const offsets = new Int32Array(SLOTS * 4);
    [state.x, state.y].forEach((center, axis) => {
        const start = center * sub - size / 2;
        const whole = Math.floor(start / sub);
        for (let slot = 0; slot < SLOTS; slot++) {
            offsets[slot * 4 + axis] = whole;
            offsets[slot * 4 + 2 + axis] = start - whole * sub;
        }
    });

    webgl.draw("glints", {
        sub,
        offsets,
        seed,
        palette,
        layers: state.layers,
        layerInfo: layerUniform(state.layers),
        time: (state.moment / 100) * TIME_WRAP,
        density: state.density,
        sparkles: state.sparkles,
        twinkle: state.twinkle,
        intensity: state.intensity,
        evolve: [0, 0],
        band: [0, 0],
    });
    // Copy before the browser gets a chance to clear the WebGL canvas.
    canvas.getContext("2d", { alpha: false }).drawImage(glCanvas, 0, 0);
}

function createIcon(size, cssSize) {
    const canvas = element("canvas", { className: "icon", width: size, height: size });
    if (cssSize) canvas.style.width = `${cssSize}px`;
    return canvas;
}

// Candidates
const candidates = Array.from({ length: CANDIDATES }, (_, i) => {
    const canvas = createIcon(192);
    const button = element("button", { type: "button", ariaLabel: `Field ${i + 1}` }, canvas);
    button.addEventListener("click", () => change({ seed: state.seeds[i] }));
    $("candidates").append(button);
    return { button, canvas };
});

// Controls
const syncers = CONTROLS.map(({ key, label, min, max, step, format }) => {
    const id = `control-${key}`;
    const input = element("input", { id, type: "range", min, max, step });
    const output = element("output", { htmlFor: id });
    input.addEventListener("input", () => change({ [key]: input.valueAsNumber }));
    $("controls").append(
        element(
            "div",
            { className: "row" },
            element("label", { htmlFor: id }, label),
            input,
            output,
        ),
    );
    return () => {
        input.value = state[key];
        output.textContent = format(state[key]);
        input.setAttribute("aria-valuetext", output.textContent);
    };
});

for (const [value, label] of Object.entries(SHAPES)) {
    const input = element("input", { type: "radio", name: "shape", value });
    input.addEventListener("change", () => change({ shape: value }));
    $("shapes").append(element("label", {}, input, label));
    syncers.push(() => (input.checked = state.shape === value));
}

// Exports
const pictures = []; // Every canvas that shows the chosen field
const details = [];

function detail(size) {
    const el = element("small");
    details.push(() => {
        const sub = pixelSize(size);
        const across = Math.round((size / sub) * 10) / 10;
        el.textContent = `${across} wide, ${sub}px each`;
    });
    return el;
}

for (const { size, name, use } of EXPORTS) {
    const canvas = createIcon(size, size > 192 ? 192 : size);
    const button = element("button", { className: "panel-button", type: "button" }, name);
    button.addEventListener("click", async () => download(await toPng(canvas), name));
    pictures.push(canvas);
    $("sizes").append(
        element(
            "div",
            { className: "size" },
            canvas,
            element("p", {}, `${size}×${size}`, element("small", {}, use), detail(size)),
            button,
        ),
    );
}

const icoPictures = ICO_SIZES.map((size) => createIcon(size, size));
pictures.push(...icoPictures);
{
    const button = element("button", { className: "panel-button", type: "button" }, "favicon.ico");
    button.addEventListener("click", async () => download(await toIco(), "favicon.ico"));
    $("sizes").append(
        element(
            "div",
            { className: "size" },
            element("div", { className: "ico-images" }, ...icoPictures),
            element(
                "p",
                {},
                ICO_SIZES.join(", "),
                element("small", {}, "Browser tab"),
                detail(ICO_SIZES[0]),
            ),
            button,
        ),
    );
}
pictures.push($("main"));

const toPng = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
const toBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

async function toIco() {
    return createIco(
        await Promise.all(
            icoPictures.map(async (canvas) => ({
                size: canvas.width,
                data: await toBytes(await toPng(canvas)),
            })),
        ),
    );
}

function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = element("a", { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$("zip").addEventListener("click", async () => {
    const files = [{ name: "favicon.ico", data: await toBytes(await toIco()) }];
    for (const [i, { name, folder }] of EXPORTS.entries()) {
        // The app uses the 48px version only as part of favicon.ico.
        if (!folder) continue;
        files.push({ name: folder + name, data: await toBytes(await toPng(pictures[i])) });
    }
    download(createZip(files), `sgns-icons-${state.seed}.zip`);
});

// Updating. Sliders can fire faster than the screen refreshes, so draw at most
// once per frame.
let frame = 0;
let lost = false;

function update() {
    for (const sync of syncers) sync();
    for (const sync of details) sync();
    document.documentElement.dataset.shape = state.shape;
    candidates.forEach(({ button }, i) =>
        button.setAttribute("aria-pressed", String(state.seeds[i] === state.seed)),
    );
    frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (lost) return;
        candidates.forEach(({ canvas }, i) => drawIcon(canvas, state.seeds[i]));
        for (const canvas of pictures) drawIcon(canvas, state.seed);
    });
}

function change(changes) {
    Object.assign(state, changes);
    update();
    save();
}

$("generate").addEventListener("click", () => {
    const seeds = randomSeeds(CANDIDATES);
    change({ seeds, seed: seeds[0], x: 0, y: 0 });
});
$("center").addEventListener("click", () => change({ x: 0, y: 0 }));
$("app").addEventListener("click", () => change(appSettings));
$("reset").addEventListener("click", () => change(defaults));

$("copy").addEventListener("click", async () => {
    const { seeds, shape, scale, ...rest } = state;
    const button = $("copy");
    let text = "Copied";
    try {
        const settings = { ...rest, artPixelsWide: SCALES[scale] };
        await navigator.clipboard.writeText(JSON.stringify(settings, null, 4));
    } catch (error) {
        console.warn("Copy failed:", error);
        text = "Couldn't copy";
    }
    button.textContent = $("announce").textContent = text;
    setTimeout(() => {
        button.textContent = "Copy settings";
        $("announce").textContent = "";
    }, 1500);
});

// Moving the stars
{
    const main = $("main");
    let drag = null;
    main.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        main.setPointerCapture(event.pointerId);
        drag = { clientX: event.clientX, clientY: event.clientY, x: state.x, y: state.y };
    });
    main.addEventListener("pointermove", (event) => {
        if (!drag) return;
        // CSS pixels per art pixel
        const unit = (pixelSize(main.width) * main.clientWidth) / main.width;
        const x = drag.x - Math.round((event.clientX - drag.clientX) / unit);
        const y = drag.y - Math.round((event.clientY - drag.clientY) / unit);
        if (x !== state.x || y !== state.y) change({ x, y });
    });
    for (const type of ["pointerup", "pointercancel"]) {
        main.addEventListener(type, () => (drag = null));
    }
    main.addEventListener("keydown", (event) => {
        const move = {
            ArrowLeft: [1, 0],
            ArrowRight: [-1, 0],
            ArrowUp: [0, 1],
            ArrowDown: [0, -1],
        }[event.key];
        if (!move) return;
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        change({ x: state.x + move[0] * step, y: state.y + move[1] * step });
    });
}

if (webgl) {
    glCanvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        lost = true;
    });
    glCanvas.addEventListener("webglcontextrestored", () => {
        lost = false;
        webgl.reset();
        update();
    });
    update();
} else {
    $("error").textContent = "This page needs WebGL2, which isn't available in this browser.";
    $("error").hidden = false;
}
