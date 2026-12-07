export const QUOTA_TYPES = ["rolling", "weekly", "credits"] as const;
export type QuotaType = (typeof QUOTA_TYPES)[number];

export const QUOTA_STATUSES = ["Available", "Low", "Cooling Down"] as const;
export type QuotaStatus = (typeof QUOTA_STATUSES)[number];

export const DEFAULT_ROLLING_WINDOW_MINUTES = 5 * 60;
export const LOW_QUOTA_THRESHOLD_PERCENT = 20;

export type TimestampInput = string | Date | null | undefined;

export interface QuotaMeter {
  id: string;
  name: string;
  type: QuotaType;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
  resets_at: string | Date | null;
  notified_at?: string | Date | null;
  updated_at?: string | Date | null;
}

export interface ProjectedQuota<T extends QuotaMeter = QuotaMeter> {
  meter: T;
  status: QuotaStatus;
  remainingValue: number;
  maxValue: number;
  remainingPercent: number;
  resetsAt: Date | null;
  remainingMs: number | null;
  countdown: string | null;
  autoReset: boolean;
}

export interface GroupedQuotas<T extends QuotaMeter = QuotaMeter> {
  available: ProjectedQuota<T>[];
  low: ProjectedQuota<T>[];
  coolingDown: ProjectedQuota<T>[];
}

export interface AccountWithMeters<TMeter extends QuotaMeter = QuotaMeter> {
  id: string;
  provider: string;
  label: string;
  quotas: readonly TMeter[];
}

export interface NextReadyAccountBucket<
  TAccount extends AccountWithMeters<TMeter>,
  TMeter extends QuotaMeter = TAccount["quotas"][number],
> {
  account: TAccount;
  meters: ProjectedQuota<TMeter>[];
  leadingMeter: ProjectedQuota<TMeter>;
}

export interface NextReadyDashboardSections<
  TAccount extends AccountWithMeters<TMeter>,
  TMeter extends QuotaMeter = TAccount["quotas"][number],
> {
  available: NextReadyAccountBucket<TAccount, TMeter>[];
  low: NextReadyAccountBucket<TAccount, TMeter>[];
  coolingDown: NextReadyAccountBucket<TAccount, TMeter>[];
  unconfigured: TAccount[];
}

const STATUS_ORDER: Record<QuotaStatus, number> = {
  Available: 0,
  Low: 1,
  "Cooling Down": 2,
};

/**
 * Parses an ISO-8601 string or Date into a fresh valid Date, or null when absent/invalid.
 */
export function parseTimestamp(value: TimestampInput): Date | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Computes remaining percentage clamped to [0, 100].
 */
export function computeRemainingPercent(remainingValue: number, maxValue: number): number {
  if (!Number.isFinite(remainingValue) || !Number.isFinite(maxValue) || maxValue <= 0) {
    return 0;
  }
  if (remainingValue <= 0) {
    return 0;
  }
  const percent = (remainingValue / maxValue) * 100;
  return Math.min(100, percent);
}

/**
 * Computes milliseconds remaining until reset, clamped to 0 when past or equal to `now`.
 */
export function getRemainingMs(resetsAt: TimestampInput, now: Date): number | null {
  const parsed = parseTimestamp(resetsAt);
  if (parsed === null) {
    return null;
  }
  return Math.max(0, parsed.getTime() - now.getTime());
}

/**
 * Formats a millisecond duration as HH:MM:SS.
 * Positive sub-second values round up so 00:00:00 only renders once remainingMs <= 0.
 */
export function formatCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "00:00:00";
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0"),
  ].join(":");
}

/**
 * Convenience formatter returning HH:MM:SS for a reset timestamp relative to `now`, or null if none.
 */
export function formatResetCountdown(resetsAt: TimestampInput, now: Date): string | null {
  const remainingMs = getRemainingMs(resetsAt, now);
  return remainingMs === null ? null : formatCountdown(remainingMs);
}

/**
 * Classifies a quota meter into Available, Low, or Cooling Down at explicit time `now`.
 */
