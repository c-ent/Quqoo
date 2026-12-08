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
 * Formats a millisecond duration into human-readable units (e.g. `5d 11h 35m`, `4h 9m 24s`, `12m 5s`).
 * For durations >= 24h, collapses hours into days (`d h m`) instead of showing large hour counts like `131:35:45`.
 */
export function formatHumanCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "0s";
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    const parts = [`${days}d`];
    if (hours > 0) {
      parts.push(`${hours}h`);
    }
    if (minutes > 0) {
      parts.push(`${minutes}m`);
    }
    return parts.join(" ");
  }

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

/**
 * Convenience formatter returning human-readable countdown (`5d 11h 35m` / `4h 9m 24s`) relative to `now`.
 */
export function formatHumanResetCountdown(
  resetsAt: TimestampInput,
  now: Date,
): string | null {
  const remainingMs = getRemainingMs(resetsAt, now);
  return remainingMs === null ? null : formatHumanCountdown(remainingMs);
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

function getTightestQuotaStatus<T extends QuotaMeter>(
  meters: readonly ProjectedQuota<T>[],
): QuotaStatus {
  let tightest: QuotaStatus = "Available";
  for (const meter of meters) {
    if (STATUS_ORDER[meter.status] > STATUS_ORDER[tightest]) {
      tightest = meter.status;
    }
  }
  return tightest;
}

function selectGatingMeter<T extends QuotaMeter>(
  meters: readonly ProjectedQuota<T>[],
  tightestStatus: QuotaStatus,
): ProjectedQuota<T> {
  return meters.find((meter) => meter.status === tightestStatus) ?? meters[0];
}

/**
 * Groups each configured account into a single Next Ready section (Available, Low (<20%), or
 * Cooling Down) based on its tightest meter status at `now`, keeping all account meters together.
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

    const projectedMeters = uniqueMeters
      .map((meter) => projectQuota(meter, now))
      .sort(compareProjectedQuotas);
    const tightestStatus = getTightestQuotaStatus(projectedMeters);
    const leadingMeter = selectGatingMeter(projectedMeters, tightestStatus);
    const bucket: NextReadyAccountBucket<TAccount, TMeter> = {
      account,
      meters: projectedMeters,
      leadingMeter,
    };

    if (tightestStatus === "Cooling Down") {
      coolingDown.push(bucket);
    } else if (tightestStatus === "Low") {
      low.push(bucket);
    } else {
      available.push(bucket);
    }
  }

  available.sort(compareAccountBuckets);
  low.sort(compareAccountBuckets);
  coolingDown.sort(compareAccountBuckets);
  unconfigured.sort(compareAccountsIdentity);

  return { available, low, coolingDown, unconfigured };
}

const DEPRIORITIZED_METER_PATTERN =
  /\b(claude\s*(?:and|&|\/|\+)\s*gpt|gpt\s*(?:and|&|\/|\+)\s*claude)\b/i;

const METER_TYPE_THREAT_ORDER: Record<QuotaType, number> = {
  weekly: 0,
  rolling: 1,
  credits: 2,
};

export interface MeterHierarchyTier {
  modelPriority: number;
  typePriority: number;
}

/**
 * Classifies a meter's display hierarchy tier:
 * - Primary model meters (0) before secondary combined Claude/GPT pools (1)
 * - Within each group: weekly limits (0, greatest lockout threat) -> rolling windows (1) -> credits (2)
 */
export function getMeterHierarchyTier(
  meter: Pick<QuotaMeter, "name" | "type">,
): MeterHierarchyTier {
  return {
    modelPriority: DEPRIORITIZED_METER_PATTERN.test(meter.name) ? 1 : 0,
    typePriority: METER_TYPE_THREAT_ORDER[meter.type] ?? 2,
  };
}

/**
 * Compares projected meters inside an account card by threat/usage hierarchy:
 * 1. Primary meters before secondary Claude & GPT pools
 * 2. Weekly limits (multi-day lockout threat) -> Rolling windows (e.g. 5h) -> Credits
 * 3. Lower remaining percentage first (most threatened at top), then name/id
 */
export function compareProjectedMetersByHierarchy(
  a: ProjectedQuota,
  b: ProjectedQuota,
): number {
  const tierA = getMeterHierarchyTier(a.meter);
  const tierB = getMeterHierarchyTier(b.meter);

  const modelDiff = tierA.modelPriority - tierB.modelPriority;
  if (modelDiff !== 0) {
    return modelDiff;
  }

  const typeDiff = tierA.typePriority - tierB.typePriority;
  if (typeDiff !== 0) {
    return typeDiff;
  }

  const percentDiff = a.remainingPercent - b.remainingPercent;
  if (percentDiff !== 0) {
    return percentDiff;
  }

  return compareByNameAndId(a, b);
}

/**
 * Returns a fresh array of projected meters ordered by account display hierarchy.
 */
export function sortProjectedMetersByHierarchy<T extends QuotaMeter>(
  meters: readonly ProjectedQuota<T>[],
): ProjectedQuota<T>[] {
  return [...meters].sort(compareProjectedMetersByHierarchy);
}

/**
 * Selects the single most informative summary meter for an account on compact/mobile cards:
 * 1. Tightest status (`Cooling Down` > `Low` > `Available`)
 * 2. Lowest remaining percentage ascending (surfaces the most constrained meter first)
 * 3. Display hierarchy tier (primary meters before secondary Claude & GPT pools; weekly -> rolling -> credits)
 * 4. Soonest reset timestamp ascending, then name/id
 */
export function pickSummaryMeterForAccount<T extends QuotaMeter>(
  meters: readonly ProjectedQuota<T>[],
): ProjectedQuota<T> | null {
  if (meters.length === 0) {
    return null;
  }

  let best = meters[0];
  for (let i = 1; i < meters.length; i += 1) {
    const candidate = meters[i];
    const statusDiff = STATUS_ORDER[candidate.status] - STATUS_ORDER[best.status];
    if (statusDiff !== 0) {
      if (statusDiff > 0) {
        best = candidate;
      }
      continue;
    }

    if (candidate.remainingPercent !== best.remainingPercent) {
      if (candidate.remainingPercent < best.remainingPercent) {
        best = candidate;
      }
      continue;
    }

    const tierCandidate = getMeterHierarchyTier(candidate.meter);
    const tierBest = getMeterHierarchyTier(best.meter);
    if (tierCandidate.modelPriority !== tierBest.modelPriority) {
      if (tierCandidate.modelPriority < tierBest.modelPriority) {
        best = candidate;
      }
      continue;
    }

    if (tierCandidate.typePriority !== tierBest.typePriority) {
      if (tierCandidate.typePriority < tierBest.typePriority) {
        best = candidate;
      }
      continue;
    }

    const resetDiff = compareSoonestResetAsc(candidate, best);
    if (resetDiff !== 0) {
      if (resetDiff < 0) {
        best = candidate;
      }
      continue;
    }

    if (compareByNameAndId(candidate, best) < 0) {
      best = candidate;
    }
  }

  return best;
}

export interface ApplyMeterHierarchyOptions {
  sortBucketsByLeadingPercent?: boolean;
}

/**
 * Orders each account bucket's meters by display hierarchy (keeping the gating meter for
 * the bucket's tightest status as `leadingMeter`) and ranks buckets accordingly.
 */
export function applyMeterHierarchyToBuckets<
  TAccount extends AccountWithMeters<TMeter>,
  TMeter extends QuotaMeter,
>(
  buckets: readonly NextReadyAccountBucket<TAccount, TMeter>[],
  options: ApplyMeterHierarchyOptions = {},
): NextReadyAccountBucket<TAccount, TMeter>[] {
  const normalized = buckets.map((bucket) => {
    const orderedMeters = sortProjectedMetersByHierarchy(bucket.meters);
    const tightestStatus = getTightestQuotaStatus(orderedMeters);
    const leadingMeter =
      orderedMeters.length > 0
        ? selectGatingMeter(orderedMeters, tightestStatus)
        : bucket.leadingMeter;

    return {
      ...bucket,
      meters: orderedMeters,
      leadingMeter,
    };
  });

  if (!options.sortBucketsByLeadingPercent) {
    return normalized.sort(compareAccountBuckets);
  }

  return normalized.sort((a, b) => {
    const statusDiff =
      STATUS_ORDER[a.leadingMeter.status] - STATUS_ORDER[b.leadingMeter.status];
    if (statusDiff !== 0) {
      return statusDiff;
    }

    const percentDiff =
      b.leadingMeter.remainingPercent - a.leadingMeter.remainingPercent;
    if (percentDiff !== 0) {
      return percentDiff;
    }

    const resetDiff = compareSoonestResetAsc(a.leadingMeter, b.leadingMeter);
    if (resetDiff !== 0) {
      return resetDiff;
    }

    return compareAccountsIdentity(a.account, b.account);
  });
}

export interface ResetHorizonPoint<T extends QuotaMeter = QuotaMeter> {
  quota: T;
  projected: ProjectedQuota<T> & { resetsAt: Date };
  offsetMs: number;
  positionPercent: number;
  beyondHorizon: boolean;
}

export interface ResetHorizonSummary<T extends QuotaMeter = QuotaMeter> {
  horizonHours: number;
  horizonLabel: string;
  midpointLabel: string;
  points: ResetHorizonPoint<T>[];
}

const HORIZON_TIERS_HOURS = [6, 12, 24, 168] as const;

function formatHorizonDurationLabel(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    return `+${hours / 24}d`;
  }
  return `+${hours}h`;
}

