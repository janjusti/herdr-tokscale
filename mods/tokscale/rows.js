import { div } from "gpui-kit";
import { h_flex, Input, Scrollbar, v_flex } from "gpui-base";
import { DATE_LOCALE_OPTIONS, DEFAULT_DATE_FORMATS } from "./locale.js";
import {
  accountName,
  elapsedDurationText,
  elapsedText,
  fullDateTime,
  metricFacts,
  providerCardKey,
  parsedDate,
  providerKey,
  resetCreditAlertColor,
  resetCreditCountdown,
  resetDurationText,
  shortDate,
  weeklyCapacityInfo,
} from "./quota.js";
import { providerStatusPage } from "./status.js";
import { codexWatchDeadline } from "./codex-reset.js";

const EXHAUSTED_BAR = "#5c1a1a";
const COLLAPSED_IDENTITY_GAP = 3;
const COLLAPSED_CONTENT_GAP = 3;
const COLLAPSED_ACTION_GAP = 3;
const COLLAPSED_CARD_HORIZONTAL_INSET = 34;
const COLLAPSED_TOGGLE_WIDTH = 20;
const COLLAPSED_STATUS_WIDTH = 14;
const COLLAPSED_STATUS_GAP = 3;
const COLLAPSED_PROMISE_WIDTH = 104;
const PROVIDER_CARD_GAP = 6;
const PROVIDER_GRIP_INSET = 18;
const PROVIDER_SLIDE = { duration: 160, easing: "ease-out" };
const QUOTA_POLLING_TOOLTIP = "Tokscale checks quotas more often while an agent is working.";
const COMPACT_HEADER_WIDTH = 280;

function codexResetProbabilityColor(chance, t, stale) {
  if (stale) return t.dim;
  if (!Number.isFinite(chance)) return t.dim;
  if (chance >= 70) return t.blocked;
  if (chance >= 40) return t.ansi3 ?? t.accent;
  if (chance >= 20) return t.ansi2 ?? t.accent;
  return t.ansi4 ?? t.accent;
}

function providerTitle(provider) {
  const knownTitles = {
    cursor: "Cursor",
    codex: "Codex",
    antigravity: "Antigravity",
    grok: "Grok",
  };
  return knownTitles[provider] ?? provider.replace(/(^|[-_\s]+)([a-z0-9])/g, (_match, separator, letter) =>
    `${separator ? " " : ""}${letter.toUpperCase()}`);
}

function providerNameLink(element, provider, t, onOpenStatus) {
  if (!providerStatusPage(provider) || !onOpenStatus) return element;
  const title = providerTitle(provider);
  return element.cursor_pointer()
    .hover((style) => style.text_color(t.accent))
    .tooltip(`Open ${title} status page`)
    .accessibility_label(`${title}; open status page`)
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onOpenStatus(provider);
    });
}

function providerShortTitle(provider) {
  const knownTitles = { cursor: "Cu", codex: "Co", antigravity: "Ag", grok: "Gr" };
  return knownTitles[provider] ?? provider.slice(0, 2).toUpperCase();
}

function antigravityAccountQuotaGroup(output) {
  const label = output?.account?.label?.trim() ?? "";
  if (/^gemini\s+models?$/i.test(label)) return "Gemini Models";
  if (/^claude\s+and\s+gpt\s+models?$/i.test(label)) return "Claude and GPT models";
  return null;
}

function antigravityQuotaGroup(output, label) {
  if (/\bclaude\b|\bgpt\b/i.test(label)) return "Claude and GPT models";
  if (/\bgemini\s+models?\b/i.test(label)) return "Gemini Models";
  if (/\bgemini\b/i.test(label)) return "Gemini";
  return antigravityAccountQuotaGroup(output);
}

function providerMetadata(output, provider) {
  if (provider === "codex" || (provider === "antigravity" && antigravityAccountQuotaGroup(output))) {
    return null;
  }
  return accountName(output);
}

function metricDisplayLabel(provider, output, label) {
  if (provider !== "antigravity") return label;
  const group = antigravityQuotaGroup(output, label);
  if (!group || group === "Gemini"
      || /\bgemini\s+models?\b|\bclaude\b|\bgpt\b/i.test(label)) return label;
  return `${group} · ${label}`;
}

function compactMetricLabel(provider, label, output) {
  if (provider === "cursor") {
    return /other/i.test(label) ? "OM" : /model/i.test(label) ? "CM" : label.slice(0, 2);
  }
  if (provider === "codex") {
    return /weekly|week/i.test(label) ? "Wk" : /^5h$/i.test(label) ? "5h" : label.slice(0, 2);
  }
  if (provider === "antigravity") {
    const quotaGroup = antigravityQuotaGroup(output, label);
    const modelGroup = quotaGroup === "Gemini Models" ? "GM"
      : quotaGroup === "Gemini" ? "G"
        : quotaGroup === "Claude and GPT models" ? "C" : "";
    const window = /weekly|week/i.test(label)
      ? "Wk"
      : /\b(?:five|5)[ -]?hours?\b|\b5h\b/i.test(label) ? "5h" : "";
    if (window) return window;
    if (modelGroup) return modelGroup;
  }
  return label.slice(0, 2);
}

function providerStatusMark(
  status, t, now, id, provider, onOpenStatus, compact = false,
  dateFormats = DEFAULT_DATE_FORMATS,
) {
  if (!status) return null;
  const unavailable = status.kind === "unavailable";
  const incident = status.kind === "incident";
  const phase = status.phase?.toLowerCase() === "monitoring" ? "Monitoring recovery" : status.phase;
  const label = unavailable ? `${status.service} status feed unavailable` : `${status.service} · ${phase}`;
  const date = unavailable ? status.checkedAt : status.publishedAt;
  const elapsed = incident ? elapsedDurationText(status.publishedAt, now) : null;
  const elapsedForTooltip = unavailable ? elapsedText(date, now) : elapsed ?? elapsedText(date, now);
  const detail = unavailable ? status.error : status.detail;
  const tooltip = [
    label,
    status.title,
    detail?.length > 240 ? `${detail.slice(0, 237).trimEnd()}…` : detail,
    `${unavailable ? "Last attempt" : "Feed entry"} · ${elapsedForTooltip} ago (${fullDateTime(date, dateFormats)})`,
    incident && onOpenStatus ? "Click to open the service status page" : null,
  ].filter(Boolean).join("\n");

  const mark = div().id(`provider-status-${id}`).w(14).h(14).flex_none()
    .flex().items_center().justify_center().font_semibold()
    .when(incident && onOpenStatus, (el) => el.cursor_pointer())
    .when(unavailable, (el) => el.rounded(7).border(1).border_color(t.muted))
    .text_size(unavailable ? 9 : 12).text_color(unavailable ? t.muted : t.ansi3 ?? t.accent)
    .accessibility_label(incident && onOpenStatus ? `${label}; open status page` : label)
    .child(unavailable ? "?" : "⚠︎");
  if (!incident) return mark.tooltip(tooltip);

  return h_flex().id(`provider-status-group-${id}`).flex_none().items_center()
    .gap(compact ? 1 : 3).tooltip(tooltip)
    .accessibility_label(incident && onOpenStatus ? `${label}; open status page` : label)
    .when(onOpenStatus, (el) => el.cursor_pointer().rounded(4)
      .hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onOpenStatus(provider);
      }))
    .children([
      mark,
      div().id(`provider-status-age-${id}`).flex_none().font_semibold()
        .text_size(compact ? 7 : 9).text_color(t.ansi3 ?? t.accent)
        .child(elapsed ?? "—"),
    ]);
}

function toolbarButton({ id, label, icon, tooltip, t, compact, loading = false, color, onClick }) {
  return div().id(id).flex_none()
    .when(compact, (el) => el.w(20).h(20).p(0).flex().items_center().justify_center())
    .when(!compact, (el) => el.px(6).p(4))
    .rounded(5).bg(loading ? t.surface : t.raised).text_size(compact ? 12 : 10)
    .text_color(loading ? t.muted : color ?? t.foreground)
    .tooltip(tooltip)
    .when(!loading, (el) => el.hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => onClick(cx)))
    .child(compact ? icon : label);
}

function updateSettingsButton({ updateState, t, compact, onOpenSettings }) {
  const busy = updateState?.status === "checking" || updateState?.status === "installing";
  const error = updateState?.error;
  const failedAction = updateState?.errorKind === "install" ? "Update failed" : "Update check failed";
  const available = updateState?.status === "available" && !updateState.snoozed;
  return toolbarButton({
    id: compact ? "tokscale-settings-compact" : "tokscale-settings",
    label: error ? failedAction : available ? "Update available" : "Settings",
    icon: error ? "!" : available ? "↑" : busy ? "…" : "⚙",
    tooltip: error
      ? `${failedAction}: ${error}. Open settings to retry.`
      : available
        ? `Version ${updateState.availableVersion} is available. Open settings to manage updates.`
      : busy
        ? "Tokscale update settings · Check in progress"
        : "Tokscale update settings",
    t,
    compact,
    color: error ? t.blocked : undefined,
    onClick: onOpenSettings,
  });
}

function settingsChoice({ id, label, description, selected, t, onClick }) {
  return h_flex().id(id).items_center().gap(8).p(8).rounded(5)
    .bg(selected ? t.selected : t.raised)
    .border(1).border_color(selected ? t.accent : t.border)
    .hover((style) => style.bg(t.hover))
    .on_click((_event, cx) => onClick(cx))
    .children([
      div().w(16).flex_none().text_size(12)
        .text_color(selected ? t.accent : t.muted).child(selected ? "●" : "○"),
      v_flex().flex_1().gap(2).children([
        div().text_size(10).font_semibold().text_color(t.foreground).child(label),
        div().text_size(9).text_color(t.muted).child(description),
      ]),
    ]);
}

