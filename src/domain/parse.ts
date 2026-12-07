import { computeRemainingPercent, parseTimestamp, type QuotaType } from "./quota";

export const PARSE_CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;
export type ParseConfidence = (typeof PARSE_CONFIDENCE_LEVELS)[number];

export interface RawGeminiParsedQuota {
  provider: string | null;
  account_identifier: string | null;
  meter_type: QuotaType | null;
  remaining_value: number | null;
  max_value: number | null;
  quota_percent_remaining: number | null;
  resets_at: string | null;
  relative_reset_text: string | null;
  confidence: ParseConfidence;
  notes: string | null;
}

export interface ParsedQuotaResult extends RawGeminiParsedQuota {
  captured_at: string;
}

const ISO_WITH_OFFSET_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):?(\d{2}))$/i;

const CLOCK_TIME_PATTERN = /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)\b/i;

const DURATION_TOKEN_REGEX =
  /(?:^|[\s,;(+]|(?<=[dhms]))(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-zA-Z])/gi;

const IN_CLOCK_DURATION_REGEX =
  /\b(?:in|for)\s+(\d{1,3}):(\d{2})(?::(\d{2}))?\b/i;

const UNIT_MS: Record<string, number> = {
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
};

/**
 * Parses a client ISO-8601 timestamp that includes an explicit timezone offset (`Z` or `±HH:MM`).
 * Rejects timezone-less timestamps and calendar rollovers (such as Feb 30).
 */
export function parseIsoTimestampWithOffset(value: string): Date | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  const match = ISO_WITH_OFFSET_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[9] ? Number(match[10]) : 0;
  const offsetMinute = match[9] ? Number(match[11]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    return null;
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const normalizedIso =
    match[9] && !match[8].includes(":")
      ? `${trimmed.slice(0, -match[8].length)}${match[9]}${match[10]}:${match[11]}`
      : trimmed;

  const parsed = new Date(normalizedIso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Extracts a relative duration in milliseconds from strings such as `"resets in 3h 20m"`
 * or `"2 hours 15 minutes"`. Returns null for non-relative or clock-time text.
 */
export function parseRelativeDurationMs(relativeResetText: string): number | null {
  if (typeof relativeResetText !== "string") {
    return null;
  }

  const trimmed = relativeResetText.trim();
  if (!trimmed || CLOCK_TIME_PATTERN.test(trimmed)) {
    return null;
  }

  DURATION_TOKEN_REGEX.lastIndex = 0;
  let totalMs = 0;
  let matchedCount = 0;
  let match: RegExpExecArray | null;

  while ((match = DURATION_TOKEN_REGEX.exec(trimmed)) !== null) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const factor = UNIT_MS[unit];
    if (!Number.isFinite(amount) || amount < 0 || !factor) {
      continue;
    }
    totalMs += amount * factor;
    matchedCount += 1;
  }

  if (matchedCount > 0) {
    return Math.round(totalMs);
  }

  const clockDuration = IN_CLOCK_DURATION_REGEX.exec(trimmed);
  if (clockDuration) {
    const hours = Number(clockDuration[1]);
    const minutes = Number(clockDuration[2]);
    const seconds = clockDuration[3] ? Number(clockDuration[3]) : 0;
    if (minutes <= 59 && seconds <= 59) {
      return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
    }
  }

  return null;
}

/**
 * Anchors a relative reset phrase (e.g. `"resets in 3h 20m"`) to an explicit `capturedAt` Date,
 * returning a UTC ISO-8601 timestamp or null when the text is not a relative duration.
 */
export function anchorRelativeResetTime(
  relativeResetText: string | null | undefined,
  capturedAt: Date,
): string | null {
  if (!(capturedAt instanceof Date) || Number.isNaN(capturedAt.getTime())) {
    return null;
  }
  if (!relativeResetText) {
    return null;
  }

  const durationMs = parseRelativeDurationMs(relativeResetText);
  if (durationMs === null) {
    return null;
  }

  return new Date(capturedAt.getTime() + durationMs).toISOString();
}

/**
 * Resolves the canonical UTC ISO-8601 `resets_at` timestamp, preferring deterministic
 * relative-time anchoring over model-computed timestamps when `relativeResetText` parses cleanly.
 */
export function resolveParsedResetsAt(options: {
  relativeResetText?: string | null;
  resetsAt?: string | null;
  capturedAt: Date;
}): string | null {
  const anchored = anchorRelativeResetTime(options.relativeResetText, options.capturedAt);
  if (anchored !== null) {
    return anchored;
  }

  const absolute = parseTimestamp(options.resetsAt);
  return absolute ? absolute.toISOString() : null;
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalizes validated Gemini extraction output against an explicit `capturedAt` timestamp.
 */
export function normalizeParsedQuota(
  raw: RawGeminiParsedQuota,
  capturedAt: Date,
): ParsedQuotaResult {
  const relativeResetText = cleanOptionalText(raw.relative_reset_text);
  const resetsAt = resolveParsedResetsAt({
    relativeResetText,
    resetsAt: cleanOptionalText(raw.resets_at),
    capturedAt,
  });

  const remainingValue =
    raw.remaining_value !== null && Number.isFinite(raw.remaining_value) && raw.remaining_value >= 0
      ? raw.remaining_value
      : null;

  const maxValue =
    raw.max_value !== null && Number.isFinite(raw.max_value) && raw.max_value > 0
      ? raw.max_value
      : null;

  let percentRemaining =
    raw.quota_percent_remaining !== null && Number.isFinite(raw.quota_percent_remaining)
      ? Math.min(100, Math.max(0, raw.quota_percent_remaining))
      : null;

  if (percentRemaining === null && remainingValue !== null && maxValue !== null) {
    percentRemaining = Math.round(computeRemainingPercent(remainingValue, maxValue) * 100) / 100;
  }

  return {
    provider: cleanOptionalText(raw.provider),
    account_identifier: cleanOptionalText(raw.account_identifier),
    meter_type: raw.meter_type,
    remaining_value: remainingValue,
    max_value: maxValue,
    quota_percent_remaining: percentRemaining,
    resets_at: resetsAt,
    relative_reset_text: relativeResetText,
    confidence: raw.confidence,
    notes: cleanOptionalText(raw.notes),
    captured_at: capturedAt.toISOString(),
  };
}
