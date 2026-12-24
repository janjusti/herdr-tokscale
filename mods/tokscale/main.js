import { View } from "gpui-kit";
import { InputState, ScrollHandle } from "gpui-base";
import {
  agents,
  checking,
  closeOverlay,
  exec,
  layout,
  openOverlay,
  props,
  run,
  settings,
  theme,
  window,
} from "herdr";
import {
  COUNTDOWN_SECONDS_THRESHOLD_MS,
  resetCountdownDeadlines,
  TARGETS,
  metricCategoryKey,
  metricCategoryLabel,
  parseMetricCategoryKey,
  providerKey,
} from "./quota.js";
import {
  compactPanel,
  dateLocaleHelperPanel,
  estimatedFullHeight,
  estimatedVerticalHeight,
  fullPanel,
  updateSettingsPanel,
  verticalPanel,
} from "./rows.js";
import { pollProviderStatus, providerStatusPage, STATUS_PROVIDERS } from "./status.js";
import { activeCodexResetWatch, codexWatchDeadline, pollCodexResetForecast } from "./codex-reset.js";
import {
  checkTokscaleUpdate,
  beginTokscaleUpdateCheck,
  deferTokscaleUpdate,
  failTokscaleUpdate,
  installTokscaleUpdate,
  readTokscaleUpdateState,
  readTokscaleUpdateMode,
  setTokscaleUpdateMode,
  shouldCheckTokscaleUpdate,
} from "./update.js";
import { readTokscaleSettings, updateTokscaleSettings } from "./settings.js";
import { resolveDateLocale } from "./locale.js";

const TICK_MS = 60 * 1000;
const ACTIVE_REFRESH_MS = 60 * 1000;
const IDLE_REFRESH_MS = 5 * 60 * 1000;
const CODEX_RESET_DISMISSED_KEY = "tokscale.codex-reset.dismissed-at";
const DATE_LOCALE_FIELDS = ["dateLocale", "timeLocale", "weekdayLocale"];
const FULL_PANEL_SIZE_BUFFER = 20;
const PROVIDER_DRAG_THRESHOLD = 4;
const PROVIDER_AGENT_ALIASES = {
  antigravity: ["antigravity", "agy"],
  // Tokscale still calls this quota provider "cursor" while Herdr identifies
  // the replacement client as Grok Build.
  cursor: ["cursor", "grok", "grok-build", "xai"],
  grok: ["grok", "grok-build", "xai"],
  "grok-build": ["grok-build", "grok", "xai"],
  "grok-bot": ["grok-bot", "grokbot"],
  xai: ["xai", "grok", "grok-build"],
};

function identifierTokens(value) {
  return String(value ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function agentIdentifiers(agent) {
  return [agent?.app, agent?.program?.key, agent?.program?.name]
    .flatMap((value) => {
      const tokens = identifierTokens(value);
      return tokens.length ? [...tokens, tokens.join("")] : [];
    });
}

function providersWithOpenAgents(openAgents, outputs) {
  const providers = new Set();
  const availableProviders = [...new Set(outputs.map(providerKey).filter(Boolean))];
  for (const agent of openAgents ?? []) {
    const identifiers = agentIdentifiers(agent);
    for (const provider of availableProviders) {
      const aliases = PROVIDER_AGENT_ALIASES[provider] ?? [provider];
      if (aliases.some((alias) => {
        const tokens = identifierTokens(alias);
        return tokens.length > 0 && identifiers.includes(tokens.join(""));
      })) providers.add(provider);
    }
  }
  return providers;
}

function visibleProviderOutputs(outputs, visibility, openAgents) {
  if (visibility !== "agents") return outputs;
  const openProviders = providersWithOpenAgents(openAgents, outputs);
  return outputs.filter((output) => openProviders.has(providerKey(output)));
}

function hasNonMetricQuotaDetails(output) {
  return Boolean(output.credit_status?.unlimited)
    || Number(output?.reset_credits?.available_count) > 0
    || output?.reset_credits?.credits?.some((credit) => credit?.status === "available");
}

function filterConfiguredOutputs(outputs, hiddenProviders = {}, hiddenCategories = {}) {
  return outputs.flatMap((output) => {
    const provider = providerKey(output);
    if (hiddenProviders?.[provider] === true) return [];
    if (!Array.isArray(output.metrics)) return [output];
    const metrics = output.metrics.filter((metric) => {
      const key = metricCategoryKey(provider, metric);
      return !key || hiddenCategories?.[key] !== true;
    });
    if (metrics.length === output.metrics.length) return [output];
    const allMetricsHidden = output.metrics.length > 0 && metrics.length === 0;
    if (allMetricsHidden && !hasNonMetricQuotaDetails(output)) return [];
    return [{
      ...output,
      metrics,
      tokscaleFilteredAllMetrics: allMetricsHidden,
    }];
  });
}

function preferredProviderOrder(outputs, savedOrder) {
  return [...new Set([...savedOrder, ...TARGETS, ...outputs.map(providerKey)])];
}

function findLayoutNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findLayoutNode(child, id);
    if (found) return found;
  }
  return null;
}

