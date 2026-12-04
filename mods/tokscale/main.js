import { View } from "gpui-kit";
import { agents, checking, exec, layout, run, settings, theme, window } from "herdr";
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
  verticalPanel,
} from "./rows.js";
import { pollProviderStatus } from "./status.js";
import {
  checkTokscaleUpdate,
  deferTokscaleUpdate,
  installTokscaleUpdate,
  readTokscaleUpdateState,
  shouldCheckTokscaleUpdate,
} from "./update.js";

const TICK_MS = 60 * 1000;
const ACTIVE_REFRESH_MS = 60 * 1000;
const IDLE_REFRESH_MS = 5 * 60 * 1000;
const FULL_PANEL_SIZE_BUFFER = 20;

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

function sidebarWidth(tree) {
  return findLayoutNode(tree, "sidebar")?.size?.px ?? Infinity;
}

export default class Tokscale extends View {
  init(_props, cx) {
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
    this.providerStatuses = {};
    this.updateState = readTokscaleUpdateState();
    this.checkingUpdate = false;
    this.installingUpdate = false;
    this.panelMode = "full";
    this.renderedMode = null;
    if (checking()) return;
    const savedPanelMode = localStorage.getItem("tokscale.panel-mode");
    if (savedPanelMode === "full" || savedPanelMode === "reduced") {
      this.panelMode = savedPanelMode;
    }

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
    this.checkingUpdate = true;
    if (this.updateState?.status !== "available") {
      this.updateState = { ...this.updateState, status: "checking", error: null };
    }
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.updateState = await checkTokscaleUpdate(cx, { force });
      } catch (error) {
        this.updateState = {
          ...this.updateState,
          status: "error",
          error: String(error?.message ?? error).slice(0, 180),
        };
      } finally {
        this.checkingUpdate = false;
        cx.notify();
      }
    });
  }

  installUpdate(cx) {
    if (this.installingUpdate || this.updateState?.status !== "available") return;
    this.installingUpdate = true;
    this.updateState = { ...this.updateState, status: "installing", error: null };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.updateState = await installTokscaleUpdate(cx);
      } catch (error) {
        this.updateState = {
          ...readTokscaleUpdateState(),
          status: "error",
          error: String(error?.message ?? error).slice(0, 180),
        };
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

  refreshProviderStatuses(cx) {
    if (!window()?.visible) return;
    for (const provider of TARGETS) {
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
    const node = findModNode(layout(), "tokscale");
    if (!node?.id) return;
    const desiredHeight = mode === "full"
      ? estimatedFullHeight(this.outputs, this.error, this.fullCardHeights) + FULL_PANEL_SIZE_BUFFER
      : estimatedVerticalHeight(this.outputs);
    const height = Math.max(node.min ?? 0, Math.ceil(desiredHeight));
    if (node.size?.px === height) return;
    run("layout.resize", { id: node.id, px: height });
  }

  togglePanelMode(cx, isReduced) {
    this.panelMode = isReduced ? "full" : "reduced";
    localStorage.setItem("tokscale.panel-mode", this.panelMode);
    this.resizePanelForMode(this.panelMode);
    cx.notify();
  }

  recordProviderCardMeasure(provider, windowHeight, cx) {
    const zoom = settings().zoom || 1;
    const height = Math.ceil(windowHeight / zoom);
    if (!Number.isFinite(height) || height <= 0 || this.fullCardHeights[provider] === height) return;
    this.fullCardHeights[provider] = height;
    if (this.renderedMode === "full") {
      if (this.panelMode === null) this.panelMode = "full";
      this.resizePanelForMode("full");
    }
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
          .filter((output) => TARGETS.includes(providerKey(output)))
          .sort((a, b) => TARGETS.indexOf(providerKey(a)) - TARGETS.indexOf(providerKey(b)));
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

  render() {
    const t = theme();
    const now = Date.now();
    const outputs = this.outputs ?? [];
    const tree = layout();
    const sidebar = sidebarWidth(tree);
    const compact = sidebar < 160;
    const verticalCompact = !compact && outputs.length > 0
      && this.panelMode === "reduced";
    this.renderedMode = compact ? "horizontal" : verticalCompact ? "reduced" : "full";
    const view = {
      t,
      now,
      width: this.size?.width ?? 0,
      outputs,
      loading: this.loading,
      error: this.error,
      activeMode: this.refreshInterval === ACTIVE_REFRESH_MS,
      updatedAt: this.updatedAt,
      providerStatuses: this.providerStatuses,
      updateState: this.updateState,
      canToggleMode: outputs.length > 0 && Boolean(findModNode(tree, "tokscale")?.id),
      onRefresh: (cx) => this.refresh(cx),
      onCheckUpdate: (cx) => this.checkUpdate(cx, true),
      onInstallUpdate: (cx) => this.installUpdate(cx),
      onDeferUpdate: (cx) => this.deferUpdate(cx),
      onToggleMode: (cx) => this.togglePanelMode(cx, verticalCompact),
      onCardMeasure: (provider, height, cx) => this.recordProviderCardMeasure(provider, height, cx),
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
      onResetCreditMeasure: (rowKey, kind, key, width, cx) =>
        this.recordResetCreditMeasure(rowKey, kind, key, width, cx),
    });
  }
}