function settingsFilterToggle({ id, label, visible, t, onClick, tooltipLabel = label, nested = false }) {
  const state = visible ? "Included" : "Hidden";
  return h_flex().id(id).items_center().justify_between().gap(8).px(8).p(6).rounded(5)
    .when(nested, (el) => el.pl(14))
    .bg(visible ? (nested ? t.surface : t.raised) : t.surface)
    .border(1).border_color(visible ? t.border : t.input)
    .hover((style) => style.bg(t.hover))
    .tooltip(`${tooltipLabel} · ${visible ? "Included by permanent filters" : "Hidden by a permanent filter"}`)
    .on_click((_event, cx) => onClick(cx))
    .children([
      div().flex_1().min_w(0).truncate().text_size(10)
        .text_color(visible ? t.foreground : t.muted).tooltip(tooltipLabel).child(label),
      h_flex().flex_none().items_center().gap(4).children([
        div().text_size(10).text_color(visible ? t.accent : t.muted).child(visible ? "●" : "○"),
        div().text_size(9).text_color(visible ? t.accent : t.muted).child(state),
      ]),
    ]);
}

const DATE_FORMAT_FIELD_LABELS = {
  dateLocale: "Date",
  timeLocale: "Time",
  weekdayLocale: "Weekday",
};

function dateFormatLocaleField({ field, value, input, error, t, onHelp }) {
  const option = DATE_LOCALE_OPTIONS.find((item) => item.value === value);
  const exampleKey = `${field.replace("Locale", "")}Example`;
  const fieldName = DATE_FORMAT_FIELD_LABELS[field];
  const helperText = error ?? `Example · ${option?.[exampleKey] ?? value}`;
  const compactMessage = error
    ? (value ? "Invalid locale" : "Enter code")
    : option?.[exampleKey] ?? value;
  return v_flex().id(`tokscale-${field}`).flex_1().min_w(0).gap(4).children([
    h_flex().w_full().items_center().justify_between().gap(2).children([
      div().min_w(0).truncate().text_size(10).font_semibold().text_color(t.foreground)
        .child(fieldName),
      toolbarButton({
        id: `tokscale-${field}-help`,
        label: "Help",
        icon: "?",
        tooltip: `Browse ${fieldName.toLowerCase()} locale templates`,
        t,
        compact: true,
        onClick: (cx) => onHelp(field, cx),
      }),
    ]),
    div().h(34).w_full().px(6).flex().items_center().rounded(5).bg(t.input).border(1)
      .border_color(error ? t.blocked : t.border)
      .child(Input.new(input).w_full().h_full().text_size(11).text_color(t.foreground)),
    div().w_full().truncate().text_size(8).text_color(error ? t.blocked : t.dim)
      .tooltip(helperText).child(compactMessage),
  ]);
}

export function updateSettingsPanel({
  t, updateState, updateMode, onSelectMode, onCheckUpdate, onInstallUpdate, onDeferUpdate, onClose,
  dateLocale, timeLocale, weekdayLocale, localeInputs, localeErrors, onOpenLocaleHelper,
  providerVisibility, onSelectProviderVisibility, filterOptions, hiddenProviders, hiddenCategories,
  onToggleHiddenProvider, onToggleHiddenCategory,
}) {
  const busy = updateState?.status === "checking" || updateState?.status === "installing";
  const available = updateState?.status === "available" && !updateState.snoozed;
  const error = updateState?.error;
  const errorLabel = updateState?.errorKind === "install" ? "Update failed" : "Update check failed";
  const status = error
    ? `${errorLabel}: ${error}`
    : updateState?.status === "checking"
      ? "Checking for updates…"
      : updateState?.status === "installing"
        ? "Installing update…"
        : updateState?.snoozed
          ? `Version ${updateState.availableVersion} deferred for seven days.`
        : available
          ? `Version ${updateState.availableVersion} is available.`
          : updateState?.status === "current"
            ? `Up to date${updateState.latestVersion ? ` · ${updateState.latestVersion}` : ""}`
            : "Update status has not been checked yet.";

  const providers = filterOptions?.providers ?? [];
  const categories = filterOptions?.categories ?? [];
  const categoriesByProvider = new Map();
  for (const category of categories) {
    if (!categoriesByProvider.has(category.provider)) categoriesByProvider.set(category.provider, []);
    categoriesByProvider.get(category.provider).push(category);
  }
  const providerGroups = providers.map((provider, providerIndex) => {
    const providerCategories = categoriesByProvider.get(provider) ?? [];
    return v_flex().id(`tokscale-filter-group-${providerIndex}`).gap(4).children([
      settingsFilterToggle({
        id: `tokscale-filter-provider-${providerIndex}`,
        label: providerTitle(provider),
        visible: hiddenProviders?.[provider] !== true,
        t,
        onClick: (cx) => onToggleHiddenProvider(provider, cx),
      }),
      ...providerCategories.map(({ key, label }, categoryIndex) => settingsFilterToggle({
        id: `tokscale-filter-category-${providerIndex}-${categoryIndex}`,
        label,
        tooltipLabel: `${providerTitle(provider)} · ${label}`,
        visible: hiddenCategories?.[key] !== true,
        t,
        nested: true,
        onClick: (cx) => onToggleHiddenCategory(key, cx),
      })),
    ]);
  });
  const settingsContent = [
    div().text_size(11).font_semibold().text_color(t.foreground).child("Date and time formats"),
    div().text_size(9).text_color(t.muted)
      .child("Choose a locale code for each component."),
    h_flex().id("tokscale-date-format-locales").w_full().gap(8).children([
      dateFormatLocaleField({
        field: "dateLocale", value: dateLocale, input: localeInputs.dateLocale,
        error: localeErrors.dateLocale, t, onHelp: onOpenLocaleHelper,
      }),
      dateFormatLocaleField({
        field: "timeLocale", value: timeLocale, input: localeInputs.timeLocale,
        error: localeErrors.timeLocale, t, onHelp: onOpenLocaleHelper,
      }),
      dateFormatLocaleField({
        field: "weekdayLocale", value: weekdayLocale, input: localeInputs.weekdayLocale,
        error: localeErrors.weekdayLocale, t, onHelp: onOpenLocaleHelper,
      }),
    ]),
    div().text_size(11).font_semibold().text_color(t.foreground).child("Provider visibility mode"),
    settingsChoice({
      id: "tokscale-provider-visibility-all",
      label: "All providers",
      description: "Include every provider unless a permanent filter hides it.",
      selected: providerVisibility === "all",
      t,
      onClick: (cx) => onSelectProviderVisibility("all", cx),
    }),
    settingsChoice({
      id: "tokscale-provider-visibility-agents",
      label: "Only providers with an open agent",
      description: "Limit results to providers with a matching open agent; permanent filters still apply.",
      selected: providerVisibility === "agents",
      t,
      onClick: (cx) => onSelectProviderVisibility("agents", cx),
    }),
    div().text_size(11).font_semibold().text_color(t.foreground).child("Permanent filters"),
    div().text_size(9).text_color(t.muted)
      .child("Hide a whole provider or only one of its quota categories."),
    div().text_size(10).font_semibold().text_color(t.foreground)
      .child(`Providers and categories · ${providers.length} providers, ${categories.length} categories`),
    ...providerGroups,
    ...(categories.length === 0
      ? [div().text_size(9).text_color(t.dim)
        .child("Quota categories appear after Tokscale returns usage data.")]
      : []),
    div().text_size(11).font_semibold().text_color(t.foreground).child("Updates"),
    div().text_size(10).text_color(t.muted).child("Updates from janjusti/herdr-tokscale"),
    settingsChoice({
      id: "tokscale-update-mode-manual",
      label: "Ask before installing",
      description: "Show an update notice and wait for your confirmation.",
      selected: updateMode === "manual",
      t,
      onClick: (cx) => onSelectMode("manual", cx),
    }),
    settingsChoice({
      id: "tokscale-update-mode-automatic",
      label: "Install automatically",
      description: "Install newer versions as soon as a check finds them.",
      selected: updateMode === "automatic",
      t,
      onClick: (cx) => onSelectMode("automatic", cx),
    }),
    div().id("tokscale-update-status").p(8).rounded(5).bg(t.raised)
      .text_size(10).text_color(error ? t.blocked : t.muted).child(status),
    h_flex().items_center().gap(5).children([
      toolbarButton({
        id: "tokscale-settings-check-now",
        label: updateState?.errorKind === "check" ? "Retry" : "Check now",
        icon: busy ? "…" : updateState?.errorKind === "check" ? "!" : "↻",
        tooltip: error
          ? `${errorLabel}: ${error}. Click to check again.`
          : "Check for updates now",
        t,
        compact: false,
        loading: busy,
        color: error ? t.blocked : undefined,
        onClick: onCheckUpdate,
      }),
      available ? toolbarButton({
        id: "tokscale-settings-install",
        label: updateState?.errorKind === "install" ? "Retry update" : "Update",
        icon: "↑",
        tooltip: "Replace the managed files with the published version",
        t,
        compact: false,
        color: t.accent,
        onClick: onInstallUpdate,
      }) : null,
      available ? toolbarButton({
        id: "tokscale-settings-later",
        label: "Later",
        icon: "×",
        tooltip: "Remind me in seven days",
        t,
        compact: false,
        onClick: onDeferUpdate,
      }) : null,
    ].filter(Boolean)),
    div().text_size(9).text_color(t.dim)
      .child("Updates replace the managed mod files with the repository versions; local edits to those files are overwritten."),
  ];

  return v_flex().id("tokscale-settings-root").w(340).max_h(640).gap(10).p(14).bg(t.surface).children([
    h_flex().items_center().justify_between().children([
      div().text_size(14).font_semibold().text_color(t.foreground).child("Tokscale settings"),
      toolbarButton({
        id: "tokscale-settings-close",
        label: "Close",
        icon: "×",
        tooltip: "Close settings",
        t,
        compact: false,
        onClick: onClose,
      }),
    ]),
    v_flex().id("tokscale-settings-content").w_full().h(550).min_h(0)
      .overflow_y_scrollbar().gap(10).children(settingsContent),
  ]);
}

