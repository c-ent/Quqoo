import { describe, expect, it } from "vitest";
import {
  applyQuotaAction,
  computeRollingResetAt,
  hasActiveRollingWindow,
  resolveRollingWindowMinutes,
} from "./actions";
import { projectQuota, type QuotaMeter } from "./quota";

function makeMeter(overrides: Partial<QuotaMeter> = {}): QuotaMeter {
  return {
    id: "q-1",
    name: "5h Rolling",
    type: "rolling",
    window_minutes: 300,
    remaining_value: 100,
    max_value: 100,
    resets_at: null,
    notified_at: null,
    updated_at: "2026-12-07T12:00:00.000Z",
    ...overrides,
  };
}

describe("quota manual actions", () => {
  it("resolves rolling window duration with 5-hour default fallback", () => {
    expect(resolveRollingWindowMinutes({ window_minutes: 180 })).toBe(180);
    expect(resolveRollingWindowMinutes({ window_minutes: null })).toBe(300);
    expect(resolveRollingWindowMinutes({ window_minutes: 0 })).toBe(300);
    expect(computeRollingResetAt(null, new Date("2026-12-07T14:00:00.000Z"))).toBe(
      "2026-12-07T19:00:00.000Z",
    );
  });

  it("starts a rolling session at now + window_minutes when no active window exists", () => {
    const now = new Date("2026-12-07T14:00:00.000Z");
    const meter = makeMeter({
      window_minutes: 300,
      remaining_value: 100,
      resets_at: null,
    });

    expect(hasActiveRollingWindow(meter, now)).toBe(false);

    const result = applyQuotaAction(meter, "start_session", { now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.update).toEqual({
      remaining_value: 100,
      resets_at: "2026-12-07T19:00:00.000Z",
      clear_notified_at: true,
      shouldLogSnapshot: false,
      snapshotSource: null,
      overwroteActiveWindow: false,
    });
  });

  it("restores full capacity when starting a session after an expired rolling window", () => {
    const now = new Date("2026-12-07T20:00:00.000Z");
    const meter = makeMeter({
      window_minutes: 240,
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T19:00:00.000Z",
    });

    expect(hasActiveRollingWindow(meter, now)).toBe(false);

    const result = applyQuotaAction(meter, "start_session", { now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.update.remaining_value).toBe(100);
    expect(result.update.resets_at).toBe("2026-12-08T00:00:00.000Z");
    expect(result.update.overwroteActiveWindow).toBe(false);

    const projected = projectQuota(
      { ...meter, ...result.update },
      new Date("2026-12-07T20:01:00.000Z"),
    );
    expect(projected.status).toBe("Available");
    expect(projected.countdown).toBe("03:59:00");
  });

  it("requires confirmation before overwriting an active rolling window on Start Session", () => {
    const now = new Date("2026-12-07T15:00:00.000Z");
    const meter = makeMeter({
      window_minutes: 300,
      remaining_value: 40,
      resets_at: "2026-12-07T19:00:00.000Z",
    });

    expect(hasActiveRollingWindow(meter, now)).toBe(true);

    const blocked = applyQuotaAction(meter, "start_session", { now });
    expect(blocked).toEqual({
      ok: false,
      action: "start_session",
      reason: "confirmation_required",
      message:
        "This rolling meter already has an active countdown window. Confirm to overwrite it.",
      activeResetsAt: "2026-12-07T19:00:00.000Z",
    });

    const confirmed = applyQuotaAction(meter, "start_session", {
      now,
      overwriteActiveWindow: true,
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    expect(confirmed.update.resets_at).toBe("2026-12-07T20:00:00.000Z");
    expect(confirmed.update.remaining_value).toBe(40);
    expect(confirmed.update.overwroteActiveWindow).toBe(true);
  });

  it("rejects Start Session for non-rolling meters", () => {
    const now = new Date("2026-12-07T14:00:00.000Z");
    const weeklyMeter = makeMeter({
      type: "weekly",
      window_minutes: null,
      resets_at: "2026-12-14T00:00:00.000Z",
    });

    const result = applyQuotaAction(weeklyMeter, "start_session", { now });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("unsupported_meter_type");
  });

  it("transitions an available 5-hour rolling meter to Cooling Down on Hit Limit at 14:00 -> 19:00", () => {
    const now = new Date("2026-12-07T14:00:00.000Z");
    const meter = makeMeter({
      type: "rolling",
      window_minutes: 300,
      remaining_value: 80,
      max_value: 100,
      resets_at: null,
    });

    const result = applyQuotaAction(meter, "hit_limit", { now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.update).toEqual({
      remaining_value: 0,
      resets_at: "2026-12-07T19:00:00.000Z",
      clear_notified_at: true,
      shouldLogSnapshot: true,
      snapshotSource: "manual",
      overwroteActiveWindow: false,
    });

    const projected = projectQuota({ ...meter, ...result.update }, now);
    expect(projected.status).toBe("Cooling Down");
    expect(projected.countdown).toBe("05:00:00");
  });

  it("keeps future periodic resets_at for weekly and credits meters on Hit Limit", () => {
    const now = new Date("2026-12-07T14:00:00.000Z");
    const weekly = makeMeter({
      id: "q-weekly",
      name: "Weekly Pro",
      type: "weekly",
      window_minutes: null,
      remaining_value: 60,
      max_value: 100,
      resets_at: "2026-12-14T00:00:00.000Z",
    });

    const weeklyResult = applyQuotaAction(weekly, "hit_limit", { now });
    expect(weeklyResult.ok).toBe(true);
    if (!weeklyResult.ok) return;

    expect(weeklyResult.update.remaining_value).toBe(0);
    expect(weeklyResult.update.resets_at).toBe("2026-12-14T00:00:00.000Z");
    expect(weeklyResult.update.shouldLogSnapshot).toBe(true);
    expect(weeklyResult.update.snapshotSource).toBe("manual");

    const credits = makeMeter({
      id: "q-credits",
      name: "AI Credits",
      type: "credits",
      window_minutes: null,
      remaining_value: 42,
      max_value: 100,
      resets_at: null,
    });

    const creditsResult = applyQuotaAction(credits, "hit_limit", { now });
    expect(creditsResult.ok).toBe(true);
    if (!creditsResult.ok) return;

    expect(creditsResult.update.remaining_value).toBe(0);
    expect(creditsResult.update.resets_at).toBeNull();
    expect(creditsResult.update.shouldLogSnapshot).toBe(true);
    expect(projectQuota({ ...credits, ...creditsResult.update }, now).status).toBe(
      "Cooling Down",
    );
  });

  it("clears already-expired resets_at on Hit Limit for weekly meters so status becomes Cooling Down", () => {
    const now = new Date("2026-12-07T14:00:00.000Z");
    const expiredWeekly = makeMeter({
      type: "weekly",
      window_minutes: null,
      remaining_value: 50,
      resets_at: "2026-12-07T10:00:00.000Z",
    });

    const result = applyQuotaAction(expiredWeekly, "hit_limit", { now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.update.remaining_value).toBe(0);
    expect(result.update.resets_at).toBeNull();
    expect(projectQuota({ ...expiredWeekly, ...result.update }, now).status).toBe(
      "Cooling Down",
    );
  });
});
