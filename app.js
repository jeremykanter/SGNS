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
import { createDatePicker } from "./wheel.js";

const MIN_YEAR = 1800;
const MAX_YEAR = 2399;

const $ = (id) => document.getElementById(id);

const sky = createStarfield($("starfield"));
if (sky) followTilt(createParallaxInput({ onMove: sky.setPointer }));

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
});

$("today").addEventListener("click", () => picker.setDate(today()));

const about = $("about");
$("about-open").addEventListener("click", () => about.showModal());
// Close when clicking the backdrop (outside the dialog's box).
about.addEventListener("click", (event) => {
    if (event.target !== about) return;
    const r = about.getBoundingClientRect();
    const inside =
        event.clientX >= r.left &&
        event.clientX <= r.right &&
        event.clientY >= r.top &&
        event.clientY <= r.bottom;
    if (!inside) about.close();
});

// Shortcuts that work wherever the focus is. The columns handle arrow keys
// themselves once one is selected.
window.addEventListener("keydown", (event) => {
    if (about.open || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
        picker.setDate(today());
    } else if (
        event.key.startsWith("Arrow") &&
        !$("picker").contains(document.activeElement)
    ) {
        event.preventDefault();
        picker.focus();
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
