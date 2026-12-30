// Localized UI string catalog (zero-build ES module).
// Add additional locales to LOCALES and pass/switch activeLocale when needed.

export const DEFAULT_LOCALE = "en";

export const LOCALES = {
  en: {
    // Alerts
    "alerts.defaultNwsTitle": "NWS Alert",
    "alerts.defaultSeverity": "Alert",
    "alerts.from": "From {time}",
    "alerts.until": "Until {time}",
    "alerts.viewingOpportunity": "Viewing Opportunity",
    "alerts.eventDetails": "Event details",

    // Meteogram & legend
    "chart.ariaLabel": "48-hour temperature and precipitation forecast",
    "chart.legend.temp": "Temp",
    "chart.legend.feels": "Feels",
    "chart.legend.snow": "Snow",
    "chart.legend.rain": "Rain",
    "chart.legend.precipProb": "Precip %",
    "chart.gusts.label": "Gusts:",
    "chart.gusts.breezy": "Breezy (15–19 mph)",
    "chart.gusts.gusty": "Gusty (20–24 mph)",
    "chart.gusts.windy": "Windy (25–34 mph)",
    "chart.gusts.strong": "Very Windy / Strong (35+ mph)",
    "chart.readout.default": "48h range {min}° to {max}°{unit}",
    "chart.readout.totalSnow": "Total snow {amount}",

    // Astronomy markers
    "astro.sunrise": "Sunrise",
    "astro.sunset": "Sunset",
    "astro.moonrise": "Moonrise",
    "astro.moonset": "Moonset",

    // Night sky tile cleanup
    "nightsky.stripViewingOpportunity": " Viewing Opportunity",
    "nightsky.stripViewing": " Viewing",
  },
};

let activeLocale = DEFAULT_LOCALE;

export function getLocale() {
  return activeLocale;
}

export function setLocale(locale) {
  if (LOCALES[locale]) activeLocale = locale;
}

export function t(key, vars = null) {
  const dict = LOCALES[activeLocale] || LOCALES[DEFAULT_LOCALE];
  const fallback = LOCALES[DEFAULT_LOCALE];
  let str = dict[key] ?? fallback[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}
