// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or (at your
// option) any later version. See LICENSE for details.

import { Planet } from "./vendor/swisseph/swisseph-browser.js";

export const SIGNS = [
    "Aries",
    "Taurus",
    "Gemini",
    "Cancer",
    "Leo",
    "Virgo",
    "Libra",
    "Scorpio",
    "Sagittarius",
    "Capricorn",
    "Aquarius",
    "Pisces",
];

function signIndexAt(swe, body, jd) {
    const { longitude } = swe.calculatePosition(jd, body);
    return Math.floor((((longitude % 360) + 360) % 360) / 30);
}

// Neither the Sun (~1°/day) nor the Moon (~15.4°/day at most) can cross more
// than one 30° sign boundary within a single day, so checking the start,
// middle and end of the UTC day is enough. If the sign changes, the sign at
// noon is the one occupied for the larger part of the day, so it's listed
// first as the more likely of the two.
export function signForDay(swe, body, year, month, day) {
    const start = swe.julianDay(year, month, day, 0);
    const startSign = signIndexAt(swe, body, start);
    const endSign = signIndexAt(swe, body, start + 1);
    if (startSign === endSign) {
        return { primary: SIGNS[startSign], alternate: null };
    }
    const noonSign = signIndexAt(swe, body, start + 0.5);
    const otherSign = noonSign === startSign ? endSign : startSign;
    return { primary: SIGNS[noonSign], alternate: SIGNS[otherSign] };
}

export function formatSign({ primary, alternate }) {
    return alternate ? `${primary} (or ${alternate})` : primary;
}

// month is 1-12.
export function getSigns(swe, year, month, day) {
    return {
        sun: signForDay(swe, Planet.Sun, year, month, day),
        moon: signForDay(swe, Planet.Moon, year, month, day),
    };
}
