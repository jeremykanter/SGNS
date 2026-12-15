// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or (at your
// option) any later version. See LICENSE for details.

// A scroll wheel date picker built on CSS scroll snap. Each column is a
// natively scrolling list; the selected item is whichever one is snapped to
// the middle of the column.

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function scrollBehavior(smooth) {
    return smooth && !reducedMotion.matches ? "smooth" : "auto";
}

const TYPING_PAUSE_MS = 1000; // After this long, typing starts over
const SETTLE_MS = 150; // A column has stopped after this long without scrolling

// For comparing typed text, ignoring case and accents.
function simplify(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// Whether a keydown types a character, rather than being a shortcut or a key
// like Tab. Those have longer names. Space is left for pressing buttons.
export function isTyping(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    return [...event.key].length === 1 && event.key !== " ";
}

// One wheel column. `items` is an array of display strings; `onChange` is
// called with the new index whenever the centered item changes, and
// `onScroll` with the position as it moves, including fractions between items.
// Typing selects the first item that starts with what's been typed. Set
// `numbered` to also allow typing an item's number, like 7 or 07 for July.
// `onType` is called with the index of the typed item, even if it's hidden. The
// last item is selected then.
function createColumn({
    part,
    label,
    items,
    numbered = false,
    onChange,
    onScroll,
    onType = () => {},
}) {
    const el = document.createElement("div");
    el.className = "wheel-col";
    el.dataset.part = part;
    el.tabIndex = 0;
    el.setAttribute("role", "spinbutton");
    el.setAttribute("aria-label", label);

    const list = document.createElement("div");
    list.className = "wheel-list";
    list.setAttribute("aria-hidden", "true");
    const itemEls = items.map((text, i) => {
        const item = document.createElement("div");
        item.className = "wheel-item";
        item.textContent = text;
        item.addEventListener("click", () => setIndex(i, true));
        list.append(item);
        return item;
    });
    el.append(list);

    let index = 0;
    let count = items.length; // Number of items currently shown (day column hides 29-31).

    function itemHeight() {
        return itemEls[0].offsetHeight || 1;
    }

    function reflect(i) {
        itemEls[index]?.classList.remove("is-selected");
        index = i;
        itemEls[index].classList.add("is-selected");
        el.setAttribute("aria-valuenow", String(index + 1));
        el.setAttribute("aria-valuetext", items[index]);
    }

    function setIndex(i, smooth = false) {
        i = Math.max(0, Math.min(count - 1, i));
        const changed = i !== index;
        following = false;
        clearTimeout(settle);
        reflect(i);
        el.scrollTo({ top: i * itemHeight(), behavior: scrollBehavior(smooth) });
        if (changed) onChange(i);
    }

    // Only show the first `n` items (used for the number of days in a month).
    function setCount(n) {
        count = n;
        itemEls.forEach((item, i) => (item.hidden = i >= n));
        el.setAttribute("aria-valuemax", String(n));
        if (index > n - 1) setIndex(n - 1);
    }

    // Follow the user's scrolling live, so results update as the wheel spins.
    // When setIndex scrolls the column, the items it passes don't count.
    let following = false;
    for (const type of ["wheel", "touchstart", "pointerdown"]) {
        el.addEventListener(type, () => (following = true), { passive: true });
    }

    function follow(i) {
        if (i === index) return;
        reflect(i);
        onChange(i);
    }

    let frame = 0;
    let settle = 0;
    el.addEventListener(
        "scroll",
        () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                const position = Math.max(
                    0,
                    Math.min(count - 1, el.scrollTop / itemHeight()),
                );
                onScroll(position);
                if (dragging) return;
                const i = Math.round(position);
                if (following) follow(i);
                // Whatever it stops on is selected, even if it was scrolled
                // some other way, such as by a screen reader.
                clearTimeout(settle);
                settle = setTimeout(() => {
                    if (!dragging) follow(i);
                }, SETTLE_MS);
            });
        },
        { passive: true },
    );

    const typeable = items.map((text, i) => {
        const number = String(i + 1);
        return [simplify(text), ...(numbered ? [number, number.padStart(2, "0")] : [])];
    });
    let typed = "";
    let typedAt = 0;

    // Returns whether the key selected something.
    function type(key, now) {
        if (now - typedAt > TYPING_PAUSE_MS) typed = "";
        typedAt = now;
        // If nothing starts with all of it, start over from this key.
        for (const text of [typed + simplify(key), simplify(key)]) {
            const i = typeable.findIndex((options) =>
                options.some((option) => option.startsWith(text)),
            );
            if (i < 0) continue;
            typed = text;
            setIndex(i, true);
            onType(i);
            return true;
        }
        typed = "";
        return false;
    }
    el.addEventListener("blur", () => (typed = ""));

    el.addEventListener("keydown", (event) => {
        if (isTyping(event)) {
            if (type(event.key, event.timeStamp)) event.preventDefault();
            return;
        }
        const steps = {
            ArrowUp: 1,
            ArrowDown: -1,
            PageUp: 5,
            PageDown: -5,
        };
        if (event.key in steps) {
            setIndex(index + steps[event.key], true);
        } else if (event.key === "Home") {
            setIndex(0, true);
        } else if (event.key === "End") {
            setIndex(count - 1, true);
        } else {
            return;
        }
        typed = "";
        event.preventDefault();
    });

    // Touch and trackpads scroll natively. Add click-and-drag for mice.
    let dragging = false;
    let dragStartY = 0;
    let dragStartTop = 0;
    let dragMoved = false;
    el.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        dragging = true;
        dragMoved = false;
        dragStartY = event.clientY;
        dragStartTop = el.scrollTop;
        el.classList.add("is-dragging");
    });
    window.addEventListener("pointermove", (event) => {
        if (!dragging) return;
        const dy = event.clientY - dragStartY;
        if (Math.abs(dy) > 3) dragMoved = true;
        el.scrollTop = dragStartTop - dy;
    });
    window.addEventListener("pointerup", () => {
        if (!dragging) return;
        dragging = false;
        el.classList.remove("is-dragging");
        if (dragMoved) {
            setIndex(Math.round(el.scrollTop / itemHeight()), true);
        }
    });
    // A drag that ends over an item shouldn't also count as a click on it.
    el.addEventListener(
        "click",
        (event) => {
            if (dragMoved) {
                event.stopPropagation();
                dragMoved = false;
            }
        },
        true,
    );

    el.setAttribute("aria-valuemin", "1");
    el.setAttribute("aria-valuemax", String(count));
    reflect(0);

    return {
        el,
        get index() {
            return index;
        },
        setIndex,
        setCount,
        type,
    };
}

