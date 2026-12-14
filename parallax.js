// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// Turns the mouse position or device tilt into a parallax position, -1 to 1 on
// each axis. Touches are ignored, so scrolling and tapping don't move the sky.

const FULL_TILT = Math.sin((25 * Math.PI) / 180); // Tilt that counts as 1
const RECENTER_SECONDS = 8;
const MOUSE_HOLD_MS = 2000; // The mouse wins over tilt for this long

// How far the screen is turned from the position the tilt sensor treats as
// upright, in degrees. On iPads, screen.orientation.angle counts from landscape
// while the sensor counts from portrait, which would swap the two axes. The
// older window.orientation agrees with the sensor, so prefer it.
function screenTurn() {
    return window.orientation ?? window.screen.orientation?.angle ?? 0;
}

const clamp = (v) => Math.max(-1, Math.min(1, v));

// `onMove(x, y)` gets each new position. `onStatus()` is called when the
// result of `status()` may have changed. Set `tilt` to false to only follow
// the mouse.
export function createParallaxInput({ onMove, onStatus = () => {}, tilt = true }) {
    const Orientation = tilt ? window.DeviceOrientationEvent : undefined;
    // iOS only allows tilt after asking, and only from a tap. Some other
    // browsers have this function too but may send readings without it, so
    // listen either way.
    const mustAsk = typeof Orientation?.requestPermission === "function";

    let state = !Orientation ? "unavailable" : mustAsk ? "ask" : "waiting";
    let asking = false;
    let base = null;
    let lastEvent = 0;
    let lastMouse = -Infinity;

    function setState(next) {
        if (next === state) return;
        state = next;
        onStatus();
    }

    function onPointerMove(event) {
        if (event.pointerType !== "mouse") return;
        lastMouse = performance.now();
        onMove(
            clamp((event.clientX / window.innerWidth) * 2 - 1),
            clamp((event.clientY / window.innerHeight) * 2 - 1),
        );
    }

    function onPointerLeave(event) {
        if (event.pointerType === "mouse") onMove(0, 0);
    }

    function onTilt(event) {
        // Desktop browsers without sensors send a single empty event.
        if (event.beta === null || event.gamma === null) return;
        setState("on");
        const now = performance.now();
        const dt = (now - lastEvent) / 1000;
        lastEvent = now;

        // Use the direction of gravity, not the raw angles: those flip over
        // when the phone is held upright.
        const beta = (event.beta * Math.PI) / 180;
        const gamma = (event.gamma * Math.PI) / 180;
        const gx = Math.cos(beta) * Math.sin(gamma);
        const gy = Math.sin(beta);

        // Turn from the device's axes to the screen's.
        const turn = (screenTurn() * Math.PI) / 180;
        const x = gx * Math.cos(turn) + gy * Math.sin(turn);
        const y = gy * Math.cos(turn) - gx * Math.sin(turn);

        // However the phone is being held gradually becomes the centre.
        if (!base || dt > 1) base = { x, y };
        const ease = 1 - Math.exp(-dt / RECENTER_SECONDS);
        base.x += (x - base.x) * ease;
        base.y += (y - base.y) * ease;

        if (now - lastMouse < MOUSE_HOLD_MS) return;
        onMove(clamp((x - base.x) / FULL_TILT), clamp((y - base.y) / FULL_TILT));
    }

    function recenter() {
        base = null;
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);
    window.screen.orientation?.addEventListener("change", recenter);
    if (Orientation) window.addEventListener("deviceorientation", onTilt);

    return {
        // "unavailable", "ask" (call requestTilt from a tap), "denied",
        // "waiting" (no readings yet) or "on"
        status: () => state,
        async requestTilt() {
            if (!mustAsk || asking) return;
            asking = true;
            try {
                if ((await Orientation.requestPermission()) === "granted") {
                    // Listen afresh, now that it's allowed.
                    window.removeEventListener("deviceorientation", onTilt);
                    window.addEventListener("deviceorientation", onTilt);
                    setState("waiting");
                } else {
                    setState("denied");
                }
            } catch (error) {
                // Not called from a tap, so there's been no answer yet.
                if (error.name === "NotAllowedError") return;
                console.warn("Tilt permission failed:", error);
                setState("denied");
            } finally {
                asking = false;
            }
        },
        destroy() {
            window.removeEventListener("pointermove", onPointerMove);
            document.documentElement.removeEventListener("pointerleave", onPointerLeave);
            window.screen.orientation?.removeEventListener("change", recenter);
            window.removeEventListener("deviceorientation", onTilt);
        },
    };
}