export function dateLocaleHelperPanel({ t, field, locale, onChoose, onClose }) {
  const fieldLabel = DATE_FORMAT_FIELD_LABELS[field] ?? "Date";
  const exampleKey = `${field.replace("Locale", "")}Example`;
  return v_flex().id("tokscale-locale-helper").w(380).max_h(560).gap(10).p(14).bg(t.surface)
    .children([
      h_flex().items_center().justify_between().children([
        div().text_size(13).font_semibold().text_color(t.foreground)
          .child(`Choose a ${fieldLabel.toLowerCase()} locale`),
        toolbarButton({
          id: "tokscale-locale-helper-close",
          label: "Close",
          icon: "×",
          tooltip: "Close locale help",
          t,
          compact: false,
          onClick: onClose,
        }),
      ]),
      div().text_size(9).text_color(t.muted)
        .child(`Selecting a template changes only the ${fieldLabel.toLowerCase()} format.`),
      v_flex().id("tokscale-locale-options").w_full().h(470).min_h(0)
        .overflow_y_scrollbar().gap(6).children(DATE_LOCALE_OPTIONS.map((option) => settingsChoice({
          id: `tokscale-locale-helper-${option.value.toLowerCase()}`,
          label: `${option.label} · ${option.value}`,
          description: option[exampleKey],
          selected: locale === option.value,
          t,
          onClick: (cx) => onChoose(option.value, cx),
        }))),
    ]);
}

function updateNotice({ updateState, t, compact, onInstallUpdate, onDeferUpdate }) {
  if (updateState?.status !== "available" || updateState.snoozed) return null;
  const version = updateState.availableVersion;
  return h_flex().id("tokscale-update-notice").items_center().gap(5).px(6).p(4)
    .rounded(5).bg(t.raised)
    .children([
      div().flex_1().min_w(0).truncate().text_size(9).text_color(t.foreground)
        .tooltip("This replaces the managed Tokscale mod files with the published version.")
        .child(`Tokscale for Herdr update ${version ?? "available"}`),
      toolbarButton({
        id: "tokscale-update-install",
        label: updateState?.errorKind === "install" ? "Retry" : "Update",
        icon: "↑",
        tooltip: "Install this update from the published repository",
        t,
        compact,
        color: t.accent,
        onClick: onInstallUpdate,
      }),
      toolbarButton({
        id: "tokscale-update-later",
        label: "Later",
        icon: "×",
        tooltip: "Remind me in seven days",
        t,
        compact,
        onClick: onDeferUpdate,
      }),
    ]);
}

function listedResetCredits(output) {
  const credits = output?.reset_credits?.credits;
  if (!Array.isArray(credits)) return [];
  return credits
    .filter((credit) => credit?.status === "available" && parsedDate(credit?.expires_at))
    .sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime());
}

function metricCollapseKey(cardKey, index, metric) {
  const label = String(metric?.label ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `${cardKey}:metric:${index}:${label}`;
}

function metricCollapsedByDefault(provider, metric) {
  return provider === "cursor" && /\bother\s+models?\b/i.test(String(metric?.label ?? ""));
}

function metricIsCollapsed(provider, metric, key, collapsedMetrics = {}) {
  return typeof collapsedMetrics?.[key] === "boolean"
    ? collapsedMetrics[key]
    : metricCollapsedByDefault(provider, metric);
}

function weeklyStatusView(status, t) {
  if (!status.highlightIndex) {
    return div().text_size(9).text_color(status.color).tooltip(status.tooltip)
      .child(status.label);
  }
  return h_flex().items_center().gap(3).tooltip(status.tooltip)
    .children([
      div().text_size(9).text_color(status.color).child(status.labelPrefix),
      div().flex_none().px(4).p(2).rounded(4).bg(t.raised).border(1).border_color(t.blocked)
        .text_size(9).font_semibold().text_color(t.blocked).child(status.indexText),
    ]);
}

function metricRow(metric, t, id, provider, now, weeklyCapacity, output, collapsed, onToggle, dateFormats = DEFAULT_DATE_FORMATS) {
  const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
  const quotaLabel = metricDisplayLabel(provider, output, facts.quotaLabel);
  const details = [
    facts.reset && facts.resetTooltip
      ? (facts.highlightReset || facts.urgentReset
        ? div().px(4).p(2).rounded(4).bg(t.raised).text_size(9).font_semibold()
          .text_color(facts.urgentReset ? t.blocked : (t.ansi3 ?? t.accent))
          .tooltip(`Resets in ${facts.resetTooltip}`).child(facts.reset)
        : div().text_size(9).text_color(t.dim).tooltip(`Resets in ${facts.resetTooltip}`).child(facts.reset))
      : null,
    facts.daily !== null && facts.showPace
      ? div().text_size(9).text_color(facts.paceColor).tooltip(facts.dailyTooltip)
        .child(facts.paceLabel)
      : null,
    facts.weeklyStatus
      ? weeklyStatusView(facts.weeklyStatus, t)
      : facts.showTrend
      ? div().text_size(9).text_color(facts.trend.color).tooltip(facts.trend.tooltip)
        .child(facts.trend.label)
      : null,
  ].filter(Boolean);
  const hasDetails = facts.validPercent || details.length > 0;
  const toggleLabel = `${collapsed ? "Expand" : "Collapse"} ${quotaLabel} details`;
  const header = h_flex().items_center().justify_between().gap(6)
    .when(hasDetails, (el) => el.cursor_pointer().px(2).rounded(3)
      .hover((style) => style.bg(t.hover))
      .tooltip(toggleLabel)
      .accessibility_label(toggleLabel)
      .on_click((_event, cx) => onToggle(cx)))
    .children([
      h_flex().flex_1().min_w(0).items_center().gap(4).children([
        div().w(8).flex_none().text_size(8).text_color(t.muted)
          .child(hasDetails ? collapsed ? "▸" : "▾" : ""),
        div().flex_1().min_w(0).truncate().text_size(10).text_color(t.foreground)
          .tooltip(quotaLabel).child(quotaLabel),
      ]),
      div().flex_none().text_size(10).text_color(facts.color).font_semibold()
        .tooltip(facts.unavailableText).child(facts.remainingText),
    ]);
  const children = [
    header,
    !collapsed && facts.validPercent
      ? (facts.spent
        ? div().h(4).w_full().rounded(2).bg(EXHAUSTED_BAR)
        : h_flex().h(4).gap(1).children(Array.from({ length: 10 }, (_, index) => {
          const segmentFill = Math.max(0, Math.min(1, facts.value / 10 - index)) * 100;
          return div().flex_1().h(4).rounded(2).bg(t.raised)
            .child(div().w(`${segmentFill}%`).h(4).rounded(2).bg(facts.color));
        })))
      : null,
    !collapsed && details.length
      ? h_flex().items_center().justify_between().gap(4).children(details)
      : null,
  ].filter(Boolean);

  return v_flex().id(id).gap(4).children(children);
}

function compactMetricRow(metric, index, provider, t, now, weeklyCapacity, output, dateFormats = DEFAULT_DATE_FORMATS) {
  const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
  const label = metricDisplayLabel(provider, output, facts.quotaLabel);
  const shortLabel = compactMetricLabel(provider, facts.quotaLabel, output);
  const tooltip = [
    `${providerTitle(provider)} · ${label}`,
    facts.unavailableText,
    facts.reset ? `Resets in ${facts.reset}${facts.resetTooltip ? ` · ${facts.resetTooltip}` : ""}` : null,
    facts.showTrend && facts.trend?.exhaustion ? facts.trend.tooltip : null,
    facts.weeklyStatus ? `${facts.weeklyStatus.label}: ${facts.weeklyStatus.tooltip}` : null,
  ].filter(Boolean).join("\n");

  return v_flex().id(`compact-metric-${provider}-${index}`).w(34).gap(2).tooltip(tooltip)
    .children([
      h_flex().items_center().justify_between().children([
        div().text_size(8).text_color(t.dim).child(shortLabel),
        div().text_size(8).text_color(facts.validPercent ? facts.color : t.muted).font_semibold()
          .child(facts.remainingPercentText ?? "—"),
      ]),
      div().w(34).h(3).rounded(2).bg(facts.spent ? EXHAUSTED_BAR : t.raised)
        .when(!facts.spent, (el) => el.child(div().w(`${facts.value}%`).h(3).rounded(2).bg(facts.color))),
    ]);
}

function providerWeeklyCapacity(provider, metrics, now, output) {
  if (provider !== "codex" && provider !== "antigravity") return null;
  return weeklyCapacityInfo(metrics, provider, now, output?.reset_credits?.credits);
}

function codexWatchWindowText(watch, dateFormats = DEFAULT_DATE_FORMATS) {
  const timeWindow = watch?.window;
  if (!timeWindow) return null;
  const deadline = codexWatchDeadline(watch);
  if (deadline) {
    const label = timeWindow.targetKind === "deadline" ? "By"
      : timeWindow.targetAt ? "Target" : "Window ends";
    return `${label} ${fullDateTime(deadline, dateFormats)} (local time)`;
  }
  return timeWindow.label || null;
}

function codexWatchTooltip(watch, dateFormats = DEFAULT_DATE_FORMATS) {
  return [
    "Codex Reset · explicit reset promise",
    "Promise signal · not a confirmed reset.",
    watch?.summary,
    watch?.pending === "done" ? "Tibo said the reset is done; the monitor has not confirmed it yet."
      : watch?.pending === "on_its_way" ? "Tibo said a reset is on its way."
        : null,
    codexWatchWindowText(watch, dateFormats),
    watch?.stale ? "This Watch data may be stale." : null,
    watch?.url ? "Click to open the original post." : "Click to open Codex Reset.",
  ].filter(Boolean).join("\n");
}

function codexPromiseWindowLabel(watch, now) {
  const deadline = codexWatchDeadline(watch);
  if (deadline) return deadline > now ? resetDurationText(deadline, now) : "Time passed";
  if (watch?.pending === "done") return "Awaiting confirmation";
  if (watch?.pending === "on_its_way") return "On its way";
  if (watch?.window?.label) return watch.window.label;
  return "No time window";
}

function codexPromiseMark(
  watch, t, id, onOpenResetSource, now, width, showCountdown, dateFormats = DEFAULT_DATE_FORMATS,
) {
  if (!watch) return null;
  return h_flex().id(id).flex_none().w(width).items_center().justify_center().gap(3).px(2).p(3).rounded(4)
    .bg(t.raised).border(1).border_color(t.ansi3 ?? t.accent)
    .text_size(showCountdown ? 9 : 7)
    .cursor_pointer().tooltip(codexWatchTooltip(watch, dateFormats))
    .accessibility_label("Codex reset explicit promise alert")
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onOpenResetSource?.(watch.url);
    })
    .children([
      div().flex_none().font_semibold().text_color(t.ansi3 ?? t.accent).child("PROMISE"),
      showCountdown
        ? div().min_w(0).truncate().text_color(t.foreground).child(codexPromiseWindowLabel(watch, now))
        : null,
    ].filter(Boolean));
}