export function classifyQuotaStatus(
  remainingPercent: number,
  resetsAt: TimestampInput,
  now: Date,
): QuotaStatus {
  const parsedResetAt = parseTimestamp(resetsAt);
  if (parsedResetAt !== null && parsedResetAt.getTime() <= now.getTime()) {
    return "Available";
  }

  if (remainingPercent >= LOW_QUOTA_THRESHOLD_PERCENT) {
    return "Available";
  }

  if (remainingPercent > 0) {
    return "Low";
  }

  return "Cooling Down";
}

/**
 * Projects a meter's live state at `now`, auto-resetting capacity when `resets_at <= now`.
 */
export function projectQuota<T extends QuotaMeter>(meter: T, now: Date): ProjectedQuota<T> {
  const parsedResetAt = parseTimestamp(meter.resets_at);
  const maxValue = Number.isFinite(meter.max_value) ? Math.max(0, meter.max_value) : 0;
  const autoReset = parsedResetAt !== null && parsedResetAt.getTime() <= now.getTime();

  if (autoReset) {
    return {
      meter,
      status: "Available",
      remainingValue: maxValue,
      maxValue,
      remainingPercent: maxValue > 0 ? 100 : 0,
      resetsAt: null,
      remainingMs: null,
      countdown: null,
      autoReset: true,
    };
  }

  const remainingValue = Number.isFinite(meter.remaining_value)
    ? Math.max(0, meter.remaining_value)
    : 0;
  const remainingPercent = computeRemainingPercent(remainingValue, maxValue);
  const remainingMs =
    parsedResetAt !== null ? Math.max(0, parsedResetAt.getTime() - now.getTime()) : null;

  return {
    meter,
    status: classifyQuotaStatus(remainingPercent, parsedResetAt, now),
    remainingValue,
    maxValue,
    remainingPercent,
    resetsAt: parsedResetAt,
    remainingMs,
    countdown: remainingMs !== null ? formatCountdown(remainingMs) : null,
    autoReset: false,
  };
}

function compareByNameAndId(a: ProjectedQuota, b: ProjectedQuota): number {
  const nameDiff = a.meter.name.localeCompare(b.meter.name);
  if (nameDiff !== 0) {
    return nameDiff;
  }
  return a.meter.id.localeCompare(b.meter.id);
}

function compareSoonestResetAsc(a: ProjectedQuota, b: ProjectedQuota): number {
  if (a.resetsAt !== null && b.resetsAt !== null) {
    return a.resetsAt.getTime() - b.resetsAt.getTime();
  }
  if (a.resetsAt !== null) {
    return -1;
  }
  if (b.resetsAt !== null) {
    return 1;
  }
  return 0;
}

/**
 * Comparator implementing Next Ready sorting:
 * - Status order: Available -> Low -> Cooling Down
 * - Cooling Down & Low: ascending by soonest resetsAt; meters without resetsAt sort by remainingPercent descending
 * - Available: descending by remainingPercent, then soonest resetsAt ascending
 */
export function compareProjectedQuotas(a: ProjectedQuota, b: ProjectedQuota): number {
  const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  if (statusDiff !== 0) {
    return statusDiff;
  }

  if (a.status === "Cooling Down" || a.status === "Low") {
    const resetDiff = compareSoonestResetAsc(a, b);
    if (resetDiff !== 0) {
      return resetDiff;
    }

    const percentDiff = b.remainingPercent - a.remainingPercent;
    if (percentDiff !== 0) {
      return percentDiff;
    }

    return compareByNameAndId(a, b);
  }

  const percentDiff = b.remainingPercent - a.remainingPercent;
  if (percentDiff !== 0) {
    return percentDiff;
  }

  const resetDiff = compareSoonestResetAsc(a, b);
  if (resetDiff !== 0) {
    return resetDiff;
  }

  return compareByNameAndId(a, b);
}

/**
 * Groups projected meters into Available, Low, and Cooling Down with Next Ready ordering inside each group.
 */
