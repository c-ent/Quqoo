import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROLLING_WINDOW_MINUTES,
  QUOTA_STATUSES,
  QUOTA_TYPES,
  classifyQuotaStatus,
  computeRemainingPercent,
  formatCountdown,
  formatRemainingPercent,
  formatResetCountdown,
  getRemainingMs,
  groupAccountsNextReady,
  groupQuotasByStatus,
  parseTimestamp,
  projectQuota,
  sortQuotasNextReady,
  type QuotaMeter,
} from "./quota";

function makeMeter(overrides: Partial<QuotaMeter> = {}): QuotaMeter {
  return {
    id: "meter-1",
    name: "5h Rolling",
    type: "rolling",
    window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
    remaining_value: 100,
    max_value: 100,
    resets_at: null,
    ...overrides,
  };
}

describe("quota domain constants and timestamp helpers", () => {
  it("exposes supported quota types and status buckets", () => {
    expect(QUOTA_TYPES).toEqual(["rolling", "weekly", "credits"]);
    expect(QUOTA_STATUSES).toEqual(["Available", "Low", "Cooling Down"]);
    expect(DEFAULT_ROLLING_WINDOW_MINUTES).toBe(300);
  });

  it("parses valid ISO strings and Date objects without mutating inputs", () => {
    const sourceDate = new Date("2026-12-07T14:00:00.000Z");
    const parsedFromDate = parseTimestamp(sourceDate);
    expect(parsedFromDate?.toISOString()).toBe("2026-12-07T14:00:00.000Z");
    expect(parsedFromDate).not.toBe(sourceDate);

    expect(parseTimestamp("2026-12-07T19:00:00Z")?.toISOString()).toBe(
      "2026-12-07T19:00:00.000Z",
    );
    expect(parseTimestamp(null)).toBeNull();
    expect(parseTimestamp(undefined)).toBeNull();
    expect(parseTimestamp("")).toBeNull();
    expect(parseTimestamp("not-a-timestamp")).toBeNull();
  });

  it("computes remaining percentage clamped to [0, 100]", () => {
    expect(computeRemainingPercent(42, 100)).toBe(42);
    expect(computeRemainingPercent(1, 1000)).toBe(0.1);
    expect(computeRemainingPercent(-5, 100)).toBe(0);
    expect(computeRemainingPercent(150, 100)).toBe(100);
    expect(computeRemainingPercent(10, 0)).toBe(0);
    expect(computeRemainingPercent(Number.NaN, 100)).toBe(0);
  });
});

describe("countdown formatting and remaining ms", () => {
  const now = new Date("2026-12-07T14:00:00.000Z");

  it("returns null remaining ms when resets_at is absent or invalid", () => {
    expect(getRemainingMs(null, now)).toBeNull();
    expect(getRemainingMs("invalid", now)).toBeNull();
    expect(formatResetCountdown(null, now)).toBeNull();
  });

  it("computes remaining ms clamped to 0 when reset is in the past", () => {
    expect(getRemainingMs("2026-12-07T13:55:00.000Z", now)).toBe(0);
    expect(getRemainingMs("2026-12-07T14:00:00.000Z", now)).toBe(0);
    expect(getRemainingMs("2026-12-07T16:15:00.000Z", now)).toBe(135 * 60 * 1000);
  });

  it("formats durations as HH:MM:SS including sub-second and >=100h cases", () => {
    expect(formatCountdown(0)).toBe("00:00:00");
    expect(formatCountdown(-5000)).toBe("00:00:00");
    expect(formatCountdown(500)).toBe("00:00:01");
    expect(formatCountdown(1000)).toBe("00:00:01");
    expect(formatCountdown(3661 * 1000)).toBe("01:01:01");
    expect(formatCountdown(135 * 60 * 1000)).toBe("02:15:00");
    expect(formatCountdown((125 * 3600 + 3 * 60 + 9) * 1000)).toBe("125:03:09");
    expect(formatResetCountdown("2026-12-07T14:12:05.000Z", now)).toBe("00:12:05");
  });
});

