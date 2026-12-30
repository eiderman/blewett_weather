import { t } from "./strings.js";

const UNIT_STORAGE_KEY = "blewett_weather_unit";
const SITE_STORAGE_KEY = "weather_dashboard_site";
const STALE_THRESHOLD_MIN = 75;
const AUTO_REFRESH_MS = 5 * 60 * 1000;
const DEFAULT_MANIFEST_CANDIDATES = [
  "./weather/index.json",
  "./data/weather/index.json",
  "./index.json",
];

const state = {
  snapshot: null,
  unit: localStorage.getItem(UNIT_STORAGE_KEY) === "metric" ? "metric" : "imperial",
  activeTab: "daily",
  lastFetchMs: 0,
  srcUrl: "./weather.json",
  manifestUrl: null,
  sites: [],
  activeSiteId: null,
  explicitSrc: false,
  loadSeq: 0,
};

// ---------------------------------------------------------------------------
// Formatting & Unit Conversions (weather.json is pure metric: °C, m, mm, m/s)
// ---------------------------------------------------------------------------

function cToF(c) {
  return (c * 9) / 5 + 32;
}

function mToFt(m) {
  return m * 3.28084;
}

function mToIn(m) {
  return m * 39.3701;
}

function mmToIn(mm) {
  return mm / 25.4;
}

function mpsToMph(mps) {
  return mps * 2.23694;
}

function fmtTemp(c, digits = 0) {
  if (c == null) return "—";
  const val = state.unit === "imperial" ? cToF(c) : c;
  return `${val.toFixed(digits)}°${state.unit === "imperial" ? "F" : "C"}`;
}

function fmtTempShort(c) {
  if (c == null) return "—";
  const val = state.unit === "imperial" ? cToF(c) : c;
  return `${Math.round(val)}°`;
}

function fmtElev(m) {
  if (m == null) return "";
  if (state.unit === "imperial") {
    return `${Math.round(mToFt(m)).toLocaleString()} ft`;
  }
  return `${Math.round(m).toLocaleString()} m`;
}

function fmtSnowDepth(m, signed = false) {
  if (m == null) return "—";
  const sign = signed && m > 0 ? "+" : "";
  if (state.unit === "imperial") {
    return `${sign}${mToIn(m).toFixed(1)} in`;
  }
  return `${sign}${(m * 100).toFixed(1)} cm`;
}

function fmtPrecipMm(mm, signed = false) {
  if (mm == null) return "—";
  const sign = signed && mm > 0 ? "+" : "";
  if (state.unit === "imperial") {
    const inches = mmToIn(mm);
    return `${sign}${inches.toFixed(inches >= 10 ? 1 : 2)} in`;
  }
  return `${sign}${mm.toFixed(1)} mm`;
}

function fmtSnowfallMm(mm) {
  if (mm == null || mm <= 0) return "";
  if (state.unit === "imperial") {
    const inches = mmToIn(mm);
    return inches < 0.1 ? '<0.1"' : `${inches.toFixed(1)}"`;
  }
  return `${(mm / 10).toFixed(1)} cm`;
}

function fmtSpeed(mps) {
  if (mps == null) return "—";
  if (state.unit === "imperial") {
    return `${Math.round(mpsToMph(mps))} mph`;
  }
  return `${mps.toFixed(1)} m/s`;
}

function fmtTz(snapshot) {
  return snapshot?.location?.timezone || "America/Los_Angeles";
}

function fmtTime(iso, tz, opts = { hour: "numeric", minute: "2-digit" }) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts }).format(d);
}

function fmtDateTime(iso, tz) {
  return fmtTime(iso, tz, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function fmtDayHeader(dateStr, tz) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d);
  const monthDay = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(d);
  return { weekday, monthDay };
}

function localDateKey(iso, tz) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function localHour(iso, tz) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const h = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hour12: false }).format(d)
  );
  return Number.isNaN(h) ? null : h % 24;
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function relativeAge(iso) {
  if (!iso) return { text: "Unknown", minutes: Infinity };
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return { text: "just now", minutes };
  if (minutes < 60) return { text: `${minutes}m ago`, minutes };
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours < 24) return { text: rem ? `${hours}h ${rem}m ago` : `${hours}h ago`, minutes };
  const days = Math.floor(hours / 24);
  return { text: `${days}d ago`, minutes };
}

// ---------------------------------------------------------------------------
// WMO Weather Code -> Spectra-6 Asset & Short Label
// ---------------------------------------------------------------------------

function wmoToIconBase(code, snowfallMm = 0, precipMm = 0) {
  if (code == null) return snowfallMm > 0 ? "snow" : "cloudy";
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly-cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code === 56 || code === 57 || code === 66 || code === 67) return "mix";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82)) {
    return snowfallMm > 0 && precipMm > 0 ? "mix" : "rain";
  }
  if (code >= 95) return "storm";
  return snowfallMm > 0 ? "snow" : "cloudy";
}

function wmoShortLabel(code) {
  const map = {
    0: "Clear",
    1: "Mostly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Freezing Fog",
    51: "Light Drizzle",
    53: "Drizzle",
    55: "Heavy Drizzle",
    56: "Freezing Drizzle",
    57: "Freezing Drizzle",
    61: "Light Rain",
    63: "Rain",
    65: "Heavy Rain",
    66: "Freezing Rain",
    67: "Freezing Rain",
    71: "Light Snow",
    73: "Snow",
    75: "Heavy Snow",
    77: "Snow Grains",
    80: "Rain Showers",
    81: "Rain Showers",
    82: "Heavy Showers",
    85: "Snow Showers",
    86: "Heavy Snow",
    95: "Thunderstorm",
    96: "T-Storm Hail",
    99: "Severe T-Storm",
  };
  return map[code] || "Cloudy";
}

const RASTER_ICONS = new Set([
  "clear-day",
  "clear-night",
  "partly-cloudy-day",
  "partly-cloudy-night",
  "cloudy-day",
  "cloudy-night",
  "fog-day",
  "fog-night",
  "rain-day",
  "rain-night",
  "mix-day",
  "mix-night",
  "snow-day",
  "snow-night",
  "storm-day",
  "storm-night",
  "aurora-night",
  "aurora-night-red",
  "meteor-night",
]);

function iconPath(name) {
  const ext = RASTER_ICONS.has(name) ? "jpg" : "svg";
  return `./assets/icons/${name}.${ext}`;
}

// ---------------------------------------------------------------------------
// Source Health & Error Collection
// ---------------------------------------------------------------------------

