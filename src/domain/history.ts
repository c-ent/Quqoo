import { parseTimestamp, type QuotaType } from "./quota";

export const HISTORY_SNAPSHOT_SOURCES = ["screenshot", "manual", "webhook"] as const;
export type HistorySnapshotSource = (typeof HISTORY_SNAPSHOT_SOURCES)[number];

export interface HistorySnapshotItem {
  id: string;
  quota_id: string;
  account_id: string | null;
  source: HistorySnapshotSource;
  remaining_value: number;
  resets_at: string | null;
  raw_parsed_json: Record<string, unknown> | null;
  logged_at: string;
  quota_name: string | null;
  quota_type: QuotaType | null;
  account_provider: string | null;
  account_label: string | null;
}

export interface HistoryFilterOptions {
  accountId?: string | null;
  source?: HistorySnapshotSource | null;
}

export interface HistorySummary {
  total: number;
  limitHits: number;
  screenshotCount: number;
  manualCount: number;
  webhookCount: number;
  last24HoursCount: number;
  last7DaysCount: number;
}

export interface ParsedSnapshotContext {
  maxValue: number | null;
  percentRemaining: number | null;
  provider: string | null;
  accountIdentifier: string | null;
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Sorts snapshot history entries in reverse chronological order (`logged_at DESC`, `id DESC`).
 */
export function sortSnapshotsReverseChronological<T extends Pick<HistorySnapshotItem, "id" | "logged_at">>(
  snapshots: readonly T[],
): T[] {
  return [...snapshots].sort((a, b) => {
    const aMs = parseTimestamp(a.logged_at)?.getTime() ?? Number.NEGATIVE_INFINITY;
    const bMs = parseTimestamp(b.logged_at)?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (bMs !== aMs) {
      return bMs - aMs;
    }
    return b.id.localeCompare(a.id);
  });
}

/**
 * Filters snapshot entries by optional account id and source while preserving reverse-chronological order.
 */
export function filterSnapshotHistory<T extends HistorySnapshotItem>(
  snapshots: readonly T[],
  filter: HistoryFilterOptions = {},
): T[] {
  const accountId = filter.accountId?.trim() || null;
  const source = filter.source ?? null;

  const filtered = snapshots.filter((entry) => {
    if (accountId !== null && entry.account_id !== accountId) {
      return false;
    }
    if (source !== null && entry.source !== source) {
      return false;
    }
    return true;
  });

  return sortSnapshotsReverseChronological(filtered);
}

/**
 * Returns true when a snapshot represents a full limit hit (`remaining_value <= 0`).
 */
export function isLimitHitSnapshot(
  snapshot: Pick<HistorySnapshotItem, "remaining_value">,
): boolean {
  return Number.isFinite(snapshot.remaining_value) && snapshot.remaining_value <= 0;
}

/**
 * Computes burn-rate and limit-hit summary counts relative to an explicit `now` Date.
 */
export function summarizeSnapshotHistory(
  snapshots: readonly HistorySnapshotItem[],
  now: Date,
): HistorySummary {
  const nowMs = now.getTime();
  const cutoff24h = nowMs - MS_PER_DAY;
  const cutoff7d = nowMs - 7 * MS_PER_DAY;

  let limitHits = 0;
  let screenshotCount = 0;
  let manualCount = 0;
  let webhookCount = 0;
  let last24HoursCount = 0;
  let last7DaysCount = 0;

  for (const entry of snapshots) {
    if (isLimitHitSnapshot(entry)) {
      limitHits += 1;
    }
    if (entry.source === "screenshot") {
      screenshotCount += 1;
    } else if (entry.source === "manual") {
      manualCount += 1;
    } else if (entry.source === "webhook") {
      webhookCount += 1;
    }

    const loggedAt = parseTimestamp(entry.logged_at);
    if (loggedAt !== null) {
      const loggedMs = loggedAt.getTime();
      if (loggedMs <= nowMs && loggedMs >= cutoff24h) {
        last24HoursCount += 1;
      }
      if (loggedMs <= nowMs && loggedMs >= cutoff7d) {
        last7DaysCount += 1;
      }
    }
  }

  return {
    total: snapshots.length,
    limitHits,
    screenshotCount,
    manualCount,
    webhookCount,
    last24HoursCount,
    last7DaysCount,
  };
}

/**
 * Formats snapshot source values into human-readable labels.
 */
export function formatSnapshotSourceLabel(source: HistorySnapshotSource): string {
  switch (source) {
    case "screenshot":
      return "Screenshot";
    case "manual":
      return "Manual";
    case "webhook":
      return "Webhook";
  }
}

/**
 * Formats an ISO timestamp into deterministic `YYYY-MM-DD HH:mm:ss UTC` text, or null if absent/invalid.
 */
export function formatSnapshotUtcTimestamp(value: string | null | undefined): string | null {
  const parsed = parseTimestamp(value);
  if (!parsed) {
    return null;
  }
  return `${parsed.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/**
 * Formats relative age from `loggedAt` to explicit `now` (e.g., "Just now", "12m ago", "3h ago", "2d ago").
 */
export function formatSnapshotRelativeAge(
  loggedAt: string | null | undefined,
  now: Date,
): string | null {
  const parsed = parseTimestamp(loggedAt);
  if (!parsed) {
    return null;
  }

  const diffMs = now.getTime() - parsed.getTime();
  if (diffMs < 0) {
    return "Scheduled";
  }
  if (diffMs < MS_PER_MINUTE) {
    return "Just now";
  }
  if (diffMs < MS_PER_HOUR) {
    return `${Math.floor(diffMs / MS_PER_MINUTE)}m ago`;
  }
  if (diffMs < MS_PER_DAY) {
    return `${Math.floor(diffMs / MS_PER_HOUR)}h ago`;
  }
  return `${Math.floor(diffMs / MS_PER_DAY)}d ago`;
}

/**
 * Formats numeric remaining values without noisy trailing decimals.
 */
export function formatSnapshotRemainingValue(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Number(value.toFixed(2)));
}

/**
 * Formats a concise account display string for a snapshot row.
 */
export function formatSnapshotAccountDisplay(
  entry: Pick<HistorySnapshotItem, "account_id" | "account_provider" | "account_label">,
): string {
  if (entry.account_provider && entry.account_label) {
    return `${entry.account_provider} · ${entry.account_label}`;
  }
  if (entry.account_label) {
    return entry.account_label;
  }
  if (entry.account_id) {
    return entry.account_id;
  }
  return "Unassigned / deleted account";
}

/**
 * Extracts optional structured context from `raw_parsed_json` for display in the History log.
 */
export function extractParsedSnapshotContext(
  rawParsedJson: Record<string, unknown> | null | undefined,
): ParsedSnapshotContext | null {
  if (!rawParsedJson || typeof rawParsedJson !== "object") {
    return null;
  }

  const maxValueRaw = rawParsedJson.max_value;
  const percentRaw = rawParsedJson.quota_percent_remaining;
  const providerRaw = rawParsedJson.provider;
  const accountIdentifierRaw = rawParsedJson.account_identifier;

  const maxValue =
    typeof maxValueRaw === "number" && Number.isFinite(maxValueRaw) && maxValueRaw > 0
      ? maxValueRaw
      : null;
  const percentRemaining =
    typeof percentRaw === "number" && Number.isFinite(percentRaw) && percentRaw >= 0
      ? Math.min(100, percentRaw)
      : null;
  const provider =
    typeof providerRaw === "string" && providerRaw.trim().length > 0
      ? providerRaw.trim()
      : null;
  const accountIdentifier =
    typeof accountIdentifierRaw === "string" && accountIdentifierRaw.trim().length > 0
      ? accountIdentifierRaw.trim()
      : null;

  if (
    maxValue === null &&
    percentRemaining === null &&
    provider === null &&
    accountIdentifier === null
  ) {
    return null;
  }

  return {
    maxValue,
    percentRemaining,
    provider,
    accountIdentifier,
  };
}