describe("status classification and auto-reset projection", () => {
  const now = new Date("2026-12-07T14:00:00.000Z");
  const futureReset = "2026-12-07T17:00:00.000Z";

  it("classifies >= 20% as Available, > 0% and < 20% as Low, and 0% as Cooling Down", () => {
    expect(classifyQuotaStatus(20, futureReset, now)).toBe("Available");
    expect(classifyQuotaStatus(19.99, futureReset, now)).toBe("Low");
    expect(classifyQuotaStatus(0.1, futureReset, now)).toBe("Low");
    expect(classifyQuotaStatus(0, futureReset, now)).toBe("Cooling Down");
    expect(classifyQuotaStatus(15, null, now)).toBe("Low");
    expect(classifyQuotaStatus(0, null, now)).toBe("Cooling Down");
  });

  it("treats unrounded fractional percentage near boundaries accurately", () => {
    const lowFractional = makeMeter({
      type: "credits",
      window_minutes: null,
      remaining_value: 1,
      max_value: 1000,
      resets_at: null,
    });
    const projected = projectQuota(lowFractional, now);
    expect(projected.remainingPercent).toBe(0.1);
    expect(projected.status).toBe("Low");
  });

  it("auto-resets to full capacity and Available when resets_at <= now", () => {
    const expiredRolling = makeMeter({
      id: "rolling-expired",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T14:00:00.000Z",
    });

    const atReset = projectQuota(expiredRolling, now);
    expect(atReset.autoReset).toBe(true);
    expect(atReset.status).toBe("Available");
    expect(atReset.remainingValue).toBe(100);
    expect(atReset.remainingPercent).toBe(100);
    expect(atReset.resetsAt).toBeNull();
    expect(atReset.remainingMs).toBeNull();
    expect(atReset.countdown).toBeNull();

    const pastWeekly = makeMeter({
      id: "weekly-expired",
      type: "weekly",
      window_minutes: 7 * 24 * 60,
      remaining_value: 5,
      max_value: 50,
      resets_at: "2026-12-07T13:59:59.000Z",
    });

    const afterReset = projectQuota(pastWeekly, now);
    expect(afterReset.autoReset).toBe(true);
    expect(afterReset.status).toBe("Available");
    expect(afterReset.remainingValue).toBe(50);
    expect(afterReset.remainingPercent).toBe(100);
  });

  it("projects active Cooling Down countdowns without auto-resetting before resets_at", () => {
    const cooling = makeMeter({
      id: "cooling-1",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T14:12:00.000Z",
    });

    const projected = projectQuota(cooling, now);
    expect(projected.autoReset).toBe(false);
    expect(projected.status).toBe("Cooling Down");
    expect(projected.remainingMs).toBe(12 * 60 * 1000);
    expect(projected.countdown).toBe("00:12:00");
  });
});