function codexWatchRow(watch, t, id, onOpenResetSource, now, dateFormats = DEFAULT_DATE_FORMATS) {
  if (!watch) return null;
  const windowText = codexPromiseWindowLabel(watch, now);
  const tooltip = codexWatchTooltip(watch, dateFormats);
  return h_flex().id(id).min_w(0).items_center().gap(5)
    .px(5).p(4).rounded(4)
    .bg(t.raised).border(1).border_color(t.ansi3 ?? t.accent)
    .text_size(9).text_color(t.foreground)
    .cursor_pointer().tooltip(tooltip)
    .accessibility_label("Codex reset explicit promise alert")
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onOpenResetSource?.(watch.url);
    })
    .children([
      div().flex_none().font_semibold().text_color(t.ansi3 ?? t.accent).child("PROMISE"),
      div().flex_1().min_w(0).truncate().text_color(t.foreground)
        .child(`Codex reset · ${watch.summary}`),
      windowText
        ? div().flex_none().text_size(8).text_color(t.muted).child(windowText)
        : null,
    ].filter(Boolean));
}

function compactProvider(
  output, index, t, now, showFullName, status, onOpenStatus, codexResetWatch, onOpenResetSource,
  dateFormats = DEFAULT_DATE_FORMATS,
) {
  const provider = providerKey(output);
  const name = providerTitle(provider);
  const incidentStatus = status?.kind === "incident";
  const metrics = Array.isArray(output.metrics) ? output.metrics : [];
  const weeklyCapacity = providerWeeklyCapacity(provider, metrics, now, output);
  const resetCredits = listedResetCredits(output);
  const availableCount = Math.max(resetCredits.length, Number(output?.reset_credits?.available_count) || 0);
  const resetDetails = resetCredits.slice(0, 2).map((credit) => {
    const countdown = resetCreditCountdown(credit.expires_at, now);
    return countdown
      ? `⚠ ${name} reset expires in ${countdown} (${fullDateTime(credit.expires_at, dateFormats)})`
      : `${name} reset available until ${fullDateTime(credit.expires_at, dateFormats)}`;
  });
  if (availableCount > 2) resetDetails.push(`+${availableCount - 2} resets available`);
  const soonCredit = resetCredits.find((credit) => resetCreditCountdown(credit.expires_at, now));
  const soonCountdown = soonCredit ? resetCreditCountdown(soonCredit.expires_at, now) : null;
  const promiseWatch = provider === "codex" ? codexResetWatch : null;
  const statusMark = providerStatusMark(status, t, now, `rail-${index}`, provider, onOpenStatus, true, dateFormats);
  const displayedName = showFullName && !status && name.length <= 6
    ? name
    : providerShortTitle(provider);
  const tooltip = [
    `${name}${output.plan ? ` · ${output.plan}` : ""}`,
    availableCount ? `${availableCount} resets available` : null,
    ...resetDetails,
  ].filter(Boolean).join("\n");
  return v_flex().id(`compact-provider-${provider}-${index}`).w(36).items_center().gap(4)
    .tooltip(tooltip)
    .children([
      h_flex().w(36).items_center().justify_center().gap(2).children([
        providerNameLink(
          div().truncate().text_center().text_size(9).font_semibold().text_color(t.foreground),
          provider,
          t,
          onOpenStatus,
        ).child(displayedName),
        incidentStatus ? null : statusMark,
      ].filter(Boolean)),
      incidentStatus
        ? h_flex().w(36).items_center().justify_center().child(statusMark)
        : null,
      promiseWatch
        ? codexPromiseMark(promiseWatch, t, `codex-reset-promise-rail-${index}`, onOpenResetSource, now, 36, false, dateFormats)
        : null,
      soonCountdown
        ? div().w(36).text_center().text_size(8).font_semibold()
          .text_color(resetCreditAlertColor(soonCredit.expires_at, now, t) ?? t.blocked)
          .tooltip(`Available reset expires in ${soonCountdown} · ${fullDateTime(soonCredit.expires_at, dateFormats)}`)
          .child(`⚠ ${soonCountdown.split(" ")[0]}`)
        : null,
      ...metrics.map((metric, metricIndex) =>
        compactMetricRow(metric, metricIndex, provider, t, now, weeklyCapacity, output, dateFormats)),
    ].filter(Boolean));
}

function fitResetCredits(credits, availableCount, state, creditKeys) {
  const maxVisible = Math.min(credits.length, availableCount);
  for (let visibleCount = maxVisible; visibleCount >= 0; visibleCount -= 1) {
    const overflow = availableCount - visibleCount;
    let needed = 0;
    let measured = true;
    for (let index = 0; index < visibleCount; index += 1) {
      const width = state.credits[creditKeys[index]];
      if (!Number.isFinite(width)) {
        measured = false;
        break;
      }
      needed += width;
    }
    if (!measured) return maxVisible;

    if (overflow > 0) {
      const label = `+${overflow}`;
      const width = state.overflow[overflow] ?? label.length * 6;
      needed += width;
    }
    const itemCount = visibleCount + (overflow > 0 ? 1 : 0);
    needed += Math.max(0, itemCount - 1) * 4;
    if (needed <= state.width) return visibleCount;
  }
  return 0;
}