export function groupQuotasByStatus<T extends QuotaMeter>(
  meters: readonly T[],
  now: Date,
): GroupedQuotas<T> {
  const available: ProjectedQuota<T>[] = [];
  const low: ProjectedQuota<T>[] = [];
  const coolingDown: ProjectedQuota<T>[] = [];

  for (const meter of meters) {
    const projected = projectQuota(meter, now);
    if (projected.status === "Available") {
      available.push(projected);
    } else if (projected.status === "Low") {
      low.push(projected);
    } else {
      coolingDown.push(projected);
    }
  }

  available.sort(compareProjectedQuotas);
  low.sort(compareProjectedQuotas);
  coolingDown.sort(compareProjectedQuotas);

  return { available, low, coolingDown };
}

/**
 * Projects and sorts all meters into a single Next Ready list.
 */
export function sortQuotasNextReady<T extends QuotaMeter>(
  meters: readonly T[],
  now: Date,
): ProjectedQuota<T>[] {
  return meters.map((meter) => projectQuota(meter, now)).sort(compareProjectedQuotas);
}

/**
 * Formats a remaining percentage without rounding tiny positive Low percentages down to 0%.
 */
export function formatRemainingPercent(remainingPercent: number): string {
  if (!Number.isFinite(remainingPercent) || remainingPercent <= 0) {
    return "0%";
  }
  const clamped = Math.min(100, remainingPercent);
  if (clamped < 1) {
    return `${Number(clamped.toFixed(1))}%`;
  }
  return `${Math.round(clamped)}%`;
}

function compareAccountsIdentity<TMeter extends QuotaMeter>(
  a: AccountWithMeters<TMeter>,
  b: AccountWithMeters<TMeter>,
): number {
  const providerDiff = a.provider.localeCompare(b.provider);
  if (providerDiff !== 0) {
    return providerDiff;
  }
  const labelDiff = a.label.localeCompare(b.label);
  if (labelDiff !== 0) {
    return labelDiff;
  }
  return a.id.localeCompare(b.id);
}

function compareAccountBuckets<
  TAccount extends AccountWithMeters<TMeter>,
  TMeter extends QuotaMeter,
>(
  a: NextReadyAccountBucket<TAccount, TMeter>,
  b: NextReadyAccountBucket<TAccount, TMeter>,
): number {
  const meterDiff = compareProjectedQuotas(a.leadingMeter, b.leadingMeter);
  if (meterDiff !== 0) {
    return meterDiff;
  }
  return compareAccountsIdentity(a.account, b.account);
}

/**
 * Groups accounts into Available, Low (<20%), and Cooling Down Next Ready sections at `now`.
 * Accounts with meters in multiple statuses appear in each matching section with those meters.
 */
export function groupAccountsNextReady<
  TAccount extends AccountWithMeters<QuotaMeter>,
>(
  accounts: readonly TAccount[],
  now: Date,
): NextReadyDashboardSections<TAccount, TAccount["quotas"][number]> {
  type TMeter = TAccount["quotas"][number];
  const available: NextReadyAccountBucket<TAccount, TMeter>[] = [];
  const low: NextReadyAccountBucket<TAccount, TMeter>[] = [];
  const coolingDown: NextReadyAccountBucket<TAccount, TMeter>[] = [];
  const unconfigured: TAccount[] = [];

  for (const account of accounts) {
    if (account.quotas.length === 0) {
      unconfigured.push(account);
      continue;
    }

    const seenMeterIds = new Set<string>();
    const uniqueMeters: TMeter[] = [];
    for (const meter of account.quotas) {
      if (!seenMeterIds.has(meter.id)) {
        seenMeterIds.add(meter.id);
        uniqueMeters.push(meter as TMeter);
      }
    }

    const grouped = groupQuotasByStatus(uniqueMeters, now);
    if (grouped.available.length > 0) {
      available.push({
        account,
        meters: grouped.available,
        leadingMeter: grouped.available[0],
      });
    }
    if (grouped.low.length > 0) {
      low.push({
        account,
        meters: grouped.low,
        leadingMeter: grouped.low[0],
      });
    }
    if (grouped.coolingDown.length > 0) {
      coolingDown.push({
        account,
        meters: grouped.coolingDown,
        leadingMeter: grouped.coolingDown[0],
      });
    }
  }

  available.sort(compareAccountBuckets);
  low.sort(compareAccountBuckets);
  coolingDown.sort(compareAccountBuckets);
  unconfigured.sort(compareAccountsIdentity);

  return { available, low, coolingDown, unconfigured };
}
