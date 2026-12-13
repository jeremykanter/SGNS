// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// The starfield without WebGL. Each layer is a small repeating tile, drawn
// once, which the browser's compositor then slides around. Scripting is only
// needed for parallax. The cost is GPU memory (each layer is a full-screen
// texture) and a pattern that visibly repeats on large screens.

// Tile sizes in art pixels. They differ so that the layers don't all repeat
// together, which makes the pattern much harder to spot.
const TILES = [167, 131, 109];
const TWINKLE_TILES = [149, 127];
const REFERENCE = 128; // Star counts below are per tile of this size
const MARGIN = 100; // CSS pixels spare on each side for parallax

function random(seed) {
    // mulberry32
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Drawn at device resolution, so it doesn't depend on how the browser scales
// background images.
function drawTile({ tile, count, level, colors, scale, rand }) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = tile * scale;
    const ctx = canvas.getContext("2d");
    for (let i = 0; i < count; i++) {
        const x = Math.floor(rand() * tile);
        const y = Math.floor(rand() * tile);
        const l = Math.max(0, Math.min(3, Math.round(level + rand() * 1.2 - 0.6)));
        const tint = rand();
        ctx.fillStyle =
            l >= 2 && tint < 0.18 ? colors.accents[tint < 0.1 ? 0 : 1] : colors.stars[l];
        ctx.fillRect(x * scale, y * scale, scale, scale);
    }
    return canvas.toDataURL();
}

export function createTiles(container) {
    let layers = [];
    let animations = [];
    let paused = document.hidden;
    let snap = 0;

    function clear() {
        for (const animation of animations) animation.cancel();
        for (const { el } of layers) el.remove();
        layers = [];
        animations = [];
    }

    function animate(el, keyframes, timing) {
        const animation = el.animate(keyframes, { iterations: Infinity, ...timing });
        if (paused) animation.pause();
        animations.push(animation);
    }

    // X and Y loop separately, so any direction repeats without a seam.
    function slide(el, axis, velocity, size, steps) {
        if (Math.abs(velocity) < 0.01) return;
        const ends = [`translate${axis}(0)`, `translate${axis}(${-size}px)`];
        if (velocity > 0) ends.reverse();
        animate(
            el,
            { transform: ends },
            {
                duration: (size / Math.abs(velocity)) * 1000,
                easing: steps ? `steps(${steps})` : "linear",
            },
        );
    }

    function build(o) {
        clear();
        const rand = random(o.seed);
        const scale = Math.round(o.pixel * o.dpr);
        const locked = o.movement === "locked";
        const angle = (o.driftAngle * Math.PI) / 180;
        snap = locked ? o.pixel : 0;

        const count = Math.min(o.layers, TILES.length);
        const specs = [];
        for (let i = 0; i < count; i++) {
            const near = count === 1 ? 1 : i / (count - 1);
            const stars = Math.round(o.density * (130 - 95 * near));
            specs.push({
                tile: TILES[i],
                depth: 0.25 + 0.75 * near,
                stars,
                level: 0.3 + 2.4 * near,
            });
        }
        // Two more sets of stars that fade out at different times.
        if (o.twinkle > 0) {
            const stars = Math.round(o.density * 30);
            specs.push({ tile: TWINKLE_TILES[0], depth: 0.6, period: 7, stars, level: 2.6 });
            specs.push({ tile: TWINKLE_TILES[1], depth: 1, period: 11, stars, level: 2.6 });
        }

        for (const spec of specs) {
            const { tile } = spec;
            const size = tile * o.pixel;
            const count = Math.round(spec.stars * (tile / REFERENCE) ** 2);
            const image = drawTile({ ...spec, count, colors: o.colors, scale, rand });
            const el = document.createElement("div");
            const x = document.createElement("div");
            const y = document.createElement("div");
            el.setAttribute("aria-hidden", "true");
            el.style.cssText = `position:absolute;inset:${-MARGIN}px;pointer-events:none;will-change:transform`;
            x.style.cssText = "position:absolute;inset:0";
            y.style.cssText =
                `position:absolute;top:0;left:0;width:calc(100% + ${size}px);height:calc(100% + ${size}px);` +
                `background:url(${image}) 0 0 / ${size}px ${size}px`;
            x.append(y);
            el.append(x);
            container.append(el);
            layers.push({ el, depth: spec.depth });

            if (o.still) continue;
            const speed = o.driftSpeed * spec.depth;
            slide(x, "X", Math.cos(angle) * speed, size, locked && tile);
            slide(y, "Y", Math.sin(angle) * speed, size, locked && tile);
            if (spec.period && o.twinkleSpeed > 0) {
                animate(
                    el,
                    { opacity: [1, 1, 1 - o.twinkle, 1], offset: [0, 0.4, 0.7, 1] },
                    { duration: (spec.period / o.twinkleSpeed) * 1000, easing: "steps(24)" },
                );
            }
        }
    }

    return {
        build,
        clear,
        setView(x, y) {
            for (const { el, depth } of layers) {
                let dx = -x * depth;
                let dy = -y * depth;
                if (snap) {
                    dx = Math.round(dx / snap) * snap;
                    dy = Math.round(dy / snap) * snap;
                }
                el.style.transform = `translate(${dx}px, ${dy}px)`;
            }
        },
        setPaused(value) {
            paused = value;
            for (const animation of animations) value ? animation.pause() : animation.play();
        },
    };
}
