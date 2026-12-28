# Old Blewett Pass Weather

A plain, zero-build GitHub Pages dashboard for **Old Blewett Pass, WA** (`47.3482, -120.6734`, `4,290 ft` / `1,308 m`). It rides alongside hourly `weather.json` snapshots pushed by a Raspberry Pi Zero 2 W running [`eiderman/weatherstation`](https://github.com/eiderman/weatherstation).

**Live site:** https://eiderman.github.io/blewett_weather/

## Why

Ordinary weather apps assume a town. Old Blewett Pass has elevation, ridges, and a border seam between two NWS zones (`WAZ522` PDT and `WAZ048` OTX) where alerts occasionally vanish from single-zone views. So this site pulls together elevation-adjusted forecasts, both zones, observed SNOTEL snowpack (`352:WA:SNTL`, kept separate from forecasts), wildfire smoke, and dark-hours aurora and meteor forecasts.

## Pages

- `index.html` — Live dashboard. Auto-polls `./weather.json` every 5 minutes, converts pure metric input to Imperial by default (toggle saved in `localStorage`), and accepts `?src=...` for local testing.
- `about.html` — Background, data sources, disclaimer, and license.
- `icons.html` — Visual QA gallery for weather tiles, night-sky overlays, alert badges, and moon phases.

## Data Sources

- **Open-Meteo** — Elevation-adjusted forecasts, solar/UV, freezing level, snowfall, and air quality.
- **NOAA / NWS** — Alerts and zone forecast prose for `WAZ522` and `WAZ048`.
- **USDA NRCS SNOTEL** — Station `352:WA:SNTL` snow depth, SWE, and historical medians.
- **CWOP / MADIS** — Optional on-site station `GW3895` (`G3895`).
- **NOAA SWPC** — Kp index, G-scale, geomagnetic alerts, OVATION aurora, and solar wind.
- **Astronomy** — Sun/moon via `astral`; IMO / IAU MDC meteor shower catalog (optional monthly refresh from `meteorshowercal.com`, CC BY 4.0).

## Local Preview

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory .
```

Open `http://127.0.0.1:8000/`, `/about.html`, or `/icons.html`.

## License

[GNU General Public License v3.0 (GPL-3.0)](./LICENSE).