function resetCreditsRow(
  output, t, now, rowKey, state, onMeasure, forecastState, codexResetWatch, onOpenResetSource,
  onDismissCodexReset, dateFormats = DEFAULT_DATE_FORMATS,
) {
  const resetCredits = output?.reset_credits;
  const forecast = forecastState?.data;
  const isCodex = providerKey(output) === "codex";
  const promiseWatch = isCodex ? codexResetWatch : null;
  const hasResetCredits = resetCredits !== null && typeof resetCredits === "object";
  if (!hasResetCredits && !(isCodex && (forecast || forecastState?.error || promiseWatch))) return null;
  const credits = listedResetCredits(output);
  const creditKeys = credits.map((credit, index) => `${index}:${credit.expires_at}`);
  const availableCount = Math.max(credits.length, Math.floor(Number(resetCredits?.available_count) || 0));
  const visibleCount = Number.isFinite(state.width)
    ? fitResetCredits(credits, availableCount, state, creditKeys)
    : credits.length;
  const visible = credits.slice(0, visibleCount);
  const overflow = Math.max(0, availableCount - visible.length);
  const items = visible.map((credit, index) => {
    const date = shortDate(credit.expires_at, dateFormats);
    const dateTime = fullDateTime(credit.expires_at, dateFormats);
    const countdown = resetCreditCountdown(credit.expires_at, now);
    const alertColor = resetCreditAlertColor(credit.expires_at, now, t);
    const label = countdown ? `⚠ Expires in ${countdown}` : date ?? "Reset";
    const tooltip = countdown
      ? `⚠ Available reset expires in ${countdown}${dateTime ? ` · ${dateTime}` : ""}`
      : dateTime ? `Expires in ${dateTime}` : credit.title ?? "Reset available";
    const key = creditKeys[index];
    return div().id(`reset-credit-${rowKey}-${index}`).flex_none()
      .on_size_change((size, cx) => onMeasure("credits", key, size.width, cx))
      .px(alertColor ? 6 : 5).p(alertColor ? 4 : 3).rounded(4).bg(t.raised)
      .when(Boolean(alertColor), (el) => el.border(1).border_color(alertColor))
      .text_size(alertColor ? 10 : 9)
      .when(Boolean(alertColor), (el) => el.font_semibold())
      .text_color(alertColor ?? t.foreground)
      .tooltip(tooltip)
      .child(label);
  });
  if (overflow > 0) {
    const hiddenCredits = credits.slice(visible.length).map((credit) => {
      const date = fullDateTime(credit.expires_at, dateFormats);
      const countdown = resetCreditCountdown(credit.expires_at, now);
      return countdown
        ? `⚠ Expires in ${countdown}${date ? ` · ${date}` : ""}`
        : date ? `Expires in ${date}` : "Reset available";
    });
    const hiddenCount = Math.max(0, overflow - hiddenCredits.length);
    const tooltip = [
      `${overflow} reset${overflow === 1 ? "" : "s"} hidden due to limited space`,
      ...hiddenCredits,
      hiddenCount > 0 ? `${hiddenCount} without expiration details` : null,
    ].filter(Boolean).join("\n");
    items.push(div().id(`reset-credit-overflow-${rowKey}`).flex_none()
      .on_size_change((size, cx) => onMeasure("overflow", overflow, size.width, cx))
      .text_size(9).text_color(t.muted).tooltip(tooltip).child(`+${overflow}`));
  }

  const forecastAge = forecast?.updatedAt ? Math.max(0, now - forecast.updatedAt) : null;
  const forecastStale = forecastAge !== null
    && (forecastAge > 15 * 60 * 1000 || Boolean(forecastState?.error));
  const forecastTooltip = [
    "Global reset or new banked reset probability · Codex Reset",
    "Experimental historical forecast; separate from the promise signal.",
    forecast?.updatedAt ? `Updated ${elapsedText(forecast.updatedAt, now)} ago` : null,
    forecastStale ? "This forecast may be stale." : null,
    forecastState?.error ? `Last refresh failed: ${forecastState.error}` : null,
    "Click to open the forecast source.",
  ].filter(Boolean).join("\n");
  const forecastAvailable = Number.isInteger(forecast?.chance24h) && Number.isInteger(forecast?.chance48h);
  const resetDetectedAt = forecast?.lastResetAt;
  const resetDetection = Number.isFinite(resetDetectedAt)
    && String(resetDetectedAt) !== String(forecastState?.dismissedResetAt ?? "")
    ? (() => {
      const age = elapsedText(resetDetectedAt, now);
      return h_flex().id(`codex-reset-detected-${resetDetectedAt}`).flex_none()
        .items_center().gap(3).px(4).p(3).rounded(4).bg(t.raised)
        .text_size(8).text_color(t.done).cursor_pointer()
        .tooltip([
          `Codex Reset observed a reset ${age} ago.`,
          "This reflects the tracker's monitoring accounts, not a reset confirmed on your account.",
          "Double-click to dismiss until another reset is observed.",
        ].join("\n"))
        .accessibility_label(`Reset observed by Codex Reset ${age} ago; double-click to dismiss`)
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((event, cx) => {
          cx.stop_propagation();
          if (event.click_count === 2) onDismissCodexReset?.(resetDetectedAt, cx);
        })
        .children([
          div().flex_none().font_semibold().text_color(t.done).child("✓"),
          div().flex_none().text_color(t.foreground).child(`${age} ago`),
        ]);
    })()
    : null;
  const probabilityChips = [
    ["24h", forecast?.chance24h],
    ["48h", forecast?.chance48h],
  ].map(([label, chance]) => {
    const percentColor = codexResetProbabilityColor(chance, t, forecastStale);
    const outline = !forecastStale && Number.isFinite(chance) && chance >= 40;
    return h_flex().id(`codex-reset-probability-${rowKey}-${label}`).flex_none()
      .items_center().gap(3).px(4).p(3).rounded(4).bg(t.raised)
      .when(outline, (el) => el.border(1).border_color(percentColor))
      .text_size(8).tooltip(forecastTooltip)
      .cursor_pointer()
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onOpenResetSource?.(null);
      })
      .children([
        div().text_color(t.muted).child(label),
        div().font_semibold().text_color(percentColor).child(`${chance}%`),
      ]);
  });
  const probabilities = isCodex && !promiseWatch && forecastAvailable
    ? h_flex().flex_none().items_center().gap(4)
      .children(probabilityChips)
    : isCodex && !promiseWatch && (forecast || forecastState?.error)
      ? div().flex_none().text_size(8).text_color(t.dim)
        .tooltip(forecastState?.error ?? "Combined global or new banked reset forecast unavailable from Codex Reset.")
        .child("Forecast unavailable")
      : null;
  const creditList = availableCount > 0
    ? h_flex().id(`reset-credit-list-${rowKey}`).flex_1().min_w(0).items_center().gap(4)
      .overflow_x_hidden()
      .on_size_change((size, cx) => onMeasure("row", "width", size.width, cx))
      .children(items)
    : null;
  const promise = promiseWatch
    ? h_flex().id(`codex-reset-promise-${rowKey}`).flex_none().max_w(150)
      .items_center().gap(4).px(5).p(3).rounded(4)
      .bg(t.raised).border(1).border_color(t.ansi3 ?? t.accent)
      .text_size(9).cursor_pointer().tooltip(codexWatchTooltip(promiseWatch, dateFormats))
      .accessibility_label("Explicit Codex reset promise, not confirmed reset")
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onOpenResetSource?.(promiseWatch.url);
      })
      .children([
        div().flex_none().font_semibold().text_color(t.ansi3 ?? t.accent).child("PROMISE"),
        div().min_w(0).max_w(84).truncate().text_color(t.foreground)
          .child(codexPromiseWindowLabel(promiseWatch, now)),
      ])
    : null;

  return h_flex().items_center().gap(6).children([
    div().flex_none().text_size(9).text_color(t.muted).child("Resets:"),
    resetDetection,
    creditList,
    promise,
    probabilities,
  ].filter(Boolean));
}

function collapsedProviderSummary(
  output, metrics, provider, t, now, weeklyCapacity, cardKey, onMeasure,
  dateFormats = DEFAULT_DATE_FORMATS,
) {
  const visibleMetrics = metrics.slice(0, 3).map((metric, index) => {
    const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
    const shortLabel = compactMetricLabel(provider, facts.quotaLabel, output);
    const tooltip = [
      metricDisplayLabel(provider, output, facts.quotaLabel),
      facts.unavailableText,
      facts.reset ? `Resets in ${facts.reset}${facts.resetTooltip ? ` · ${facts.resetTooltip}` : ""}` : null,
    ].filter(Boolean).join("\n");
    return h_flex().id(`collapsed-metric-${cardKey}-${index}`).flex_none()
      .items_baseline().gap(2).tooltip(tooltip).children([
        div().text_size(8).text_color(t.dim).child(shortLabel),
        div().text_size(9).font_semibold()
          .text_color(facts.validPercent ? facts.color : t.muted)
          .child(facts.remainingPercentText ?? "—"),
      ]);
  });
  const hiddenMetrics = metrics.slice(visibleMetrics.length);
  const hiddenTooltip = hiddenMetrics.map((metric) => {
    const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
    return `${metricDisplayLabel(provider, output, facts.quotaLabel)} · ${facts.remainingText}`;
  }).join("\n");
  const resetCount = Math.max(
    listedResetCredits(output).length,
    Number(output?.reset_credits?.available_count) || 0,
  );
  const children = [
    ...visibleMetrics,
    hiddenMetrics.length
      ? div().id(`collapsed-metric-overflow-${cardKey}`).flex_none()
        .text_size(9).text_color(t.muted).tooltip(hiddenTooltip).child(`+${hiddenMetrics.length}`)
      : null,
    output.credit_status?.unlimited
      ? div().id(`collapsed-unlimited-${cardKey}`).flex_none()
        .text_size(9).text_color(t.accent).child("Unlimited")
      : null,
    resetCount > 0
      ? div().id(`collapsed-reset-count-${cardKey}`).flex_none()
        .text_size(9).text_color(t.muted)
        .tooltip(`${resetCount} reset${resetCount === 1 ? "" : "s"} available`)
        .child(`+${resetCount}`)
      : null,
    !metrics.length && !output.credit_status?.unlimited
      ? div().id(`collapsed-no-metrics-${cardKey}`).flex_none()
        .text_size(9).text_color(t.dim).child("No quota metrics")
      : null,
  ].filter(Boolean);
  return h_flex().id(`provider-summary-${cardKey}`).flex_none().min_w(0)
    .items_baseline().gap(3).overflow_x_hidden()
    .on_size_change((size, cx) => onMeasure(cardKey, size.width, cx))
    .children(children);
}

function estimateTextWidth(text, size) {
  return [...String(text)].reduce((width, char) => {
    const factor = /[ilI1.,:;|]/.test(char) ? 0.32
      : /[MW@%]/.test(char) ? 0.72
        : /[A-Z]/.test(char) ? 0.62 : 0.52;
    return width + size * factor;
  }, 0);
}

function estimateCollapsedProviderSummaryWidth(output, provider, t, now, dateFormats = DEFAULT_DATE_FORMATS) {
  const metrics = Array.isArray(output.metrics) ? output.metrics : [];
  const weeklyCapacity = providerWeeklyCapacity(provider, metrics, now, output);
  const itemWidths = metrics.slice(0, 3).map((metric) => {
    const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
    return estimateTextWidth(compactMetricLabel(provider, facts.quotaLabel, output), 8)
      + 2 + estimateTextWidth(facts.remainingPercentText ?? "—", 9);
  });
  if (metrics.length > 3) itemWidths.push(estimateTextWidth(`+${metrics.length - 3}`, 9));

  const resetCount = Math.max(
    listedResetCredits(output).length,
    Number(output?.reset_credits?.available_count) || 0,
  );
  if (output.credit_status?.unlimited) itemWidths.push(estimateTextWidth("Unlimited", 9));
  if (resetCount > 0) itemWidths.push(estimateTextWidth(`+${resetCount}`, 9));
  if (!metrics.length && !output.credit_status?.unlimited) {
    itemWidths.push(estimateTextWidth("No quota metrics", 9));
  }
  return itemWidths.reduce((total, itemWidth) => total + itemWidth, 0)
    + Math.max(0, itemWidths.length - 1) * 3
    + (itemWidths.length ? 8 : 0);
}