describe("next-ready grouping and sorting", () => {
  const now = new Date("2026-12-07T14:00:00.000Z");

  it("sorts Cooling Down ascending by soonest resets_at and transitions on reset", () => {
    const accountA = makeMeter({
      id: "a",
      name: "Account A",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T14:12:00.000Z",
    });
    const accountB = makeMeter({
      id: "b",
      name: "Account B",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T17:00:00.000Z",
    });

    const beforeReset = groupQuotasByStatus([accountB, accountA], now);
    expect(beforeReset.coolingDown.map((item) => item.meter.id)).toEqual(["a", "b"]);
    expect(beforeReset.available).toHaveLength(0);

    const after12Min = new Date("2026-12-07T14:12:00.000Z");
    const afterReset = groupQuotasByStatus([accountB, accountA], after12Min);
    expect(afterReset.available.map((item) => item.meter.id)).toEqual(["a"]);
    expect(afterReset.available[0]?.autoReset).toBe(true);
    expect(afterReset.coolingDown.map((item) => item.meter.id)).toEqual(["b"]);
  });

  it("sorts Low by soonest resets_at and untimed Low meters by remaining percentage descending", () => {
    const lowTimedLater = makeMeter({
      id: "low-later",
      name: "Timed Later",
      type: "weekly",
      remaining_value: 15,
      max_value: 100,
      resets_at: "2026-12-07T18:00:00.000Z",
    });
    const lowTimedSoon = makeMeter({
      id: "low-soon",
      name: "Timed Soon",
      type: "rolling",
      remaining_value: 5,
      max_value: 100,
      resets_at: "2026-12-07T14:30:00.000Z",
    });
    const lowStaticHigher = makeMeter({
      id: "low-static-high",
      name: "Credits 18%",
      type: "credits",
      window_minutes: null,
      remaining_value: 18,
      max_value: 100,
      resets_at: null,
    });
    const lowStaticLower = makeMeter({
      id: "low-static-low",
      name: "Credits 10%",
      type: "credits",
      window_minutes: null,
      remaining_value: 10,
      max_value: 100,
      resets_at: null,
    });

    const grouped = groupQuotasByStatus(
      [lowStaticLower, lowTimedLater, lowStaticHigher, lowTimedSoon],
      now,
    );

    expect(grouped.low.map((item) => item.meter.id)).toEqual([
      "low-soon",
      "low-later",
      "low-static-high",
      "low-static-low",
    ]);
  });

  it("sorts Available meters by remaining percentage descending and keeps input immutable", () => {
    const credits42 = makeMeter({
      id: "credits-42",
      name: "AI Credits",
      type: "credits",
      window_minutes: null,
      remaining_value: 42,
      max_value: 100,
      resets_at: null,
    });
    const credits90 = makeMeter({
      id: "credits-90",
      name: "Bonus Credits",
      type: "credits",
      window_minutes: null,
      remaining_value: 90,
      max_value: 100,
      resets_at: null,
    });
    const weekly25 = makeMeter({
      id: "weekly-25",
      name: "Weekly",
      type: "weekly",
      remaining_value: 25,
      max_value: 100,
      resets_at: "2026-12-09T00:00:00.000Z",
    });
    const low10 = makeMeter({
      id: "low-10",
      name: "Low Credits",
      type: "credits",
      remaining_value: 10,
      max_value: 100,
      resets_at: null,
    });
    const cooling = makeMeter({
      id: "cooling",
      name: "Cooling",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T15:00:00.000Z",
    });

    const input = [cooling, credits42, low10, weekly25, credits90];
    const sorted = sortQuotasNextReady(input, now);

    expect(sorted.map((item) => item.meter.id)).toEqual([
      "credits-90",
      "credits-42",
      "weekly-25",
      "low-10",
      "cooling",
    ]);
    expect(input.map((item) => item.id)).toEqual([
      "cooling",
      "credits-42",
      "low-10",
      "weekly-25",
      "credits-90",
    ]);
  });

  it("formats percentages without rounding sub-1% positive values to 0%", () => {
    expect(formatRemainingPercent(0)).toBe("0%");
    expect(formatRemainingPercent(0.1)).toBe("0.1%");
    expect(formatRemainingPercent(0.94)).toBe("0.9%");
    expect(formatRemainingPercent(19.6)).toBe("20%");
    expect(formatRemainingPercent(100)).toBe("100%");
  });

  it("groups accounts into Next Ready sections, splits multi-meter accounts, and auto-resets on tick", () => {
    const sharedRolling = makeMeter({
      id: "shared-5h",
      name: "5h Rolling",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T14:12:00.000Z",
    });
    const laterRolling = makeMeter({
      id: "later-5h",
      name: "5h Rolling",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T17:00:00.000Z",
    });
    const weeklyAvailable = makeMeter({
      id: "weekly-ok",
      name: "Weekly Cap",
      type: "weekly",
      window_minutes: null,
      remaining_value: 65,
      max_value: 100,
      resets_at: "2026-12-10T00:00:00.000Z",
    });
    const lowTimed = makeMeter({
      id: "low-timed",
      name: "Session",
      type: "rolling",
      remaining_value: 12,
      max_value: 100,
      resets_at: "2026-12-07T14:25:00.000Z",
    });
    const lowCredits = makeMeter({
      id: "low-credits",
      name: "AI Credits",
      type: "credits",
      window_minutes: null,
      remaining_value: 15,
      max_value: 100,
      resets_at: null,
    });

    const accounts = [
      { id: "acc-b", provider: "ChatGPT", label: "Account B", quotas: [laterRolling] },
      { id: "acc-web", provider: "Claude", label: "Claude Web", quotas: [sharedRolling, weeklyAvailable] },
      { id: "acc-code", provider: "Claude", label: "Claude Code", quotas: [sharedRolling] },
      { id: "acc-low-credits", provider: "Antigravity", label: "Credits", quotas: [lowCredits] },
      { id: "acc-low-timed", provider: "Cursor", label: "Pro", quotas: [lowTimed] },
      { id: "acc-empty", provider: "Gemini", label: "New Account", quotas: [] },
    ];

    const atStart = groupAccountsNextReady(accounts, now);
    expect(atStart.available.map((b) => b.account.id)).toEqual(["acc-web"]);
    expect(atStart.available[0]?.meters.map((m) => m.meter.id)).toEqual(["weekly-ok"]);

    expect(atStart.low.map((b) => b.account.id)).toEqual([
      "acc-low-timed",
      "acc-low-credits",
    ]);

    expect(atStart.coolingDown.map((b) => b.account.id)).toEqual([
      "acc-code",
      "acc-web",
      "acc-b",
    ]);
    expect(atStart.coolingDown[0]?.leadingMeter.countdown).toBe("00:12:00");
    expect(atStart.coolingDown[1]?.leadingMeter.countdown).toBe("00:12:00");
    expect(atStart.coolingDown[2]?.leadingMeter.countdown).toBe("03:00:00");
    expect(atStart.unconfigured.map((a) => a.id)).toEqual(["acc-empty"]);

    // One second before reset, sharedRolling stays in Cooling Down with 00:00:01 countdown.
    const oneSecBefore = new Date("2026-12-07T14:11:59.000Z");
    const beforeTick = groupAccountsNextReady(accounts, oneSecBefore);
    expect(beforeTick.coolingDown[0]?.leadingMeter.countdown).toBe("00:00:01");

    // At 14:12:00, sharedRolling auto-resets to Available at 100% across both linked accounts.
    const atReset = new Date("2026-12-07T14:12:00.000Z");
    const afterTick = groupAccountsNextReady(accounts, atReset);
    expect(afterTick.coolingDown.map((b) => b.account.id)).toEqual(["acc-b"]);
    expect(afterTick.available.map((b) => b.account.id)).toEqual([
      "acc-code",
      "acc-web",
    ]);
    expect(afterTick.available[1]?.meters.map((m) => m.meter.id)).toEqual([
      "shared-5h",
      "weekly-ok",
    ]);
    expect(afterTick.available[1]?.meters[0]?.autoReset).toBe(true);
    expect(afterTick.available[1]?.meters[0]?.remainingPercent).toBe(100);
  });
});