function collectSourceErrors(snapshot) {
  const issues = [];
  const sources = snapshot?.source_status || {};
  for (const [name, info] of Object.entries(sources)) {
    if (!info || info.status === "disabled") continue;
    if (info.status !== "ok" || info.error) {
      issues.push({
        source: name,
        status: info.status,
        error: info.error || `Source is ${info.status}`,
        timestamp: info.data_timestamp_utc || info.fetched_at_utc,
      });
    }
    const subs = info.sub_sources || {};
    for (const [subName, subInfo] of Object.entries(subs)) {
      if (!subInfo || subInfo.status === "disabled") continue;
      if (subInfo.status !== "ok" || subInfo.error) {
        issues.push({
          source: `${name} / ${subName}`,
          status: subInfo.status,
          error: subInfo.error || `Sub-source is ${subInfo.status}`,
          timestamp: subInfo.data_timestamp_utc || subInfo.fetched_at_utc,
        });
      }
    }
  }
  const feedErrors = snapshot?.aurora?.feed_errors || {};
  for (const [feed, msg] of Object.entries(feedErrors)) {
    issues.push({
      source: `aurora / ${feed}`,
      status: "degraded",
      error: msg,
      timestamp: snapshot?.aurora?.fetched_at_utc,
    });
  }
  // Surface modeled fallbacks in the warning flyover rather than cluttering Current Conditions
  const cur = snapshot?.current || {};
  const fallbackChecks = [
    ["Temperature", cur.temperature],
    ["Wind", cur.wind],
    ["Snow Depth", cur.snow_depth],
    ["Rain", cur.rain],
    ["Precip Today", cur.precip_today],
    ["Precip Yesterday", cur.precip_yesterday],
    ["Yesterday Temps", cur.yesterday_temperature],
  ];
  for (const [label, metric] of fallbackChecks) {
    if (metric?.is_fallback) {
      const srcName = metric.source === "open_meteo" ? "Meteo" : (metric.source || "fallback").toUpperCase();
      issues.push({
        source: `${label} (fallback)`,
        status: "degraded",
        error: `Using modeled ${srcName} fallback because primary sensor is unavailable.`,
        timestamp: metric.observed_at_utc,
      });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Header & Error Panel
// ---------------------------------------------------------------------------

function renderHeader(snapshot) {
  const tz = fmtTz(snapshot);
  document.title = `${snapshot.location.name} Weather`;
  document.getElementById("site-name").textContent = snapshot.location.name;

  const elevText = fmtElev(snapshot.location.elevation);
  const elevEl = document.getElementById("site-elevation");
  const elevSep = document.getElementById("site-elevation-sep");
  elevEl.textContent = elevText;
  elevEl.classList.toggle("hidden", !elevText);
  elevSep?.classList.toggle("hidden", !elevText);

  const visualSub = document.getElementById("visual-forecast-sub");
  if (visualSub) {
    visualSub.textContent =
      snapshot.location.elevation != null ? "Day & Night · Elevation-adjusted" : "Day & Night";
  }

  const age = relativeAge(snapshot.meta.generated_at_utc);
  const localUpdated = fmtDateTime(snapshot.meta.generated_at_utc, tz);
  document.getElementById("updated-age").textContent = `Updated ${age.text} (${localUpdated})`;

  const staleEl = document.getElementById("stale-badge");
  const isStale = age.minutes > STALE_THRESHOLD_MIN;
  staleEl.classList.toggle("hidden", !isStale);

  // Error badge & panel
  const issues = collectSourceErrors(snapshot);
  const btn = document.getElementById("error-toggle-btn");
  const countEl = document.getElementById("error-count");
  countEl.textContent = String(issues.length);
  btn.classList.toggle("has-errors", issues.length > 0);
  btn.classList.toggle("all-ok", issues.length === 0);

  const panelBody = document.getElementById("error-panel-body");
  if (issues.length === 0) {
    panelBody.innerHTML = `
      <div class="error-item status-ok">
        <div class="error-item-head">
          <span>All enabled sources healthy</span>
          <span class="badge badge-ok">OK</span>
        </div>
        <div class="error-item-msg">No source or sub-feed errors in this snapshot.</div>
      </div>
    `;
  } else {
    panelBody.innerHTML = issues
      .map(
        (item) => `
      <div class="error-item status-${escapeHtml(item.status)}">
        <div class="error-item-head">
          <span>${escapeHtml(item.source)}</span>
          <span class="badge ${item.status === "offline" ? "badge-err" : "badge-warn"}">${escapeHtml(item.status)}</span>
        </div>
        <div class="error-item-msg">${escapeHtml(item.error)}</div>
      </div>
    `
      )
      .join("");
  }
}

// ---------------------------------------------------------------------------
// Active Alerts (Expanded, with Icons & Opportunity vs Hazard Colors)
// ---------------------------------------------------------------------------

function alertIconForNws(alert) {
  const cat = (alert.category || "").toLowerCase();
  const map = {
    wind: "alert-wind",
    winter: "alert-winter",
    fire: "alert-fire",
    flood: "alert-flood",
    heat: "alert-heat",
    cold: "alert-cold",
    storm: "alert-storm",
    fog: "alert-fog",
    air_quality: "alert-smoke",
  };
  if (map[cat]) return iconPath(map[cat]);
  const ev = (alert.event || "").toLowerCase();
  if (ev.includes("red flag") || ev.includes("fire")) return iconPath("alert-fire");
  if (ev.includes("winter") || ev.includes("snow") || ev.includes("blizzard") || ev.includes("ice")) return iconPath("alert-winter");
  if (ev.includes("wind") || ev.includes("gale")) return iconPath("alert-wind");
  if (ev.includes("flood")) return iconPath("alert-flood");
  if (ev.includes("thunderstorm") || ev.includes("tornado")) return iconPath("alert-storm");
  if (ev.includes("heat")) return iconPath("alert-heat");
  if (ev.includes("freeze") || ev.includes("frost") || ev.includes("cold") || ev.includes("chill")) return iconPath("alert-cold");
  if (ev.includes("fog")) return iconPath("alert-fog");
  if (ev.includes("air quality") || ev.includes("smoke")) return iconPath("alert-smoke");
  return iconPath("alert-warning");
}

function alertIconForSynthetic(alert) {
  if (alert.category === "aurora") return iconPath("alert-aurora");
  if (alert.category === "meteor_shower") return iconPath("alert-meteor");
  if (alert.category === "wind") return iconPath("alert-wind");
  if (alert.category === "heat_solar") return iconPath("alert-heat");
  if (alert.category === "air_quality") return iconPath("alert-smoke");
  return iconPath("alert-warning");
}

function alertToneForSynthetic(alert) {
  if (alert.tone === "opportunity" || alert.tone === "hazard") return alert.tone;
  if (alert.category === "aurora" || alert.category === "meteor_shower") return "opportunity";
  return "hazard";
}

function renderAlerts(snapshot) {
  const section = document.getElementById("alerts-section");
  const tz = fmtTz(snapshot);
  const nwsAlerts = snapshot?.alerts?.nws || [];
  const syntheticAlerts = snapshot?.alerts?.synthetic || [];

  if (nwsAlerts.length === 0 && syntheticAlerts.length === 0) {
    section.classList.add("hidden");
    section.innerHTML = "";
    return;
  }

  section.classList.remove("hidden");
  const cards = [];

  for (const alert of nwsAlerts) {
    const sevClass = `sev-${(alert.severity || "severe").toLowerCase()}`;
    const zones = (alert.zones || [])
      .map((z) => `<span class="badge badge-muted">${escapeHtml(z)}</span>`)
      .join(" ");
    const validStart = alert.onset_utc || alert.effective_utc;
    const validEnd = alert.ends_utc || alert.expires_utc;
    const validText = [
      validStart ? t("alerts.from", { time: fmtDateTime(validStart, tz) }) : null,
      validEnd ? t("alerts.until", { time: fmtDateTime(validEnd, tz) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");

    cards.push(`
      <article class="alert-card tone-hazard ${escapeHtml(sevClass)}">
        <img class="alert-icon" src="${alertIconForNws(alert)}" alt="${escapeHtml(alert.event || t("alerts.defaultNwsTitle"))}">
        <div>
          <div class="alert-head">
            <h3 class="alert-title">${escapeHtml(alert.event || t("alerts.defaultNwsTitle"))}</h3>
            <span class="badge badge-err">${escapeHtml(alert.severity || t("alerts.defaultSeverity"))}</span>
            ${zones}
          </div>
          ${alert.headline ? `<p class="alert-summary"><strong>${escapeHtml(alert.headline)}</strong></p>` : ""}
          ${alert.description ? `<p class="alert-summary">${escapeHtml(alert.description)}</p>` : ""}
          ${alert.instruction ? `<div class="alert-instruction">${escapeHtml(alert.instruction)}</div>` : ""}
          <div class="alert-meta">
            ${validText ? `<span>${escapeHtml(validText)}</span>` : ""}
            ${alert.sender_name ? `<span>${escapeHtml(alert.sender_name)}</span>` : ""}
          </div>
        </div>
      </article>
    `);
  }

  for (const alert of syntheticAlerts) {
    const tone = alertToneForSynthetic(alert);
    const sevClass = `sev-${(alert.severity || "advisory").toLowerCase()}`;
    const badgeClass =
      tone === "opportunity"
        ? alert.severity === "prime"
          ? "badge-ok"
          : "badge-blue"
        : alert.severity === "warning" || alert.severity === "watch"
          ? "badge-err"
          : alert.severity === "info"
            ? "badge-blue"
            : "badge-warn";
    const validText = [
      alert.valid_from_utc ? t("alerts.from", { time: fmtDateTime(alert.valid_from_utc, tz) }) : null,
      alert.valid_until_utc ? t("alerts.until", { time: fmtDateTime(alert.valid_until_utc, tz) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const detailsUrl = alert.metrics?.details_url;

    cards.push(`
      <article class="alert-card tone-${escapeHtml(tone)} ${escapeHtml(sevClass)}">
        <img class="alert-icon" src="${alertIconForSynthetic(alert)}" alt="${escapeHtml(alert.category)}">
        <div>
          <div class="alert-head">
            <h3 class="alert-title">${escapeHtml(alert.title)}</h3>
            <span class="badge ${badgeClass}">${escapeHtml(alert.severity)}</span>
            ${tone === "opportunity" ? `<span class="badge badge-ok">${escapeHtml(t("alerts.viewingOpportunity"))}</span>` : ""}
          </div>
          <p class="alert-summary">${escapeHtml(alert.summary)}</p>
          <div class="alert-meta">
            ${validText ? `<span>${escapeHtml(validText)}</span>` : ""}
            ${
              detailsUrl
                ? `<a href="${escapeHtml(detailsUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("alerts.eventDetails"))} &rarr;</a>`
                : ""
            }
          </div>
        </div>
      </article>
    `);
  }

  section.innerHTML = cards.join("");
}

// ---------------------------------------------------------------------------
// Current Conditions Hero
// ---------------------------------------------------------------------------

function sourceTagHtml(source, isFallback) {
  if (!source) return "";
  const label = source === "open_meteo" ? "Meteo" : source.toUpperCase();
  const fullName = source === "open_meteo" ? "Open-Meteo" : source.toUpperCase();
  const title = isFallback ? `${fullName} (modeled fallback)` : fullName;
  return `<span class="source-tag" title="${escapeHtml(title)}">${escapeHtml(label)}</span>`;
}

function windGustInfo(gustMps) {
  if (gustMps == null) return { mph: 0, term: "", cls: "wind-calm", barColor: "transparent" };
  const mph = mpsToMph(gustMps);
  if (mph >= 40) return { mph, term: "Strong", cls: "wind-strong", barColor: "#dc2626" };
  if (mph >= 35) return { mph, term: "Very Windy", cls: "wind-strong", barColor: "#dc2626" };
  if (mph >= 25) return { mph, term: "Windy", cls: "wind-windy", barColor: "#ea580c" };
  if (mph >= 20) return { mph, term: "Gusty", cls: "wind-gusty", barColor: "#d97706" };
  if (mph >= 15) return { mph, term: "Breezy", cls: "wind-breezy", barColor: "#fde047" };
  return { mph, term: "", cls: "wind-calm", barColor: "transparent" };
}

function kpStyle(kp) {
  if (kp == null) return { cls: "kp-quiet", label: "—", barCls: "" };
  if (kp >= 6) return { cls: "kp-storm-txt", label: "Strong Storm", barCls: "kp-storm" };
  if (kp >= 5) return { cls: "kp-g1-txt", label: "G1 Storm", barCls: "kp-active" };
  if (kp >= 4) return { cls: "kp-active-txt", label: "Active", barCls: "kp-active" };
  return { cls: "kp-quiet", label: "Quiet", barCls: "" };
}

function findTonightPeakKp(snapshot) {
  const aurora = snapshot?.aurora;
  const astro = snapshot?.astronomy;
  if (!aurora?.kp_forecast?.length) return null;
  const win = astro?.upcoming_darkness_windows?.[0] || astro?.sun_moon?.darkness_window;
  if (!win) return null;
  const wStart = new Date(win.start_utc).getTime();
  const wEnd = new Date(win.end_utc).getTime();
  let best = null;
  for (const pt of aurora.kp_forecast) {
    const t0 = new Date(pt.time_utc).getTime();
    const t1 = t0 + 3 * 3600 * 1000;
    if (t0 < wEnd && t1 > wStart) {
      if (!best || pt.kp > best.kp) best = pt;
    }
  }
  return best;
}

function isCurrentlyNight(snapshot) {
  const sm = snapshot?.astronomy?.sun_moon;
  if (!sm?.sunrise_utc || !sm?.sunset_utc) return false;
  const now = new Date(snapshot.meta.generated_at_utc).getTime();
  const rise = new Date(sm.sunrise_utc).getTime();
  const set = new Date(sm.sunset_utc).getTime();
  return now < rise || now > set;
}

function aqiCategory(aqi) {
  if (aqi == null) return { label: "—", cls: "badge-muted" };
  if (aqi <= 50) return { label: "Good", cls: "badge-soft-good" };
  if (aqi <= 100) return { label: "Moderate", cls: "badge-warn" };
  if (aqi <= 150) return { label: "USG", cls: "badge-warn" };
  return { label: "Unhealthy", cls: "badge-err" };
}

function windCompassSvg(directionDeg, size = 24) {
  const hasDir = directionDeg != null && !Number.isNaN(Number(directionDeg));
  if (!hasDir) return "";
  // Meteorological wind direction is where wind comes FROM; arrow points where wind blows TO (deg + 180)
  const rot = (Number(directionDeg) + 180) % 360;
  return `<svg class="compass-icon" width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="Wind from ${Math.round(directionDeg)}°">
    <g transform="rotate(${rot.toFixed(1)} 12 12)">
      <line x1="12" y1="19" x2="12" y2="7" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"/>
      <polygon points="12,3.5 7.5,11 12,9.2 16.5,11" fill="var(--accent)"/>
    </g>
  </svg>`;
}

function moonPhaseSvg(phaseDays, size = 34) {
  const cycle = 28.0;
  const p = (((phaseDays ?? 0) % cycle) + cycle) % cycle;
  const f = p / cycle;
  const r = 18;
  const cx = 22;
  const cy = 22;
  const rx = Math.abs(Math.cos(f * 2 * Math.PI)) * r;
  const waxing = f <= 0.5;
  let litPath = "";
  if (p < 1.0 || p >= 27.0) {
    // New Moon
    litPath = "";
  } else if (p >= 13.0 && p <= 15.0) {
    // Full Moon
    litPath = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#E6C36A"/>`;
  } else {
    const outerSweep = waxing ? 1 : 0;
    const innerSweep = f < 0.25 || (f > 0.5 && f < 0.75) ? 0 : 1;
    litPath = `<path d="M ${cx} ${cy - r} A ${r} ${r} 0 0 ${outerSweep} ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${innerSweep} ${cx} ${cy - r} Z" fill="#E6C36A"/>`;
  }
  return `<svg class="moon-icon" width="${size}" height="${size}" viewBox="0 0 44 44" role="img" aria-label="Moon phase">
    <circle cx="${cx}" cy="${cy}" r="${r + 2}" fill="#142136" stroke="#A3813D" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1C2A44"/>
    ${litPath}
  </svg>`;
}

function renderCurrent(snapshot) {
  const tz = fmtTz(snapshot);
  const cur = snapshot.current;
  const snowpack = snapshot.snowpack;
  const aq = snapshot.air_quality;
  const night = isCurrentlyNight(snapshot);
  const baseIcon = wmoToIconBase(cur.weather_code, 0, cur.rain?.value || 0);
  const heroIcon = iconPath(`${baseIcon}-${night ? "night" : "day"}`);

  const windSpeed = fmtSpeed(cur.wind?.speed);
  const windDir = cur.wind?.direction_cardinal ? ` ${cur.wind.direction_cardinal}` : "";
  const windInfo = windGustInfo(cur.wind?.gusts, cur.temperature?.value);
  const gustsText =
    cur.wind?.gusts != null
      ? `Gusts ${fmtSpeed(cur.wind.gusts)}${windInfo.term ? ` (${windInfo.term})` : ""}`
      : "No gusts reported";

  const snowDepthM = cur.snow_depth?.value;
  const histDepth = snowpack?.historical_comparison?.snow_depth;
  const snowDelta24 = snowpack?.deltas?.snow_depth_24h;
  let snowDetail = "Observed snowpack";
  if (snowDepthM != null && snowDepthM > 0 && histDepth?.percent_of_median != null) {
    snowDetail = `${Math.round(histDepth.percent_of_median)}% of median (${fmtSnowDepth(histDepth.median)})`;
  } else if (snowDelta24 != null) {
    snowDetail = `24h change: ${fmtSnowDepth(snowDelta24, true)}`;
  }

  const yMin = cur.yesterday_temperature?.min;
  const yMax = cur.yesterday_temperature?.max;
  const yRange = yMin != null || yMax != null ? `${fmtTemp(yMin)} / ${fmtTemp(yMax)}` : "—";

  const aqInfo = aqiCategory(aq?.us_aqi);

  const metrics = [
    {
      label: "Wind / Gusts",
      tag: sourceTagHtml(cur.wind?.source, cur.wind?.is_fallback),
      valueHtml: `<div class="wind-metric-row">${windCompassSvg(cur.wind?.direction, 22)}<span class="${windInfo.cls}">${escapeHtml(windSpeed + windDir)}</span></div>`,
      detail: gustsText,
    },
    {
      label: "Snow Depth",
      tag: sourceTagHtml(cur.snow_depth?.source, cur.snow_depth?.is_fallback),
      value: fmtSnowDepth(snowDepthM),
      detail: snowDetail,
    },
    {
      label: "Precip Today",
      tag: sourceTagHtml(cur.precip_today?.source, cur.precip_today?.is_fallback),
      value: fmtPrecipMm(cur.precip_today?.value),
      detail: `Yesterday: ${fmtPrecipMm(cur.precip_yesterday?.value)}`,
    },
    {
      label: "Yesterday L / H",
      tag: sourceTagHtml(cur.yesterday_temperature?.source, cur.yesterday_temperature?.is_fallback),
      value: yRange,
      detail: "Observed min / max",
    },
    {
      label: "UV & Solar",
      tag: sourceTagHtml("open_meteo", false),
      value: cur.uv_index != null ? `UV ${cur.uv_index.toFixed(1)}` : "—",
      detail:
        cur.shortwave_radiation != null ? `${Math.round(cur.shortwave_radiation)} W/m²` : "Solar radiation",
    },
  ];

  // Tonight's peak Kp prediction tile
  const tonightPeakKp = findTonightPeakKp(snapshot);
  if (tonightPeakKp || snapshot.aurora?.observed_kp != null) {
    const kpVal = tonightPeakKp ? tonightPeakKp.kp : snapshot.aurora.observed_kp;
    const ks = kpStyle(kpVal);
    metrics.push({
      label: "Tonight's Aurora",
      tag: `<span class="source-tag">${escapeHtml(ks.label)}</span>`,
      valueHtml: `<span class="${ks.cls}">Kp ${kpVal.toFixed(1)}</span>`,
      detail: tonightPeakKp
        ? `Peak around ${fmtTime(tonightPeakKp.time_utc, tz, { hour: "numeric" })}`
        : "Current observed Kp",
    });
  }

  if (aq) {
    metrics.push({
      label: "Air Quality",
      tag: `<span class="badge ${aqInfo.cls}">${aqInfo.label}</span>`,
      value: aq.us_aqi != null ? `AQI ${Math.round(aq.us_aqi)}` : "—",
      detail: aq.pm2_5 != null ? `PM2.5: ${aq.pm2_5.toFixed(1)} µg/m³` : "",
    });
  }

  const sm = snapshot.astronomy?.sun_moon;
  if (sm) {
    metrics.push({
      label: "Moon Phase",
      tag: `<span class="source-tag">${Math.round(sm.moon_illumination_pct)}% lit</span>`,
      valueHtml: `<div class="moon-metric-row">${moonPhaseSvg(sm.moon_phase_days, 32)}<span>${escapeHtml(sm.moon_phase_name)}</span></div>`,
      detail: sm.moonrise_utc ? `Rise ${fmtTime(sm.moonrise_utc, tz)}` : "",
    });
  }

  document.getElementById("current-section").innerHTML = `
    <div class="current-grid">
      <div class="current-hero">
        <img class="hero-bg-art" src="${heroIcon}" alt="${escapeHtml(cur.weather_description || "Current weather")}">
        <div class="hero-overlay-top">
          <div class="hero-desc">${escapeHtml(cur.weather_description || wmoShortLabel(cur.weather_code))}</div>
          ${sourceTagHtml(cur.temperature?.source, cur.temperature?.is_fallback)}
        </div>
        <div class="hero-overlay-bottom">
          <div class="hero-temp">${fmtTemp(cur.temperature?.value, 1)}</div>
          <div class="hero-sub">
            <span>Feels like <strong>${fmtTemp(cur.apparent_temperature?.value, 1)}</strong></span>
            ${cur.relative_humidity != null ? `<span>RH ${Math.round(cur.relative_humidity)}%</span>` : ""}
            ${cur.dew_point != null ? `<span>Dew ${fmtTemp(cur.dew_point, 0)}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="metrics-grid">
        ${metrics
          .map(
            (m) => `
          <div class="metric-box">
            <div class="metric-label"><span>${escapeHtml(m.label)}</span>${m.tag}</div>
            <div class="metric-value">${m.valueHtml || escapeHtml(m.value)}</div>
            <div class="metric-detail">${escapeHtml(m.detail)}</div>
          </div>
        `
          )
          .join("")}
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 48-Hour Meteogram Chart (Temperature, Precipitation & Alert Regions)
// ---------------------------------------------------------------------------

function collectChartAlertRegions(snapshot, tMin, tMax) {
  const regions = [];
  for (const a of snapshot?.alerts?.nws || []) {
    const start = new Date(a.onset_utc || a.effective_utc || snapshot.meta.generated_at_utc).getTime();
    const end = new Date(a.ends_utc || a.expires_utc || tMax).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start || end <= tMin || start >= tMax) continue;
    const sev = (a.severity || "").toLowerCase();
    regions.push({
      start: Math.max(start, tMin),
      end: Math.min(end, tMax),
      kind: sev === "moderate" || sev === "minor" ? "advisory" : "hazard",
      label: a.event || t("alerts.defaultNwsTitle"),
      icon: alertIconForNws(a),
    });
  }
  for (const a of snapshot?.alerts?.synthetic || []) {
    const start = new Date(a.valid_from_utc || snapshot.meta.generated_at_utc).getTime();
    const end = a.valid_until_utc ? new Date(a.valid_until_utc).getTime() : Math.min(start + 6 * 3600 * 1000, tMax);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= tMin || start >= tMax) continue;
    const tone = alertToneForSynthetic(a);
    regions.push({
      start: Math.max(start, tMin),
      end: Math.min(end, tMax),
      kind: tone === "opportunity" ? "opportunity" : a.severity === "watch" ? "hazard" : "advisory",
      label: a.title,
      icon: alertIconForSynthetic(a),
    });
  }
  return regions;
}

function collectAstroMarkers(snapshot, tMin, tMax) {
  const markers = [];
  for (const d of snapshot?.forecast?.open_meteo_daily || []) {
    if (d.sunrise_utc) {
      const ms = new Date(d.sunrise_utc).getTime();
      if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "sunrise", label: "Sunrise" });
    }
    if (d.sunset_utc) {
      const ms = new Date(d.sunset_utc).getTime();
      if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "sunset", label: "Sunset" });
    }
  }
  const lunarDays = snapshot?.astronomy?.upcoming_lunar_times || [];
  if (lunarDays.length) {
    for (const ld of lunarDays) {
      if (ld.moonrise_utc) {
        const ms = new Date(ld.moonrise_utc).getTime();
        if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "moonrise", label: "Moonrise" });
      }
      if (ld.moonset_utc) {
        const ms = new Date(ld.moonset_utc).getTime();
        if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "moonset", label: "Moonset" });
      }
    }
  } else {
    const sm = snapshot?.astronomy?.sun_moon;
    if (sm?.moonrise_utc) {
      const ms = new Date(sm.moonrise_utc).getTime();
      if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "moonrise", label: "Moonrise" });
    }
    if (sm?.moonset_utc) {
      const ms = new Date(sm.moonset_utc).getTime();
      if (ms >= tMin && ms <= tMax) markers.push({ ms, kind: "moonset", label: "Moonset" });
    }
  }
  markers.sort((a, b) => a.ms - b.ms);
  return markers;
}

