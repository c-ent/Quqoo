import {
  DEFAULT_ROLLING_WINDOW_MINUTES,
  parseTimestamp,
  type QuotaMeter,
} from "./quota";

export const QUOTA_ACTIONS = ["start_session", "hit_limit"] as const;
export type QuotaAction = (typeof QUOTA_ACTIONS)[number];

export interface ApplyQuotaActionOptions {
  now: Date;
  overwriteActiveWindow?: boolean;
}

export interface QuotaActionUpdate {
  remaining_value: number;
  resets_at: string | null;
  clear_notified_at: boolean;
  shouldLogSnapshot: boolean;
  snapshotSource: "manual" | null;
  overwroteActiveWindow: boolean;
}

export type ApplyQuotaActionResult =
  | {
      ok: true;
      action: QuotaAction;
      update: QuotaActionUpdate;
    }
  | {
      ok: false;
      action: QuotaAction;
      reason: "confirmation_required" | "unsupported_meter_type" | "invalid_now";
      message: string;
      activeResetsAt?: string;
    };

/**
 * Resolves a rolling meter's window duration in minutes, falling back to the 5-hour default.
 */
export function resolveRollingWindowMinutes(meter: Pick<QuotaMeter, "window_minutes">): number {
  if (
    meter.window_minutes !== null &&
    Number.isFinite(meter.window_minutes) &&
    meter.window_minutes > 0
  ) {
    return meter.window_minutes;
  }
  return DEFAULT_ROLLING_WINDOW_MINUTES;
}

/**
 * Computes the UTC ISO-8601 reset timestamp for a rolling window starting at `now`.
 */
export function computeRollingResetAt(windowMinutes: number | null, now: Date): string {
  const durationMinutes = resolveRollingWindowMinutes({ window_minutes: windowMinutes });
  return new Date(now.getTime() + durationMinutes * 60_000).toISOString();
}

/**
 * Returns true when a rolling meter already has an active countdown (`resets_at > now`).
 */
export function hasActiveRollingWindow(
  meter: Pick<QuotaMeter, "type" | "resets_at">,
  now: Date,
): boolean {
  if (meter.type !== "rolling") {
    return false;
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return false;
  }
  const parsedResetAt = parseTimestamp(meter.resets_at);
  return parsedResetAt !== null && parsedResetAt.getTime() > now.getTime();
}

/**
 * Computes the pure next state for 1-click Start Session and Hit Limit actions at `now`.
 */
export function applyQuotaAction(
  meter: QuotaMeter,
  action: QuotaAction,
  options: ApplyQuotaActionOptions,
): ApplyQuotaActionResult {
  const { now, overwriteActiveWindow = false } = options;

  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return {
      ok: false,
      action,
      reason: "invalid_now",
      message: "A valid current timestamp is required.",
    };
  }

  const parsedResetAt = parseTimestamp(meter.resets_at);
  const maxValue = Number.isFinite(meter.max_value) ? Math.max(0, meter.max_value) : 0;
  const currentRemaining = Number.isFinite(meter.remaining_value)
    ? Math.max(0, meter.remaining_value)
    : 0;

  if (action === "start_session") {
    if (meter.type !== "rolling") {
      return {
        ok: false,
        action,
        reason: "unsupported_meter_type",
        message: "Start Session is only supported for rolling meters.",
      };
    }

    const activeWindow = parsedResetAt !== null && parsedResetAt.getTime() > now.getTime();
    if (activeWindow && !overwriteActiveWindow) {
      return {
        ok: false,
        action,
        reason: "confirmation_required",
        message:
          "This rolling meter already has an active countdown window. Confirm to overwrite it.",
        activeResetsAt: parsedResetAt.toISOString(),
      };
    }

    const windowExpired = parsedResetAt !== null && parsedResetAt.getTime() <= now.getTime();
    const nextRemaining =
      windowExpired || currentRemaining <= 0
        ? maxValue
        : maxValue > 0
          ? Math.min(currentRemaining, maxValue)
          : currentRemaining;

    return {
      ok: true,
      action,
      update: {
        remaining_value: nextRemaining,
        resets_at: computeRollingResetAt(meter.window_minutes, now),
        clear_notified_at: true,
        shouldLogSnapshot: false,
        snapshotSource: null,
        overwroteActiveWindow: activeWindow,
      },
    };
  }

  // Hit Limit
  let nextResetsAt: string | null;
  if (meter.type === "rolling") {
    nextResetsAt = computeRollingResetAt(meter.window_minutes, now);
  } else if (parsedResetAt !== null && parsedResetAt.getTime() > now.getTime()) {
    nextResetsAt = parsedResetAt.toISOString();
  } else {
    // Periodic/credits meters without a future reset keep null so 0% stays Cooling Down.
    nextResetsAt = null;
  }

  return {
    ok: true,
    action,
    update: {
      remaining_value: 0,
      resets_at: nextResetsAt,
      clear_notified_at: true,
      shouldLogSnapshot: true,
      snapshotSource: "manual",
      overwroteActiveWindow: false,
    },
  };
}
