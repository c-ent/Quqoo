import {
  normalizeParsedQuota,
  parseIsoTimestampWithOffset,
  type ParseConfidence,
  type ParsedQuotaResult,
  type RawParsedMeter,
} from "./parse";
import type { QuotaType } from "./quota";

export interface ExtractQuotaFromTextOptions {
  capturedAt: Date;
  capturedAtIso?: string;
  providerHint?: string | null;
  accountLabel?: string | null;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const PROVIDER_DETECTORS: Array<{ provider: string; pattern: RegExp }> = [
  { provider: "Antigravity", pattern: /\bantigravity\b/i },
  { provider: "GitHub Copilot", pattern: /\b(?:github\s+copilot|copilot)\b/i },
  { provider: "Claude", pattern: /\b(?:claude(?:\s+code|\s+pro|\s+max)?|anthropic|sonnet|opus|haiku)\b/i },
  { provider: "ChatGPT", pattern: /\b(?:chatgpt|openai|codex|gpt-4o?|gpt-5)\b/i },
  { provider: "Cursor", pattern: /\bcursor\b/i },
  { provider: "Gemini", pattern: /\bgemini\b/i },
  { provider: "DeepSeek", pattern: /\bdeepseek\b/i },
  { provider: "Muse", pattern: /\b(?:meta\s+muse|muse\s+(?:wonder|code)|muse)\b/i },
];

const SECTION_HEADER_PATTERN =
  /\b(?:gemini\s+models?|claude\s+(?:and|&)\s+gpt(?:\s+models?)?|gpt\s+models?|claude\s+models?|openai\s+models?|weekly\s+limits|monthly\s+limits)\b/i;

const LIMIT_LABEL_PATTERN =
  /\b(?:\d{1,3}\s*(?:h|hr|hrs|hour|hours)\s*(?:limit|window)?|weekly\s*(?:limits?|usage|cap)?|monthly\s*(?:limits?|usage|cap)?|daily\s*(?:limits?|usage|cap)?|current\s+session|session\s*(?:usage|limit|window)?|all\s+models|ai\s*credits?|credits?|fast\s+requests?|premium\s+requests?|deep\s+research)\b/i;

const LIMIT_REACHED_PATTERN =
  /\b(?:limit\s+reached|rate\s+limit\s+(?:reached|exceeded)|quota\s+(?:reached|exceeded|exhausted)|out\s+of\s+(?:credits|quota)|usage\s+limit\s+reached|reached\s+your\s+(?:usage\s+)?limit)\b/i;

const RELATIVE_RESET_PATTERN =
  /\b(?:resets?|available|unlocks?|ready|refreshes?|renews?)\s+in\s+(\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?:\s*,?\s*\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s))*|\d{1,3}:\d{2}(?::\d{2})?)/i;

const BARE_IN_DURATION_PATTERN =
  /\bin\s+(\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?:\s*,?\s*\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s))*)\b/i;

const MONTH_DATE_TIME_PATTERN =
  /\b(?:(?:resets?|available|unlocks?|renews?)\s+(?:on\s+|at\s+)?)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i;