/**
 * Projects active future reset windows onto an adaptive Reset Horizon track relative to `now`.
 */
export function computeResetHorizon<T extends QuotaMeter>(
  quotas: readonly T[],
  now: Date,
): ResetHorizonSummary<T> {
  const nowMs = now.getTime();
  const upcoming = quotas
    .map((quota) => ({ quota, projected: projectQuota(quota, now) }))
    .filter(
      (
        item,
      ): item is {
        quota: T;
        projected: ProjectedQuota<T> & { resetsAt: Date };
      } => item.projected.resetsAt !== null && item.projected.resetsAt.getTime() > nowMs,
    )
    .sort((a, b) => a.projected.resetsAt.getTime() - b.projected.resetsAt.getTime());

  const maxOffsetHours = upcoming.reduce((max, item) => {
    const hours = (item.projected.resetsAt.getTime() - nowMs) / 3_600_000;
    return Math.max(max, hours);
  }, 0);

  const horizonHours =
    HORIZON_TIERS_HOURS.find((tier) => maxOffsetHours <= tier) ??
    HORIZON_TIERS_HOURS[HORIZON_TIERS_HOURS.length - 1];
  const horizonMs = horizonHours * 3_600_000;

  const points: ResetHorizonPoint<T>[] = upcoming.map(({ quota, projected }) => {
    const offsetMs = Math.max(0, projected.resetsAt.getTime() - nowMs);
    const rawPercent = (offsetMs / horizonMs) * 100;
    const beyondHorizon = offsetMs > horizonMs;
    const positionPercent = Math.max(3, Math.min(97, rawPercent));
    return {
      quota,
      projected,
      offsetMs,
      positionPercent,
      beyondHorizon,
    };
  });

  return {
    horizonHours,
    horizonLabel: formatHorizonDurationLabel(horizonHours),
    midpointLabel: formatHorizonDurationLabel(horizonHours / 2),
    points,
  };
}
