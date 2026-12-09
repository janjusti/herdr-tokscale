import { View } from "gpui-kit";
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
  providerKey,
} from "./quota.js";
import {
  compactPanel,
  estimatedFullHeight,
  estimatedVerticalHeight,
  fullPanel,
  updateSettingsPanel,
  verticalPanel,
} from "./rows.js";
import { pollProviderStatus, STATUS_PROVIDERS } from "./status.js";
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

const TICK_MS = 60 * 1000;
const ACTIVE_REFRESH_MS = 60 * 1000;
const IDLE_REFRESH_MS = 5 * 60 * 1000;
const FULL_PANEL_SIZE_BUFFER = 20;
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
    this.collapsedSummaryWidths = {};
    this.lastProviderCardExpansion = null;
    this.lastProviderVisibilitySignature = null;
    this.providerStatuses = {};
    this.updateState = readTokscaleUpdateState();
    const savedSettings = readTokscaleSettings();
    this.updateMode = savedSettings.updates.mode;
    this.checkingUpdate = false;
    this.installingUpdate = false;
    this.panelMode = savedSettings.panel.mode;
    this.renderedMode = null;
    if (checking() || this.settingsOverlay) return;

    this.refresh(cx);
    this.updateRefreshMode(cx);
    this.refreshProviderStatuses(cx);
    this.checkUpdate(cx);
    cx.timer.every(TICK_MS, (cx) => {
      this.updateRefreshMode(cx);
      this.refreshProviderStatuses(cx);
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

  openSettings() {
    openOverlay({
      mod: installedTokscaleModName(layout()),
      kind: "dialog",
      width: 370,
      props: { tokscaleSettings: true },
    });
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
    const deadlines = resetCountdownDeadlines(this.outputs);
    const hasCountdownInSeconds = deadlines.some((deadline) => {
      const remaining = deadline - now;
      return remaining > 0 && remaining < COUNTDOWN_SECONDS_THRESHOLD_MS;
    });

    if (hasCountdownInSeconds) {
      this.resetCountdownTimer = cx.timer.every(1000, (cx) => {
        const now = Date.now();
        const stillCountingInSeconds = resetCountdownDeadlines(this.outputs).some((deadline) => {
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
    const outputs = savedSettings.providers.visibility === "agents"
      ? visibleProviderOutputs(this.outputs, "agents", agents())
      : this.outputs;
    const showEmptyMessage = savedSettings.providers.visibility === "agents"
      && this.outputs.length > 0 && outputs.length === 0;
    const desiredHeight = mode === "full"
      ? estimatedFullHeight(
        outputs,
        this.error,
        this.fullCardHeights,
        savedSettings.providers.collapsedCards,
      ) + FULL_PANEL_SIZE_BUFFER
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

  recordProviderCardMeasure(cardKey, windowHeight, cx) {
    const zoom = settings().zoom || 1;
    const height = Math.ceil(windowHeight / zoom);
    if (!Number.isFinite(height) || height <= 0 || this.fullCardHeights[cardKey] === height) return;
    this.fullCardHeights[cardKey] = height;
    if (this.renderedMode === "full") {
      if (this.panelMode === null) this.panelMode = "full";
      this.resizePanelForMode("full");
    }
    cx.notify();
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
        this.outputs = parsed
          .filter((output) => providerKey(output))
          .sort((a, b) => {
            const aIndex = TARGETS.indexOf(providerKey(a));
            const bIndex = TARGETS.indexOf(providerKey(b));
            return (aIndex < 0 ? TARGETS.length : aIndex)
              - (bIndex < 0 ? TARGETS.length : bIndex);
          });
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
    if (this.settingsOverlay) {
      const savedSettings = readTokscaleSettings();
      return updateSettingsPanel({
        t,
        updateState: readTokscaleUpdateState(),
        updateMode: readTokscaleUpdateMode(),
        providerVisibility: savedSettings.providers.visibility,
        onSelectMode: (mode, cx) => this.setUpdateMode(mode, cx),
        onSelectProviderVisibility: (visibility, cx) =>
          this.setProviderVisibility(visibility, cx),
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
    const providerVisibility = savedSettings.providers.visibility;
    const openAgents = providerVisibility === "agents" ? agents() : [];
    const outputs = visibleProviderOutputs(allOutputs, providerVisibility, openAgents);
    const emptyMessage = providerVisibility === "agents" && allOutputs.length > 0 && outputs.length === 0
      ? "No providers with an open agent in Herdr."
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
    const providerSignature = `${providerVisibility}:${outputs.map((output, index) =>
      `${providerKey(output)}:${index}`).join(",")}`;
    if (this.lastProviderVisibilitySignature !== null
        && this.lastProviderVisibilitySignature !== providerSignature) {
      cx.timer.after(1, (cx) => this.resizePanelForMode(readTokscaleSettings().panel.mode));
    }
    this.lastProviderVisibilitySignature = providerSignature;
    const view = {
      t,
      now,
      width: this.size?.width ?? 0,
      outputs,
      emptyMessage,
      loading: this.loading,
      error: this.error,
      activeMode: this.refreshInterval === ACTIVE_REFRESH_MS,
      updatedAt: this.updatedAt,
      providerStatuses: this.providerStatuses,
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
      collapsedCards: savedSettings.providers.collapsedCards,
      collapsedSummaryWidths: this.collapsedSummaryWidths,
      onResetCreditMeasure: (rowKey, kind, key, width, cx) =>
        this.recordResetCreditMeasure(rowKey, kind, key, width, cx),
      onToggleProviderCard: (cardKey, cx, wasCollapsed) =>
        this.toggleProviderCard(cardKey, cx, wasCollapsed),
      onSummaryMeasure: (cardKey, width, cx) =>
        this.recordCollapsedSummaryMeasure(cardKey, width, cx),
    });
  }
}
