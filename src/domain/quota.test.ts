import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROLLING_WINDOW_MINUTES,
  QUOTA_STATUSES,
  QUOTA_TYPES,
  applyMeterHierarchyToBuckets,
  classifyQuotaStatus,
  computeRemainingPercent,
  computeResetHorizon,
  formatCountdown,
  formatHumanCountdown,
  formatHumanResetCountdown,
  formatRemainingPercent,
  formatResetCountdown,
  getRemainingMs,
  groupAccountsNextReady,
  groupQuotasByStatus,
  parseTimestamp,
  pickSummaryMeterForAccount,
  projectQuota,
  sortProjectedMetersByHierarchy,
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

  it("formats human-readable countdowns with days for >=24h and h/m/s for <24h", () => {
    expect(formatHumanCountdown(0)).toBe("0s");
    expect(formatHumanCountdown(45 * 1000)).toBe("45s");
    expect(formatHumanCountdown((12 * 60 + 5) * 1000)).toBe("12m 5s");
    expect(formatHumanCountdown((4 * 3600 + 9 * 60 + 24) * 1000)).toBe("4h 9m 24s");
    expect(formatHumanCountdown((131 * 3600 + 35 * 60 + 45) * 1000)).toBe("5d 11h 35m");
    expect(formatHumanCountdown(48 * 3600 * 1000)).toBe("2d");
    expect(formatHumanResetCountdown("2026-12-13T01:35:45.000Z", now)).toBe("5d 11h 35m");
    expect(formatHumanResetCountdown(null, now)).toBeNull();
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

  it("keeps multi-meter accounts unified in a single Next Ready section by tightest status and auto-resets on tick", () => {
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
    expect(atStart.available).toEqual([]);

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
    expect(atStart.coolingDown[1]?.leadingMeter.meter.id).toBe("shared-5h");
    expect(atStart.coolingDown[1]?.leadingMeter.countdown).toBe("00:12:00");
    expect(atStart.coolingDown[1]?.meters.map((m) => m.meter.id)).toEqual([
      "weekly-ok",
      "shared-5h",
    ]);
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

  it("computes adaptive Reset Horizon markers sorted soonest-first relative to explicit now", () => {
    const soon = makeMeter({
      id: "soon",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T15:30:00.000Z", // +1.5h
    });
    const mid = makeMeter({
      id: "mid",
      remaining_value: 10,
      max_value: 100,
      resets_at: "2026-12-07T18:30:00.000Z", // +4.5h
    });
    const past = makeMeter({
      id: "past",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T13:00:00.000Z", // elapsed -> auto-reset
    });

    const summary = computeResetHorizon([mid, past, soon], now);
    expect(summary.horizonHours).toBe(6);
    expect(summary.midpointLabel).toBe("+3h");
    expect(summary.horizonLabel).toBe("+6h");
    expect(summary.points.map((point) => point.quota.id)).toEqual(["soon", "mid"]);
    expect(summary.points[0]?.positionPercent).toBe(25);
    expect(summary.points[1]?.positionPercent).toBe(75);
    expect(summary.points.every((point) => !point.beyondHorizon)).toBe(true);

    const longWindow = makeMeter({
      id: "weekly",
      type: "weekly",
      remaining_value: 50,
      max_value: 100,
      resets_at: "2026-12-16T14:00:00.000Z", // +9d (> 7d tier)
    });
    const weeklySummary = computeResetHorizon([soon, longWindow], now);
    expect(weeklySummary.horizonHours).toBe(168);
    expect(weeklySummary.horizonLabel).toBe("+7d");
    expect(weeklySummary.points[1]?.beyondHorizon).toBe(true);
    expect(weeklySummary.points[1]?.positionPercent).toBe(97);
  });

  it("orders meters within an account by threat hierarchy (Weekly -> 5h -> Claude/GPT below) and ranks accounts by primary meter", () => {
    const claude5h = makeMeter({
      id: "claude-5h",
      name: "Claude and GPT models · 5h limit",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      resets_at: null,
    });
    const claudeWeekly = makeMeter({
      id: "claude-weekly",
      name: "Claude and GPT models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
      resets_at: null,
    });
    const gemini5h = makeMeter({
      id: "gemini-5h",
      name: "Gemini Models · 5h limit",
      type: "rolling",
      remaining_value: 80,
      max_value: 100,
      resets_at: "2026-12-07T18:09:24.000Z",
    });
    const geminiWeeklyLow = makeMeter({
      id: "gemini-weekly-23",
      name: "Gemini Models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 23,
      max_value: 100,
      resets_at: "2026-12-13T20:56:00.000Z",
    });
    const geminiWeeklyHigh = makeMeter({
      id: "gemini-weekly-90",
      name: "Gemini Models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 90,
      max_value: 100,
      resets_at: "2026-12-13T20:56:00.000Z",
    });

    const ordered = sortProjectedMetersByHierarchy([
      projectQuota(claude5h, now),
      projectQuota(claudeWeekly, now),
      projectQuota(gemini5h, now),
      projectQuota(geminiWeeklyLow, now),
    ]);

    expect(ordered.map((m) => m.meter.id)).toEqual([
      "gemini-weekly-23",
      "gemini-5h",
      "claude-weekly",
      "claude-5h",
    ]);

    const grouped = groupAccountsNextReady(
      [
        {
          id: "acc-haze",
          provider: "Antigravity",
          label: "Haze",
          quotas: [claude5h, claudeWeekly, gemini5h, geminiWeeklyLow],
        },
        {
          id: "acc-alt",
          provider: "Antigravity",
          label: "Alt",
          quotas: [claude5h, geminiWeeklyHigh],
        },
      ],
      now,
    );

    const ranked = applyMeterHierarchyToBuckets(grouped.available, {
      sortBucketsByLeadingPercent: true,
    });

    expect(ranked.map((b) => b.account.id)).toEqual(["acc-alt", "acc-haze"]);
    expect(ranked[0]?.leadingMeter.meter.id).toBe("gemini-weekly-90");
    expect(ranked[1]?.leadingMeter.meter.id).toBe("gemini-weekly-23");
    expect(ranked[1]?.meters.map((m) => m.meter.id)).toEqual([
      "gemini-weekly-23",
      "gemini-5h",
      "claude-weekly",
      "claude-5h",
    ]);
  });

  it("keeps an account with a low weekly limit out of Available and uses the tightest gating meter as leadingMeter", () => {
    const geminiWeeklyLow = makeMeter({
      id: "gemini-weekly-17",
      name: "Gemini Models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 17,
      max_value: 100,
      resets_at: "2026-12-13T21:35:00.000Z",
    });
    const gemini5hOk = makeMeter({
      id: "gemini-5h-58",
      name: "Gemini Models · 5h limit",
      type: "rolling",
      remaining_value: 58,
      max_value: 100,
      resets_at: "2026-12-07T17:28:53.000Z",
    });
    const claudeWeeklyOk = makeMeter({
      id: "claude-weekly-100",
      name: "Claude and GPT models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
      resets_at: null,
    });
    const claude5hOk = makeMeter({
      id: "claude-5h-100",
      name: "Claude and GPT models · 5h limit",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      resets_at: null,
    });
    const geminiWeeklyHealthy = makeMeter({
      id: "gemini-weekly-60",
      name: "Gemini Models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 60,
      max_value: 100,
      resets_at: "2026-12-13T21:35:00.000Z",
    });
    const gemini5hCooling = makeMeter({
      id: "gemini-5h-0",
      name: "Gemini Models · 5h limit",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T16:00:00.000Z",
    });

    const groupedLow = groupAccountsNextReady(
      [
        {
          id: "acc-haze",
          provider: "Antigravity",
          label: "Haze",
          quotas: [gemini5hOk, claudeWeeklyOk, claude5hOk, geminiWeeklyLow],
        },
      ],
      now,
    );

    expect(groupedLow.available).toEqual([]);
    expect(groupedLow.coolingDown).toEqual([]);
    expect(groupedLow.low.map((b) => b.account.id)).toEqual(["acc-haze"]);

    const hierarchicalLow = applyMeterHierarchyToBuckets(groupedLow.low);
    expect(hierarchicalLow[0]?.leadingMeter.meter.id).toBe("gemini-weekly-17");
    expect(hierarchicalLow[0]?.leadingMeter.status).toBe("Low");
    expect(hierarchicalLow[0]?.meters.map((m) => m.meter.id)).toEqual([
      "gemini-weekly-17",
      "gemini-5h-58",
      "claude-weekly-100",
      "claude-5h-100",
    ]);

    const groupedCooling = groupAccountsNextReady(
      [
        {
          id: "acc-cooling",
          provider: "Antigravity",
          label: "Cooling",
          quotas: [geminiWeeklyHealthy, gemini5hCooling, claudeWeeklyOk],
        },
      ],
      now,
    );

    expect(groupedCooling.available).toEqual([]);
    expect(groupedCooling.low).toEqual([]);
    const hierarchicalCooling = applyMeterHierarchyToBuckets(groupedCooling.coolingDown);
    expect(hierarchicalCooling[0]?.leadingMeter.meter.id).toBe("gemini-5h-0");
    expect(hierarchicalCooling[0]?.leadingMeter.status).toBe("Cooling Down");
    expect(hierarchicalCooling[0]?.meters.map((m) => m.meter.id)).toEqual([
      "gemini-weekly-60",
      "gemini-5h-0",
      "claude-weekly-100",
    ]);
  });

  it("picks the tightest lowest-capacity summary meter for compact account cards", () => {
    const now = new Date("2026-12-08T10:54:00.000Z");

    const weekly2 = projectQuota(
      makeMeter({
        id: "gemini-weekly-2",
        name: "Gemini Models - Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 2,
        max_value: 100,
        resets_at: "2026-12-11T06:45:00.000Z",
      }),
      now,
    );
    const rolling1 = projectQuota(
      makeMeter({
        id: "gemini-5h-1",
        name: "Gemini Models - 5h limit",
        type: "rolling",
        remaining_value: 1,
        max_value: 100,
        resets_at: "2026-12-08T13:08:00.000Z",
      }),
      now,
    );
    const claude100 = projectQuota(
      makeMeter({
        id: "claude-gpt-100",
        name: "Claude and GPT models - Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
        resets_at: null,
      }),
      now,
    );

    expect(pickSummaryMeterForAccount([])).toBeNull();
    expect(pickSummaryMeterForAccount([weekly2, rolling1, claude100])?.meter.id).toBe(
      "gemini-5h-1",
    );

    const healthy64 = projectQuota(
      makeMeter({
        id: "gemini-weekly-64",
        name: "Gemini Models - Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 64,
        max_value: 100,
        resets_at: "2026-12-11T06:47:00.000Z",
      }),
      now,
    );
    const healthy100 = projectQuota(
      makeMeter({
        id: "session-100",
        name: "5h Session",
        type: "rolling",
        remaining_value: 100,
        max_value: 100,
        resets_at: "2026-12-08T15:54:00.000Z",
      }),
      now,
    );

    expect(pickSummaryMeterForAccount([healthy100, healthy64, claude100])?.meter.id).toBe(
      "gemini-weekly-64",
    );

    const cooling0 = projectQuota(
      makeMeter({
        id: "cooling-0",
        name: "5h Session",
        type: "rolling",
        remaining_value: 0,
        max_value: 100,
        resets_at: "2026-12-08T14:00:00.000Z",
      }),
      now,
    );

    expect(pickSummaryMeterForAccount([weekly2, cooling0, healthy64])?.meter.id).toBe(
      "cooling-0",
    );
  });
});
