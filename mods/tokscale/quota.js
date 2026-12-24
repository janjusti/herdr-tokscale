import {
  DEFAULT_DATE_FORMATS,
  formatClockTime,
  formatFullDateTime,
  formatShortDate,
  formatWeekday,
} from "./locale.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_DAYS = 7;
const DURATION_DETAIL_LIMIT_MS = 3 * DAY_MS;
const RESET_CLOCK_BEFORE_MS = DAY_MS;
export const COUNTDOWN_SECONDS_THRESHOLD_MS = 10 * MINUTE_MS;
const RESET_CREDIT_ALERT_MS = 5 * DAY_MS;
const RESET_CREDIT_URGENT_MS = 2 * DAY_MS;
const MONTH_CYCLE_MS = 30 * DAY_MS;
const DAILY_PACE_HIDE_ABOVE_PP_PER_DAY = 3;
const CODEX_WEEKLY_USE_MORE_INDEX = 1.1;
const CODEX_WEEKLY_MIN_PROGRESS_PERCENT = 10;
const CODEX_WEEKLY_MIN_USAGE_PERCENT = 2;
const RESET_HIGHLIGHT_BEFORE_MS = {
  cursor: 3 * DAY_MS,
  codexFiveHour: HOUR_MS,
  codexWeekly: 2 * DAY_MS,
};
export const TARGETS = ["cursor", "codex", "antigravity"];

export function providerKey(output) {
  return String(output?.provider ?? "").trim().toLowerCase();
}

export function metricCategoryLabel(metric) {
  return String(metric?.label ?? "").trim().replace(/\s+/g, " ");
}

export function metricCategoryKey(provider, metric) {
  const label = metricCategoryLabel(metric);
  if (!label) return null;
  return JSON.stringify([
    String(provider ?? "").trim().toLowerCase(),
    label.toLowerCase(),
  ]);
}

export function parseMetricCategoryKey(key) {
  if (typeof key !== "string") return null;
  try {
    const value = JSON.parse(key);
    if (Array.isArray(value) && value.length === 2
        && typeof value[0] === "string" && value[0]
        && typeof value[1] === "string" && value[1]) {
      return { provider: value[0], label: value[1] };
    }
  } catch {
    // Stale or malformed keys are ignored while valid filters remain usable.
  }
  return null;
}

export function providerCardKey(provider, occurrence) {
  return `${provider || "provider"}:${occurrence}`;
}

export function accountName(output) {
  const label = output?.account?.label?.trim();
  if (label) return label;
  if (output?.email) return output.email;
  return null;
}

export function parsedDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeDateFormats(value = DEFAULT_DATE_FORMATS) {
  if (typeof value === "string") {
    return { dateLocale: value, timeLocale: value, weekdayLocale: value };
  }
  return {
    dateLocale: value?.dateLocale ?? DEFAULT_DATE_FORMATS.dateLocale,
    timeLocale: value?.timeLocale ?? DEFAULT_DATE_FORMATS.timeLocale,
    weekdayLocale: value?.weekdayLocale ?? DEFAULT_DATE_FORMATS.weekdayLocale,
  };
}

export function resetDurationText(value, now) {
  const date = parsedDate(value);
  if (!date) return null;
  const remainingMs = date.getTime() - now;
  let text;
  if (remainingMs > DURATION_DETAIL_LIMIT_MS) {
    text = `${Math.floor(remainingMs / DAY_MS)}d`;
  } else if (remainingMs > 0 && remainingMs < COUNTDOWN_SECONDS_THRESHOLD_MS) {
    const totalSeconds = Math.max(1, Math.floor(remainingMs / 1000));
    text = `${Math.floor(totalSeconds / 60)}m${totalSeconds % 60}s`;
  } else {
    const totalMinutes = Math.max(0, Math.floor(remainingMs / MINUTE_MS));
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
    const minutes = totalMinutes % 60;
    text = `${days > 0 ? `${days}d` : ""}${hours}h${minutes}m`;
  }
  return text;
}

