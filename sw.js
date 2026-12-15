// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Service worker: caches the whole app on install so it works offline.
// Bump VERSION whenever any of the files below change so that clients pick
// up the new copies.

const VERSION = "16";
const CACHE = `sgns-${VERSION}`;

const FILES = [
    "./",
    "index.html",
    "styles.css",
    "app.js",
    "parallax.js",
    "signs.js",
    "starfield.js",
    "wheel.js",
    "manifest.webmanifest",
    "favicon.ico",
    "icons/icon-192.png",
    "icons/icon-512.png",
    "icons/icon-maskable-512.png",
    "icons/apple-touch-icon.png",
    "fonts/dm-mono-latin-400-normal.woff2",
    "fonts/dm-mono-latin-ext-400-normal.woff2",
    "vendor/swisseph/swisseph-browser.js",
    "vendor/swisseph/swisseph.js",
    "vendor/swisseph/swisseph.wasm",
];

// Get a fresh copy of a file. GitHub Pages sometimes serves empty files with a
// 200 status after a deploy. None of ours are empty, so treat that as an error.
async function download(file) {
    const response = await fetch(new Request(file, { cache: "reload" }));
    const { size } = await response.clone().blob();
    if (!response.ok || size === 0) {
        throw new Error(`Couldn't download ${file} (status ${response.status}, ${size} bytes)`);
    }
    return response;
}

// Nothing is saved unless every file downloads. If one doesn't, the install
// fails, the previous version keeps working, and the browser tries again later.
async function install() {
    const responses = await Promise.all(FILES.map(download));
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map((file, i) => cache.put(file, responses[i])));
    await self.skipWaiting();
}

self.addEventListener("install", (event) => event.waitUntil(install()));

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key.startsWith("sgns-") && key !== CACHE)
                        .map((key) => caches.delete(key)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

// Cache first, falling back to the network (and caching what comes back from
// our own origin). Navigations fall back to the cached app shell.
self.addEventListener("fetch", (event) => {
    const { request } = event;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    // Test pages aren't part of the app, and should always load fresh.
    if (url.href.startsWith(new URL("prototypes/", self.registration.scope).href)) return;

    event.respondWith(
        caches.match(request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            return fetch(request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE).then((cache) => cache.put(request, copy));
                    }
                    return response;
                })
                .catch((error) => {
                    if (request.mode === "navigate") return caches.match("./");
                    throw error;
                });
        }),
    );
});
