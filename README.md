# SGNS

A simple app for looking up someone's sun and moon signs. Spin the wheel to a
birthdate and SGNS shows the Sun and Moon signs for that day. Tap the SGNS
title to jump back to today.

With a keyboard, the left and right arrows move between the month, day and year,
the up and down arrows change the selected one, and Escape goes back to today.

SGNS is a progressive web app built with plain HTML, CSS and JavaScript: no
framework and no build step. It can be installed to a phone or desktop and
works offline after the first visit. Everything is calculated locally in the
browser; nothing is stored or sent anywhere.

## How signs are calculated

Positions come from the [Swiss Ephemeris](https://www.astro.com/swisseph/)
(via [`@swisseph/browser`](https://github.com/swisseph-js/swisseph), compiled
to WebAssembly, using its built-in Moshier ephemeris).

SGNS doesn't ask for a birth time or place, so it looks at the whole UTC day.
Each sign is checked at 00:00, 12:00 and 24:00 UTC:

- If the sign is the same at the start and end of the day, that sign is shown.
- Otherwise both are shown as **"A (or B)"**, where A is the sign at noon. The
  Moon moves at most about 15° a day and the Sun about 1°, so neither can
  change sign more than once in a day. The noon sign is therefore always the
  one that covers more of the day, which makes it the more likely of the two.

The wheel covers 1800 to 2399.

## Running locally

ES modules, WebAssembly and service workers need to be served over HTTP, so
the app can't be opened straight from disk. From the repository root:

```bash
python3 -m http.server 4174
```

Then open <http://localhost:4174/>.

## Project layout

| Path                   | What it is                                                  |
| ---------------------- | ----------------------------------------------------------- |
| `index.html`           | App shell and About dialog                                  |
| `styles.css`           | All styles (light and dark)                                 |
| `app.js`               | Starts the ephemeris and connects the picker to the results |
| `signs.js`             | Sun and Moon sign logic                                     |
| `wheel.js`             | Scroll wheel date picker built on CSS scroll snap           |
| `starfield.js`         | Animated starfield background (WebGL2)                      |
| `parallax.js`          | Moves the starfield with the mouse or device tilt           |
| `sw.js`                | Service worker for offline use                              |
| `manifest.webmanifest` | PWA manifest                                                |
| `vendor/swisseph/`     | `@swisseph/browser` 1.6.0, copied unmodified from npm       |
| `fonts/`               | DM Mono (SIL Open Font License)                             |
| `icons/`, `favicon.ico`| App icons                                                   |
| `prototypes/starfield/`| Test page for trying out starfield styles and settings      |
| `prototypes/starfield-icon/` | Test page for making the app icons from the starfield |

## Starfield

`starfield.js` is one style from the test page in `prototypes/starfield/`, with
its settings fixed and everything else removed. With the server running, open
<http://localhost:4174/prototypes/starfield/> to try other styles, palettes and
settings. The test page has its own copy of the drawing code, so changes there
don't affect the app until they're carried over to `starfield.js`.

The stars follow the mouse, or the tilt of a phone or tablet. iOS asks for
permission to use tilt on the first tap. With reduced motion turned on, the
stars are still.

## Deploying

Serve the repository root as static files over HTTPS (for example with GitHub
Pages). All paths are relative, so it works from a subpath such as `/SGNS/`.

**When you change any file**, bump `VERSION` in `sw.js`. Installed copies
then download the new files instead of serving the cached ones.

## Updating dependencies

The vendored files are committed, so npm is only needed to update them:

```bash
npm install
```

```bash
npm run vendor
```

Then bump `VERSION` in `sw.js`.

## Icons and other assets

The icons in `icons/` and `favicon.ico` are placeholders. Replace them with
files of the same names and sizes:

| File                          | Size                 | Notes                                                                                                    |
| ----------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- |
| `icons/icon-192.png`          | 192×192              | Manifest icon                                                                                            |
| `icons/icon-512.png`          | 512×512              | Manifest icon, also used as the maskable icon                                                            |
| `icons/icon-maskable-512.png` | 512×512              | Optional; keep artwork inside the central 80% circle. Add it to `manifest.webmanifest` and `sw.js` if used |
| `icons/apple-touch-icon.png`  | 180×180              | iOS home screen; no transparency                                                                         |
| `favicon.ico`                 | 16, 32 and 48 px     | Browser tab icon                                                                                         |

Optional extras: an SVG favicon, a monochrome icon, install-dialog screenshots
and a 1200×630 social preview image.

## License

Copyright (C) 2025-2026 Jeremy Kanter

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version. See [LICENSE](LICENSE).

The Swiss Ephemeris and `@swisseph/browser` are licensed under the AGPL-3.0
(see `vendor/swisseph/LICENSE`). DM Mono is licensed under the SIL Open Font
License 1.1 (see `fonts/OFL.txt`). The sun and moon icons are from
[Phosphor Icons](https://phosphoricons.com), under the MIT License (see
`icons/LICENSE-phosphor.txt`).