// Match the compact rail behavior used by the shipped spaces and agents panels.
function findModNode(node, modName) {
  if (node?.type === "block" && node?.content?.mod === modName) return node;
  for (const child of node?.children ?? []) {
    const found = findModNode(child, modName);
    if (found) return found;
  }
  return null;
}

function installedTokscaleModName(tree) {
  return findModNode(tree, "custom-tokscale") ? "custom-tokscale" : "tokscale";
}

function sidebarWidth(tree) {
  return findLayoutNode(tree, "sidebar")?.size?.px ?? Infinity;
}

export default class Tokscale extends View {
  init(_props, cx) {
    this.settingsOverlay = props()?.tokscaleSettings === true;
    this.localeHelperOverlay = props()?.tokscaleLocaleHelper === true;
    this.outputs = [];
    this.size = null;
    this.updatedAt = null;
    this.loading = false;
    this.error = null;
    this.busy = false;
    this.refreshInterval = null;
    this.refreshTimer = null;
    this.resetCountdownTimer = null;
    this.resetCreditLayouts = {};
    this.fullCardHeights = {};
    this.providerDrag = null;
    this.providerScroll = ScrollHandle.new();
    this.providerDragFocus = cx.focus_handle();
    this.collapsedSummaryWidths = {};
    this.lastProviderCardExpansion = null;
    this.lastProviderVisibilitySignature = null;
    this.providerStatuses = {};
    this.codexResetForecast = { data: null, error: null, checkedAt: null };
    this.codexResetBusy = false;
    try {
      this.dismissedCodexResetAt = localStorage.getItem(CODEX_RESET_DISMISSED_KEY);
    } catch {
      this.dismissedCodexResetAt = null;
    }
    this.updateState = readTokscaleUpdateState();
    const savedSettings = readTokscaleSettings();
    if (this.settingsOverlay && !checking()) {
      this.localeInputs = {};
      this.localeInputsDirty = {};
      this.localeErrors = {};
      for (const field of DATE_LOCALE_FIELDS) {
        const input = InputState.new({ value: savedSettings[field], placeholder: "e.g. pt-BR" });
        this.localeInputs[field] = input;
        this.localeInputsDirty[field] = false;
        this.localeErrors[field] = null;
        input.on("change", (_event, cx) => this.handleLocaleInput(field, cx));
      }
    }
    this.updateMode = savedSettings.updates.mode;
    this.checkingUpdate = false;
    this.installingUpdate = false;
    this.panelMode = savedSettings.panel.mode;
    this.renderedMode = null;
    if (checking() || this.settingsOverlay || this.localeHelperOverlay) return;

    this.refresh(cx);
    this.updateRefreshMode(cx);
    this.refreshProviderStatuses(cx);
    this.refreshCodexResetForecast(cx);
    this.checkUpdate(cx);
    cx.timer.every(TICK_MS, (cx) => {
      this.updateRefreshMode(cx);
      this.refreshProviderStatuses(cx);
      this.refreshCodexResetForecast(cx);
      this.checkUpdate(cx);
    });
  }