function resetText(value, now, formats = DEFAULT_DATE_FORMATS) {
  const dateFormats = normalizeDateFormats(formats);
  const date = parsedDate(value);
  if (!date) return null;
  const remainingMs = date.getTime() - now;
  const text = resetDurationText(value, now);
  const remainingDays = Math.floor(remainingMs / DAY_MS);
  if (remainingDays >= 1 && remainingDays <= WEEK_DAYS) {
    const dateText = remainingMs > DAY_MS
      ? shortDate(date, dateFormats)
      : clockTime(date, now, dateFormats);
    const weekday = formatWeekday(date, dateFormats.weekdayLocale);
    return `${text} (${dateText} ${weekday})`;
  }
  if (remainingMs > DAY_MS) return `${text} (${shortDate(date, dateFormats)})`;
  return remainingMs > 0 && remainingMs <= RESET_CLOCK_BEFORE_MS
    ? `${text} (${clockTime(date, now, dateFormats)})`
    : text;
}

export function resetCreditCountdown(value, now) {
  const date = parsedDate(value);
  if (!date) return null;
  const remainingMs = date.getTime() - now;
  if (remainingMs <= 0 || remainingMs >= RESET_CREDIT_ALERT_MS) return null;
  if (remainingMs < COUNTDOWN_SECONDS_THRESHOLD_MS) {
    const totalSeconds = Math.max(1, Math.floor(remainingMs / 1000));
    return `${Math.floor(totalSeconds / 60)}m${totalSeconds % 60}s`;
  }
  const totalMinutes = Math.ceil(remainingMs / MINUTE_MS);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  return days > 0 ? `${days}d` : `${hours}h${minutes}m`;
}

export function resetCreditAlertColor(value, now, t) {
  const date = parsedDate(value);
  if (!date) return null;
  const remainingMs = date.getTime() - now;
  if (remainingMs <= 0 || remainingMs >= RESET_CREDIT_ALERT_MS) return null;
  if (remainingMs < RESET_CREDIT_URGENT_MS) return t.blocked;
  return t.ansi3 ?? t.accent;
}

export function resetCountdownDeadlines(outputs) {
  return outputs.flatMap((output) => [
    ...(Array.isArray(output?.metrics) ? output.metrics.map((metric) => metric?.resets_at) : []),
    ...(Array.isArray(output?.reset_credits?.credits)
      ? output.reset_credits.credits
        .filter((credit) => credit?.status === "available")
        .map((credit) => credit?.expires_at)
      : []),
  ]).map((value) => parsedDate(value)?.getTime()).filter(Number.isFinite);
}

export function fullDateTime(value, formats = DEFAULT_DATE_FORMATS) {
  const date = parsedDate(value);
  if (!date) return null;
  const dateFormats = normalizeDateFormats(formats);
  return formatFullDateTime(date, dateFormats.dateLocale, dateFormats.timeLocale);
}

function clockTime(value, referenceTime, formats = DEFAULT_DATE_FORMATS) {
  const date = new Date(value);
  const dateFormats = normalizeDateFormats(formats);
  return formatClockTime(date, referenceTime, dateFormats.dateLocale, dateFormats.timeLocale);
}

export function shortDate(value, formats = DEFAULT_DATE_FORMATS) {
  const date = parsedDate(value);
  if (!date) return null;
  return formatShortDate(date, normalizeDateFormats(formats).dateLocale);
}

