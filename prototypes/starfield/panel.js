// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// The test page: builds the settings panel and connects it to the starfield.

import { createParallaxInput } from "../../parallax.js";
import { PALETTES } from "./shaders.js";
import { DEFAULTS, STYLES, createStarfield, resolvePalette } from "./starfield.js";

const STORAGE_KEY = "sgns-starfield-test";
const $ = (id) => document.getElementById(id);

const percent = (v) => `${Math.round(v * 100)}%`;
const px = (v) => `${v}px`;

// `off` says when a control has no effect, so it can be shown as disabled.
const isTiles = (s) => s.style === "tiles";
const CONTROLS = [
    {
        legend: "Style",
        items: [{ key: "style", type: "choices", label: "Style", options: STYLES }],
    },
    {
        legend: "Palette",
        items: [
            {
                key: "palette",
                type: "choices",
                label: "Palette",
                options: {
                    ...Object.fromEntries(
                        Object.entries(PALETTES).map(([key, { label }]) => [key, label]),
                    ),
                    auto: "Auto",
                },
            },
        ],
    },
    {
        legend: "Look",
        items: [
            { key: "pixelSize", label: "Pixel size", min: 1, max: 10, step: 1, format: px },
            { key: "density", label: "Density", min: 0, max: 1, step: 0.01, format: percent },
            { key: "layers", label: "Layers", min: 1, max: 6, step: 1 },
            {
                key: "intensity",
                label: "Intensity",
                min: 0,
                max: 1,
                step: 0.01,
                format: percent,
                off: (s) => isTiles(s) || s.style === "quiet",
            },
        ],
    },
    {
        legend: "Motion",
        items: [
            {
                key: "motion",
                type: "select",
                label: "Animation",
                options: { auto: "Follow system", on: "Always", off: "Never" },
            },
            {
                key: "movement",
                type: "select",
                label: "Movement",
                options: { locked: "Grid-locked", glide: "Glide" },
            },
            {
                key: "driftSpeed",
                label: "Drift",
                min: 0,
                max: 60,
                step: 1,
                format: (v) => `${v}px/s`,
            },
            {
                key: "driftAngle",
                label: "Direction",
                min: 0,
                max: 355,
                step: 5,
                format: (v) => `${v}°`,
            },
            { key: "twinkle", label: "Twinkle", min: 0, max: 1, step: 0.01, format: percent },
            {
                key: "twinkleSpeed",
                label: "Twinkle rate",
                min: 0.1,
                max: 4,
                step: 0.1,
                format: (v) => `${v.toFixed(1)}×`,
            },
            {
                key: "fps",
                type: "select",
                label: "Frame limit",
                options: { 12: "12 fps", 24: "24 fps", 30: "30 fps", 60: "60 fps" },
            },
        ],
    },
    {
        legend: "Parallax",
        items: [
            { key: "parallax", label: "Strength", min: 0, max: 80, step: 1, format: px },
            {
                key: "smoothing",
                label: "Smoothing",
                min: 0,
                max: 2,
                step: 0.05,
                format: (v) => `${v.toFixed(2)}s`,
            },
            { key: "invert", type: "checkbox", label: "Invert" },
        ],
    },
    {
        legend: "Preview",
        items: [{ key: "preview", type: "checkbox", label: "Show SGNS" }],
    },
];

const defaults = { ...DEFAULTS, preview: false };

// Keep only saved values that are still valid, in case the options change.
function load() {
    const settings = { ...defaults };
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
        return settings;
    }
    if (!saved || typeof saved !== "object") return settings;
    if (Number.isInteger(saved.seed)) settings.seed = saved.seed;
    for (const { key, options, min, max } of CONTROLS.flatMap((group) => group.items)) {
        const value = saved[key];
        if (typeof value !== typeof defaults[key]) continue;
        if (options && !Object.hasOwn(options, value)) continue;
        if (min !== undefined && !(value >= min && value <= max)) continue;
        settings[key] = value;
    }
    return settings;
}

function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Private browsing or storage is full; the page still works.
    }
}

const settings = load();
const sky = createStarfield($("starfield"), settings);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const darkMode = window.matchMedia("(prefers-color-scheme: dark)");

function element(tag, props = {}, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
}

function swatch(palette) {
    const el = element("span", { className: "swatch" });
    for (const color of [palette.bg, palette.dust[2], ...palette.stars]) {
        const chip = element("span");
        chip.style.background = color;
        el.append(chip);
    }
    return el;
}

// Each control gets a function that updates it from `settings`.
const syncers = [];