function daysInMonth(year, month) {
    // month is 1-12; day 0 of the next month is the last day of this one.
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Build a month/day/year picker inside `container`. Dates are plain
// { year, month, day } objects (month is 1-12), with no time or time zone.
//
// `onScroll` is optional. It's called as the columns move with how far down
// its list each one is: { year, month, day } again, but counting items from 0
// and including fractions.
export function createDatePicker(
    container,
    { minYear, maxYear, value, onChange, onScroll = () => {} },
) {
    const locale = navigator.language;

    const monthNames = Array.from({ length: 12 }, (_, m) =>
        new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(
            Date.UTC(2000, m, 1),
        ),
    );
    const days = Array.from({ length: 31 }, (_, d) => String(d + 1));
    const years = Array.from({ length: maxYear - minYear + 1 }, (_, y) =>
        String(minYear + y),
    );

    // Several columns can change in one go (e.g. a shorter month also moves
    // the day), so coalesce them into a single onChange call.
    let pending = false;
    const emit = () => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            onChange(getDate());
        });
    };

    const positions = { year: 0, month: 0, day: 0 };
    const track = (part) => (position) => {
        positions[part] = position;
        onScroll({ ...positions });
    };

    // The day last picked, which may not exist in the current month. Scrolling
    // or typing often passes through shorter months, and this brings it back.
    // It also lets February 29 be typed before its year.
    let chosenDay = value.day;
    let syncing = false;

    const columns = {
        month: createColumn({
            part: "month",
            label: "Month",
            items: monthNames,
            numbered: true,
            onScroll: track("month"),
            onChange: () => {
                syncDays();
                emit();
            },
        }),
        day: createColumn({
            part: "day",
            label: "Day",
            items: days,
            numbered: true,
            onScroll: track("day"),
            onChange: (i) => {
                if (!syncing) chosenDay = i + 1;
                emit();
            },
            onType: (i) => (chosenDay = i + 1),
        }),
        year: createColumn({
            part: "year",
            label: "Year",
            items: years,
            onScroll: track("year"),
            onChange: () => {
                syncDays();
                emit();
            },
        }),
    };

    function getDate() {
        return {
            year: minYear + columns.year.index,
            month: columns.month.index + 1,
            day: columns.day.index + 1,
        };
    }

    function syncDays() {
        const { year, month } = getDate();
        const count = daysInMonth(year, month);
        syncing = true;
        columns.day.setCount(count);
        const i = Math.min(chosenDay, count) - 1;
        if (columns.day.index !== i) columns.day.setIndex(i);
        syncing = false;
    }

    // Arrange the columns in the locale's usual order, e.g. "December 13, 2026"
    // versus "13 December 2026".
    const order = new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "long",
        day: "numeric",
    })
        .formatToParts(new Date(2000, 0, 2))
        .map((p) => p.type)
        .filter((t) => t in columns);
    for (const part of ["month", "day", "year"]) {
        if (!order.includes(part)) order.push(part);
    }
    container.append(...order.map((part) => columns[part].el));

    // Left and right arrows move between columns, wrapping around.
    container.addEventListener("keydown", (event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        const current = order.indexOf(event.target.dataset?.part);
        if (!step || current < 0) return;
        event.preventDefault();
        const next = (current + step + order.length) % order.length;
        columns[order[next]].el.focus();
    });

    function setDate({ year, month, day }, smooth = false) {
        year = Math.max(minYear, Math.min(maxYear, year));
        chosenDay = day;
        columns.year.setIndex(year - minYear, smooth);
        columns.month.setIndex(month - 1, smooth);
        syncDays();
        columns.day.setIndex(day - 1, smooth);
        emit();
    }

    setDate(value);

    // Keep the selected items centered if the layout changes size, e.g. when
    // the web font loads or the text size changes.
    let height = container.offsetHeight;
    new ResizeObserver(() => {
        if (container.offsetHeight === height) return;
        height = container.offsetHeight;
        for (const column of Object.values(columns)) {
            column.setIndex(column.index);
        }
    }).observe(container);

    return {
        setDate,
        getDate,
        // Move keyboard focus to the first column.
        focus: () => columns[order[0]].el.focus(),
        // Start typing a date from outside the picker, given the first keydown.
        // Numbers go to the first column and anything else to the month, which
        // just gets the focus if the key doesn't match one.
        type(event) {
            const column = /\p{Nd}/u.test(event.key) ? columns[order[0]] : columns.month;
            column.el.focus();
            column.type(event.key, event.timeStamp);
        },
    };
}
