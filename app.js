// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or (at your
// option) any later version. See LICENSE for details.

import { SwissEphemeris } from "./vendor/swisseph/swisseph-browser.js";
import { createParallaxInput } from "./parallax.js";
import { getSigns } from "./signs.js";
import { createStarfield } from "./starfield.js";
import { createDatePicker, isTyping } from "./wheel.js";

const MIN_YEAR = 1800;
const MAX_YEAR = 2399;

// On phones and tablets the stars follow the date picker. Set this to true to
// follow the tilt of the device instead.
const FOLLOW_TILT = false;

// How far the nearest stars move right and down for each item a column scrolls,
// in CSS pixels. Try out other values in prototypes/picker-parallax/.
const PICKER_PARALLAX = {
    month: { x: -4, y: 0 },
    day: { x: 0, y: 2 },
    year: { x: -2, y: 0 },
};

const $ = (id) => document.getElementById(id);

const sky = createStarfield($("starfield"));
const touchDevice = window.matchMedia("(pointer: coarse)").matches;
const followPicker = sky && touchDevice && !FOLLOW_TILT;
if (sky && !followPicker) {
    const input = createParallaxInput({ onMove: sky.setPointer, tilt: FOLLOW_TILT });
    if (FOLLOW_TILT) followTilt(input);
}

// iOS only lets the stars follow tilt with permission, which it only asks for
// in response to a tap. Try right away in case it's already been given, then on
// each tap until there's an answer. (Not every touch counts as a tap.)
function followTilt(input) {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const events = ["touchend", "click"];
    async function ask() {
        if (reducedMotion.matches) return; // The stars are still anyway.
        if (input.status() === "ask") await input.requestTilt();
        if (input.status() === "ask") return;
        for (const type of events) window.removeEventListener(type, ask, true);
    }
    for (const type of events) window.addEventListener(type, ask, true);
    ask();
}

function today() {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

let swe = null;
let current = today();

// The stars start out centered on today, so they don't move as the app opens.
const origin = { year: current.year - MIN_YEAR, month: current.month - 1, day: current.day - 1 };

function moveSky(positions) {
    let x = 0;
    let y = 0;
    for (const [part, shift] of Object.entries(PICKER_PARALLAX)) {
        const distance = positions[part] - origin[part];
        x += distance * shift.x;
        y += distance * shift.y;
    }
    sky.setShift(x, y);
}

function render() {
    if (!swe) return;
    const { sun, moon } = getSigns(swe, current.year, current.month, current.day);
    for (const [id, sign] of [["sun", sun], ["moon", moon]]) {
        $(id).textContent = sign.primary;
        // Left empty (but still taking up its line) when there's no
        // alternate, so the layout doesn't shift while spinning the wheel.
        $(`${id}-alt`).textContent = sign.alternate ? `(or ${sign.alternate})` : "";
    }
}

const picker = createDatePicker($("picker"), {
    minYear: MIN_YEAR,
    maxYear: MAX_YEAR,
    value: current,
    onChange(date) {
        current = date;
        render();
    },
    onScroll: followPicker ? moveSky : undefined,
});

$("today").addEventListener("click", () => picker.setDate(today()));

const about = $("about");
$("about-open").addEventListener("click", () => about.showModal());

// The dialog has to stay open until its exit animation finishes. CSS can do
// that by itself, but not yet in every browser.
async function closeAbout() {
    if (about.classList.contains("is-closing")) return;
    about.classList.add("is-closing");
    const animations = about.getAnimations({ subtree: true });
    await Promise.allSettled(animations.map((animation) => animation.finished));
    about.close();
}
about.addEventListener("close", () => about.classList.remove("is-closing"));
about.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    closeAbout();
});
// Escape, or the back button on Android
about.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeAbout();
});
// Close when clicking the backdrop (outside the dialog's box).
about.addEventListener("click", (event) => {
    if (event.target !== about) return;
    const r = about.getBoundingClientRect();
    const inside =
        event.clientX >= r.left &&
        event.clientX <= r.right &&
        event.clientY >= r.top &&
        event.clientY <= r.bottom;
    if (!inside) closeAbout();
});

// Shortcuts that work wherever the focus is. The columns handle arrow keys and
// typing themselves once one is selected.
window.addEventListener("keydown", (event) => {
    if (about.open || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
        picker.setDate(today());
    } else if ($("picker").contains(document.activeElement)) {
        return;
    } else if (event.key.startsWith("Arrow")) {
        event.preventDefault();
        picker.focus();
    } else if (isTyping(event)) {
        event.preventDefault();
        picker.type(event);
    }
});

try {
    const instance = new SwissEphemeris();
    await instance.init();
    swe = instance;
    render();
} catch (error) {
    console.error(error);
    const message = $("error");
    message.textContent =
        "Couldn't load the ephemeris. Please check your connection and reload.";
    message.hidden = false;
}

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((error) => {
        console.warn("Service worker registration failed:", error);
    });
}