function providerGrip(cardKey, title, t, dragging, onStartDrag) {
  const label = `Drag to reorder ${title}`;
  return h_flex().id(`provider-grip-${cardKey}`).absolute().left(7).top(9).w(16).h(20)
    .items_center().justify_center().gap(2).rounded(4)
    .when(dragging, (el) => el.bg(t.selected).cursor_grabbing())
    .when(!dragging, (el) => el.cursor_grab().hover((style) => style.bg(t.hover)).tooltip(label))
    .accessibility_label(label)
    .on_mouse_down("left", (event, cx) => {
      cx.stop_propagation();
      onStartDrag(event, cx);
    })
    .on_click((_event, cx) => cx.stop_propagation())
    .children(Array.from({ length: 2 }, () => v_flex().gap(2).children(
      Array.from({ length: 3 }, () => div().w(2).h(2).rounded(1).bg(dragging ? t.accent : t.muted)),
    )));
}

function providerCard(
  output, index, t, now, resetCreditState, onResetCreditMeasure, onCardMeasure, status, onOpenStatus,
  cardKey, collapsed, summaryBelow, onToggleProviderCard, onSummaryMeasure,
  collapsedMetrics, onToggleMetric, dragging, onStartDrag,
  codexResetForecast, codexResetWatch, codexResetFreshWatch, onOpenResetSource, onDismissCodexReset,
  dateFormats = DEFAULT_DATE_FORMATS,
) {
  const provider = providerKey(output);
  const title = providerTitle(provider) || "AI provider";
  const metrics = Array.isArray(output.metrics) ? output.metrics : [];
  const weeklyCapacity = providerWeeklyCapacity(provider, metrics, now, output);
  const metadata = providerMetadata(output, provider);
  const promiseWatch = provider === "codex" ? codexResetFreshWatch : null;
  const toggleLabel = collapsed
    ? `Click anywhere on this card to expand ${title} quotas`
    : `Double-click this header to collapse ${title} quotas`;
  const titleChildren = [
    providerNameLink(
      div().flex_none().text_size(12).font_semibold().text_color(t.foreground),
      provider,
      t,
      onOpenStatus,
    ).child(title),
    output.plan ? div().min_w(0).truncate().text_size(9).text_color(t.muted).child(output.plan) : null,
  ].filter(Boolean);
  const titleView = h_flex().flex_1().min_w(0).items_baseline().gap(5).children(titleChildren);
  const collapsedIdentity = h_flex().id(`provider-identity-${cardKey}`).flex_none()
    .items_baseline().gap(COLLAPSED_IDENTITY_GAP).children([
      providerNameLink(
        div().id(`provider-name-${cardKey}`).flex_none().truncate()
          .text_size(12).font_semibold().text_color(t.foreground).tooltip(title),
        provider,
        t,
        onOpenStatus,
      ).child(title),
    ]);
  const cardActions = h_flex().flex_none().items_center().gap(3).children([
    providerStatusMark(status, t, now, `card-${index}`, provider, onOpenStatus, false, dateFormats),
    collapsed && promiseWatch
      ? codexPromiseMark(
        promiseWatch, t, `codex-reset-promise-collapsed-${cardKey}`, onOpenResetSource,
        now, COLLAPSED_PROMISE_WIDTH, true, dateFormats,
      )
      : null,
    div().id(`provider-card-toggle-${cardKey}`).w(20).h(20).flex_none()
      .flex().items_center().justify_center().rounded(4)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((style) => style.bg(t.hover))
      .accessibility_label(toggleLabel).tooltip(toggleLabel)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onToggleProviderCard(cardKey, cx, collapsed);
      })
      .child(collapsed ? "▸" : "▾"),
  ].filter(Boolean));
  const collapsedSummary = collapsed
    ? collapsedProviderSummary(
      output, metrics, provider, t, now, weeklyCapacity, cardKey, onSummaryMeasure, dateFormats,
    )
    : null;
  const header = collapsed
    ? summaryBelow
      ? v_flex().id(`provider-collapsed-header-${cardKey}`).w_full().gap(6).children([
        h_flex().id(`provider-collapsed-title-row-${cardKey}`).w_full()
          .when(onStartDrag, (el) => el.pl(PROVIDER_GRIP_INSET))
          .items_center().justify_between().gap(6).children([collapsedIdentity, cardActions]),
        h_flex().id(`provider-collapsed-summary-row-${cardKey}`).w_full()
          .items_start().children([collapsedSummary]),
      ])
      : h_flex().id(`provider-collapsed-header-${cardKey}`).w_full()
        .when(onStartDrag, (el) => el.pl(PROVIDER_GRIP_INSET))
        .items_start().gap(COLLAPSED_ACTION_GAP).children([
          h_flex().id(`provider-collapsed-content-${cardKey}`).flex_1().min_w(0)
            .items_baseline().gap(COLLAPSED_CONTENT_GAP)
            .children([collapsedIdentity, collapsedSummary]),
          cardActions,
        ])
    : h_flex().items_center().justify_between().gap(6).cursor_pointer()
      .when(onStartDrag, (el) => el.pl(PROVIDER_GRIP_INSET))
      .tooltip(toggleLabel)
      .on_mouse_down("left", (event, cx) => {
        if (event.click_count === 2) onToggleProviderCard(cardKey, cx, false);
      })
      .children([titleView, cardActions]);
  const children = [
    header,
    !collapsed && metadata ? div().text_size(9).text_color(t.muted).child(metadata) : null,
    collapsed
      ? null
      : metrics.length
        ? v_flex().gap(6).children(metrics.map((metric, metricIndex) => {
          const metricKey = metricCollapseKey(cardKey, metricIndex, metric);
          const metricCollapsed = metricIsCollapsed(provider, metric, metricKey, collapsedMetrics);
          return metricRow(
            metric,
            t,
            `metric-${provider}-${index}-${metricIndex}`,
            provider,
            now,
            weeklyCapacity,
            output,
            metricCollapsed,
            (cx) => onToggleMetric(metricKey, cx, metricCollapsed),
            dateFormats,
          );
        }))
        : div().text_size(10).text_color(t.dim).child(output.tokscaleFilteredAllMetrics
          ? "All quota categories are hidden in settings."
          : "Tokscale returned no metrics for this account."),
    !collapsed && output.credit_status?.unlimited
      ? div().text_size(10).text_color(t.accent).child("No plan limit reported")
      : null,
    !collapsed
      ? resetCreditsRow(
        output, t, now, cardKey, resetCreditState, onResetCreditMeasure,
        provider === "codex" ? codexResetForecast : null,
        provider === "codex" ? codexResetWatch : null,
        onOpenResetSource,
        onDismissCodexReset,
        dateFormats,
      )
      : null,
    onStartDrag ? providerGrip(cardKey, title, t, dragging, onStartDrag) : null,
  ].filter(Boolean);

  return v_flex().id(`provider-card-${cardKey}`).relative().flex_none()
    .when(collapsed, (el) => el.cursor_pointer()
      .on_click((_event, cx) => onToggleProviderCard(cardKey, cx, true)))
    .on_size_change((size, cx) => onCardMeasure(cardKey, size.height, cx))
    .gap(6).p(8)
    .bg(t.surface).border(1).border_color(dragging ? t.accent : t.border).rounded(6)
    .when(dragging, (el) => el.shadow_md()).children(children);
}

function providerCardPositions(groups, order, heights) {
  const tops = new Map();
  const centers = new Map();
  let top = 0;
  for (const provider of order) {
    const groupTop = top;
    for (const { cardKey } of groups.get(provider)) {
      tops.set(cardKey, top);
      top += heights[cardKey] + PROVIDER_CARD_GAP;
    }
    centers.set(provider, (groupTop + top - PROVIDER_CARD_GAP) / 2);
  }
  return { tops, centers, height: top - PROVIDER_CARD_GAP };
}