function astroMarkerGlyph(x, y, kind) {
  const isSun = kind === "sunrise" || kind === "sunset";
  const isUp = kind === "sunrise" || kind === "moonrise";
  const label = isSun ? (isUp ? t("astro.sunrise") : t("astro.sunset")) : isUp ? t("astro.moonrise") : t("astro.moonset");
  const emoji = isSun ? "☀" : "🌙";
  const arrow = isUp ? "↑" : "↓";
  const color = isSun ? "#d97706" : "#2563eb";
  return `<g>
    <title>${label}</title>
    <text x="${(x - 1).toFixed(1)}" y="${(y + 5).toFixed(1)}" text-anchor="middle" font-size="14" fill="${color}" font-weight="700">${emoji}${arrow}</text>
  </g>`;
}

function buildDayNightSegments(snapshot, tMin, tMax) {
  // Use open_meteo_daily sunrise/sunset as the single consistent source (matches top-rail sun icons);
  // fall back to astronomy.sun_moon only if daily forecast has no sun times.
  const events = [];
  for (const d of snapshot?.forecast?.open_meteo_daily || []) {
    if (d.sunrise_utc) events.push({ ms: new Date(d.sunrise_utc).getTime(), isDay: true });
    if (d.sunset_utc) events.push({ ms: new Date(d.sunset_utc).getTime(), isDay: false });
  }
  if (!events.length) {
    const sm = snapshot?.astronomy?.sun_moon;
    if (sm?.sunrise_utc) events.push({ ms: new Date(sm.sunrise_utc).getTime(), isDay: true });
    if (sm?.sunset_utc) events.push({ ms: new Date(sm.sunset_utc).getTime(), isDay: false });
  }
  events.sort((a, b) => a.ms - b.ms);
  if (!events.length) return [];

  // Collapse any consecutive same-state events so duplicate sources can never invert bands
  const unique = [];
  for (const ev of events) {
    if (!unique.length || unique[unique.length - 1].isDay !== ev.isDay) {
      unique.push(ev);
    }
  }

  let curIsDay = unique[0].ms > tMin ? !unique[0].isDay : unique[0].isDay;
  for (const ev of unique) {
    if (ev.ms <= tMin) curIsDay = ev.isDay;
    else break;
  }

  const inRange = unique.filter((e) => e.ms > tMin && e.ms < tMax);
  const points = [{ ms: tMin, isDay: curIsDay }, ...inRange, { ms: tMax, isDay: curIsDay }];
  const segments = [];
  for (let i = 0; i < points.length - 1; i++) {
    segments.push({ start: points[i].ms, end: points[i + 1].ms, isDay: points[i].isDay });
  }
  return segments;
}

function buildDayNightBands(segments, xOf, padT, tempH) {
  return segments
    .map((seg) => {
      const x1 = xOf(seg.start);
      const x2 = xOf(seg.end);
      const cls = seg.isDay ? "chart-day-band" : "chart-night-band";
      return `<rect class="${cls}" x="${x1.toFixed(1)}" y="${padT}" width="${Math.max(1, x2 - x1).toFixed(1)}" height="${tempH}"/>`;
    })
    .join("");
}