const WEEKDAY_TIME_PATTERN =
  /\b(?:(?:resets?|available|unlocks?)\s+(?:on\s+)?)?(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)(?:\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i;

const CLOCK_RESET_PATTERN =
  /\b(?:resets?|available|unlocks?|reset)\s+(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?\b/i;

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const ACCOUNT_LINE_PATTERN = /^(?:account|profile|workspace|user)\s*:\s*(.+)$/i;

const PERCENT_PATTERN =
  /(\d{1,3}(?:\.\d+)?)\s*%(?:\s*(used|utilized|spent|consumed|left|remaining|available))?/i;

const FRACTION_PATTERN =
  /(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)(?:\s*(used|utilized|spent|consumed|left|remaining|available|credits?|requests?))?/i;

const CREDITS_VALUE_PATTERN =
  /(?:\b(?:ai\s+)?credits?\s*[:=-]?\s*(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*(?:ai\s+)?credits?(?:\s+(?:left|remaining|available))?\b)/i;

const QUOTA_TEXT_SIGNAL_PATTERN =
  /(?:\d+(?:\.\d+)?\s*%|\b(?:resets?\s+in|resets?\s+at|available\s+in|limit\s+reached|credits?|remaining|left|used|weekly\s+limit|5h\s+limit|current\s+session|quota)\b|\d+\s*\/\s*\d+)/i;

function preprocessInputText(rawText: string): string {
  return rawText
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/[•∙●]/g, "·")
    // Strip ASCII/Unicode progress bar boxes so OCR noise doesn't disrupt line parsing.
    .replace(/\[[█▓▒░|#=\-.\s]{3,}\]/g, " ")
    // Join split reset lines such as "Resets in\n5d 11h".
    .replace(/\b(resets?|available|unlocks?)\s+in\s*\n+\s*(?=\d)/gi, "$1 in ")
    // Fix common OCR zero/one confusions adjacent to % or fractions/durations.
    .replace(/(?:^|(?<=[\s:|·(\[]))(?:[OoQq©]|\(\))\s*%/g, "0%")
    .replace(/(?:^|(?<=[\s:|·(\[]))[lI|](\d{1,2})\s*%/g, "1$1%")
    .replace(/\b1[Oo]{2}\s*%/g, "100%")
    .replace(/\b(\d)[Oo]\s*%/g, "$10%")
    .replace(/(?:^|(?<=[\s:|·(\[]))[OoQq](?=\s*\/\s*\d)/g, "0")
    .replace(/(\/\s*)[OoQq]+(\d*)/g, (_, slash: string, rest: string) => `${slash}${rest ? `0${rest}` : "0"}`)
    .replace(/(\d\s*[dhms]\s*)[Oo](\d?\s*[dhms])/gi, "$10$2")
    .replace(/\b[Oo](\d?\s*[dhms])(?=\s|$)/gi, "0$1")
    // Tighten OCR spaces inside percentages and durations (e.g. "75 %" -> "75%", "3 h 20 m" -> "3h 20m").
    .replace(/(\d)\s+%/g, "$1%")
    .replace(/\b(\d+)\s+(d|h|hr|hrs|m|min|mins|s)\b/gi, "$1$2")
    .replace(/\bSh\s+(?=\d{1,2}m\b)/gi, "5h ")
    // Fix common Tesseract misreads on compact quota UI labels (e.g. "5h limit" -> "Sh limit" / "Shim", "Weekly limit" -> "Weekly mit").
    .replace(/\b(?:sh|5n|5k|5h)\s*(?:lim|limit|limlt|lmit|mit|iimit)\b/gi, "5h limit")
    .replace(/\bshim\b/gi, "5h limit")
    .replace(/\b(weekly|monthly|daily)\s+(?:lim|limlt|lmit|mit|iimit)\b/gi, "$1 limit");
}

function extractOffsetMinutes(capturedAt: Date, capturedAtIso?: string): number {
  if (capturedAtIso) {
    const trimmed = capturedAtIso.trim();
    if (/Z$/i.test(trimmed)) {
      return 0;
    }
    const offsetMatch = /([+-])(\d{2}):?(\d{2})$/.exec(trimmed);
    if (offsetMatch && parseIsoTimestampWithOffset(trimmed)) {
      const sign = offsetMatch[1] === "-" ? -1 : 1;
      const hours = Number(offsetMatch[2]);
      const minutes = Number(offsetMatch[3]);
      return sign * (hours * 60 + minutes);
    }
  }
  return -capturedAt.getTimezoneOffset();
}

function to24Hour(hour: number, meridiem?: string): number | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return null;
  }
  if (!meridiem) {
    return hour;
  }
  const lower = meridiem.toLowerCase();
  if (hour < 1 || hour > 12) {
    return null;
  }
  if (lower === "am") {
    return hour === 12 ? 0 : hour;
  }
  return hour === 12 ? 12 : hour + 12;
}

function localWallClockToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  offsetMinutes: number,
): string | null {
  const utcWallMs = Date.UTC(year, month, day, hour, minute, 0, 0);
  const check = new Date(utcWallMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return new Date(utcWallMs - offsetMinutes * 60_000).toISOString();
}

interface ExtractedResetInfo {
  relativeResetText: string | null;
  resetsAtIso: string | null;
}

function extractResetInfo(
  segment: string,
  capturedAt: Date,
  offsetMinutes: number,
): ExtractedResetInfo {
  const relativeMatch =
    RELATIVE_RESET_PATTERN.exec(segment) ?? BARE_IN_DURATION_PATTERN.exec(segment);
  if (relativeMatch) {
    return {
      relativeResetText: relativeMatch[0].trim(),
      resetsAtIso: null,
    };
  }

  const localNow = new Date(capturedAt.getTime() + offsetMinutes * 60_000);
  const baseYear = localNow.getUTCFullYear();
  const baseMonth = localNow.getUTCMonth();
  const baseDay = localNow.getUTCDate();

  const monthMatch = MONTH_DATE_TIME_PATTERN.exec(segment);
  if (monthMatch) {
    const month = MONTH_INDEX[monthMatch[1].toLowerCase()];
    const day = Number(monthMatch[2]);
    const rawHour = monthMatch[3] ? Number(monthMatch[3]) : 0;
    const minute = monthMatch[4] ? Number(monthMatch[4]) : 0;
    const hour24 = monthMatch[3] ? to24Hour(rawHour, monthMatch[5]) : 0;

    if (month !== undefined && day >= 1 && day <= 31 && hour24 !== null && minute <= 59) {
      const candidateIso = localWallClockToUtcIso(
        baseYear,
        month,
        day,
        hour24,
        minute,
        offsetMinutes,
      );
      if (candidateIso) {
        const candidateMs = Date.parse(candidateIso);
        // Handle year rollover (e.g. captured in December, resets in January).
        const resetsAtIso =
          candidateMs < capturedAt.getTime() - 30 * 86_400_000
            ? localWallClockToUtcIso(
                baseYear + 1,
                month,
                day,
                hour24,
                minute,
                offsetMinutes,
              )
            : candidateIso;
        return {
          relativeResetText: null,
          resetsAtIso,
        };
      }
    }
  }

  const weekdayMatch = WEEKDAY_TIME_PATTERN.exec(segment);
  if (weekdayMatch) {
    const targetWeekday = WEEKDAY_INDEX[weekdayMatch[1].toLowerCase()];
    const rawHour = weekdayMatch[2] ? Number(weekdayMatch[2]) : 0;
    const minute = weekdayMatch[3] ? Number(weekdayMatch[3]) : 0;
    const hour24 = weekdayMatch[2] ? to24Hour(rawHour, weekdayMatch[4]) : 0;

    if (targetWeekday !== undefined && hour24 !== null && minute <= 59) {
      const currentWeekday = localNow.getUTCDay();
      let deltaDays = (targetWeekday - currentWeekday + 7) % 7;
      let candidateIso = localWallClockToUtcIso(
        baseYear,
        baseMonth,
        baseDay + deltaDays,
        hour24,
        minute,
        offsetMinutes,
      );
      if (candidateIso && Date.parse(candidateIso) <= capturedAt.getTime() - 60_000) {
        deltaDays = deltaDays === 0 ? 7 : deltaDays;
        candidateIso = localWallClockToUtcIso(
          baseYear,
          baseMonth,
          baseDay + deltaDays,
          hour24,
          minute,
          offsetMinutes,
        );
      }
      if (candidateIso) {
        return { relativeResetText: null, resetsAtIso: candidateIso };
      }
    }
  }

  const clockMatch = CLOCK_RESET_PATTERN.exec(segment);
  if (clockMatch) {
    const rawHour = Number(clockMatch[1]);
    const minute = Number(clockMatch[2]);
    const hour24 = to24Hour(rawHour, clockMatch[3]);
    if (hour24 !== null && minute <= 59) {
      let candidateIso = localWallClockToUtcIso(
        baseYear,
        baseMonth,
        baseDay,
        hour24,
        minute,
        offsetMinutes,
      );
      if (candidateIso && Date.parse(candidateIso) <= capturedAt.getTime() - 60_000) {
        candidateIso = localWallClockToUtcIso(
          baseYear,
          baseMonth,
          baseDay + 1,
          hour24,
          minute,
          offsetMinutes,
        );
      }
      if (candidateIso) {
        return { relativeResetText: null, resetsAtIso: candidateIso };
      }
    }
  }

  return { relativeResetText: null, resetsAtIso: null };
}

interface ExtractedValueInfo {
  remainingValue: number | null;
  maxValue: number | null;
  percentRemaining: number | null;
  hasExplicitCredits: boolean;
  hasQualifier: boolean;
  convertedUsed: boolean;
}

function extractValueInfo(line: string): ExtractedValueInfo | null {
  const fractionMatch = FRACTION_PATTERN.exec(line);
  if (fractionMatch) {
    const numerator = Number(fractionMatch[1]);
    const denominator = Number(fractionMatch[2]);
    const qualifier = fractionMatch[3]?.toLowerCase() ?? "";
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0) {
      const isUsed = ["used", "utilized", "spent", "consumed"].includes(qualifier);
      const remaining = isUsed ? Math.max(0, denominator - numerator) : numerator;
      const pct = Math.min(100, Math.max(0, Math.round((remaining / denominator) * 10000) / 100));
      return {
        remainingValue: Math.round(remaining * 100) / 100,
        maxValue: denominator,
        percentRemaining: pct,
        hasExplicitCredits: qualifier.startsWith("credit") || /\bcredits?\b/i.test(line),
        hasQualifier: qualifier.length > 0 || /\bcredits?\b/i.test(line),
        convertedUsed: isUsed,
      };
    }
  }

  const percentMatch = PERCENT_PATTERN.exec(line);
  if (percentMatch) {
    const pct = Number(percentMatch[1]);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      const qualifier = percentMatch[2]?.toLowerCase() ?? "";
      const isUsed = ["used", "utilized", "spent", "consumed"].includes(qualifier);
      const remainingPct = isUsed ? Math.round((100 - pct) * 100) / 100 : pct;
      return {
        remainingValue: remainingPct,
        maxValue: 100,
        percentRemaining: remainingPct,
        hasExplicitCredits: false,
        hasQualifier: qualifier.length > 0,
        convertedUsed: isUsed,
      };
    }
  }

  const creditsMatch = CREDITS_VALUE_PATTERN.exec(line);
  if (creditsMatch) {
    const rawNum = Number(creditsMatch[1] ?? creditsMatch[2]);
    if (Number.isFinite(rawNum) && rawNum >= 0) {
      return {
        remainingValue: rawNum,
        maxValue: null,
        percentRemaining: null,
        hasExplicitCredits: true,
        hasQualifier: true,
        convertedUsed: false,
      };
    }
  }

  if (LIMIT_REACHED_PATTERN.test(line)) {
    return {
      remainingValue: 0,
      maxValue: 100,
      percentRemaining: 0,
      hasExplicitCredits: false,
      hasQualifier: true,
      convertedUsed: false,
    };
  }

  return null;
}

function inferMeterType(
  label: string | null,
  line: string,
  valueInfo: ExtractedValueInfo,
  resetInfo: ExtractedResetInfo,
  capturedAt: Date,
): QuotaType {
  const combined = `${label ?? ""} ${line}`.toLowerCase();

  if (/\b(?:weekly|week|monthly|month)\b/.test(combined)) {
    return "weekly";
  }
  if (valueInfo.hasExplicitCredits || (/\bcredits?\b/.test(combined) && valueInfo.maxValue === null)) {
    return "credits";
  }
  if (/\b(?:5h|session|rolling|hour|hr|hours|hrs)\b/.test(combined)) {
    return "rolling";
  }
  if (resetInfo.relativeResetText && /\b\d+(?:\.\d+)?\s*(?:d|day|days)\b/i.test(resetInfo.relativeResetText)) {
    return "weekly";
  }
  if (resetInfo.resetsAtIso) {
    const deltaMs = Date.parse(resetInfo.resetsAtIso) - capturedAt.getTime();
    if (Number.isFinite(deltaMs) && deltaMs >= 24 * 3_600_000) {
      return "weekly";
    }
  }
  if (valueInfo.maxValue === null && valueInfo.percentRemaining === null) {
    return "credits";
  }
  return "rolling";
}

function cleanLabelText(raw: string): string | null {
  const cleaned = raw
    .replace(/^[\s:·•*+>|/\\\-–—.,()[\]]+|[\s:·•*+|/\\\-–—.,()[\]]+$/g, "")
    .trim();
  if (!cleaned || !/[a-z0-9]/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractInlineLabel(line: string): string | null {
  const cutIndices: number[] = [];
  for (const regex of [
    FRACTION_PATTERN,
    PERCENT_PATTERN,
    CREDITS_VALUE_PATTERN,
    RELATIVE_RESET_PATTERN,
  ]) {
    const match = regex.exec(line);
    if (match) {
      cutIndices.push(match.index);
    }
  }
  if (cutIndices.length === 0) {
    return null;
  }
  const earliest = Math.min(...cutIndices);
  if (earliest === 0) {
    return null;
  }
  const prefix = cleanLabelText(line.slice(0, earliest));
  if (!prefix || prefix.length > 64) {
    return null;
  }
  // Ignore prefixes that are purely reset verbs when no limit noun is present.
  if (/^(?:resets?|available|unlocks?)$/i.test(prefix)) {
    return null;
  }
  return prefix;
}

function combineLabels(section: string | null, label: string | null): string | null {
  if (section && label) {
    const sLower = section.toLowerCase();
    const lLower = label.toLowerCase();
    if (lLower.includes(sLower)) {
      return label;
    }
    if (sLower.includes(lLower)) {
      return section;
    }
    return `${section} · ${label}`;
  }
  return label ?? section ?? null;
}

function detectProvider(text: string, providerHint?: string | null): string | null {
  const matched: string[] = [];
  for (const detector of PROVIDER_DETECTORS) {
    if (detector.pattern.test(text)) {
      matched.push(detector.provider);
    }
  }

  // Antigravity quota UIs display both Gemini and Claude/GPT model sections together.
  const hasGeminiModels = /\bgemini\s+models?\b/i.test(text);
  const hasClaudeAndGpt = /\bclaude\s+(?:and|&)\s+gpt\b/i.test(text);
  if (hasGeminiModels && hasClaudeAndGpt) {
    return providerHint?.trim() || "Antigravity";
  }

  if (matched.length === 1) {
    return matched[0];
  }
  if (matched.length > 1) {
    if (providerHint?.trim()) {
      return providerHint.trim();
    }
    return matched[0];
  }

  return providerHint?.trim() || null;
}

function detectAccountIdentifier(text: string): string | null {
  const lines = text.split("\n");
  for (const line of lines) {
    const explicitMatch = ACCOUNT_LINE_PATTERN.exec(line.trim());
    if (explicitMatch && explicitMatch[1]?.trim()) {
      return explicitMatch[1].trim();
    }
  }

  const emailMatch = EMAIL_PATTERN.exec(text);
  if (emailMatch) {
    return emailMatch[0];
  }

  return null;
}

/**
 * Returns true when clipboard text contains recognizable AI quota, credit, percentage,
 * or reset-timer signals so global `Ctrl+V` ignores unrelated text pastes gracefully.
 */
export function looksLikeQuotaText(rawText: string): boolean {
  if (typeof rawText !== "string") {
    return false;
  }
  const normalized = preprocessInputText(rawText).trim();
  if (normalized.length < 3) {
    return false;
  }
  return QUOTA_TEXT_SIGNAL_PATTERN.test(normalized);
}

/**
 * Deterministically extracts AI quota meters, remaining capacity/credits, and reset
 * timestamps from pasted text or local OCR output without calling any external LLM API.
 */
export function extractQuotaFromText(
  rawText: string,
  options: ExtractQuotaFromTextOptions,
): ParsedQuotaResult {
  const normalized = preprocessInputText(rawText);
  const offsetMinutes = extractOffsetMinutes(options.capturedAt, options.capturedAtIso);

  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const provider = detectProvider(normalized, options.providerHint);
  const accountIdentifier = detectAccountIdentifier(normalized);

  const candidateMeters: Array<{
    meter: RawParsedMeter;
    hasLabel: boolean;
    hasQualifier: boolean;
  }> = [];
  let currentSection: string | null = null;
  let pendingLabel: string | null = null;
  let convertedUsedCount = 0;

  for (const line of lines) {
    const valueInfo = extractValueInfo(line);
    const resetInfo = extractResetInfo(line, options.capturedAt, offsetMinutes);

    if (valueInfo) {
      const inlineLabel = extractInlineLabel(line);
      const effectiveLabel = combineLabels(currentSection, inlineLabel ?? pendingLabel);
      const meterType = inferMeterType(
        effectiveLabel,
        line,
        valueInfo,
        resetInfo,
        options.capturedAt,
      );

      if (valueInfo.convertedUsed) {
        convertedUsedCount += 1;
      }

      candidateMeters.push({
        meter: {
          name: effectiveLabel,
          meter_type: meterType,
          remaining_value: valueInfo.remainingValue,
          max_value: valueInfo.maxValue,
          quota_percent_remaining: valueInfo.percentRemaining,
          resets_at: resetInfo.resetsAtIso,
          relative_reset_text: resetInfo.relativeResetText,
        },
        hasLabel: Boolean(inlineLabel ?? pendingLabel),
        hasQualifier: valueInfo.hasQualifier,
      });

      pendingLabel = null;
      continue;
    }

    // Attach standalone reset lines (e.g. "Resets in 3h 20m") to the immediately preceding meter.
    if (
      (resetInfo.relativeResetText !== null || resetInfo.resetsAtIso !== null) &&
      candidateMeters.length > 0
    ) {
      const lastEntry = candidateMeters[candidateMeters.length - 1];
      const lastMeter = lastEntry.meter;
      if (!lastMeter.relative_reset_text && !lastMeter.resets_at) {
        lastMeter.relative_reset_text = resetInfo.relativeResetText;
        lastMeter.resets_at = resetInfo.resetsAtIso;
        const isMultiDayRelative =
          resetInfo.relativeResetText !== null &&
          /\b\d+(?:\.\d+)?\s*(?:d|day|days)\b/i.test(resetInfo.relativeResetText);
        const isMultiDayAbsolute =
          resetInfo.resetsAtIso !== null &&
          Date.parse(resetInfo.resetsAtIso) - options.capturedAt.getTime() >= 24 * 3_600_000;
        if ((isMultiDayRelative || isMultiDayAbsolute) && lastMeter.meter_type === "rolling") {
          lastMeter.meter_type = "weekly";
        }
        continue;
      }
    }

    const header = cleanLabelText(line);
    if (!header || header.length > 64 || EMAIL_PATTERN.test(header) || ACCOUNT_LINE_PATTERN.test(header)) {
      continue;
    }

    if (SECTION_HEADER_PATTERN.test(header)) {
      currentSection = header;
      pendingLabel = null;
      continue;
    }

    if (LIMIT_LABEL_PATTERN.test(header)) {
      pendingLabel = header;
      continue;
    }
  }

  // Drop bare unlabeled/unqualified OCR noise (e.g. "· 3%" from circular icons) when real meters exist.
  const isStrongMeter = (entry: (typeof candidateMeters)[number]) =>
    entry.hasLabel ||
    entry.hasQualifier ||
    entry.meter.relative_reset_text !== null ||
    entry.meter.resets_at !== null;
  const meters: RawParsedMeter[] = (
    candidateMeters.some(isStrongMeter)
      ? candidateMeters.filter(isStrongMeter)
      : candidateMeters
  ).map((entry) => entry.meter);

  // Handle text that only states a reset time without an explicit numeric quota.
  if (meters.length === 0) {
    const wholeReset = extractResetInfo(normalized, options.capturedAt, offsetMinutes);
    if (wholeReset.relativeResetText || wholeReset.resetsAtIso) {
      meters.push({
        name: combineLabels(currentSection, pendingLabel),
        meter_type:
          wholeReset.relativeResetText && /\b\d+(?:\.\d+)?\s*(?:d|day|days)\b/i.test(wholeReset.relativeResetText)
            ? "weekly"
            : "rolling",
        remaining_value: null,
        max_value: null,
        quota_percent_remaining: null,
        resets_at: wholeReset.resetsAtIso,
        relative_reset_text: wholeReset.relativeResetText,
      });
    }
  }

  let confidence: ParseConfidence = "low";
  const noteParts: string[] = [];

  if (meters.length === 0) {
    noteParts.push("No quota numbers or reset timers were detected in the text.");
  } else {
    const hasNumericMeter = meters.some(
      (meter) =>
        meter.remaining_value !== null || meter.quota_percent_remaining !== null,
    );
    const hasAnyReset = meters.some(
      (meter) => meter.relative_reset_text !== null || meter.resets_at !== null,
    );

    if (hasNumericMeter && (hasAnyReset || provider !== null || meters.length > 1)) {
      confidence = "high";
    } else if (hasNumericMeter) {
      confidence = "medium";
    } else {
      confidence = "low";
      noteParts.push("Detected a reset time, but no remaining quota value or percentage.");
    }

    if (convertedUsedCount > 0) {
      noteParts.push(
        `Converted ${convertedUsedCount} "used" ${convertedUsedCount === 1 ? "reading" : "readings"} to remaining quota.`,
      );
    }
  }

  const primary = meters[0] ?? null;

  return normalizeParsedQuota(
    {
      provider,
      account_identifier: accountIdentifier,
      meter_type: primary?.meter_type ?? null,
      remaining_value: primary?.remaining_value ?? null,
      max_value: primary?.max_value ?? null,
      quota_percent_remaining: primary?.quota_percent_remaining ?? null,
      resets_at: primary?.resets_at ?? null,
      relative_reset_text: primary?.relative_reset_text ?? null,
      confidence,
      notes: noteParts.length > 0 ? noteParts.join(" ") : null,
      meters: meters.length > 0 ? meters : null,
    },
    options.capturedAt,
  );
}
