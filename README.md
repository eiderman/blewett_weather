# Weather Dashboard (`blewett_weather`)

A plain, zero-build static weather dashboard for pure-metric JSON snapshots produced by [`eiderman/weatherstation`](https://github.com/eiderman/weatherstation). Drop it beside a single `weather.json` or a multi-site `weather/` directory—on GitHub Pages or straight off local disk—and it stays current on its own.

**Live example:** https://eiderman.github.io/blewett_weather/

## Why

Ordinary weather apps assume a town. This dashboard started for Old Blewett Pass in Washington's Cascades—where elevation, ridges, and a seam between two NWS zones regularly trip up single-zone forecasts—and grew into a general client for any site [`weatherstation`](https://github.com/eiderman/weatherstation) publishes. It brings together elevation-adjusted forecasts, single or merged NWS zones, observed SNOTEL snowpack (kept separate from forecasts), wildfire smoke, and dark-hours aurora and meteor forecasts.

## Multi-Site & Directory Formats

On load, `index.html` discovers published snapshots automatically:

1. **Multi-site directory** (preferred for multiple locations): looks for `./weather/index.json` (then `./data/weather/index.json`, then `./index.json`) written by `weatherstation publish --config-dir ... --output-dir ...`. When more than one site is listed, a site selector appears in the top header and remembers your choice in `localStorage`.
2. **Single-site fallback**: if no manifest is found, loads `./weather.json`.

Both GitHub Pages publishing and `weatherstation publish --no-git` (local-only disk output served over any static HTTP server) work out of the box.

### URL Parameters

- `?site=<id>` — Pre-select a site by its manifest `id` (slug).
- `?manifest=<url>` — Point at a custom `index.json` manifest URL.
- `?src=<url>` — Load a single snapshot JSON file directly (bypasses manifest discovery; handy for local testing).

## Pages

- `index.html` — Live dashboard. Auto-polls every 5 minutes when visible, converts pure metric snapshots to Imperial by default (`°F`/`°C` toggle saved in `localStorage`), and keeps developer/fallback diagnostics tucked in the footer error flyover.
- `about.html` — Background, data sources, disclaimer, and license.
- `icons.html` — Visual QA gallery for weather tiles, night-sky overlays, alert badges, and moon phases.

## Data Sources

Configured per site in [`eiderman/weatherstation`](https://github.com/eiderman/weatherstation):

- **Open-Meteo** — Worldwide elevation-adjusted forecasts, solar/UV, freezing level, snowfall, and air quality.
- **NOAA / NWS** — Alerts and zone forecast prose (single auto-detected zone or merged border zones).
- **USDA NRCS SNOTEL** — Optional mountain snow depth, SWE, and historical medians.
- **CWOP / MADIS** — Optional local personal weather station observations.
- **NOAA SWPC** — Kp index, G-scale, geomagnetic alerts, OVATION aurora, and solar wind.
- **Astronomy** — Sun/moon via `astral`; IMO / IAU MDC meteor shower catalog (optional monthly refresh from `meteorshowercal.com`, CC BY 4.0).

## Local Preview

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory .
```

Open `http://127.0.0.1:8000/`, `/about.html`, or `/icons.html`.

## License

[GNU General Public License v3.0 (GPL-3.0)](./LICENSE).