function renderHourlyChart(snapshot) {
  const section = document.getElementById("hourly-chart-section");
  const wrap = document.getElementById("hourly-chart-wrap");
  const legendEl = document.getElementById("chart-legend");
  const readoutEl = document.getElementById("chart-hover-readout");
  const tz = fmtTz(snapshot);
  const hourly = (snapshot?.forecast?.open_meteo_hourly || []).slice(0, 48);

  if (hourly.length < 2) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");

  const times = hourly.map((p) => new Date(p.time_utc).getTime());
  const tMin = times[0];
  const tMax = times[times.length - 1];
  const tSpan = Math.max(tMax - tMin, 1);

  const displayTemps = hourly.map((p) =>
    p.temperature != null ? (state.unit === "imperial" ? cToF(p.temperature) : p.temperature) : null
  );
  const displayFeels = hourly.map((p) =>
    p.apparent_temperature != null
      ? state.unit === "imperial"
        ? cToF(p.apparent_temperature)
        : p.apparent_temperature
      : null
  );

  const allTemps = [...displayTemps, ...displayFeels].filter((v) => v != null);
  const rawMin = allTemps.length ? Math.min(...allTemps) : 0;
  const rawMax = allTemps.length ? Math.max(...allTemps) : 10;
  const padTemp = Math.max(3, (rawMax - rawMin) * 0.16);
  const yMin = Math.floor(rawMin - padTemp);
  const yMax = Math.ceil(rawMax + padTemp);
  const ySpan = Math.max(yMax - yMin, 1);

  // Separate snow vs liquid rain per hour (mm) + precip probability (%)
  const snowVals = hourly.map((p) => p.snowfall || 0);
  const rainVals = hourly.map((p) => ((p.snowfall || 0) > 0 ? 0 : p.precipitation || 0));
  const probVals = hourly.map((p) => p.precipitation_probability ?? null);
  const maxSnowMm = Math.max(0, ...snowVals);
  const maxRainMm = Math.max(0, ...rainVals);
  const hasSnow = maxSnowMm > 0;
  const hasRain = maxRainMm > 0;
  const hasAnyPrecip = hasSnow || hasRain;

  // Layout: Top Temperature Panel + Bottom Precip Panel + Sleek Wind Gust Ribbon
  const W = 920;
  const padL = 58;
  const padR = 56;
  const plotW = W - padL - padR;

  const xOf = (ms) => padL + ((ms - tMin) / tSpan) * plotW;

  // Alert colored regions (bands behind chart; single row of icons above astro rail)
  const alertRegions = collectChartAlertRegions(snapshot, tMin, tMax).sort(
    (a, b) => a.start - b.start || b.end - a.end
  );
  const alertIconSize = 22;
  const alertIconGap = 5;
  let prevIconRight = -Infinity;
  const alertIconMeta = alertRegions.map((r) => {
    const desiredX = Math.max(padL, xOf(r.start) + 2);
    const iconX = Math.min(W - alertIconSize - 4, Math.max(desiredX, prevIconRight + alertIconGap));
    prevIconRight = iconX + alertIconSize;
    return { r, iconX };
  });

  const padT = 44;
  const H = 342;
  const tempH = 162;
  const gapY = 20;
  const precipTop = padT + tempH + gapY;
  const precipH = 60;
  const precipBottom = precipTop + precipH;
  const windTop = precipBottom + 10;
  const windH = 11;
  const windBottom = windTop + windH;

  const yTempOf = (val) => padT + ((yMax - val) / ySpan) * tempH;
  const barW = Math.max(5, (plotW / hourly.length) * 0.72);

  // Warm daytime tint & cool nighttime tint transitioning at sunrise/sunset
  const dayNightSegments = buildDayNightSegments(snapshot, tMin, tMax);
  const dayNightBands = buildDayNightBands(dayNightSegments, xOf, padT, tempH);

  // Alert colored bands and single-line icons
  const alertColor = (kind) =>
    kind === "opportunity" ? "#16a34a" : kind === "advisory" ? "#d97706" : "#dc2626";
  const alertBands = alertRegions
    .map((r) => {
      const x1 = xOf(r.start);
      const x2 = xOf(r.end);
      const w = Math.max(4, x2 - x1);
      const cls =
        r.kind === "opportunity"
          ? "chart-alert-band-opportunity"
          : r.kind === "advisory"
            ? "chart-alert-band-advisory"
            : "chart-alert-band-hazard";
      const strokeColor = alertColor(r.kind);
      return `
        <rect class="${cls}" x="${x1.toFixed(1)}" y="${padT}" width="${w.toFixed(1)}" height="${tempH}"/>
        <line x1="${x1.toFixed(1)}" y1="${padT}" x2="${(x1 + w).toFixed(1)}" y2="${padT}" stroke="${strokeColor}" stroke-width="3"/>
      `;
    })
    .join("");
  const alertIconY = padT + 6;
  const alertLabels = alertIconMeta
    .map(({ r, iconX }) => {
      const strokeColor = alertColor(r.kind);
      const label = escapeHtml(r.label);
      const x = iconX.toFixed(1);
      return `
        <g>
          <title>${label}</title>
          <rect x="${(iconX - 1.5).toFixed(1)}" y="${alertIconY - 1.5}" width="${alertIconSize + 3}" height="${alertIconSize + 3}" rx="5" fill="none" stroke="${strokeColor}" stroke-width="1.5"/>
          <image href="${escapeHtml(r.icon)}" x="${x}" y="${alertIconY}" width="${alertIconSize}" height="${alertIconSize}" preserveAspectRatio="xMidYMid meet"/>
        </g>
      `;
    })
    .join("");

  // Sunrise / Sunset / Moonrise / Moonset emoji icons along top rail (no vertical dashed lines; day/night bands mark transitions)
  const astroMarkers = collectAstroMarkers(snapshot, tMin, tMax);
  let lastMarkerX = -999;
  const astroSvg = astroMarkers
    .map((m) => {
      const x = xOf(m.ms);
      const yGlyph = x - lastMarkerX < 32 ? padT - 23 : padT - 10;
      lastMarkerX = x;
      return astroMarkerGlyph(x, yGlyph, m.kind);
    })
    .join("");

  // Horizontal Y grid lines for Temperature panel
  const yTicks = 4;
  const gridLines = [];
  for (let i = 0; i <= yTicks; i++) {
    const val = yMin + (ySpan * i) / yTicks;
    const y = yTempOf(val);
    gridLines.push(`
      <line class="chart-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>
      <text class="chart-axis-text" x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end">${Math.round(val)}°</text>
    `);
  }

  // Freezing line (32°F / 0°C) if inside range
  const freezeVal = state.unit === "imperial" ? 32 : 0;
  const freezeLine =
    freezeVal > yMin && freezeVal < yMax
      ? `<line class="chart-freeze-line" x1="${padL}" y1="${yTempOf(freezeVal).toFixed(1)}" x2="${W - padR}" y2="${yTempOf(freezeVal).toFixed(1)}"/>`
      : "";

  // Build polyline paths for temp and feels-like
  const buildPath = (vals, yFn) => {
    let d = "";
    vals.forEach((v, i) => {
      if (v == null) return;
      const cmd = d === "" ? "M" : "L";
      d += `${cmd}${xOf(times[i]).toFixed(1)},${yFn(v).toFixed(1)} `;
    });
    return d.trim();
  };

  const feelsPath = buildPath(displayFeels, yTempOf);
  const tempPath = buildPath(displayTemps, yTempOf);

  // Dedicated Bottom Precipitation Panel (Snow bars + Rain bars + Precip % line)
  // Scale to max hourly precip (with sensible minimum scale so trace amounts don't look like blizzards)
  const precipDisplayMaxMm = Math.max(maxSnowMm, maxRainMm, state.unit === "imperial" ? 2.54 : 2.5);
  const yPrecipOf = (mm) => precipBottom - (mm / precipDisplayMaxMm) * (precipH - 12);
  const yProbOf = (pct) => precipBottom - (pct / 100) * (precipH - 12);

  const probPath = buildPath(probVals, yProbOf);
  const precipBars = [];
  const precipLabels = [];

  hourly.forEach((pt, i) => {
    const x = xOf(times[i]) - barW / 2;
    if (snowVals[i] > 0) {
      const y = Math.min(precipBottom - 4, yPrecipOf(snowVals[i]));
      const h = precipBottom - y;
      precipBars.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="#6ba3be"/>`
      );
      if (snowVals[i] === maxSnowMm && maxSnowMm > 0) {
        precipLabels.push(
          `<text class="chart-precip-label" x="${xOf(times[i]).toFixed(1)}" y="${Math.max(precipTop + 10, y - 3).toFixed(1)}" text-anchor="middle">&#10052; ${escapeHtml(fmtSnowfallMm(snowVals[i]))}</text>`
        );
      }
    } else if (rainVals[i] > 0) {
      const y = Math.min(precipBottom - 4, yPrecipOf(rainVals[i]));
      const h = precipBottom - y;
      precipBars.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="#2563eb"/>`
      );
      if (rainVals[i] === maxRainMm && maxRainMm > 0) {
        precipLabels.push(
          `<text class="chart-axis-text" x="${xOf(times[i]).toFixed(1)}" y="${Math.max(precipTop + 10, y - 3).toFixed(1)}" text-anchor="middle" fill="#2563eb">${escapeHtml(fmtPrecipMm(rainVals[i]))}</text>`
        );
      }
    }
  });

  // Compact Wind Gust color ribbon (color-coded per hour by NWS gust tier)
  const segW = plotW / Math.max(hourly.length - 1, 1);
  const windRibbon = `
    <text class="chart-axis-text" x="${padL - 7}" y="${(windTop + windH - 1).toFixed(1)}" text-anchor="end">Gusts</text>
    <rect x="${padL}" y="${windTop}" width="${plotW}" height="${windH}" rx="3" fill="var(--surface-alt)"/>
    ${hourly
      .map((pt, i) => {
        const wi = windGustInfo(pt.wind_gusts, pt.temperature);
        if (wi.barColor === "transparent") return "";
        const x = Math.max(padL, xOf(times[i]) - segW / 2);
        const w = Math.min(padL + plotW - x, segW + 0.5);
        return `<rect x="${x.toFixed(1)}" y="${windTop}" width="${Math.max(1, w).toFixed(1)}" height="${windH}" fill="${wi.barColor}" fill-opacity="0.82"/>`;
      })
      .join("")}
  `;

  const precipMaxLabel = state.unit === "imperial"
    ? `${mmToIn(precipDisplayMaxMm).toFixed(mmToIn(precipDisplayMaxMm) >= 1 ? 1 : 2)}"`
    : `${precipDisplayMaxMm.toFixed(1)}mm`;

  const precipPanelSvg = `
    <rect x="${padL}" y="${precipTop}" width="${plotW}" height="${precipH}" fill="var(--surface-alt)" fill-opacity="0.55" rx="3"/>
    <line class="chart-grid-line" x1="${padL}" y1="${precipTop}" x2="${W - padR}" y2="${precipTop}"/>
    <line class="chart-grid-line" x1="${padL}" y1="${precipBottom}" x2="${W - padR}" y2="${precipBottom}"/>
    <text class="chart-axis-text" x="${padL - 7}" y="${precipTop + 11}" text-anchor="end">${escapeHtml(precipMaxLabel)}</text>
    <text class="chart-axis-text" x="${padL - 7}" y="${precipBottom}" text-anchor="end">0</text>
    <text class="chart-axis-text" x="${W - padR + 6}" y="${precipTop + 11}" text-anchor="start">100%</text>
    <text class="chart-axis-text" x="${W - padR + 6}" y="${precipBottom}" text-anchor="start">0%</text>
    ${probPath ? `<path d="${probPath}" fill="none" stroke="#64748b" stroke-width="1.3" stroke-dasharray="3 3" stroke-opacity="0.75"/>` : ""}
    ${precipBars.join("")}
    ${precipLabels.slice(0, 2).join("")}
    ${!hasAnyPrecip ? `<text class="chart-axis-text" x="${(padL + plotW / 2).toFixed(1)}" y="${(precipTop + precipH / 2 + 4).toFixed(1)}" text-anchor="middle">No measurable snow or rain forecast in next 48h</text>` : ""}
  `;

  // X-axis ticks (every 6 hours + midnight day divider spanning both panels)
  const xTicks = [];
  let prevDay = localDateKey(hourly[0].time_utc, tz);
  hourly.forEach((pt, i) => {
    const hr = localHour(pt.time_utc, tz);
    const dk = localDateKey(pt.time_utc, tz);
    const x = xOf(times[i]);
    if (i > 0 && dk !== prevDay) {
      prevDay = dk;
      const { weekday, monthDay } = fmtDayHeader(dk, tz);
      xTicks.push(`
        <line class="chart-day-divider" x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${precipBottom}"/>
        <text class="chart-axis-text" x="${(x + 5).toFixed(1)}" y="${padT + 17}" font-weight="600">${escapeHtml(weekday)} ${escapeHtml(monthDay)}</text>
      `);
    }
    if (hr != null && hr % 6 === 0) {
      const label = hr === 0 ? "12a" : hr === 12 ? "12p" : hr < 12 ? `${hr}a` : `${hr - 12}p`;
      xTicks.push(
        `<text class="chart-axis-text" x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle">${label}</text>`
      );
    }
  });

  // Annotate each daytime high & overnight low aligned to sunrise/sunset bands
  // (first occurrence when flattened at rounded min/max; small post-sunrise/sunset lag buffer)
  const extremes = [];
  const pushHigh = (idx, val) => {
    const xMax = xOf(times[idx]);
    const yMaxPt = yTempOf(displayTemps[idx]);
    extremes.push(
      `<circle cx="${xMax.toFixed(1)}" cy="${yMaxPt.toFixed(1)}" r="4.5" fill="#ea580c"/>` +
        `<text class="chart-temp-label" x="${xMax.toFixed(1)}" y="${Math.max(padT + 18, yMaxPt - 10).toFixed(1)}" text-anchor="middle">${val}°</text>`
    );
  };
  const pushLow = (idx, val) => {
    const xMin = xOf(times[idx]);
    const yMinPt = yTempOf(displayTemps[idx]);
    extremes.push(
      `<circle cx="${xMin.toFixed(1)}" cy="${yMinPt.toFixed(1)}" r="4.5" fill="#2563eb"/>` +
        `<text class="chart-temp-label" x="${xMin.toFixed(1)}" y="${Math.min(padT + tempH - 4, yMinPt + 21).toFixed(1)}" text-anchor="middle">${val}°</text>`
    );
  };

  if (dayNightSegments.length) {
    const NIGHT_DAWN_LAG_MS = 90 * 60 * 1000; // overnight lows often bottom out just after sunrise
    const DAY_DUSK_LAG_MS = 60 * 60 * 1000;
    for (const seg of dayNightSegments) {
      let inSegCount = 0;
      for (let i = 0; i < hourly.length; i++) {
        if (displayTemps[i] == null) continue;
        if (times[i] >= seg.start && times[i] <= seg.end) inSegCount += 1;
      }
      if (inSegCount < 4) continue; // skip short partial stubs at the chart edges

      const lagMs = seg.isDay ? DAY_DUSK_LAG_MS : NIGHT_DAWN_LAG_MS;
      const searchEnd = seg.end < tMax ? Math.min(tMax, seg.end + lagMs) : seg.end;
      let bestIdx = -1;
      let bestVal = seg.isDay ? -Infinity : Infinity;
      for (let i = 0; i < hourly.length; i++) {
        if (displayTemps[i] == null) continue;
        if (times[i] < seg.start || times[i] > searchEnd) continue;
        const rv = Math.round(displayTemps[i]);
        if (seg.isDay ? rv > bestVal : rv < bestVal) {
          bestVal = rv;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        if (seg.isDay) pushHigh(bestIdx, bestVal);
        else pushLow(bestIdx, bestVal);
      }
    }
  } else {
    // Fallback when sunrise/sunset data is unavailable: bucket by local calendar day
    const dayBuckets = new Map();
    hourly.forEach((pt, i) => {
      const v = displayTemps[i];
      if (v == null) return;
      const rv = Math.round(v);
      const dk = localDateKey(pt.time_utc, tz);
      if (!dk) return;
      if (!dayBuckets.has(dk)) {
        dayBuckets.set(dk, { minIdx: i, maxIdx: i, minVal: rv, maxVal: rv, count: 0 });
      }
      const b = dayBuckets.get(dk);
      b.count += 1;
      if (rv < b.minVal) {
        b.minVal = rv;
        b.minIdx = i;
      }
      if (rv > b.maxVal) {
        b.maxVal = rv;
        b.maxIdx = i;
      }
    });
    for (const b of dayBuckets.values()) {
      if (b.count < 6) continue;
      pushHigh(b.maxIdx, b.maxVal);
      if (b.minIdx !== b.maxIdx) pushLow(b.minIdx, b.minVal);
    }
  }

  // Legend
  const legendItems = [
    `<span class="legend-item"><span class="legend-swatch" style="background:#ea580c"></span>${escapeHtml(t("chart.legend.temp"))}</span>`,
    `<span class="legend-item"><span class="legend-swatch is-dashed" style="color:#64748b"></span>${escapeHtml(t("chart.legend.feels"))}</span>`,
    `<span class="legend-item"><span class="legend-swatch is-bar" style="background:#6ba3be"></span>${escapeHtml(t("chart.legend.snow"))}</span>`,
    `<span class="legend-item"><span class="legend-swatch is-bar" style="background:#2563eb"></span>${escapeHtml(t("chart.legend.rain"))}</span>`,
    `<span class="legend-item"><span class="legend-swatch is-dashed" style="color:#64748b"></span>${escapeHtml(t("chart.legend.precipProb"))}</span>`,
  ];
  if (freezeVal > yMin && freezeVal < yMax) {
    legendItems.push(`<span class="legend-item"><span class="legend-swatch is-dashed" style="color:#3b82f6"></span>${freezeVal}°</span>`);
  }
  legendEl.innerHTML = legendItems.join("");

  wrap.innerHTML = `
    <svg id="meteogram-svg" class="meteogram-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(t("chart.ariaLabel"))}">
      ${dayNightBands}
      ${alertBands}
      ${gridLines.join("")}
      ${astroSvg}
      ${alertLabels}
      ${freezeLine}
      ${feelsPath ? `<path d="${feelsPath}" fill="none" stroke="#64748b" stroke-width="1.6" stroke-dasharray="4 4"/>` : ""}
      ${tempPath ? `<path d="${tempPath}" fill="none" stroke="#ea580c" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` : ""}
      ${extremes.join("")}
      ${precipPanelSvg}
      ${windRibbon}
      ${xTicks.join("")}
      <line id="chart-crosshair" x1="0" y1="${padT}" x2="0" y2="${windBottom}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 2" visibility="hidden"/>
      <circle id="chart-dot" cx="0" cy="0" r="4.5" fill="#ea580c" stroke="#ffffff" stroke-width="1.5" visibility="hidden"/>
      <rect id="chart-hit" x="${padL}" y="${padT}" width="${plotW}" height="${windBottom - padT}" fill="transparent" style="cursor:crosshair"/>
    </svg>
    <div class="gust-legend">
      <strong>${escapeHtml(t("chart.gusts.label"))}</strong>
      <span class="legend-item"><span class="legend-swatch is-bar" style="background:#fde047"></span>${escapeHtml(t("chart.gusts.breezy"))}</span>
      <span class="legend-item"><span class="legend-swatch is-bar" style="background:#d97706"></span>${escapeHtml(t("chart.gusts.gusty"))}</span>
      <span class="legend-item"><span class="legend-swatch is-bar" style="background:#ea580c"></span>${escapeHtml(t("chart.gusts.windy"))}</span>
      <span class="legend-item"><span class="legend-swatch is-bar" style="background:#dc2626"></span>${escapeHtml(t("chart.gusts.strong"))}</span>
    </div>
  `;

  // Wire hover / pointer readout
  const svg = document.getElementById("meteogram-svg");
  const hit = document.getElementById("chart-hit");
  const crosshair = document.getElementById("chart-crosshair");
  const dot = document.getElementById("chart-dot");
  const defaultReadout = `${t("chart.readout.default", {
    min: Math.round(rawMin),
    max: Math.round(rawMax),
    unit: state.unit === "imperial" ? "F" : "C",
  })}${hasSnow ? ` · ${t("chart.readout.totalSnow", { amount: fmtSnowfallMm(snowVals.reduce((a, b) => a + b, 0)) })}` : ""}`;
  readoutEl.textContent = defaultReadout;

  const updateHover = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const idx = Math.round(ratio * (hourly.length - 1));
    const pt = hourly[idx];
    const x = xOf(times[idx]);
    crosshair.setAttribute("x1", x.toFixed(1));
    crosshair.setAttribute("x2", x.toFixed(1));
    crosshair.setAttribute("visibility", "visible");
    if (displayTemps[idx] != null) {
      dot.setAttribute("cx", x.toFixed(1));
      dot.setAttribute("cy", yTempOf(displayTemps[idx]).toFixed(1));
      dot.setAttribute("visibility", "visible");
    }
    const ptWind = windGustInfo(pt.wind_gusts, pt.temperature);
    const windStr =
      pt.wind_speed != null
        ? `Wind ${fmtSpeed(pt.wind_speed)}${pt.wind_gusts != null ? ` (G ${fmtSpeed(pt.wind_gusts)}${ptWind.term ? ` · ${ptWind.term}` : ""})` : ""}`
        : null;
    const parts = [
      fmtDateTime(pt.time_utc, tz),
      `Temp ${fmtTemp(pt.temperature, 0)}`,
      pt.apparent_temperature != null ? `Feels ${fmtTemp(pt.apparent_temperature, 0)}` : null,
      pt.snowfall > 0 ? `Snow ${fmtSnowfallMm(pt.snowfall)}/hr` : null,
      pt.snowfall === 0 && pt.precipitation > 0 ? `Rain ${fmtPrecipMm(pt.precipitation)}/hr` : null,
      pt.precipitation_probability != null ? `Precip ${Math.round(pt.precipitation_probability)}%` : null,
      pt.cloud_cover != null ? `Clouds ${Math.round(pt.cloud_cover)}%` : null,
      windStr,
    ].filter(Boolean);
    readoutEl.textContent = parts.join(" · ");
  };

  hit.addEventListener("pointermove", (e) => updateHover(e.clientX));
  hit.addEventListener("pointerdown", (e) => updateHover(e.clientX));
  hit.addEventListener("pointerleave", () => {
    crosshair.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    readoutEl.textContent = defaultReadout;
  });
}

// ---------------------------------------------------------------------------
// Visual Left-to-Right Day/Night Forecast Tiles
// ---------------------------------------------------------------------------

function mean(arr) {
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function dominantCode(hourlySlice, fallbackCode) {
  if (!hourlySlice.length) return fallbackCode;
  // Prioritize most impactful weather code (storm > snow > mix > rain > fog > clouds > clear)
  const priority = (c) => {
    if (c == null) return 0;
    if (c >= 95) return 7;
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 6;
    if (c === 56 || c === 57 || c === 66 || c === 67) return 5;
    if ((c >= 51 && c <= 65) || (c >= 80 && c <= 82)) return 4;
    if (c === 45 || c === 48) return 3;
    if (c === 3) return 2;
    if (c === 1 || c === 2) return 1;
    return 0;
  };
  let best = fallbackCode;
  let bestScore = -1;
  for (const pt of hourlySlice) {
    const score = priority(pt.weather_code);
    if (score > bestScore) {
      bestScore = score;
      best = pt.weather_code;
    }
  }
  return best;
}

function findNightOpportunity(snapshot, dateStr, nightHours, nightCloudPct) {
  const tz = fmtTz(snapshot);
  const windows = snapshot?.astronomy?.upcoming_darkness_windows || [];
  const win = windows.find((w) => localDateKey(w.start_utc, tz) === dateStr);
  if (!win) return null;

  const wStart = new Date(win.start_utc).getTime();
  const wEnd = new Date(win.end_utc).getTime();

  // Check if a synthetic opportunity alert matches this night
  const synAlerts = snapshot?.alerts?.synthetic || [];
  for (const a of synAlerts) {
    if (alertToneForSynthetic(a) !== "opportunity") continue;
    if (a.valid_from_utc && localDateKey(a.valid_from_utc, tz) === dateStr) {
      if (a.category === "aurora") {
        const kp = a.metrics?.kp != null ? `Kp ${a.metrics.kp}` : "Active";
        const highIntensity =
          a.severity === "prime" || (a.metrics?.kp != null && a.metrics.kp >= 6) || (a.metrics?.g_scale != null && a.metrics.g_scale >= 2);
        return {
          type: "aurora",
          icon: highIntensity ? "aurora-night-red" : "aurora-night",
          pill: highIntensity ? "Strong Aurora" : "Aurora",
          primary: `Aurora (${kp})`,
          secondary: nightCloudPct != null ? `~${Math.round(nightCloudPct)}% clouds` : "Clear skies",
          isPrime: a.severity === "prime",
          accent: highIntensity ? "red" : "green",
        };
      }
      if (a.category === "meteor_shower") {
        return {
          type: "meteor",
          icon: "meteor-night",
          pill: a.severity === "prime" ? "Prime Meteors" : "Meteors",
          primary: a.title.replace(t("nightsky.stripViewingOpportunity"), "").replace(t("nightsky.stripViewing"), ""),
          secondary: nightCloudPct != null ? `~${Math.round(nightCloudPct)}% clouds` : "Clear skies",
          isPrime: a.severity === "prime",
          accent: a.severity === "prime" ? "green" : "blue",
        };
      }
    }
  }

  // Fallback check directly on dark-hour Kp forecast + clear skies
  const clearEnoughForAurora = nightCloudPct != null && nightCloudPct <= 40;
  if (clearEnoughForAurora && snapshot?.aurora?.kp_forecast) {
    let maxKp = 0;
    for (const pt of snapshot.aurora.kp_forecast) {
      const t0 = new Date(pt.time_utc).getTime();
      const t1 = t0 + 3 * 3600 * 1000;
      if (t0 < wEnd && t1 > wStart && pt.kp > maxKp) {
        maxKp = pt.kp;
      }
    }
    if (maxKp >= 5.0) {
      const highIntensity = maxKp >= 6.0 && nightCloudPct <= 25;
      return {
        type: "aurora",
        icon: highIntensity ? "aurora-night-red" : "aurora-night",
        pill: highIntensity ? "Strong Aurora" : "Aurora",
        primary: `Aurora (Kp ${maxKp.toFixed(1)})`,
        secondary: `~${Math.round(nightCloudPct)}% clouds`,
        isPrime: highIntensity,
        accent: highIntensity ? "red" : "green",
      };
    }
  }

  // Fallback check on meteor shower peak overlapping this night + clear skies
  const clearEnoughForMeteors = nightCloudPct != null && nightCloudPct <= 35;
  const moonPct = snapshot?.astronomy?.sun_moon?.moon_illumination_pct ?? 100;
  if (clearEnoughForMeteors && moonPct <= 50 && snapshot?.astronomy?.meteor_showers) {
    for (const s of snapshot.astronomy.meteor_showers) {
      if (s.zhr < 20 || !s.peak_utc) continue;
      const peakMs = new Date(s.peak_utc).getTime();
      const halfMs = (Math.max(s.peak_duration_hours || 12, 1) * 3600 * 1000) / 2;
      if (peakMs - halfMs <= wEnd && peakMs + halfMs >= wStart) {
        const isPrime = s.zhr >= 60 && nightCloudPct <= 20 && moonPct <= 25;
        return {
          type: "meteor",
          icon: "meteor-night",
          pill: isPrime ? "Prime Meteors" : "Meteors",
          primary: `${s.name} Peak`,
          secondary: `ZHR ~${s.zhr} · ${Math.round(nightCloudPct)}% clouds`,
          isPrime,
          accent: isPrime ? "green" : "blue",
        };
      }
    }
  }

  return null;
}

function renderVisualForecast(snapshot) {
  const tz = fmtTz(snapshot);
  const daily = snapshot?.forecast?.open_meteo_daily || [];
  const hourly = snapshot?.forecast?.open_meteo_hourly || [];
  const strip = document.getElementById("forecast-strip");

  if (!daily.length) {
    strip.innerHTML = `<div class="metric-detail">Forecast data unavailable.</div>`;
    return;
  }

  // Group hourly points by local date + day/night
  const byDate = new Map();
  for (const pt of hourly) {
    const dk = localDateKey(pt.time_utc, tz);
    const hr = localHour(pt.time_utc, tz);
    if (!dk || hr == null) continue;
    if (!byDate.has(dk)) byDate.set(dk, { day: [], night: [] });
    if (hr >= 6 && hr < 18) {
      byDate.get(dk).day.push(pt);
    } else if (hr >= 18) {
      byDate.get(dk).night.push(pt);
    } else {
      // Early morning (00-05) belongs to previous evening's night
      const prev = new Date(`${dk}T12:00:00Z`);
      prev.setUTCDate(prev.getUTCDate() - 1);
      const prevKey = prev.toISOString().slice(0, 10);
      if (!byDate.has(prevKey)) byDate.set(prevKey, { day: [], night: [] });
      byDate.get(prevKey).night.push(pt);
    }
  }

  const nowIso = snapshot?.meta?.generated_at_utc;
  const nowMs = nowIso ? new Date(nowIso).getTime() : Date.now();
  const nowDateKey = nowIso ? localDateKey(nowIso, tz) : null;
  const nowHr = nowIso ? localHour(nowIso, tz) : null;

  const cols = daily.map((day, idx) => {
    const { weekday, monthDay } = fmtDayHeader(day.date, tz);
    const label = idx === 0 ? "Today" : weekday;
    const buckets = byDate.get(day.date) || { day: [], night: [] };

    // Blank Today's day tile once daytime is over (past sunset), keeping Day/Night aligned top/bottom
    const sunsetMs = day.sunset_utc ? new Date(day.sunset_utc).getTime() : NaN;
    const isDayOver =
      idx === 0 &&
      (!Number.isNaN(sunsetMs)
        ? nowMs >= sunsetMs
        : nowDateKey === day.date && nowHr != null && nowHr >= 18);

    // --- DAY TILE ---
    const daySnowMm = buckets.day.length
      ? buckets.day.reduce((s, p) => s + (p.snowfall || 0), 0)
      : day.snowfall_sum || 0;
    const dayPrecipMm = buckets.day.length
      ? buckets.day.reduce((s, p) => s + (p.precipitation || 0), 0)
      : day.precipitation_sum || 0;
    const dayCode = dominantCode(buckets.day, day.weather_code);
    const dayIcon = iconPath(`${wmoToIconBase(dayCode, daySnowMm, dayPrecipMm)}-day`);
    const daySnowLabel = fmtSnowfallMm(daySnowMm);
    const dayPrimary = wmoShortLabel(dayCode);
    const dayGustsMax = buckets.day.length
      ? Math.max(0, ...buckets.day.map((p) => p.wind_gusts || 0))
      : day.wind_gusts_max || 0;
    const dayWindInfo = windGustInfo(dayGustsMax, day.temperature_max);
    const daySecParts = [];
    if (daySnowLabel) {
      daySecParts.push(`Snow ${daySnowLabel}`);
    } else if (dayPrecipMm >= 0.5) {
      daySecParts.push(`Rain ${fmtPrecipMm(dayPrecipMm)}`);
    } else if (day.precipitation_probability_max != null && day.precipitation_probability_max >= 20) {
      daySecParts.push(`${Math.round(day.precipitation_probability_max)}% precip`);
    }
    const dayWindHtml =
      dayWindInfo.mph >= 20
        ? `<span class="${dayWindInfo.cls}">${escapeHtml(dayWindInfo.term)} ${escapeHtml(fmtSpeed(dayGustsMax))}</span>`
        : "";
    const daySecondaryHtml = [escapeHtml(daySecParts.join(" · ")), dayWindHtml].filter(Boolean).join(" · ") || "—";

    // --- NIGHT TILE ---
    const nightSnowMm = buckets.night.length
      ? buckets.night.reduce((s, p) => s + (p.snowfall || 0), 0)
      : 0;
    const nightPrecipMm = buckets.night.length
      ? buckets.night.reduce((s, p) => s + (p.precipitation || 0), 0)
      : 0;
    const nightCloudPct = mean(buckets.night.map((p) => p.cloud_cover).filter((v) => v != null));
    const opportunity = findNightOpportunity(snapshot, day.date, buckets.night, nightCloudPct);

    let nightIcon;
    let nightPrimary;
    let nightSecondary;
    let nightOppClass = "";
    let nightOppPill = "";
    const nightSnowLabel = fmtSnowfallMm(nightSnowMm);

    if (opportunity) {
      nightIcon = iconPath(opportunity.icon);
      nightPrimary = opportunity.primary;
      nightSecondary = opportunity.secondary;
      nightOppClass =
        opportunity.accent === "red"
          ? "is-opportunity-red"
          : opportunity.accent === "green"
            ? "is-opportunity"
            : "is-opportunity-blue";
      nightOppPill = `<span class="wx-opp-pill">${escapeHtml(opportunity.pill)}</span>`;
    } else {
      const nightCode = dominantCode(buckets.night, day.weather_code);
      nightIcon = iconPath(`${wmoToIconBase(nightCode, nightSnowMm, nightPrecipMm)}-night`);
      nightPrimary = wmoShortLabel(nightCode);
      if (nightSnowLabel) {
        nightSecondary = `Snow ${nightSnowLabel}`;
      } else if (nightPrecipMm >= 0.5) {
        nightSecondary = `Rain ${fmtPrecipMm(nightPrecipMm)}`;
      } else if (nightCloudPct != null) {
        nightSecondary = `Clouds ${Math.round(nightCloudPct)}%`;
      } else {
        nightSecondary = `Low ${fmtTempShort(day.temperature_min)}`;
      }
    }

    const dayTileHtml = isDayOver
      ? `
        <div class="wx-tile is-day is-blank" aria-hidden="true">
          <div class="wx-art-wrap"></div>
          <div class="wx-tile-caption">
            <span class="wx-tile-primary">&nbsp;</span>
            <span class="wx-tile-secondary">&nbsp;</span>
          </div>
        </div>`
      : `
        <article class="wx-tile is-day">
          <div class="wx-art-wrap">
            <img class="wx-art" src="${dayIcon}" alt="${escapeHtml(dayPrimary)}">
            <span class="wx-temp-overlay">${fmtTempShort(day.temperature_max)}</span>
            ${daySnowLabel ? `<span class="wx-snow-pill">&#10052; ${escapeHtml(daySnowLabel)}</span>` : ""}
          </div>
          <div class="wx-tile-caption">
            <span class="wx-tile-primary">${escapeHtml(dayPrimary)}</span>
            <span class="wx-tile-secondary">${daySecondaryHtml}</span>
          </div>
        </article>`;

    return `
      <div class="day-col">
        <div class="day-col-head">${escapeHtml(label)}<span class="day-col-date">${escapeHtml(monthDay)}</span></div>

        ${dayTileHtml}

        <article class="wx-tile is-night ${nightOppClass}">
          <div class="wx-art-wrap">
            <img class="wx-art" src="${nightIcon}" alt="${escapeHtml(nightPrimary)}">
            ${nightOppPill}
            <span class="wx-temp-overlay">${fmtTempShort(day.temperature_min)}</span>
            ${nightSnowLabel && !opportunity ? `<span class="wx-snow-pill">&#10052; ${escapeHtml(nightSnowLabel)}</span>` : ""}
          </div>
          <div class="wx-tile-caption">
            <span class="wx-tile-primary">${escapeHtml(nightPrimary)}</span>
            <span class="wx-tile-secondary">${escapeHtml(nightSecondary)}</span>
          </div>
        </article>
      </div>
    `;
  });

  strip.innerHTML = cols.join("");
}

// ---------------------------------------------------------------------------
// Snowpack (SNOTEL Observed / Past)
// ---------------------------------------------------------------------------

function renderSnowpack(snapshot) {
  const section = document.getElementById("snowpack-section");
  const sp = snapshot?.snowpack;
  if (!sp?.snotel_current) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");
  const tz = fmtTz(snapshot);
  const cur = sp.snotel_current;
  const d = sp.deltas || {};
  const hist = sp.historical_comparison;

  const cards = [
    {
      label: "Snow Depth",
      value: fmtSnowDepth(cur.snow_depth),
      detail: `24h: ${fmtSnowDepth(d.snow_depth_24h, true)} · 72h: ${fmtSnowDepth(d.snow_depth_72h, true)}`,
    },
    {
      label: "Snow Water Equiv",
      value: fmtPrecipMm(cur.swe),
      detail: `24h: ${fmtPrecipMm(d.swe_24h, true)} · 72h: ${fmtPrecipMm(d.swe_72h, true)}`,
    },
    {
      label: "Recent Precip",
      value: fmtPrecipMm(d.precip_24h),
      detail: `48h: ${fmtPrecipMm(d.precip_48h)} · 72h: ${fmtPrecipMm(d.precip_72h)}`,
    },
    {
      label: "Water Year Precip",
      value: fmtPrecipMm(cur.water_year_precip),
      detail: `Station ${cur.station_triplet}`,
    },
  ];

  if (hist?.snow_depth?.percent_of_median != null) {
    cards.push({
      label: "Depth vs Median",
      value: `${Math.round(hist.snow_depth.percent_of_median)}%`,
      detail: `Median ${fmtSnowDepth(hist.snow_depth.median)} (${hist.sample_years} yrs)`,
    });
  }
  if (hist?.swe?.percent_of_median != null) {
    cards.push({
      label: "SWE vs Median",
      value: `${Math.round(hist.swe.percent_of_median)}%`,
      detail: `Median ${fmtPrecipMm(hist.swe.median)}`,
    });
  }

  section.innerHTML = `
    <div class="section-head">
      <h2>Observed Snowpack (SNOTEL)</h2>
      <span class="section-sub">${escapeHtml(cur.station_triplet)} &middot; Observed ${fmtDateTime(cur.observed_at_utc, tz)}</span>
    </div>
    <div class="snowpack-grid">
      ${cards
        .map(
          (c) => `
        <div class="metric-box">
          <div class="metric-label"><span>${escapeHtml(c.label)}</span></div>
          <div class="metric-value">${c.valueHtml || escapeHtml(c.value)}</div>
          <div class="metric-detail">${escapeHtml(c.detail)}</div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Detailed Tabular Forecast & Night Sky View
// ---------------------------------------------------------------------------

function renderDailyTable(snapshot) {
  const tz = fmtTz(snapshot);
  const daily = snapshot?.forecast?.open_meteo_daily || [];
  const panel = document.getElementById("tab-panel-daily");
  if (!daily.length) {
    panel.innerHTML = `<p class="metric-detail">No daily forecast available.</p>`;
    return;
  }

  panel.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Day</th>
            <th>Condition</th>
            <th>High / Low</th>
            <th>Projected Snow</th>
            <th>Liquid Precip</th>
            <th>Precip %</th>
            <th>Wind / Gusts</th>
            <th>UV Max</th>
            <th>Sun</th>
          </tr>
        </thead>
        <tbody>
          ${daily
            .map((d, idx) => {
              const { weekday, monthDay } = fmtDayHeader(d.date, tz);
              const snow = fmtSnowfallMm(d.snowfall_sum);
              const wi = windGustInfo(d.wind_gusts_max, d.temperature_max);
              return `
              <tr class="${snow ? "row-highlight" : ""}">
                <td><strong>${idx === 0 ? "Today" : escapeHtml(weekday)}</strong> ${escapeHtml(monthDay)}</td>
                <td>${escapeHtml(wmoShortLabel(d.weather_code))}</td>
                <td><strong>${fmtTempShort(d.temperature_max)}</strong> / ${fmtTempShort(d.temperature_min)}</td>
                <td>${snow ? `<strong>${escapeHtml(snow)}</strong>` : "—"}</td>
                <td>${d.precipitation_sum > 0 ? fmtPrecipMm(d.precipitation_sum) : "—"}</td>
                <td>${d.precipitation_probability_max != null ? `${Math.round(d.precipitation_probability_max)}%` : "—"}</td>
                <td class="${wi.cls}">${fmtSpeed(d.wind_speed_max)} / ${fmtSpeed(d.wind_gusts_max)}${wi.term ? ` (${escapeHtml(wi.term)})` : ""}</td>
                <td>${d.uv_index_max != null ? d.uv_index_max.toFixed(1) : "—"}</td>
                <td>${fmtTime(d.sunrise_utc, tz)} – ${fmtTime(d.sunset_utc, tz)}</td>
              </tr>
            `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderHourlyTable(snapshot) {
  const tz = fmtTz(snapshot);
  const hourly = snapshot?.forecast?.open_meteo_hourly || [];
  const panel = document.getElementById("tab-panel-hourly");
  if (!hourly.length) {
    panel.innerHTML = `<p class="metric-detail">No hourly forecast available.</p>`;
    return;
  }

  panel.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Condition</th>
            <th>Temp</th>
            <th>Feels</th>
            <th>Cloud</th>
            <th>Snow</th>
            <th>Precip</th>
            <th>Wind / Gusts</th>
            <th>Freeze Lvl (w/ precip)</th>
          </tr>
        </thead>
        <tbody>
          ${hourly
            .map((pt) => {
              const snow = fmtSnowfallMm(pt.snowfall);
              const hasPrecip = (pt.snowfall || 0) > 0 || (pt.precipitation || 0) > 0;
              const wi = windGustInfo(pt.wind_gusts, pt.temperature);
              return `
              <tr class="${snow ? "row-highlight" : ""}">
                <td>${fmtDateTime(pt.time_utc, tz)}</td>
                <td>${escapeHtml(wmoShortLabel(pt.weather_code))}</td>
                <td><strong>${fmtTempShort(pt.temperature)}</strong></td>
                <td>${fmtTempShort(pt.apparent_temperature)}</td>
                <td>${pt.cloud_cover != null ? `${Math.round(pt.cloud_cover)}%` : "—"}</td>
                <td>${snow ? `<strong>${escapeHtml(snow)}</strong>` : "—"}</td>
                <td>${pt.precipitation > 0 ? fmtPrecipMm(pt.precipitation) : "—"}</td>
                <td class="${wi.cls}">${fmtSpeed(pt.wind_speed)} / ${fmtSpeed(pt.wind_gusts)}${wi.term ? ` (${escapeHtml(wi.term)})` : ""}</td>
                <td>${hasPrecip && pt.freezing_level_height != null ? fmtElev(pt.freezing_level_height) : "—"}</td>
              </tr>
            `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderNwsZones(snapshot) {
  const tz = fmtTz(snapshot);
  const zones = snapshot?.forecast?.nws_zones || {};
  const zoneIds = Object.keys(zones).sort();
  const panel = document.getElementById("tab-panel-nws");
  const nwsTabBtn = document.querySelector('.tab-btn[data-tab="nws"]');
  const nwsDisabled =
    zoneIds.length === 0 &&
    !(snapshot?.location?.nws_snow_zones?.length > 0) &&
    snapshot?.source_status?.nws?.status === "disabled";

  if (nwsTabBtn) {
    nwsTabBtn.classList.toggle("hidden", nwsDisabled);
    if (nwsDisabled && state.activeTab === "nws") {
      setTab("daily");
    }
  }

  if (!zoneIds.length) {
    panel.innerHTML = `<p class="metric-detail">No NWS zone forecasts configured or available.</p>`;
    return;
  }

  panel.innerHTML = `
    <div class="nws-zones-grid">
      ${zoneIds
        .map((id) => {
          const z = zones[id];
          return `
          <div class="zone-box">
            <div class="zone-box-head">
              <span>${escapeHtml(z.zone_id)}${z.zone_name ? ` — ${escapeHtml(z.zone_name)}` : ""}${z.forecast_office ? ` (${escapeHtml(z.forecast_office)})` : ""}</span>
              <span class="section-sub">${z.updated_at_utc ? `Updated ${fmtDateTime(z.updated_at_utc, tz)}` : ""}</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <tbody>
                  ${(z.periods || [])
                    .slice(0, 8)
                    .map((p) => {
                      const acc = (p.snow_accumulation_mentions || []).join("; ");
                      return `
                      <tr>
                        <td><strong>${escapeHtml(p.name || `Period ${p.number}`)}</strong></td>
                        <td class="wrap-cell">
                          ${escapeHtml(p.detailed_forecast || "—")}
                          ${acc ? `<div style="margin-top:0.25rem"><span class="badge badge-blue">${escapeHtml(acc)}</span></div>` : ""}
                        </td>
                      </tr>
                    `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        `;
        })
        .join("")}
    </div>
  `;
}

function renderNightSkyTab(snapshot) {
  const tz = fmtTz(snapshot);
  const panel = document.getElementById("tab-panel-nightsky");
  const aurora = snapshot?.aurora;
  const astro = snapshot?.astronomy;
  const hourly = snapshot?.forecast?.open_meteo_hourly || [];

  if (!aurora && !astro) {
    panel.innerHTML = `<p class="metric-detail">Astronomy and aurora data disabled or unavailable.</p>`;
    return;
  }

  const sm = astro?.sun_moon;
  const dw = sm?.darkness_window;
  const sw = aurora?.solar_wind;
  const ov = aurora?.ovation;

  const summaryCards = [
    {
      label: "Tonight's Darkness",
      value: dw ? `${fmtTime(dw.start_utc, tz)} – ${fmtTime(dw.end_utc, tz)}` : "—",
      detail: dw ? `${dw.kind} twilight` : "No darkness window",
    },
    {
      label: "Moon",
      value: sm ? `${Math.round(sm.moon_illumination_pct)}%` : "—",
      detail: sm?.moon_phase_name || "",
    },
    {
      label: "Observed Kp",
      valueHtml:
        aurora?.observed_kp != null
          ? `<span class="${kpStyle(aurora.observed_kp).cls}">Kp ${aurora.observed_kp.toFixed(1)}</span>`
          : "—",
      detail: aurora?.forecast_kp_max != null ? `72h max: Kp ${aurora.forecast_kp_max.toFixed(1)}` : "",
    },
    {
      label: "OVATION Aurora",
      value: ov ? `${ov.overhead_probability ?? "—"}% / ${ov.north_horizon_max_probability ?? "—"}%` : "—",
      detail: "Overhead / North horizon",
    },
    {
      label: "Solar Wind",
      value: sw?.bz_gsm_nt != null ? `Bz ${sw.bz_gsm_nt.toFixed(1)} nT` : "—",
      detail: sw?.speed_kms != null ? `${Math.round(sw.speed_kms)} km/s (${sw.source || "SWPC"})` : "",
    },
  ];

  // Pair dark-hour Kp forecast bins with Open-Meteo hourly cloud cover (dark hours only)
  let prevKpHour = null;
  const kpRows = (aurora?.kp_forecast || [])
    .filter((pt) => pt.in_darkness !== false)
    .map((pt) => {
    const t0 = new Date(pt.time_utc).getTime();
    const t1 = t0 + 3 * 3600 * 1000;
    const curHr = localHour(pt.time_utc, tz);
    const isNewNight = prevKpHour != null && curHr != null && prevKpHour < 12 && curHr >= 12;
    prevKpHour = curHr;
    const clouds = hourly
      .filter((h) => {
        const ht = new Date(h.time_utc).getTime();
        return ht >= t0 && ht < t1 && h.cloud_cover != null;
      })
      .map((h) => h.cloud_cover);
    const avgCloud = mean(clouds);
    const ks = kpStyle(pt.kp);
    const barWidth = Math.min(100, Math.round((pt.kp / 9) * 100));
    const rowClasses = [
      pt.in_darkness && pt.kp >= 5 ? "row-highlight" : "",
      isNewNight ? "night-sep" : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `
      <tr class="${rowClasses}">
        <td>${fmtDateTime(pt.time_utc, tz)}</td>
        <td>
          <span class="kp-bar-wrap">
            <strong class="${ks.cls}">${pt.kp.toFixed(1)}</strong>
            <span class="kp-bar ${ks.barCls}" style="width:${barWidth}px"></span>
          </span>
        </td>
        <td>${avgCloud != null ? `${Math.round(avgCloud)}%` : "—"}</td>
        <td>${pt.noaa_scale ? escapeHtml(pt.noaa_scale) : "—"}</td>
      </tr>
    `;
  });

  const showers = astro?.meteor_showers || [];
  const showerRows = showers.map((s) => {
    const peakStr = s.peak_utc ? fmtDateTime(s.peak_utc, tz) : s.peak_date;
    const darkBadge =
      s.peak_occurs_in_darkness === true
        ? `<span class="badge badge-ok">Dark Peak</span>`
        : s.peak_occurs_in_darkness === false
          ? `<span class="badge badge-muted">Daylight Peak</span>`
          : "—";
    return `
      <tr class="${s.peak_occurs_in_darkness ? "row-highlight" : ""}">
        <td><strong>${escapeHtml(s.name)}</strong> (${escapeHtml(s.code)})</td>
        <td>${escapeHtml(peakStr)}</td>
        <td>${darkBadge}</td>
        <td>~${escapeHtml(s.zhr)}/hr</td>
        <td>${escapeHtml(s.moon_interference)} (${Math.round(s.moon_illumination_pct)}%)</td>
        <td class="wrap-cell">
          ${escapeHtml(s.viewing_note)}
          ${
            s.details_url
              ? ` <a href="${escapeHtml(s.details_url)}" target="_blank" rel="noopener noreferrer">Details &rarr;</a>`
              : ""
          }
        </td>
      </tr>
    `;
  });

  // Build 3-night left-to-right Aurora & Meteor strip (dark hours only)
  const windows3 = (astro?.upcoming_darkness_windows || []).slice(0, 3);
  const nightStripCards = windows3.map((win, idx) => {
    const wStart = new Date(win.start_utc).getTime();
    const wEnd = new Date(win.end_utc).getTime();
    const dk = localDateKey(win.start_utc, tz);
    const { weekday, monthDay } = dk ? fmtDayHeader(dk, tz) : { weekday: `Night ${idx + 1}`, monthDay: "" };
    const nightTitle = idx === 0 ? "Tonight" : `${weekday} Night`;

    // Peak Kp during dark hours only
    let peakPt = null;
    for (const pt of aurora?.kp_forecast || []) {
      const t0 = new Date(pt.time_utc).getTime();
      const t1 = t0 + 3 * 3600 * 1000;
      if (t0 < wEnd && t1 > wStart) {
        if (!peakPt || pt.kp > peakPt.kp) peakPt = pt;
      }
    }
    const ks = kpStyle(peakPt?.kp ?? null);

    // Nighttime cloud cover (when inside 48h hourly forecast)
    const nightClouds = hourly
      .filter((h) => {
        const ht = new Date(h.time_utc).getTime();
        return ht >= wStart && ht <= wEnd && h.cloud_cover != null;
      })
      .map((h) => h.cloud_cover);
    const avgCloud = mean(nightClouds);

    // Meteor showers peaking/overlapping this night's dark hours
    const nightShowers = (astro?.meteor_showers || []).filter((s) => {
      if (s.peak_utc) {
        const peakMs = new Date(s.peak_utc).getTime();
        const halfMs = (Math.max(s.peak_duration_hours || 12, 1) * 3600 * 1000) / 2;
        return peakMs - halfMs <= wEnd && peakMs + halfMs >= wStart;
      }
      return dk && s.peak_date === dk;
    });

    const isHighlight = (peakPt && peakPt.kp >= 5) || nightShowers.length > 0;
    const peakText = peakPt
      ? `<span class="${ks.cls}">Kp ${peakPt.kp.toFixed(1)}</span> <span class="section-sub">at ${fmtTime(peakPt.time_utc, tz, { hour: "numeric" })}</span>`
      : `<span class="section-sub">No Kp forecast</span>`;

    const meteorHtml = nightShowers
      .map(
        (s) => `
        <div class="night-meteor-pill">
          <strong>&#9733; ${escapeHtml(s.name)}</strong> (ZHR ~${escapeHtml(s.zhr)})
          ${s.details_url ? `<a href="${escapeHtml(s.details_url)}" target="_blank" rel="noopener noreferrer">&rarr;</a>` : ""}
        </div>
      `
      )
      .join("");

    return `
      <article class="night-card ${isHighlight ? "is-highlight" : ""}">
        <div class="night-card-head">
          <strong>${escapeHtml(nightTitle)}</strong>
          <span class="section-sub">${escapeHtml(monthDay)}</span>
        </div>
        <div class="night-card-window">${fmtTime(win.start_utc, tz)} – ${fmtTime(win.end_utc, tz)}</div>
        <div class="night-card-kp">${peakText}</div>
        <div class="night-card-meta">
          <span class="badge ${peakPt && peakPt.kp >= 5 ? "badge-ok" : "badge-muted"}">${escapeHtml(ks.label)}</span>
          ${avgCloud != null ? `<span class="section-sub">~${Math.round(avgCloud)}% clouds</span>` : ""}
        </div>
        ${meteorHtml}
      </article>
    `;
  });

  panel.innerHTML = `
    ${
      nightStripCards.length
        ? `<h3 class="sub-heading" style="margin-top:0">Next 3 Nights (Dark Hours)</h3>
           <div class="three-night-strip">${nightStripCards.join("")}</div>`
        : ""
    }
    <div class="nightsky-grid">
      ${summaryCards
        .map(
          (c) => `
        <div class="metric-box">
          <div class="metric-label"><span>${escapeHtml(c.label)}</span></div>
          <div class="metric-value">${c.valueHtml || escapeHtml(c.value)}</div>
          <div class="metric-detail">${escapeHtml(c.detail)}</div>
        </div>
      `
        )
        .join("")}
    </div>

    <h3 class="sub-heading">Meteor Showers (Active &amp; Upcoming)</h3>
    ${
      showerRows.length
        ? `<div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Shower</th>
                  <th>Peak (Local)</th>
                  <th>Darkness</th>
                  <th>ZHR</th>
                  <th>Moon</th>
                  <th>Notes &amp; Link</th>
                </tr>
              </thead>
              <tbody>${showerRows.join("")}</tbody>
            </table>
          </div>`
        : `<p class="metric-detail">No major meteor showers active or upcoming in the next 14 days.</p>`
    }

    <h3 class="sub-heading">3-Day Kp Forecast &amp; Cloud Cover (Dark Hours)</h3>
    ${
      kpRows.length
        ? `<div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>3h Window (Local)</th>
                  <th>Kp</th>
                  <th>Cloud Cover</th>
                  <th>G-Scale</th>
                </tr>
              </thead>
              <tbody>${kpRows.join("")}</tbody>
            </table>
          </div>`
        : `<p class="metric-detail">No Kp forecast points available.</p>`
    }
  `;
}

// ---------------------------------------------------------------------------
// Footer
// ---------------------------------------------------------------------------

function renderFooter(snapshot) {
  const sources = snapshot?.source_status || {};
  const pills = Object.entries(sources)
    .filter(([, info]) => info && info.status !== "disabled")
    .map(([name, info]) => {
      const cls =
        info.status === "ok"
          ? "badge-ok"
          : info.status === "offline"
            ? "badge-err"
            : "badge-warn";
      return `<span class="badge ${cls}" title="${escapeHtml(info.error || info.status)}">${escapeHtml(name)}: ${escapeHtml(info.status)}</span>`;
    })
    .join("");

  document.getElementById("footer-status").innerHTML = `
    <div class="status-pills">${pills}</div>
    <span>Schema v${escapeHtml(snapshot.schema_version)} &middot; Cadence ${escapeHtml(snapshot.meta.cadence_minutes)}m &middot; <a href="./about.html">About</a> &middot; <a href="./LICENSE">GPL-3.0</a></span>
  `;
}

// ---------------------------------------------------------------------------
// Render Orchestration & Event Wiring
// ---------------------------------------------------------------------------

function renderAll() {
  if (!state.snapshot) return;
  renderHeader(state.snapshot);
  renderAlerts(state.snapshot);
  renderCurrent(state.snapshot);
  renderHourlyChart(state.snapshot);
  renderVisualForecast(state.snapshot);
  renderSnowpack(state.snapshot);
  renderDailyTable(state.snapshot);
  renderHourlyTable(state.snapshot);
  renderNwsZones(state.snapshot);
  renderNightSkyTab(state.snapshot);
  renderFooter(state.snapshot);
}

function setUnit(unit) {
  state.unit = unit;
  localStorage.setItem(UNIT_STORAGE_KEY, unit);
  document.getElementById("unit-imperial").classList.toggle("active", unit === "imperial");
  document.getElementById("unit-metric").classList.toggle("active", unit === "metric");
  renderAll();
}

function setTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== `tab-panel-${tab}`);
  });
}

function wireControls() {
  document.getElementById("unit-imperial").addEventListener("click", () => setUnit("imperial"));
  document.getElementById("unit-metric").addEventListener("click", () => setUnit("metric"));

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab));
  });

  const errorBtn = document.getElementById("error-toggle-btn");
  const errorPanel = document.getElementById("error-panel");
  const closeBtn = document.getElementById("error-close-btn");

  const togglePanel = (force) => {
    const open = force !== undefined ? force : errorPanel.classList.contains("hidden");
    errorPanel.classList.toggle("hidden", !open);
    errorBtn.setAttribute("aria-expanded", String(open));
  };

  errorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePanel();
  });
  closeBtn.addEventListener("click", () => togglePanel(false));
  document.addEventListener("click", (e) => {
    if (!errorPanel.classList.contains("hidden") && !errorPanel.contains(e.target) && e.target !== errorBtn) {
      togglePanel(false);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") togglePanel(false);
  });

  // Apply initial unit button state
  document.getElementById("unit-imperial").classList.toggle("active", state.unit === "imperial");
  document.getElementById("unit-metric").classList.toggle("active", state.unit === "metric");
}

async function loadSnapshot() {
  const seq = ++state.loadSeq;
  const srcUrl = state.srcUrl;
  const refreshBtn = document.getElementById("refresh-btn");
  refreshBtn?.classList.add("is-loading");
  try {
    const resp = await fetch(srcUrl, { cache: "no-cache" });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} fetching ${srcUrl}`);
    }
    const data = await resp.json();
    if (seq !== state.loadSeq) return;
    state.snapshot = data;
    state.lastFetchMs = Date.now();
    document.getElementById("load-error").classList.add("hidden");
    document.getElementById("current-section").classList.remove("hidden");
    renderAll();
  } catch (err) {
    if (seq !== state.loadSeq) return;
    const errEl = document.getElementById("load-error");
    errEl.textContent = `Could not load weather snapshot (${srcUrl}): ${err.message}`;
    errEl.classList.remove("hidden");
    if (!state.snapshot) {
      document.getElementById("current-section").classList.add("hidden");
    }
  } finally {
    if (seq === state.loadSeq) {
      refreshBtn?.classList.remove("is-loading");
    }
  }
}

function resolveSiteUrl(manifestUrl, file) {
  return new URL(file, new URL(manifestUrl, window.location.href)).href;
}

async function tryFetchManifest(url) {
  try {
    const resp = await fetch(url, { cache: "no-cache" });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (
      !Array.isArray(data?.sites) ||
      data.sites.length === 0 ||
      !data.sites.every((s) => s && typeof s.id === "string" && typeof s.file === "string")
    ) {
      return null;
    }
    return { manifestUrl: url, sites: data.sites };
  } catch {
    return null;
  }
}

async function discoverManifest(explicitManifestUrl) {
  if (explicitManifestUrl) {
    return tryFetchManifest(explicitManifestUrl);
  }
  for (const candidate of DEFAULT_MANIFEST_CANDIDATES) {
    const found = await tryFetchManifest(candidate);
    if (found) return found;
  }
  return null;
}

function renderSiteSelector() {
  const wrap = document.getElementById("site-picker-wrap");
  const select = document.getElementById("site-select");
  if (!wrap || !select) return;

  if (state.explicitSrc || state.sites.length <= 1) {
    wrap.classList.add("hidden");
    return;
  }

  select.innerHTML = state.sites
    .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name || s.id)}</option>`)
    .join("");
  if (state.activeSiteId) {
    select.value = state.activeSiteId;
  }
  wrap.classList.remove("hidden");
}

function syncSiteQueryParam(siteId, { push = false } = {}) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("site") === siteId) return;
  url.searchParams.set("site", siteId);
  if (push) {
    window.history.pushState({ siteId }, "", url.toString());
  } else {
    window.history.replaceState({ siteId }, "", url.toString());
  }
}

async function selectSite(siteId, { historyMode = "replace", persist = true } = {}) {
  const site = state.sites.find((s) => s.id === siteId) || state.sites[0];
  if (!site || !state.manifestUrl) return;
  state.activeSiteId = site.id;
  state.srcUrl = resolveSiteUrl(state.manifestUrl, site.file);
  if (persist) {
    localStorage.setItem(SITE_STORAGE_KEY, site.id);
  }
  if (historyMode === "push") {
    syncSiteQueryParam(site.id, { push: true });
  } else if (historyMode === "replace") {
    syncSiteQueryParam(site.id, { push: false });
  }
  const select = document.getElementById("site-select");
  if (select) select.value = site.id;
  await loadSnapshot();
}

async function refreshData() {
  if (state.manifestUrl && !state.explicitSrc) {
    const refreshed = await tryFetchManifest(state.manifestUrl);
    if (refreshed) {
      state.sites = refreshed.sites;
      const current = state.sites.find((s) => s.id === state.activeSiteId) || state.sites[0];
      if (current) {
        state.activeSiteId = current.id;
        state.srcUrl = resolveSiteUrl(state.manifestUrl, current.file);
      }
      renderSiteSelector();
    }
  }
  await loadSnapshot();
}

async function init() {
  wireControls();
  const params = new URLSearchParams(window.location.search);
  const explicitSrc = params.get("src");
  const explicitManifest = params.get("manifest");
  const requestedSite = params.get("site");

  document.getElementById("site-select")?.addEventListener("change", (e) => {
    selectSite(e.target.value, { historyMode: "push", persist: true });
  });

  window.addEventListener("popstate", () => {
    if (!state.manifestUrl || state.explicitSrc || !state.sites.length) return;
    const siteParam = new URLSearchParams(window.location.search).get("site");
    const targetId =
      (siteParam && state.sites.some((s) => s.id === siteParam) && siteParam) ||
      state.sites[0].id;
    if (targetId !== state.activeSiteId) {
      selectSite(targetId, { historyMode: "none", persist: true });
    }
  });

  document.getElementById("refresh-btn")?.addEventListener("click", () => {
    refreshData();
  });

  if (explicitSrc) {
    state.explicitSrc = true;
    state.srcUrl = explicitSrc;
    renderSiteSelector();
    await loadSnapshot();
  } else {
    const found = await discoverManifest(explicitManifest);
    if (found) {
      state.manifestUrl = found.manifestUrl;
      state.sites = found.sites;
      const savedSite = localStorage.getItem(SITE_STORAGE_KEY);
      const validIds = new Set(state.sites.map((s) => s.id));
      const initialSiteId =
        (requestedSite && validIds.has(requestedSite) && requestedSite) ||
        (savedSite && validIds.has(savedSite) && savedSite) ||
        state.sites[0].id;
      renderSiteSelector();
      await selectSite(initialSiteId, {
        historyMode: "replace",
        persist: false,
      });
    } else if (explicitManifest) {
      const errEl = document.getElementById("load-error");
      errEl.textContent = `Could not load site manifest (${explicitManifest}).`;
      errEl.classList.remove("hidden");
      document.getElementById("current-section").classList.add("hidden");
    } else {
      state.srcUrl = "./weather.json";
      renderSiteSelector();
      await loadSnapshot();
    }
  }

  // Keep relative age fresh every minute and auto-poll every 5 minutes
  setInterval(() => {
    if (state.snapshot) renderHeader(state.snapshot);
  }, 60 * 1000);

  setInterval(() => {
    if (!document.hidden) refreshData();
  }, AUTO_REFRESH_MS);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - state.lastFetchMs >= AUTO_REFRESH_MS) {
      refreshData();
    }
  });
}

init();