export function elapsedText(value, now) {
  if (!value) return "";
  const elapsedMinutes = Math.max(0, Math.floor((now - value) / MINUTE_MS));
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function elapsedDurationText(value, now) {
  const date = parsedDate(value);
  if (!date) return null;
  const elapsedMinutes = Math.max(0, Math.floor((now - date.getTime()) / MINUTE_MS));
  const days = Math.floor(elapsedMinutes / (24 * 60));
  const hours = Math.floor((elapsedMinutes % (24 * 60)) / 60);
  const minutes = elapsedMinutes % 60;
  return [
    days > 0 ? `${days}d` : null,
    hours > 0 ? `${hours}h` : null,
    minutes > 0 || (days === 0 && hours === 0) ? `${minutes}m` : null,
  ].filter(Boolean).join("");
}

function durationText(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  if (value > DURATION_DETAIL_LIMIT_MS) {
    return `${Math.floor(value / DAY_MS)}d`;
  }
  const totalMinutes = Math.max(1, Math.ceil(value / MINUTE_MS));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  return `${days > 0 ? `${days}d` : ""}${hours > 0 ? `${hours}h` : ""}${minutes > 0 ? `${minutes}m` : ""}`;
}

function quotaColor(remaining, t) {
  if (remaining <= 25) return t.blocked;
  if (remaining <= 50) return t.ansi3 ?? t.muted;
  return t.ansi2 ?? t.accent;
}

function usageStatusColor(delta, t) {
  const roundedDelta = roundPoints(delta);
  if (roundedDelta < -3) return t.blocked;
  if (roundedDelta < -1) return t.ansi3 ?? t.muted;
  if (roundedDelta > 1) return t.ansi2 ?? t.accent;
  return t.muted;
}

function dailyPaceColor(delta, t) {
  const roundedDelta = roundPoints(delta);
  if (roundedDelta < -3) return t.blocked;
  if (roundedDelta < -1) return t.ansi3 ?? t.muted;
  if (roundedDelta > 1) return t.ansi2 ?? t.accent;
  return t.muted;
}

function formatPercent(value) {
  return `${value.toFixed(2)}%`;
}

function formatPrecisePercent(value) {
  return formatPercent(value);
}

function remainingIsZero(value) {
  return !(value > 0) || Number(value.toFixed(2)) === 0;
}

function formatRemainingPercent(value) {
  if (remainingIsZero(value)) return "0%";
  if (value > 99 && value < 100) return ">99%";
  if (value < 5) return formatPercent(value);
  return `${Math.round(value)}%`;
}

function formatProvidedPercent(value, fallback, provider) {
  if (provider === "antigravity") return formatPercent(fallback);
  if (typeof value === "string") {
    const text = value.trim();
    if (text && Number.isFinite(Number(text))) return `${text}%`;
  }
  return `${fallback}%`;
}

function formatFixedNumber(value) {
  const rounded = Number(value.toFixed(2)).toFixed(2);
  const [integer, fraction] = rounded.split(".");
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}

function roundPoints(value) {
  return Math.round(value * 100) / 100;
}

function formatSignedPoints(value) {
  const rounded = roundPoints(value);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  const magnitude = Math.abs(rounded).toFixed(2);
  return `${sign}${magnitude} pp`;
}

function windowDurationMs(metric, provider, resetDate) {
  const durationFields = [
    ["window_seconds", 1000], ["period_seconds", 1000],
    ["window_minutes", MINUTE_MS], ["period_minutes", MINUTE_MS],
    ["window_hours", HOUR_MS], ["period_hours", HOUR_MS],
    ["window_days", DAY_MS], ["period_days", DAY_MS],
  ];
  for (const [field, multiplier] of durationFields) {
    const value = Number(metric?.[field]);
    if (Number.isFinite(value) && value > 0) return value * multiplier;
  }

  const label = String(metric?.label ?? "").trim().toLowerCase();
  const match = label.match(/(\d+(?:[.,]\d+)?)\s*(minutes?|mins?|min|m|hours?|hrs?|h|days?|d|weeks?|w)\b/i);
  if (match) {
    const amount = Number(match[1].replace(",", "."));
    const unit = match[2].toLowerCase();
    const multiplier = /^(minutes?|mins?|min|m)$/.test(unit)
      ? MINUTE_MS
      : /^(hours?|hrs?|h)$/.test(unit)
        ? HOUR_MS
        : /^(days?|d)$/.test(unit)
          ? DAY_MS
          : 7 * DAY_MS;
    return amount * multiplier;
  }

  if (/weekly|week/.test(label)) return 7 * DAY_MS;
  if (/\b(?:five|5)[ -]?hours?\b/.test(label)) return 5 * HOUR_MS;
  if (provider === "codex" && /session/.test(label)) return 5 * HOUR_MS;
  if (provider === "cursor" && resetDate) return MONTH_CYCLE_MS;
  return null;
}

function resetHighlightThreshold(metric, provider) {
  const label = String(metric?.label ?? "").trim().toLowerCase();
  if (provider === "cursor") return RESET_HIGHLIGHT_BEFORE_MS.cursor;
  const hasFiveHourWindow = /^5h$/.test(label) || /\b(?:five|5)[ -]?hours?\b/.test(label);
  if (["codex", "antigravity"].includes(provider) && hasFiveHourWindow) {
    return RESET_HIGHLIGHT_BEFORE_MS.codexFiveHour;
  }
  if (["codex", "antigravity"].includes(provider) && /weekly|week/.test(label)) {
    return RESET_HIGHLIGHT_BEFORE_MS.codexWeekly;
  }
  return null;
}

function dailyPaceInfo(metric, provider, remaining, now) {
  const resetDate = parsedDate(metric?.resets_at);
  if (!resetDate) return null;
  const duration = windowDurationMs(metric, provider, resetDate);
  const timeLeft = resetDate.getTime() - now;
  if (!duration || duration < DAY_MS || timeLeft <= 0 || timeLeft > duration) return null;

  const availablePerDay = remaining / (timeLeft / DAY_MS);
  const expectedPerDay = 100 / (duration / DAY_MS);
  return {
    availablePerDay,
    expectedPerDay,
    delta: availablePerDay - expectedPerDay,
  };
}

function exhaustionEstimate(metric, provider, used, remaining, duration, timeLeft) {
  const label = String(metric?.label ?? "").trim();
  const isShortWindowProvider = ["codex", "antigravity"].includes(provider);
  const isShortWindow = isShortWindowProvider && duration > 0 && duration < DAY_MS;
  const isCursorModels = provider === "cursor" && /models?/i.test(label);
  if ((!isShortWindow && !isCursorModels) || !duration || !Number.isFinite(timeLeft)
    || timeLeft <= 0 || !Number.isFinite(used) || used <= 0
    || !Number.isFinite(remaining) || remaining <= 0) return null;

  const elapsed = duration - timeLeft;
  if (elapsed <= 0) return null;
  const timeToExhaustion = elapsed * remaining / used;
  if (!Number.isFinite(timeToExhaustion) || timeToExhaustion <= 0 || timeToExhaustion >= timeLeft) return null;
  return {
    timeToExhaustion,
    beforeReset: timeLeft - timeToExhaustion,
  };
}

export function weeklyCapacityInfo(metrics, provider = "codex", now, resetCredits = []) {
  const weeklyMetric = metrics.find((metric) => /weekly|week/i.test(String(metric?.label ?? "")));
  const fiveHourMetric = metrics.find((metric) => {
    const resetDate = parsedDate(metric?.resets_at);
    const duration = windowDurationMs(metric, provider, resetDate);
    return duration !== null && duration > 0 && duration < DAY_MS;
  });
  if (!weeklyMetric || !fiveHourMetric) return null;

  const weeklyRemainingRaw = Number(weeklyMetric.remaining_percent);
  const fiveHourRemainingRaw = Number(fiveHourMetric.remaining_percent);
  const weeklyReset = parsedDate(weeklyMetric.resets_at);
  const fiveHourReset = parsedDate(fiveHourMetric.resets_at);
  if (!Number.isFinite(weeklyRemainingRaw) || !Number.isFinite(fiveHourRemainingRaw)
    || !weeklyReset || !fiveHourReset) return null;

  const weeklyDuration = windowDurationMs(weeklyMetric, provider, weeklyReset);
  const fiveHourDuration = windowDurationMs(fiveHourMetric, provider, fiveHourReset);
  const weeklyTimeLeft = weeklyReset.getTime() - now;
  const fiveHourTimeLeft = fiveHourReset.getTime() - now;
  const expiringReset = (Array.isArray(resetCredits) ? resetCredits : [])
    .filter((credit) => credit?.status === "available")
    .map((credit) => parsedDate(credit?.expires_at))
    .filter((date) => date && date.getTime() > now && date.getTime() < weeklyReset.getTime())
    .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const capacityDeadline = expiringReset ?? weeklyReset;
  const capacityTimeLeft = capacityDeadline.getTime() - now;
  if (!weeklyDuration || !fiveHourDuration || weeklyDuration < fiveHourDuration
    || weeklyTimeLeft <= 0 || weeklyTimeLeft > weeklyDuration
    || fiveHourTimeLeft <= 0 || fiveHourTimeLeft > fiveHourDuration) return null;

  const weeklyRemaining = Math.max(0, Math.min(100, weeklyRemainingRaw));
  const fiveHourRemaining = Math.max(0, Math.min(100, fiveHourRemainingRaw));
  const weeklyUsedRaw = Number(weeklyMetric.used_percent);
  const weeklyUsed = Number.isFinite(weeklyUsedRaw)
    ? Math.max(0, Math.min(100, weeklyUsedRaw))
    : 100 - weeklyRemaining;
  const weeklyTimeProgress = Math.max(0, Math.min(100,
    ((weeklyDuration - weeklyTimeLeft) / weeklyDuration) * 100));
  const capacityRatio = weeklyDuration / fiveHourDuration;
  const weeklyCyclesNeeded = (weeklyRemaining / 100) * capacityRatio;
  const futureResets = capacityTimeLeft > fiveHourTimeLeft
    ? Math.floor((capacityTimeLeft - fiveHourTimeLeft - 1) / fiveHourDuration) + 1
    : 0;
  const fiveHourCapacityAvailable = (fiveHourRemaining / 100) + futureResets;
  const index = fiveHourCapacityAvailable > 0
    ? weeklyCyclesNeeded / fiveHourCapacityAvailable
    : weeklyCyclesNeeded > 0 ? Infinity : 0;

  return {
    index,
    weeklyRemaining,
    weeklyUsed,
    weeklyTimeProgress,
    fiveHourRemaining,
    capacityRatio,
    weeklyCyclesNeeded,
    fiveHourCapacityAvailable,
    futureResets,
    capacityDeadline: capacityDeadline.getTime(),
    capacityDeadlineLabel: expiringReset ? "available reset expires" : "weekly quota resets",
    capacityTimeLeft,
  };
}

function weeklyCapacityStatus(info, t, dateFormats) {
  if (!info) {
    return {
      label: "Index unavailable",
      color: t.muted,
      tooltip: "Tokscale did not return valid 5h and weekly limits with reset times.",
    };
  }
  const roundedIndex = Number.isFinite(info.index) ? roundPoints(info.index) : Infinity;
  const indexText = Number.isFinite(info.index) ? `${formatFixedNumber(info.index)}×` : "∞×";
  const useMore = roundedIndex > CODEX_WEEKLY_USE_MORE_INDEX;
  const slowDown = info.weeklyRemaining <= 100 - CODEX_WEEKLY_MIN_USAGE_PERCENT
    && roundedIndex < 1;
  if (!slowDown && !useMore) return null;

  const label = slowDown ? "Slow down" : `Use more · ${indexText}`;
  const color = slowDown
    ? t.blocked
    : (t.ansi4 ?? t.accent);
  const estimate = slowDown
    ? "Using all remaining 5h capacity could exhaust the weekly quota before the next reset; slow down if you want it to last."
    : "The remaining weekly quota may exceed projected 5h capacity before the next reset; use more if you want to spend it by then.";
  const deadline = `${info.capacityDeadlineLabel} in ${durationText(info.capacityTimeLeft)} (${fullDateTime(info.capacityDeadline, dateFormats)})`;
  const tooltip = [
    `Index ${indexText} · weekly remaining ÷ 5h capacity through the next reset`,
    `${formatFixedNumber(info.weeklyCyclesNeeded)} cycles needed · ${formatFixedNumber(info.fiveHourCapacityAvailable)} available before ${deadline}`,
    estimate,
  ].join("\n");
  return {
    label,
    labelPrefix: useMore ? "Use more ·" : label,
    indexText: useMore ? indexText : null,
    highlightIndex: useMore && info.capacityDeadlineLabel === "available reset expires",
    color,
    tooltip,
  };
}

function trendInfo(metric, provider, remaining, now, t, daily, dateFormats) {
  const resetDate = parsedDate(metric?.resets_at);
  if (!resetDate) return null;
  const duration = windowDurationMs(metric, provider, resetDate);
  const timeLeft = resetDate.getTime() - now;
  if (!duration || timeLeft <= 0 || timeLeft > duration) return null;

  const rawUsed = Number(metric?.used_percent);
  const used = Number.isFinite(rawUsed) ? Math.max(0, Math.min(100, rawUsed)) : 100 - remaining;
  const expected = ((duration - timeLeft) / duration) * 100;
  const headroomDifference = expected - used;
  const delta = roundPoints(headroomDifference);
  const label = delta < -3 ? "Heavy usage"
    : delta < -1 ? "Moderate usage"
      : delta > 1 ? "Light usage" : "On track";
  const color = usageStatusColor(delta, t);
  const exhaustion = label === "Heavy usage"
    ? exhaustionEstimate(metric, provider, used, remaining, duration, timeLeft)
    : null;
  const exhaustionAt = exhaustion
    ? clockTime(now + exhaustion.timeToExhaustion, now, dateFormats)
    : null;
  const displayLabel = exhaustion && exhaustion.timeToExhaustion <= 12 * HOUR_MS
    ? `${label} · ${exhaustionAt} (~${durationText(exhaustion.beforeReset)})`
    : label;
  return {
    label: displayLabel,
    headroomDifference,
    exhaustion,
    color,
    tooltip: [
      `Usage: ${formatPercent(used)} · expected by now: ${formatPercent(expected)} · delta: ${formatSignedPoints(headroomDifference)}`,
      exhaustion
        ? `Linear projection: runs out in ~${durationText(exhaustion.timeToExhaustion)} (${durationText(exhaustion.beforeReset)} before reset)`
        : null,
    ].filter(Boolean).join("\n"),
  };
}

export function metricFacts(metric, provider, now, t, weeklyCapacity, formats = DEFAULT_DATE_FORMATS) {
  const dateFormats = normalizeDateFormats(formats);
  const remaining = Number(metric?.remaining_percent);
  const validPercent = Number.isFinite(remaining);
  const value = validPercent ? Math.max(0, Math.min(100, remaining)) : 0;
  const spent = validPercent && remainingIsZero(value);
  const remainingPercentText = validPercent ? formatRemainingPercent(value) : null;
  const remainingTooltipPercent = validPercent
    ? formatProvidedPercent(metric?.remaining_percent, value, provider)
    : null;
  const quotaLabel = String(metric?.label ?? "Quota");
  const customLabel = typeof metric?.remaining_label === "string" && metric.remaining_label.trim()
    ? metric.remaining_label.trim()
    : null;
  const resetDate = parsedDate(metric?.resets_at);
  const highlightBefore = resetHighlightThreshold(metric, provider);
  const daily = validPercent ? dailyPaceInfo(metric, provider, value, now) : null;
  const trend = validPercent ? trendInfo(metric, provider, value, now, t, daily, dateFormats) : null;
  const isWeeklyMetric = /weekly|week/i.test(quotaLabel);
  const isCodexWeekly = provider === "codex" && isWeeklyMetric;
  const usesWeeklyCapacity = isCodexWeekly
    || (provider === "antigravity" && isWeeklyMetric && Boolean(weeklyCapacity));
  const weeklyStatusReady = weeklyCapacity
    ? (weeklyCapacity.weeklyTimeProgress >= CODEX_WEEKLY_MIN_PROGRESS_PERCENT
      || weeklyCapacity.weeklyUsed >= CODEX_WEEKLY_MIN_USAGE_PERCENT)
    : value < 100 - CODEX_WEEKLY_MIN_USAGE_PERCENT;
  const hideWeeklyDetails = usesWeeklyCapacity
    && (!validPercent || !weeklyStatusReady);
  const hideUsageMessages = validPercent && (value > 99 || spent);
  const showTrend = !hideWeeklyDetails && !hideUsageMessages && Boolean(trend)
    && roundPoints(trend.headroomDifference) <= 3;
  const showPace = !hideWeeklyDetails && !hideUsageMessages && Boolean(daily)
    && Number.isFinite(daily.delta)
    && roundPoints(daily.delta) <= DAILY_PACE_HIDE_ABOVE_PP_PER_DAY;
  return {
    validPercent,
    value,
    color: quotaColor(value, t),
    spent,
    quotaLabel,
    remainingText: validPercent
      ? `${remainingPercentText} remaining`
      : customLabel ?? "Unavailable",
    remainingPercentText,
    unavailableText: validPercent ? `${remainingTooltipPercent} remaining` : "Quota unavailable",
    reset: resetText(metric?.resets_at, now, dateFormats),
    resetTooltip: fullDateTime(metric?.resets_at, dateFormats),
    urgentReset: Boolean(resetDate && resetDate.getTime() > now
      && resetDate.getTime() - now < COUNTDOWN_SECONDS_THRESHOLD_MS),
    highlightReset: Boolean(resetDate && highlightBefore !== null
      && resetDate.getTime() > now
      && resetDate.getTime() - now < highlightBefore),
    daily,
    trend,
    weeklyStatus: usesWeeklyCapacity && validPercent && !spent
      ? weeklyCapacityStatus(weeklyCapacity, t, dateFormats)
      : null,
    showPace,
    showTrend,
    paceColor: daily ? dailyPaceColor(daily.delta, t) : null,
    paceLabel: !hideUsageMessages && daily
      ? `${formatPrecisePercent(daily.availablePerDay)}/day · Δ ${formatSignedPoints(daily.delta)}`
      : null,
    dailyTooltip: !hideUsageMessages && daily
      ? `Available: ${formatPrecisePercent(daily.availablePerDay)}/day · target: ${formatPrecisePercent(daily.expectedPerDay)}/day · delta: ${formatSignedPoints(daily.delta)}/day`
      : null,
  };
}