  checkUpdate(cx, force = false) {
    if (this.checkingUpdate || this.installingUpdate) return;
    if (!force && !window()?.visible) return;
    if (!force && !shouldCheckTokscaleUpdate()) return;
    if (!beginTokscaleUpdateCheck()) {
      this.updateState = readTokscaleUpdateState();
      cx.notify();
      return;
    }
    this.updateState = readTokscaleUpdateState();
    this.checkingUpdate = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.updateState = await checkTokscaleUpdate(cx, { force, claimed: true });
        if (readTokscaleUpdateMode() === "automatic"
            && this.updateState.status === "available"
            && !this.updateState.snoozed
            && !this.updateState.error) {
          this.installUpdate(cx, true);
        }
      } catch (error) {
        this.updateState = failTokscaleUpdate("check", error);
      } finally {
        this.checkingUpdate = false;
        cx.notify();
      }
    });
  }

  installUpdate(cx, automatic = false) {
    this.updateState = readTokscaleUpdateState();
    if (this.installingUpdate || this.updateState?.status !== "available") return;
    this.installingUpdate = true;
    this.updateState = { ...this.updateState, status: "installing", error: null };
    cx.notify();
    cx.spawn(async (cx) => {
      if (automatic && readTokscaleUpdateMode() !== "automatic") {
        this.installingUpdate = false;
        cx.notify();
        return;
      }
      try {
        this.updateState = await installTokscaleUpdate(cx);
      } catch (error) {
        this.updateState = failTokscaleUpdate("install", error);
      } finally {
        this.installingUpdate = false;
        cx.notify();
      }
    });
  }

  deferUpdate(cx) {
    this.updateState = deferTokscaleUpdate();
    cx?.notify();
  }

  setUpdateMode(mode, cx) {
    const changed = mode !== readTokscaleUpdateMode();
    this.updateMode = setTokscaleUpdateMode(mode);
    this.updateState = readTokscaleUpdateState();
    cx.notify();
    if (mode !== "automatic" || !changed) return;
    if (this.updateState.status === "available" && this.updateState.snoozed) return;
    if (this.updateState.status === "available" && !this.updateState.error) {
      this.installUpdate(cx, true);
    } else if (this.updateState.status !== "checking" && this.updateState.status !== "installing") {
      this.checkUpdate(cx, true);
    }
  }

  handleLocaleInput(field, cx) {
    const input = this.localeInputs[field];
    const typedLocale = input.value().trim();
    const locale = resolveDateLocale(typedLocale);
    if (locale) {
      if (input.value() !== locale) input.set_value(locale);
      this.localeInputsDirty[field] = false;
      this.localeErrors[field] = null;
      updateTokscaleSettings({ [field]: locale });
    } else {
      this.localeInputsDirty[field] = true;
      this.localeErrors[field] = typedLocale
        ? "Unsupported locale code. Use Help to see supported codes."
        : "Enter a locale code, such as pt-BR.";
    }
    cx.notify();
  }

  openLocaleHelper(field) {
    if (!DATE_LOCALE_FIELDS.includes(field)) return;
    this.localeInputsDirty[field] = false;
    openOverlay({
      mod: installedTokscaleModName(layout()),
      kind: "dialog",
      width: 420,
      props: { tokscaleLocaleHelper: true, formatField: field },
    });
  }

  chooseLocale(field, locale, cx) {
    if (!DATE_LOCALE_FIELDS.includes(field)) return;
    const resolved = resolveDateLocale(locale);
    if (!resolved) return;
    updateTokscaleSettings({ [field]: resolved });
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    cx.notify();
  }

  close() {
    for (const input of Object.values(this.localeInputs ?? {})) input.release();
  }

  openSettings() {
    const saved = readTokscaleSettings().providers;
    const providerOptions = new Set([
      ...TARGETS,
      ...this.outputs.map(providerKey).filter(Boolean),
      ...Object.entries(saved.hiddenProviders ?? {})
        .filter(([, hidden]) => hidden === true)
        .map(([provider]) => provider),
      ...Object.entries(saved.hiddenCategories ?? {})
        .filter(([, hidden]) => hidden === true)
        .map(([key]) => parseMetricCategoryKey(key)?.provider)
        .filter(Boolean),
    ]);
    const categoryOptions = new Map();
    for (const output of this.outputs) {
      const provider = providerKey(output);
      for (const metric of Array.isArray(output.metrics) ? output.metrics : []) {
        const label = metricCategoryLabel(metric);
        const key = metricCategoryKey(provider, metric);
        if (key && !categoryOptions.has(key)) categoryOptions.set(key, { key, provider, label });
      }
    }
    for (const [key, hidden] of Object.entries(saved.hiddenCategories ?? {})) {
      if (hidden !== true || categoryOptions.has(key)) continue;
      const parsed = parseMetricCategoryKey(key);
      if (parsed) categoryOptions.set(key, { key, ...parsed });
    }
    openOverlay({
      mod: installedTokscaleModName(layout()),
      kind: "dialog",
      width: 370,
      props: {
        tokscaleSettings: true,
        filterOptions: {
          providers: [...providerOptions].sort(),
          categories: [...categoryOptions.values()].sort((a, b) =>
            `${a.provider}:${a.label}`.localeCompare(`${b.provider}:${b.label}`)),
        },
      },
    });
  }

  toggleHiddenProvider(provider, cx) {
    const saved = readTokscaleSettings();
    const providers = saved.providers ?? {};
    const hiddenProviders = { ...(providers.hiddenProviders ?? {}) };
    if (hiddenProviders[provider] === true) delete hiddenProviders[provider];
    else hiddenProviders[provider] = true;
    updateTokscaleSettings({ providers: { ...providers, hiddenProviders } });
    cx.notify();
  }

  toggleHiddenCategory(key, cx) {
    const saved = readTokscaleSettings();
    const providers = saved.providers ?? {};
    const hiddenCategories = { ...(providers.hiddenCategories ?? {}) };
    if (hiddenCategories[key] === true) delete hiddenCategories[key];
    else hiddenCategories[key] = true;
    updateTokscaleSettings({ providers: { ...providers, hiddenCategories } });
    cx.notify();
  }

  openProviderStatus(provider) {
    const url = providerStatusPage(provider);
    const platform = window()?.platform;
    const launcher = platform === "macos"
      ? ["open", [url]]
      : platform === "windows"
        ? ["cmd.exe", ["/c", "start", "", url]]
        : platform === "linux"
          ? ["xdg-open", [url]]
          : null;
    if (!url || !launcher) return;

    exec(launcher[0], launcher[1]).then((result) => {
      if (result.code !== 0) console.error(`Could not open provider status page: ${result.stderr}`);
    }).catch((error) => console.error(`Could not open provider status page: ${error}`));
  }

  openCodexResetSource(url) {
    const safeUrl = typeof url === "string"
      && /^https:\/\/(?:www\.)?(?:x\.com|twitter\.com|codex-reset\.com)(?:\/|$)/i.test(url)
      ? url
      : "https://codex-reset.com/";
    const platform = window()?.platform;
    const launcher = platform === "macos"
      ? ["open", [safeUrl]]
      : platform === "windows"
        ? ["explorer.exe", [safeUrl]]
        : platform === "linux"
          ? ["xdg-open", [safeUrl]]
          : null;
    if (!launcher) return;

    exec(launcher[0], launcher[1]).then((result) => {
      if (result.code !== 0) console.error(`Could not open Codex Reset source: ${result.stderr}`);
    }).catch((error) => console.error(`Could not open Codex Reset source: ${error}`));
  }

  refreshCodexResetForecast(cx) {
    if (this.codexResetBusy || !window()?.visible) return;
    this.codexResetBusy = true;
    cx.spawn(async (cx) => {
      try {
        const state = await pollCodexResetForecast(cx);
        if (this.codexResetForecast !== state) {
          this.codexResetForecast = state;
          this.scheduleResetCountdown(cx);
          cx.notify();
        }
      } catch (error) {
        this.codexResetForecast = {
          ...this.codexResetForecast,
          error: String(error?.message ?? error).slice(0, 180),
        };
        cx.notify();
      } finally {
        this.codexResetBusy = false;
      }
    });
  }

  dismissCodexReset(resetAt, cx) {
    const value = String(resetAt);
    try {
      localStorage.setItem(CODEX_RESET_DISMISSED_KEY, value);
    } catch {
      // The notice still dismisses for this copy when storage is unavailable.
    }
    this.dismissedCodexResetAt = value;
    cx.notify();
  }

  refreshProviderStatuses(cx) {
    if (!window()?.visible) return;
    for (const provider of STATUS_PROVIDERS) {
      cx.spawn(async (cx) => {
        const status = await pollProviderStatus(provider, cx);
        if (this.providerStatuses[provider] === status) return;
        this.providerStatuses[provider] = status;
        cx.notify();
      });
    }
  }

  updateRefreshMode(cx) {
    const hasWorkingAgent = agents().some((agent) => agent.status === "working");
    const interval = hasWorkingAgent ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS;
    if (interval !== this.refreshInterval) {
      const wasInitialized = this.refreshInterval !== null;
      this.refreshTimer?.cancel();
      this.refreshInterval = interval;
      this.refreshTimer = cx.timer.every(interval, (cx) => this.refresh(cx));
      if (wasInitialized && hasWorkingAgent) this.refresh(cx);
    }
    cx.notify();
  }

  scheduleResetCountdown(cx) {
    this.resetCountdownTimer?.cancel();
    this.resetCountdownTimer = null;
    const now = Date.now();
    const countdownDeadlines = () => {
      const deadline = codexWatchDeadline(activeCodexResetWatch(this.codexResetForecast));
      return [...resetCountdownDeadlines(this.outputs), ...(Number.isFinite(deadline) ? [deadline] : [])];
    };
    const deadlines = countdownDeadlines();
    const hasCountdownInSeconds = deadlines.some((deadline) => {
      const remaining = deadline - now;
      return remaining > 0 && remaining < COUNTDOWN_SECONDS_THRESHOLD_MS;
    });

    if (hasCountdownInSeconds) {
      this.resetCountdownTimer = cx.timer.every(1000, (cx) => {
        const now = Date.now();
        const stillCountingInSeconds = countdownDeadlines().some((deadline) => {
          const remaining = deadline - now;
          return remaining > 0 && remaining < COUNTDOWN_SECONDS_THRESHOLD_MS;
        });
        if (stillCountingInSeconds) {
          cx.notify();
          return;
        }
        this.scheduleResetCountdown(cx);
        cx.notify();
      });
      return;
    }

    const nextBoundary = deadlines
      .filter((deadline) => deadline - now >= COUNTDOWN_SECONDS_THRESHOLD_MS)
      .reduce((next, deadline) => Math.min(next, deadline - COUNTDOWN_SECONDS_THRESHOLD_MS), Infinity);
    if (Number.isFinite(nextBoundary)) {
      this.resetCountdownTimer = cx.timer.after(Math.max(1, nextBoundary - now), (cx) => {
        this.resetCountdownTimer = null;
        this.scheduleResetCountdown(cx);
        cx.notify();
      });
    }
  }

  resizePanelForMode(mode) {
    const tree = layout();
    const node = findModNode(tree, installedTokscaleModName(tree));
    if (!node?.id) return;
    const savedSettings = readTokscaleSettings();
    const agentVisibleOutputs = visibleProviderOutputs(
      this.outputs,
      savedSettings.providers.visibility,
      savedSettings.providers.visibility === "agents" ? agents() : [],
    );
    const outputs = filterConfiguredOutputs(
      agentVisibleOutputs,
      savedSettings.providers.hiddenProviders,
      savedSettings.providers.hiddenCategories,
    );
    const showEmptyMessage = this.outputs.length > 0
      && (savedSettings.providers.visibility === "agents" && agentVisibleOutputs.length === 0
        || outputs.length === 0);
    const desiredHeight = mode === "full"
      ? estimatedFullHeight(
        outputs,
        this.error,
        this.fullCardHeights,
        savedSettings.providers.collapsedCards,
        savedSettings.providers.collapsedMetrics,
      ) + FULL_PANEL_SIZE_BUFFER + (showEmptyMessage ? 36 : 0)
      : estimatedVerticalHeight(outputs, showEmptyMessage);
    const height = Math.max(node.min ?? 0, Math.ceil(desiredHeight));
    if (node.size?.px === height) return;
    run("layout.resize", { id: node.id, px: height });
  }

  togglePanelMode(cx, isReduced) {
    this.panelMode = isReduced ? "full" : "reduced";
    updateTokscaleSettings({ panel: { mode: this.panelMode } });
    this.resizePanelForMode(this.panelMode);
    cx.notify();
  }

  setProviderVisibility(visibility, cx) {
    if (readTokscaleSettings().providers.visibility === visibility) return;
    updateTokscaleSettings({ providers: { visibility } });
    cx.notify();
  }

  toggleProviderCard(cardKey, cx, wasCollapsed) {
    const saved = readTokscaleSettings();
    const providers = saved.providers ?? {};
    const collapsedCards = { ...(providers.collapsedCards ?? {}) };
    const isCollapsed = collapsedCards[cardKey] === true;
    if (wasCollapsed) {
      if (!isCollapsed) return;
      this.lastProviderCardExpansion = { cardKey, at: Date.now() };
      delete collapsedCards[cardKey];
    } else {
      if (isCollapsed) return;
      const justExpanded = this.lastProviderCardExpansion?.cardKey === cardKey
        && Date.now() - this.lastProviderCardExpansion.at < 750;
      this.lastProviderCardExpansion = null;
      if (justExpanded) return;
      collapsedCards[cardKey] = true;
    }
    updateTokscaleSettings({
      providers: { ...providers, collapsedCards },
    });
    cx.notify();
  }

  toggleMetricDetails(metricKey, cx, wasCollapsed) {
    const saved = readTokscaleSettings();
    const providers = saved.providers ?? {};
    const collapsedMetrics = { ...(providers.collapsedMetrics ?? {}) };
    const nextCollapsed = !wasCollapsed;
    if (collapsedMetrics[metricKey] === nextCollapsed) return;
    collapsedMetrics[metricKey] = nextCollapsed;
    updateTokscaleSettings({
      providers: { ...providers, collapsedMetrics },
    });
    cx.notify();
  }

  recordProviderCardMeasure(cardKey, windowHeight, cx) {
    const zoom = settings().zoom || 1;
    const height = windowHeight / zoom;
    if (!Number.isFinite(height) || height <= 0 || this.fullCardHeights[cardKey] === height) return;
    this.fullCardHeights[cardKey] = height;
    if (this.renderedMode === "full") {
      if (this.panelMode === null) this.panelMode = "full";
      this.resizePanelForMode("full");
    }
    cx.notify();
  }

  startProviderDrag(provider, event, cx) {
    this.providerDrag = {
      provider,
      startY: event.position.y,
      startScroll: this.providerScroll.offset().y,
      offset: null,
      targetIndex: -1,
    };
    this.providerDragFocus.focus();
  }

  cancelProviderDrag(cx) {
    this.providerDrag = null;
    cx.notify();
  }

  updateProviderDrag(event, cx, centers, dropping = false) {
    const drag = this.providerDrag;
    if (!drag) return;
    if ((!dropping && event.pressed_button !== "left") || !event.local_position || !event.bounds) {
      this.cancelProviderDrag(cx);
      return;
    }
    const zoom = settings().zoom || 1;
    const scroll = this.providerScroll.offset().y;
    const offset = (event.position.y - drag.startY) / zoom + scroll - drag.startScroll;
    const { x, y } = event.local_position;
    const pointerY = y / zoom + scroll;
    let targetIndex = 0;
    for (const [provider, center] of centers) {
      if (provider !== drag.provider && pointerY > center) targetIndex += 1;
    }
    const moved = drag.offset !== null || Math.abs(offset) >= PROVIDER_DRAG_THRESHOLD;

    if (dropping) {
      const inside = x >= 0 && x < event.bounds.width && y >= 0 && y < event.bounds.height;
      if (inside && moved) this.saveProviderOrder(drag.provider, targetIndex, [...centers.keys()]);
      this.cancelProviderDrag(cx);
    } else if (moved && (offset !== drag.offset || targetIndex !== drag.targetIndex)) {
      drag.offset = offset;
      drag.targetIndex = targetIndex;
      cx.notify();
    }
  }

  saveProviderOrder(provider, targetIndex, visibleOrder) {
    const currentIndex = visibleOrder.indexOf(provider);
    if (targetIndex === currentIndex) return;
    const visible = new Set(visibleOrder);
    const reordered = visibleOrder.filter((key) => key !== provider);
    reordered.splice(targetIndex, 0, provider);
    const saved = readTokscaleSettings();
    const order = preferredProviderOrder(this.outputs, saved.providers.order);
    // Replace only the slots that were visible during the drag.
    let index = 0;
    updateTokscaleSettings({
      providers: { order: order.map((key) => visible.has(key) ? reordered[index++] : key) },
    });
  }

  recordCollapsedSummaryMeasure(cardKey, windowWidth, cx) {
    const zoom = settings().zoom || 1;
    const width = Math.ceil(windowWidth / zoom);
    if (!Number.isFinite(width) || width <= 0 || this.collapsedSummaryWidths[cardKey] === width) return;
    this.collapsedSummaryWidths[cardKey] = width;
    cx.notify();
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await exec("tokscale", ["usage", "--json"], { timeout: 45000 });
        if (result.code !== 0) {
          throw new Error(result.stderr.trim() || `Tokscale exited with code ${result.code}`);
        }
        const parsed = JSON.parse(result.stdout);
        if (!Array.isArray(parsed)) throw new Error("Tokscale returned invalid JSON. Expected a list.");
        this.outputs = parsed.filter((output) => providerKey(output));
        this.updatedAt = Date.now();
        this.scheduleResetCountdown(cx);
      } catch (error) {
        this.error = String(error?.message ?? error).slice(0, 180);
      } finally {
        this.loading = false;
        this.busy = false;
        if (this.panelMode && this.outputs.length > 0) this.resizePanelForMode(this.panelMode);
        cx.notify();
      }
    });
  }

  recordResetCreditMeasure(rowKey, kind, key, width, cx) {
    const state = this.resetCreditLayouts[rowKey];
    if (!state) return;
    if (kind === "row") {
      const measuredWidth = Math.floor(width);
      if (state.width === measuredWidth) return;
      state.width = measuredWidth;
    } else {
      const measuredWidth = Math.ceil(width);
      const widths = state[kind];
      if (widths[key] === measuredWidth) return;
      widths[key] = measuredWidth;
    }
    cx.notify();
  }

  render(cx) {
    const t = theme();
    if (this.localeHelperOverlay) {
      const savedSettings = readTokscaleSettings();
      const field = DATE_LOCALE_FIELDS.includes(props()?.formatField)
        ? props().formatField
        : "dateLocale";
      return dateLocaleHelperPanel({
        t,
        field,
        locale: savedSettings[field],
        onChoose: (locale, cx) => this.chooseLocale(field, locale, cx),
        onClose: () => {
          const overlay = props()?.overlay;
          if (overlay) closeOverlay(overlay);
        },
      });
    }
    if (this.settingsOverlay) {
      const savedSettings = readTokscaleSettings();
      for (const field of DATE_LOCALE_FIELDS) {
        const input = this.localeInputs[field];
        if (!this.localeInputsDirty[field] && input.value() !== savedSettings[field]) {
          input.set_value(savedSettings[field]);
        }
      }
      return updateSettingsPanel({
        t,
        updateState: readTokscaleUpdateState(),
        updateMode: readTokscaleUpdateMode(),
        dateLocale: savedSettings.dateLocale,
        timeLocale: savedSettings.timeLocale,
        weekdayLocale: savedSettings.weekdayLocale,
        localeInputs: this.localeInputs,
        localeErrors: this.localeErrors,
        onOpenLocaleHelper: (field) => this.openLocaleHelper(field),
        providerVisibility: savedSettings.providers.visibility,
        filterOptions: props()?.filterOptions,
        hiddenProviders: savedSettings.providers.hiddenProviders,
        hiddenCategories: savedSettings.providers.hiddenCategories,
        onSelectMode: (mode, cx) => this.setUpdateMode(mode, cx),
        onSelectProviderVisibility: (visibility, cx) =>
          this.setProviderVisibility(visibility, cx),
        onToggleHiddenProvider: (provider, cx) => this.toggleHiddenProvider(provider, cx),
        onToggleHiddenCategory: (key, cx) => this.toggleHiddenCategory(key, cx),
        onCheckUpdate: (cx) => this.checkUpdate(cx, true),
        onInstallUpdate: (cx) => this.installUpdate(cx),
        onDeferUpdate: (cx) => this.deferUpdate(cx),
        onClose: () => {
          const overlay = props()?.overlay;
          if (overlay) closeOverlay(overlay);
        },
      });
    }
    const now = Date.now();
    const allOutputs = this.outputs ?? [];
    const savedSettings = readTokscaleSettings();
    const dateFormats = {
      dateLocale: savedSettings.dateLocale,
      timeLocale: savedSettings.timeLocale,
      weekdayLocale: savedSettings.weekdayLocale,
    };
    const providerVisibility = savedSettings.providers.visibility;
    const agentVisibleOutputs = visibleProviderOutputs(
      allOutputs,
      providerVisibility,
      providerVisibility === "agents" ? agents() : [],
    );
    const visibleOutputs = filterConfiguredOutputs(
      agentVisibleOutputs,
      savedSettings.providers.hiddenProviders,
      savedSettings.providers.hiddenCategories,
    );
    const order = preferredProviderOrder(allOutputs, savedSettings.providers.order);
    const ranks = new Map(order.map((key, index) => [key, index]));
    const outputs = [...visibleOutputs].sort((a, b) => ranks.get(providerKey(a)) - ranks.get(providerKey(b)));
    const emptyMessage = providerVisibility === "agents" && allOutputs.length > 0
      && agentVisibleOutputs.length === 0
      ? "No providers with an open agent in Herdr."
      : allOutputs.length > 0 && outputs.length === 0
        ? "Nothing matches your permanent filters in Tokscale settings."
        : null;
    this.updateState = readTokscaleUpdateState();
    this.updateMode = savedSettings.updates.mode;
    this.panelMode = savedSettings.panel.mode;
    const tree = layout();
    const sidebar = sidebarWidth(tree);
    const compact = sidebar < 160;
    const verticalCompact = !compact && (outputs.length > 0 || Boolean(emptyMessage))
      && this.panelMode === "reduced";
    this.renderedMode = compact ? "horizontal" : verticalCompact ? "reduced" : "full";
    const providerSignature = JSON.stringify([
      providerVisibility,
      outputs.map((output) => [providerKey(output), (output.metrics ?? []).map((metric) =>
        metricCategoryKey(providerKey(output), metric))]),
    ]);
    if (this.lastProviderVisibilitySignature !== null
        && this.lastProviderVisibilitySignature !== providerSignature) {
      cx.timer.after(1, (cx) => this.resizePanelForMode(readTokscaleSettings().panel.mode));
    }
    this.lastProviderVisibilitySignature = providerSignature;
    const dragSignature = JSON.stringify([this.renderedMode, outputs.map(providerKey)]);
    if (this.dragSignature !== dragSignature) this.providerDrag = null;
    this.dragSignature = dragSignature;
    const view = {
      t,
      now,
      dateFormats,
      width: this.size?.width ?? 0,
      outputs,
      emptyMessage,
      loading: this.loading,
      error: this.error,
      activeMode: this.refreshInterval === ACTIVE_REFRESH_MS,
      updatedAt: this.updatedAt,
      providerStatuses: this.providerStatuses,
      codexResetForecast: {
        ...this.codexResetForecast,
        dismissedResetAt: this.dismissedCodexResetAt,
      },
      codexResetWatch: activeCodexResetWatch(this.codexResetForecast, now),
      codexResetFreshWatch: activeCodexResetWatch(this.codexResetForecast, now, true),
      onOpenStatus: (provider) => this.openProviderStatus(provider),
      onOpenResetSource: (url) => this.openCodexResetSource(url),
      onDismissCodexReset: (resetAt, cx) => this.dismissCodexReset(resetAt, cx),
      updateState: this.updateState,
      updateMode: this.updateMode,
      canToggleMode: allOutputs.length > 0 && Boolean(findModNode(tree, installedTokscaleModName(tree))?.id),
      onRefresh: (cx) => this.refresh(cx),
      onOpenSettings: (_cx) => this.openSettings(),
      onInstallUpdate: (cx) => this.installUpdate(cx),
      onDeferUpdate: (cx) => this.deferUpdate(cx),
      onToggleMode: (cx) => this.togglePanelMode(cx, verticalCompact),
      onCardMeasure: (cardKey, height, cx) => this.recordProviderCardMeasure(cardKey, height, cx),
      onSize: (size, cx) => {
        const zoom = settings().zoom || 1;
        this.size = { width: size.width / zoom, height: size.height / zoom };
        cx.notify();
      },
    };
    if (verticalCompact) return verticalPanel(view);
    if (compact) return compactPanel({ ...view, showFullProviderName: sidebar - 8 >= 32 });
    return fullPanel({
      ...view,
      width: this.size?.width ?? 0,
      resetCreditLayouts: this.resetCreditLayouts,
      cardHeights: this.fullCardHeights,
      drag: this.providerDrag,
      dragFocus: this.providerDragFocus,
      scroll: this.providerScroll,
      onStartDrag: (provider, event, cx) => this.startProviderDrag(provider, event, cx),
      onUpdateDrag: (event, cx, centers, dropping) => this.updateProviderDrag(event, cx, centers, dropping),
      onCancelDrag: (cx) => {
        if (this.providerDrag) {
          cx.stop_propagation();
          this.cancelProviderDrag(cx);
        }
      },
      collapsedCards: savedSettings.providers.collapsedCards,
      collapsedMetrics: savedSettings.providers.collapsedMetrics,
      collapsedSummaryWidths: this.collapsedSummaryWidths,
      onResetCreditMeasure: (rowKey, kind, key, width, cx) =>
        this.recordResetCreditMeasure(rowKey, kind, key, width, cx),
      onToggleProviderCard: (cardKey, cx, wasCollapsed) =>
        this.toggleProviderCard(cardKey, cx, wasCollapsed),
      onToggleMetric: (metricKey, cx, wasCollapsed) =>
        this.toggleMetricDetails(metricKey, cx, wasCollapsed),
      onSummaryMeasure: (cardKey, width, cx) =>
        this.recordCollapsedSummaryMeasure(cardKey, width, cx),
    });
  }
}
