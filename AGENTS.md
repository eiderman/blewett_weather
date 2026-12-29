# AGENTS.md

Zero-build static weather dashboard for pure-metric snapshots produced by [`eiderman/weatherstation`](https://github.com/eiderman/weatherstation) (hosted on GitHub Pages or served alongside local-only `--no-git` output).

## Local Preview & QA

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory .
```

- Dashboard: `http://127.0.0.1:8000/` (auto-discovers `./weather/index.json` → `./data/weather/index.json` → `./index.json` multi-site manifests, falling back to `./weather.json`; supports `?site=<id>`, `?manifest=<url>`, and `?src=<url>`; auto-polls every 5 minutes when visible).
- Visual QA gallery: `http://127.0.0.1:8000/icons.html` — keep this updated whenever weather tiles, alert icons, or moon phases change.

## Repo & Publishing Rules

- **Never commit published snapshot JSONs in UI PRs** (`weather.json`, `weather/*.json`, `data/weather/*.json`). The Raspberry Pi commits hourly snapshot updates directly to `main`; modifying them in UI branches causes merge conflicts.
- **Zero build step.** Keep pure HTML5, CSS, and vanilla ES module JS with no external CDN fonts or npm toolchain.
- **Pure metric input, Imperial default display.** Snapshots are pure metric (`°C`, `m`, `mm`, `m/s`, ISO-8601 UTC `Z`); default the UI to Imperial (`°F`, `in`, `mph`, `ft`) with a `localStorage`-persisted toggle and `Intl.DateTimeFormat` local time conversion.
- **Multi-site & optional sources.** Not every site has elevation overrides, NWS zones, SNOTEL snowpack, or CWOP stations—keep optional sections and header metadata graceful when absent, and show the header site selector only when a manifest lists multiple sites.

## Design Decisions & Visual Style

### Artwork & Color E-Ink Reuse
- **Style:** Weather and night-sky tiles (`assets/icons/*.jpg`, `480×360`) use a **simplified antique grandfather-clock celestial dial / vintage woodblock-engraving** style—avoid both flat/cartoony SVGs and busy mountain landscapes. Full generation prompts and the day/night color-grading recipe live in `assets/prompts.md`.
- **E-ink & small-screen legibility:** Assets are reused on a **Spectra color e-ink display** and mobile screens. Prefer bold, simplified forms (fewer/larger snowflakes, wider/less-dense rain streaks) and clean colors that won't wash out under dithering.
- **Shared day/night geometry:** Non-celestial weather (`cloudy`, `snow`, `rain`, `fog`, `mix`, `storm`) shares one base engraving color-graded into **bright desaturated silver-gray for day** (avoid blue skies on cloudy/precip days) and **deep midnight-navy for night** (preserving crisp white precip and gold lightning).
- **No "Day" / "Night" text pills on tiles:** The artwork and color tone must make day vs. night obvious on their own.
- **Moon phases:** Clean geometric golden disc on astral's `0..28` scale (Full Moon `13.0–15.0` is a plain golden disc—no face).

### Layout, Signal-to-Noise & Color Semantics
- **System light/dark palette** (`prefers-color-scheme`) with clean sans typography and `tabular-nums`.
- **User vs. developer info:** Modeled fallbacks (`is_fallback`) and source/sub-feed errors belong in the **footer error-count flyover** (not in the header or loud badges in Current Conditions) so users aren't alarmed by developer diagnostics. Keep source tags quiet and single-line (`Meteo`, `SNOTEL`, `CWOP`). Keep "Good" AQI visually soft so it doesn't compete with real alerts.
- **Section order:** Active Alerts (expanded, hidden when empty) → Current Conditions (full-bleed hero icon + Wind/Gusts with directional arrow, Snow Depth with `% of median` when `> 0"`, Precip Today/Yesterday, Yesterday L/H, UV/Solar, Tonight's Aurora peak Kp, AQI, Moon Phase; no Water Year here) → Next 48 Hours Meteogram → 7-Day Visual Day/Night Tiles → Observed Snowpack (SNOTEL, hidden when absent) → Detailed Tabs (7-Day, 48h Hourly, NWS Zones with zone names + offices, Night Sky & Aurora).
- **Past vs. Future separation:** SNOTEL (observed snowpack, water year) stays out of forecasts. Only surface projected snowfall / freezing-level callouts when projected snowfall `> 0`; bare snow-level mentions are neither alerts nor highlighted forecast items.
- **Alerts:** Always expanded with hazard-specific icons (`assets/icons/alert-*.svg`). Positive opportunities (`tone: "opportunity"`, aurora/meteors) use **green/blue** borders; hazards use **red/yellow**.
- **Aurora & Night Sky:** Aurora/meteor showers promote to the primary night tile graphic on clear matching nights (`aurora-night.jpg` green for high likelihood; `aurora-night-red.jpg` red + green for high intensity `prime` / Kp ≥ 6 / G2+). Night Sky views show **dark hours only** (3-night left-to-right strip + dark-only Kp table).
- **48h Meteogram conventions:**
  - Warm daytime tint / cool nighttime tint mark sunrise/sunset transitions (top-rail emoji icons only; no vertical dashed lines).
  - Per-day rounded high/low markers pick the **first** hour when temperatures flatten at the min/max.
  - **Rain = royal blue**, **Snow = desaturated frosty ice-blue**.
  - **Gusts ribbon & legend** use a continuous warm ramp: light yellow `Breezy (15–19)` → amber `Gusty (20–24)` → orange `Windy (25–34)` → red `Very Windy / Strong (35+ mph)` using **wind-only** NWS terminology (avoid temperature-mixed words like `Brisk`).