function providerCardList(cards, cardHeights, drag, scroll, t, renderCard, onUpdateDrag) {
  const groups = new Map();
  for (const card of cards) {
    if (!groups.has(card.provider)) groups.set(card.provider, []);
    groups.get(card.provider).push(card);
  }
  const canDrag = groups.size > 1 && cards.every(({ cardKey }) => Number.isFinite(cardHeights[cardKey]));
  const dragging = canDrag && drag?.offset != null && groups.has(drag.provider);
  const order = [...groups.keys()];
  const positions = canDrag ? providerCardPositions(groups, order, cardHeights) : null;
  const content = v_flex().id("tokscale-provider-cards").relative().flex_none().w_full().gap(PROVIDER_CARD_GAP);

  if (positions) {
    const previewOrder = dragging ? order.filter((provider) => provider !== drag.provider) : order;
    if (dragging) previewOrder.splice(drag.targetIndex, 0, drag.provider);
    const preview = dragging ? providerCardPositions(groups, previewOrder, cardHeights) : positions;
    const floatingCards = dragging ? groups.get(drag.provider) : [];
    const restingCards = dragging ? cards.filter(({ provider }) => provider !== drag.provider) : cards;
    content.h(positions.height).overflow_hidden();
    for (const { cardKey } of floatingCards) {
      content.child(div().id(`provider-drop-${cardKey}`).absolute().left(0).right(0)
        .top(preview.tops.get(cardKey)).h(cardHeights[cardKey]).rounded(6)
        .bg(t.raised).border(1).border_color(t.accent).opacity(0.5).transition("top", PROVIDER_SLIDE));
    }
    for (const card of [...restingCards, ...floatingCards]) {
      const floating = dragging && card.provider === drag.provider;
      const top = floating ? positions.tops.get(card.cardKey) + drag.offset : preview.tops.get(card.cardKey);
      content.child(renderCard(card, canDrag, floating).absolute().left(0).right(0).top(top)
        .transition("top", floating ? { duration: 35, easing: "linear" } : PROVIDER_SLIDE));
    }
  } else {
    content.children(cards.map((card) => renderCard(card, false, false)));
  }

  const id = "tokscale-provider-scroll";
  return div().id("tokscale-provider-viewport").flex_1().min_h(0).relative()
    .when(positions, (el) => el
      .on_window_mouse_move((event, cx) => onUpdateDrag(event, cx, positions.centers, false))
      .on_window_mouse_up("left", (event, cx) => onUpdateDrag(event, cx, positions.centers, true)))
    .child(v_flex().id(id).absolute().inset_0().overflow_y_scroll().track_scroll(scroll).child(content))
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

export function estimatedFullHeight(
  outputs, error, measuredCardHeights = {}, collapsedCards = {}, collapsedMetrics = {},
) {
  const providerOccurrences = {};
  const cardHeights = outputs.map((output) => {
    const provider = providerKey(output);
    const occurrence = providerOccurrences[provider] ?? 0;
    providerOccurrences[provider] = occurrence + 1;
    const cardKey = providerCardKey(provider, occurrence);
    const measured = measuredCardHeights[cardKey];
    if (Number.isFinite(measured)) return measured;
    if (collapsedCards[cardKey]) {
      const rows = [20, 14]; // header and a quota summary that may wrap
      return 16 + rows.reduce((sum, height) => sum + height, 0) + (rows.length - 1) * 6;
    }
    const metrics = Array.isArray(output.metrics) ? output.metrics : [];
    const rows = [15]; // provider title
    if (providerMetadata(output, provider)) rows.push(12);
    if (metrics.length) {
      const metricHeight = metrics.reduce((sum, metric, index) => {
        const key = metricCollapseKey(cardKey, index, metric);
        return sum + (metricIsCollapsed(provider, metric, key, collapsedMetrics) ? 15 : 42);
      }, 0);
      rows.push(metricHeight + Math.max(0, metrics.length - 1) * 6);
    }
    else rows.push(12);
    if (output.credit_status?.unlimited) rows.push(12);
    if (output?.reset_credits?.available_count > 0) rows.push(20);
    return 16 + rows.reduce((sum, height) => sum + height, 0) + Math.max(0, rows.length - 1) * 6;
  });
  const headerAndPadding = 16 + 6 + 18 + (error ? 18 : 0);
  return headerAndPadding + cardHeights.reduce((sum, height) => sum + height, 0)
    + Math.max(0, cardHeights.length - 1) * 6;
}

export function estimatedVerticalHeight(outputs, showEmptyMessage = false) {
  const rowCount = outputs.reduce((count, output) => {
    const metrics = Array.isArray(output.metrics) ? output.metrics : [];
    return count + Math.max(metrics.length, 1);
  }, 0);
  const visibleRows = Math.max(rowCount, showEmptyMessage ? 1 : 0);
  return 12 + 4 + 20 + visibleRows * 14 + Math.max(0, visibleRows - 1) * 2;
}

function verticalMetricRow(
  metric, provider, index, t, now, output, weeklyCapacity, statusMark,
  incidentStatus = false, compactStatus = false, onOpenStatus,
  dateFormats = DEFAULT_DATE_FORMATS,
) {
  const facts = metricFacts(metric, provider, now, t, weeklyCapacity, dateFormats);
  const name = providerTitle(provider);
  const account = providerMetadata(output, provider);
  const quotaLabel = metricDisplayLabel(provider, output, facts.quotaLabel);
  const tooltip = [
    `${name}${output.plan ? ` · ${output.plan}` : ""}${account ? ` · ${account}` : ""}`,
    quotaLabel,
    facts.unavailableText,
    facts.reset ? `Resets in ${facts.reset}${facts.resetTooltip ? ` · ${facts.resetTooltip}` : ""}` : null,
    facts.showTrend && facts.trend?.exhaustion ? facts.trend.tooltip : null,
    facts.weeklyStatus ? `${facts.weeklyStatus.label}: ${facts.weeklyStatus.tooltip}` : null,
  ].filter(Boolean).join("\n");
  const providerLabelWidth = incidentStatus ? (compactStatus ? 48 : 64) : 88;

  return h_flex().id(`vertical-metric-${provider}-${index}`).h(14).items_center().gap(6)
    .tooltip(tooltip)
    .children([
      providerNameLink(
        div().w(providerLabelWidth).truncate().text_size(9).text_color(t.muted),
        provider,
        t,
        onOpenStatus,
      ).child(`${name} · ${quotaLabel}`),
      div().flex_1().h(3).rounded(2).bg(facts.spent ? EXHAUSTED_BAR : t.raised)
        .when(!facts.spent, (el) => el.child(div().w(`${facts.value}%`).h(3).rounded(2).bg(facts.color))),
      div().w(34).text_size(9).text_color(facts.validPercent ? facts.color : t.muted).font_semibold()
        .child(facts.validPercent ? `${Math.round(facts.value)}%` : "—"),
      statusMark,
    ].filter(Boolean));
}

function verticalUnavailableRow(output, index, t, statusMark, onOpenStatus) {
  const provider = providerKey(output);
  const name = providerTitle(provider);
  return h_flex().id(`vertical-unavailable-${provider}-${index}`).h(14).items_center().justify_between()
    .text_size(9).text_color(t.dim)
    .tooltip(`${name}: Tokscale returned no metrics for this account.`)
    .children([
      providerNameLink(
        div().flex_1().min_w(0).truncate(), provider, t, onOpenStatus,
      ).child(`${name} · no data`),
      statusMark,
    ].filter(Boolean));
}

export function verticalPanel({
  t, now, outputs, loading, error, activeMode, updatedAt, width, canToggleMode, providerStatuses, dateFormats,
  codexResetFreshWatch, onOpenResetSource,
  updateState, onRefresh, onOpenSettings, onOpenStatus, onToggleMode, onSize, emptyMessage,
}) {
  const compactActions = width < COMPACT_HEADER_WIDTH;
  const statusTooltip = error
    ? `Failed to query Tokscale: ${error}`
    : activeMode
      ? QUOTA_POLLING_TOOLTIP
      : updatedAt
        ? `Updated ${elapsedText(updatedAt, now)} ago`
        : "Waiting for the first refresh";
  const compactRows = outputs.flatMap((output, outputIndex) => {
    const provider = providerKey(output);
    const metrics = Array.isArray(output.metrics) ? output.metrics : [];
    const status = providerStatuses[provider];
    const incidentStatus = status?.kind === "incident";
    const weeklyCapacity = providerWeeklyCapacity(provider, metrics, now, output);
    const statusMark = providerStatusMark(
      status, t, now, `reduced-${outputIndex}`, provider, onOpenStatus, width < 190, dateFormats,
    );
    const watchRow = provider === "codex" && codexResetFreshWatch
      ? [codexWatchRow(
        codexResetFreshWatch, t, `codex-reset-watch-reduced-${outputIndex}`, onOpenResetSource, now, dateFormats,
      )]
      : [];
    return [...watchRow, ...(metrics.length
      ? metrics.map((metric, metricIndex) => verticalMetricRow(
        metric, provider, `${outputIndex}-${metricIndex}`, t, now, output, weeklyCapacity,
        metricIndex === 0 ? statusMark : null,
        incidentStatus,
        width < 190,
        onOpenStatus,
        dateFormats,
      ))
      : [verticalUnavailableRow(output, outputIndex, t, statusMark, onOpenStatus)])];
  });
  return v_flex().id("tokscale-root").size_full().min_h(0).bg(t.chrome).p(6).gap(4)
    .on_size_change((size, cx) => onSize(size, cx))
    .children([
      h_flex().id("tokscale-vertical-compact-header").h(20).flex_none()
        .items_center().justify_between().gap(6).children([
          h_flex().flex_1().min_w(0).items_center().gap(5)
            .when(canToggleMode, (el) => el.cursor_pointer()
              .tooltip("Double-click to show full mode")
              .on_mouse_down("left", (event, cx) => {
                if (event.click_count === 2) onToggleMode(cx);
              }))
            .children([
              activeMode ? div().text_size(8).text_color(t.accent).child("●") : null,
              div().text_size(11).font_semibold().text_color(t.foreground).child("AI Quotas"),
            ].filter(Boolean)),
          h_flex().items_center().gap(4).children([
            updateSettingsButton({ updateState, t, compact: compactActions, onOpenSettings }),
            toolbarButton({
              id: "refresh-tokscale-vertical-compact",
              label: "Refresh",
              icon: loading ? "…" : "↻",
              tooltip: statusTooltip,
              t,
              compact: compactActions,
              loading,
              color: error ? t.blocked : t.foreground,
              onClick: onRefresh,
            }),
          ].filter(Boolean)),
        ]),
      v_flex().id("tokscale-vertical-compact-list").flex_1().min_h(0).gap(2)
        .overflow_y_scrollbar().children(compactRows.length
          ? compactRows
          : emptyMessage
            ? [div().flex_1().min_h(0).flex().items_center().justify_center().p(8)
              .text_size(9).text_color(t.dim).child(emptyMessage)]
            : []),
    ]);
}

export function compactPanel({
  t, now, outputs, loading, error, activeMode, updatedAt, showFullProviderName, providerStatuses, dateFormats,
  codexResetFreshWatch, onOpenResetSource,
  updateState, onRefresh, onOpenSettings, onOpenStatus, emptyMessage,
}) {
  const hasData = outputs.length > 0;
  const statusTooltip = activeMode
    ? QUOTA_POLLING_TOOLTIP
    : error ?? (updatedAt ? `Updated ${elapsedText(updatedAt, now)} ago` : "Waiting for the first refresh");
  const compactContent = hasData
    ? v_flex().id("tokscale-compact-list").flex_1().min_h(0).w(36).items_center()
      .gap(8).overflow_y_scrollbar()
      .children(outputs.map((output, index) =>
        compactProvider(
          output, index, t, now, showFullProviderName,
          providerStatuses[providerKey(output)], onOpenStatus,
          providerKey(output) === "codex" ? codexResetFreshWatch : null, onOpenResetSource,
          dateFormats,
        )))
    : div().id("tokscale-compact-empty").w(28).h(24).flex().items_center().justify_center()
      .text_size(12).text_color(error ? t.blocked : t.muted)
      .tooltip(error ?? emptyMessage ?? "Tokscale has not returned quotas yet")
      .child(loading ? "…" : "—");
  return v_flex().id("tokscale-root").size_full().min_h(0).bg(t.chrome).p(4).gap(6)
    .items_center()
    .children([
      h_flex().id("refresh-tokscale-compact").w(32).h(24).flex_none().items_center()
        .justify_center().gap(3).rounded(5).bg(loading ? t.surface : t.raised)
        .text_color(loading ? t.muted : error ? t.blocked : activeMode ? t.accent : t.foreground)
        .tooltip(statusTooltip)
        .when(!loading, (el) => el.hover((style) => style.bg(t.hover))
          .on_click((_event, cx) => onRefresh(cx)))
        .children([
          activeMode ? div().text_size(7).text_color(t.accent).child("●") : null,
          div().text_size(12).child("↻"),
        ].filter(Boolean)),
      updateSettingsButton({ updateState, t, compact: true, onOpenSettings }),
      compactContent,
    ]);
}

export function fullPanel({
  t, now, outputs, loading, error, activeMode, updatedAt, width, canToggleMode, providerStatuses, dateFormats,
  codexResetForecast, codexResetWatch, codexResetFreshWatch, onOpenResetSource, onDismissCodexReset,
  updateState, onRefresh, onOpenSettings, onOpenStatus, onInstallUpdate, onDeferUpdate,
  onToggleMode, onSize, onCardMeasure, resetCreditLayouts, onResetCreditMeasure,
  collapsedCards, collapsedSummaryWidths, collapsedMetrics, onToggleProviderCard, onToggleMetric,
  onSummaryMeasure, emptyMessage,
  cardHeights, drag, dragFocus, scroll, onStartDrag, onUpdateDrag, onCancelDrag,
}) {
  const hasData = outputs.length > 0;
  const compactHeader = width < COMPACT_HEADER_WIDTH;
  const status = activeMode
    ? "Quota polling"
    : error
      ? "Failed to query Tokscale"
      : loading
        ? "Refreshing…"
        : updatedAt
          ? `Updated ${elapsedText(updatedAt, now)} ago`
          : "Waiting for the first refresh";
  const statusTooltip = activeMode
    ? QUOTA_POLLING_TOOLTIP
    : error
      ? `Failed to query Tokscale: ${error}`
      : loading
        ? "Refreshing…"
        : updatedAt
          ? `Updated ${elapsedText(updatedAt, now)} ago`
          : "Waiting for the first refresh";
  const compactStatus = width < 220
    ? activeMode ? "●" : error ? "!" : loading ? "…" : updatedAt ? "◷" : "·"
    : activeMode
      ? "Polling"
      : error
        ? "Error"
        : loading
          ? "…"
          : updatedAt
            ? elapsedText(updatedAt, now)
            : "Waiting";
  const statusColor = loading ? t.muted : activeMode ? t.accent : error ? t.blocked : t.dim;
  const statusView = compactHeader
    ? div().flex_none().text_size(width < 220 ? 10 : 9).font_semibold().text_color(statusColor)
      .tooltip(statusTooltip).child(compactStatus)
    : activeMode
    ? h_flex().items_center().gap(4).px(5).p(2).rounded(4).bg(t.raised)
      .tooltip(statusTooltip)
      .children([
        div().text_size(8).text_color(t.accent).child("●"),
        div().text_size(9).font_semibold().text_color(t.accent).child(status),
      ])
    : div().flex_1().min_w(0).truncate().text_size(9).text_color(statusColor)
      .tooltip(statusTooltip).child(status);
  const providerOccurrences = {};
  const providerCards = outputs.map((output, index) => {
    const provider = providerKey(output);
    const occurrence = providerOccurrences[provider] ?? 0;
    providerOccurrences[provider] = occurrence + 1;
    const cardKey = providerCardKey(provider, occurrence);
    return {
      output,
      index,
      provider,
      cardKey,
      collapsed: collapsedCards?.[cardKey] === true,
    };
  });
  const collapsedProviderCards = providerCards.filter((card) => card.collapsed);
  const hasProviderGrip = new Set(providerCards.map(({ provider }) => provider)).size > 1;
  const collapsedInlineWidth = collapsedProviderCards.reduce((widest, card) => {
    const title = providerTitle(card.provider) || "AI provider";
    const titleWidth = estimateTextWidth(title, 12) + 4;
    const summaryWidth = collapsedSummaryWidths?.[card.cardKey]
      ?? estimateCollapsedProviderSummaryWidth(card.output, card.provider, t, now, dateFormats);
    const hasStatus = Boolean(providerStatuses?.[card.provider]);
    const hasWatch = card.provider === "codex" && Boolean(codexResetFreshWatch);
    const actionsWidth = COLLAPSED_TOGGLE_WIDTH
      + (hasStatus ? COLLAPSED_STATUS_WIDTH + COLLAPSED_STATUS_GAP : 0)
      + (hasWatch ? COLLAPSED_PROMISE_WIDTH + COLLAPSED_ACTION_GAP : 0);
    const requiredWidth = COLLAPSED_CARD_HORIZONTAL_INSET
      + (hasProviderGrip ? PROVIDER_GRIP_INSET : 0)
      + titleWidth + COLLAPSED_CONTENT_GAP + summaryWidth
      + COLLAPSED_ACTION_GAP + actionsWidth;
    return Math.max(widest, requiredWidth);
  }, 0);
  const summaryBelow = collapsedProviderCards.length > 0
    && width < collapsedInlineWidth;
  const children = [
    h_flex().items_center().justify_between().gap(6).children([
      h_flex().flex_1().min_w(0).items_center().gap(width < 220 ? 5 : 8)
        .when(canToggleMode, (el) => el.cursor_pointer()
          .tooltip("Double-click to switch to compact mode")
          .on_mouse_down("left", (event, cx) => {
            if (event.click_count === 2) onToggleMode(cx);
          }))
        .children([
          div().min_w(0).truncate().text_size(12).font_semibold().text_color(t.foreground)
            .child("AI Quotas"),
          statusView,
        ]),
      h_flex().items_center().gap(4).children([
        updateSettingsButton({
          updateState,
          t,
          compact: compactHeader,
          onOpenSettings,
        }),
        toolbarButton({
          id: "refresh-tokscale",
          label: "Refresh",
          icon: loading ? "…" : "↻",
          tooltip: "Refresh quotas",
          t,
          compact: compactHeader,
          loading,
          onClick: onRefresh,
        }),
      ].filter(Boolean)),
    ]),
    updateNotice({
      updateState,
      t,
      compact: compactHeader,
      onInstallUpdate,
      onDeferUpdate,
    }),
    error
      ? div().text_size(10).text_color(t.blocked).child(error)
      : null,
    hasData
      ? providerCardList(providerCards, cardHeights, drag, scroll, t,
        ({ output, index, provider, cardKey, collapsed }, canDrag, dragging) => {
          const rowKey = cardKey;
          const resetCreditState = resetCreditLayouts[rowKey] ??= {
            width: null,
            credits: {},
            overflow: {},
          };
          return providerCard(
            output,
            index,
            t,
            now,
            resetCreditState,
            (kind, key, width, cx) => onResetCreditMeasure(rowKey, kind, key, width, cx),
            onCardMeasure,
            providerStatuses?.[provider],
            onOpenStatus,
            cardKey,
            collapsed,
            summaryBelow,
            onToggleProviderCard,
            onSummaryMeasure,
            collapsedMetrics,
            onToggleMetric,
            dragging,
            canDrag ? (event, cx) => onStartDrag(provider, event, cx) : null,
            codexResetForecast,
            codexResetWatch,
            codexResetFreshWatch,
            onOpenResetSource,
            onDismissCodexReset,
            dateFormats,
          );
        }, onUpdateDrag)
      : v_flex().flex_1().items_center().justify_center().p(12)
        .text_size(11).text_color(t.muted)
        .child(loading
          ? "Loading provider quotas…"
          : error
            ? "No recent data. Check Tokscale and your provider sessions."
            : (emptyMessage
              ?? "Tokscale returned no provider quotas. Check Tokscale and your provider sessions.")),
  ].filter(Boolean);

  return v_flex().id("tokscale-root").size_full().bg(t.chrome).p(8).gap(6)
    .track_focus(dragFocus)
    .on_key_down((event, cx) => {
      if (event.key === "escape") onCancelDrag(cx);
    })
    .on_size_change((size, cx) => onSize(size, cx))
    .children(children);
}
