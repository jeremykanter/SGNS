// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// The test page: moves the starfield with the date picker, and builds the
// panel for setting how far and which way each column moves it.

import { createDatePicker } from "../../wheel.js";
import { createStarfield, resolvePalette } from "../starfield/starfield.js";

const STORAGE_KEY = "sgns-picker-parallax-test";
const MIN_YEAR = 1800;
const MAX_YEAR = 2399;
const $ = (id) => document.getElementById(id);

// Which way the stars move on screen as a column goes from its first item to
// its last. Down the screen is positive.
const DIRECTIONS = {
    right: { label: "Left to right", x: 1, y: 0 },
    left: { label: "Right to left", x: -1, y: 0 },
    up: { label: "Bottom to top", x: 0, y: -1 },
    down: { label: "Top to bottom", x: 0, y: 1 },
    off: { label: "Off", x: 0, y: 0 },
};

// Strength is how many CSS pixels the nearest stars move per item.
const COLUMNS = {
    month: { label: "Month", range: "January to December", items: 12, max: 40, step: 1 },
    day: { label: "Day", range: "1 to 31", items: 31, max: 20, step: 0.5 },
    year: {
        label: "Year",
        range: `${MIN_YEAR} to ${MAX_YEAR}`,
        items: MAX_YEAR - MIN_YEAR + 1,
        max: 5,
        step: 0.1,
    },
};
const PARTS = Object.keys(COLUMNS);
const MAX_SMOOTHING = 2;

// The same as PICKER_PARALLAX in app.js
const defaults = () => ({
    month: { direction: "left", strength: 4 },
    day: { direction: "down", strength: 2 },
    year: { direction: "left", strength: 2 },
    smoothing: 0.5, // Seconds for the stars to mostly catch up
});

const inRange = (value, max) => typeof value === "number" && value >= 0 && value <= max;

// Keep only saved values that are still valid, in case the options change.
function load() {
    const settings = defaults();
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
        return settings;
    }
    for (const part of PARTS) {
        const { direction, strength } = saved?.[part] ?? {};
        if (Object.hasOwn(DIRECTIONS, direction ?? "")) settings[part].direction = direction;
        if (inRange(strength, COLUMNS[part].max)) settings[part].strength = strength;
    }
    if (inRange(saved?.smoothing, MAX_SMOOTHING)) settings.smoothing = saved.smoothing;
    return settings;
}

function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Private browsing or storage is full; the page still works.
    }
}

let settings = load();

function today() {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

// The sky has no edges, so any date can be where it's centered. Using the
// starting date means the stars don't rush into place when the page opens.
const start = today();
const origin = { year: start.year - MIN_YEAR, month: start.month - 1, day: start.day - 1 };
let positions = { ...origin };

// With a parallax of 1, setPointer takes CSS pixels.
const sky = createStarfield($("starfield"), { parallax: 1, smoothing: settings.smoothing });

function moveSky() {
    let x = 0;
    let y = 0;
    for (const part of PARTS) {
        const { direction, strength } = settings[part];
        const distance = (positions[part] - origin[part]) * strength;
        x += DIRECTIONS[direction].x * distance;
        y += DIRECTIONS[direction].y * distance;
    }
    // This moves the viewer, so the stars go the other way.
    sky.setPointer(-x, -y);
}

const picker = createDatePicker($("picker"), {
    minYear: MIN_YEAR,
    maxYear: MAX_YEAR,
    value: start,
    onChange() {},
    onScroll(next) {
        positions = next;
        moveSky();
    },
});
$("today").addEventListener("click", () => picker.setDate(today()));

// Controls
function element(tag, props = {}, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
}

// Each control gets a function that updates it from `settings`.
const syncers = [];

function buildSelect({ id, label, options, get, set }) {
    const input = element("select", { id });
    for (const [value, text] of Object.entries(options)) {
        input.append(element("option", { value }, text));
    }
    input.addEventListener("change", () => change(() => set(input.value)));
    syncers.push(() => (input.value = get()));
    return element("div", { className: "row" }, element("label", { htmlFor: id }, label), input);
}

function buildRange({ id, label, max, step, format, get, set }) {
    const input = element("input", { id, type: "range", min: 0, max, step });
    const output = element("output", { htmlFor: id });
    input.addEventListener("input", () => change(() => set(input.valueAsNumber)));
    syncers.push(() => {
        input.value = get();
        output.textContent = format(get());
        input.setAttribute("aria-valuetext", output.textContent);
    });
    return element(
        "div",
        { className: "row" },
        element("label", { htmlFor: id }, label),
        input,
        output,
    );
}

const directionLabels = Object.fromEntries(
    Object.entries(DIRECTIONS).map(([key, { label }]) => [key, label]),
);

for (const part of PARTS) {
    const { label, range, items, max, step } = COLUMNS[part];
    const travel = element("p", { className: "travel" });
    syncers.push(() => {
        const { direction, strength } = settings[part];
        const total = direction === "off" ? 0 : Math.round(strength * (items - 1));
        travel.textContent = `${total}px from ${range}`;
    });
    $("controls").append(
        element(
            "fieldset",
            {},
            element("legend", {}, label),
            buildSelect({
                id: `${part}-direction`,
                label: "Direction",
                options: directionLabels,
                get: () => settings[part].direction,
                set: (value) => (settings[part].direction = value),
            }),
            buildRange({
                id: `${part}-strength`,
                label: `Per ${part}`,
                max,
                step,
                format: (v) => `${v}px`,
                get: () => settings[part].strength,
                set: (value) => (settings[part].strength = value),
            }),
            travel,
        ),
    );
}
$("controls").append(
    element(
        "fieldset",
        {},
        element("legend", {}, "Motion"),
        buildRange({
            id: "smoothing",
            label: "Smoothing",
            max: MAX_SMOOTHING,
            step: 0.05,
            format: (v) => `${v.toFixed(2)}s`,
            get: () => settings.smoothing,
            set: (value) => (settings.smoothing = value),
        }),
    ),
);
$("controls").addEventListener("submit", (event) => event.preventDefault());

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const darkMode = window.matchMedia("(prefers-color-scheme: dark)");

function sync() {
    for (const update of syncers) update();
    const palette = resolvePalette("auto");
    document.documentElement.dataset.tone = palette.tone;
    document.querySelector('meta[name="theme-color"]').content = palette.bg;
    $("motion-note").hidden = !reducedMotion.matches;
}

function change(apply) {
    apply();
    sky.set({ smoothing: settings.smoothing });
    moveSky();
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
    // The picker uses the keys typed into it.
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.toLowerCase() === "h" && event.target.tagName !== "SELECT") {
        setPanel($("panel").hidden);
    }
});

// Actions
$("reset").addEventListener("click", () => change(() => (settings = defaults())));

let copyTimer = 0;
$("copy").addEventListener("click", async () => {
    let text = "Copied";
    try {
        await navigator.clipboard.writeText(JSON.stringify(settings, null, 4));
    } catch (error) {
        console.warn("Copy failed:", error);
        text = "Couldn't copy";
    }
    $("copy").textContent = text;
    $("announce").textContent = text;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
        $("copy").textContent = "Copy settings";
        $("announce").textContent = "";
    }, 1500);
});

sync();