function buildControl(item) {
    const { key, type = "range", label, options, format = String, off } = item;
    const id = `control-${key}`;

    if (type === "choices") {
        const inputs = Object.entries(options).map(([value, text]) => {
            const input = element("input", { type: "radio", name: key, value });
            input.addEventListener("change", () => change(key, value));
            const row = element("label", {}, input, text);
            if (PALETTES[value]) row.append(swatch(PALETTES[value]));
            return { input, row };
        });
        syncers.push(() => {
            for (const { input } of inputs) input.checked = input.value === settings[key];
        });
        return element("div", { className: "choices" }, ...inputs.map(({ row }) => row));
    }

    const row = element("div", { className: "row" }, element("label", { htmlFor: id }, label));
    let input;
    if (type === "select") {
        input = element("select", { id });
        for (const [value, text] of Object.entries(options)) {
            input.append(element("option", { value }, text));
        }
        const numeric = typeof defaults[key] === "number";
        input.addEventListener("change", () =>
            change(key, numeric ? Number(input.value) : input.value),
        );
        syncers.push(() => (input.value = String(settings[key])));
        row.append(input);
    } else if (type === "checkbox") {
        input = element("input", { id, type });
        input.addEventListener("change", () => change(key, input.checked));
        syncers.push(() => (input.checked = settings[key]));
        row.append(input);
    } else {
        const { min, max, step } = item;
        input = element("input", { id, type, min, max, step });
        const output = element("output", { htmlFor: id });
        input.addEventListener("input", () => change(key, input.valueAsNumber));
        syncers.push(() => {
            input.value = settings[key];
            output.textContent = format(settings[key]);
            input.setAttribute("aria-valuetext", output.textContent);
        });
        row.append(input, output);
    }
    if (off) syncers.push(() => (input.disabled = off(settings)));
    return row;
}

for (const { legend, items } of CONTROLS) {
    $("controls").append(
        element("fieldset", {}, element("legend", {}, legend), ...items.map(buildControl)),
    );
}
$("controls").addEventListener("submit", (event) => event.preventDefault());

function sync() {
    for (const update of syncers) update();
    const palette = resolvePalette(settings.palette);
    document.documentElement.dataset.tone = palette.tone;
    document.querySelector('meta[name="theme-color"]').content = palette.bg;
    $("preview").hidden = !settings.preview;
    $("motion-note").hidden = !(settings.motion === "auto" && reducedMotion.matches);
}

function change(key, value) {
    settings[key] = value;
    sky.set({ [key]: value });
    sync();
    save();
}

reducedMotion.addEventListener("change", sync);
darkMode.addEventListener("change", sync);

// Showing and hiding the panel
function setPanel(open) {
    $("panel").hidden = !open;
    $("panel-open").hidden = open;
    $(open ? "panel-close" : "panel-open").focus({ preventScroll: true });
}

$("panel-close").addEventListener("click", () => setPanel(false));
$("panel-open").addEventListener("click", () => setPanel(true));
document.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const open = !$("panel").hidden;
    if (event.key === "Escape" && open) {
        setPanel(false);
    } else if (event.key.toLowerCase() === "h" && event.target.tagName !== "SELECT") {
        setPanel(!open);
    }
});

// Actions
function flash(button, text) {
    const original = (button.dataset.label ??= button.textContent);
    button.textContent = text;
    $("announce").textContent = text;
    clearTimeout(button.timer);
    button.timer = setTimeout(() => {
        button.textContent = original;
        $("announce").textContent = "";
    }, 1500);
}

$("new-seed").addEventListener("click", () =>
    change("seed", Math.floor(Math.random() * 0x7fffffff)),
);
$("reset").addEventListener("click", () => {
    Object.assign(settings, defaults);
    sky.set(defaults);
    sync();
    save();
});
$("copy").addEventListener("click", async () => {
    const { preview, ...options } = settings;
    try {
        await navigator.clipboard.writeText(JSON.stringify(options, null, 4));
        flash($("copy"), "Copied");
    } catch (error) {
        console.warn("Copy failed:", error);
        flash($("copy"), "Couldn't copy");
    }
});

// Parallax input
const input = createParallaxInput({ onMove: sky.setPointer, onStatus: showTilt });

function showTilt() {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const status = input.status();
    const text = {
        ask: "Tilt to move the sky",
        denied: "Tilt was blocked. Close and reopen the page to be asked again.",
        unavailable: window.isSecureContext
            ? "This device doesn't support tilt."
            : "Tilt only works over HTTPS.",
    }[status];
    $("tilt").hidden = !text || !touch;
    $("tilt-text").textContent = text ?? "";
    $("tilt-button").hidden = status !== "ask";
}
$("tilt-button").addEventListener("click", input.requestTilt);

// Readout
setInterval(() => {
    const s = sky.stats();
    if ($("panel").hidden || document.hidden) return;
    $("stats").textContent =
        s.renderer === "css"
            ? "CSS layers, no canvas\nDrift runs on the compositor"
            : s.running
              ? `${s.fps.toFixed(0)} fps, ${s.draws.toFixed(0)} drawn, ${s.ms.toFixed(2)}ms JS\n${s.width}×${s.height} canvas`
              : `Idle, nothing to draw\n${s.width}×${s.height} canvas`;
}, 1000);

showTilt();
sync();
