import { setShared, shared } from "herdr";
import { DEFAULT_DATE_LOCALE, normalizeDateLocale } from "./locale.js";

const SETTINGS_KEY = "tokscale.settings";
const LEGACY_UPDATE_MODE_KEY = "tokscale.update-mode";
const LEGACY_PANEL_MODE_KEY = "tokscale.panel-mode";
const SETTINGS_SCHEMA = 4;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeSettings(value) {
  const saved = isRecord(value) ? value : {};
  const updates = isRecord(saved.updates) ? saved.updates : {};
  const panel = isRecord(saved.panel) ? saved.panel : {};
  const providers = isRecord(saved.providers) ? saved.providers : {};
  const storedLocale = Number(saved.schema ?? 0) < 3
      && saved.locale === "en-US"
    ? DEFAULT_DATE_LOCALE
    : saved.locale;
  const legacyLocale = normalizeDateLocale(storedLocale ?? DEFAULT_DATE_LOCALE);
  const { locale: _legacyLocale, ...savedFields } = saved;
  return {
    // Preserve future preference groups as fields are added.
    ...savedFields,
    schema: SETTINGS_SCHEMA,
    dateLocale: normalizeDateLocale(saved.dateLocale ?? legacyLocale),
    timeLocale: normalizeDateLocale(saved.timeLocale ?? legacyLocale),
    weekdayLocale: normalizeDateLocale(saved.weekdayLocale ?? legacyLocale),
    updates: {
      ...updates,
      mode: updates.mode === "automatic" ? "automatic" : "manual",
    },
    panel: {
      ...panel,
      mode: panel.mode === "reduced" ? "reduced" : "full",
    },
    providers: {
      ...providers,
      visibility: providers.visibility === "agents" ? "agents" : "all",
      collapsedCards: isRecord(providers.collapsedCards) ? providers.collapsedCards : {},
      collapsedMetrics: isRecord(providers.collapsedMetrics) ? providers.collapsedMetrics : {},
      hiddenProviders: isRecord(providers.hiddenProviders) ? providers.hiddenProviders : {},
      hiddenCategories: isRecord(providers.hiddenCategories) ? providers.hiddenCategories : {},
      order: Array.isArray(providers.order)
        ? [...new Set(providers.order.filter((key) => typeof key === "string" && key))]
        : [],
    },
  };
}

function initialSettings() {
  let panelMode = "full";
  try {
    const savedPanelMode = localStorage.getItem(LEGACY_PANEL_MODE_KEY);
    if (savedPanelMode === "full" || savedPanelMode === "reduced") panelMode = savedPanelMode;
  } catch {
    // The defaults still work when local storage is unavailable.
  }
  return normalizeSettings({
    updates: {
      mode: shared(LEGACY_UPDATE_MODE_KEY) === "automatic" ? "automatic" : "manual",
    },
    panel: { mode: panelMode },
  });
}

export function readTokscaleSettings() {
  const saved = shared(SETTINGS_KEY);
  if (isRecord(saved)) return normalizeSettings(saved);

  const migrated = initialSettings();
  setShared(SETTINGS_KEY, migrated);
  return migrated;
}

export function updateTokscaleSettings(patch = {}) {
  const changes = isRecord(patch) ? patch : {};
  const current = readTokscaleSettings();
  const updates = isRecord(changes.updates) ? changes.updates : {};
  const panel = isRecord(changes.panel) ? changes.panel : {};
  const providers = isRecord(changes.providers) ? changes.providers : {};
  const next = normalizeSettings({
    ...current,
    ...changes,
    updates: { ...current.updates, ...updates },
    panel: { ...current.panel, ...panel },
    providers: {
      ...current.providers,
      ...providers,
      collapsedCards: isRecord(providers.collapsedCards)
        ? providers.collapsedCards
        : current.providers.collapsedCards,
      collapsedMetrics: isRecord(providers.collapsedMetrics)
        ? providers.collapsedMetrics
        : current.providers.collapsedMetrics,
      hiddenProviders: isRecord(providers.hiddenProviders)
        ? providers.hiddenProviders
        : current.providers.hiddenProviders,
      hiddenCategories: isRecord(providers.hiddenCategories)
        ? providers.hiddenCategories
        : current.providers.hiddenCategories,
    },
  });
  setShared(SETTINGS_KEY, next);
  return next;
}
