import { describe, expect, it } from "vitest";
import {
  extractParsedSnapshotContext,
  filterSnapshotHistory,
  formatSnapshotAccountDisplay,
  formatSnapshotRelativeAge,
  formatSnapshotRemainingValue,
  formatSnapshotSourceLabel,
  formatSnapshotUtcTimestamp,
  isLimitHitSnapshot,
  sortSnapshotsReverseChronological,
  summarizeSnapshotHistory,
  type HistorySnapshotItem,
} from "./history";

function makeEntry(overrides: Partial<HistorySnapshotItem> = {}): HistorySnapshotItem {
  return {
    id: "snap-1",
    quota_id: "quota-1",
    account_id: "acc-1",
    source: "screenshot",
    remaining_value: 42,
    resets_at: "2026-12-07T19:00:00.000Z",
    raw_parsed_json: null,
    logged_at: "2026-12-07T14:00:00.000Z",
    quota_name: "5h Window",
    quota_type: "rolling",
    account_provider: "Claude",
    account_label: "Claude Web",
    ...overrides,
  };
}

describe("history domain helpers", () => {
  it("sorts snapshots in reverse chronological order with deterministic id tie-breaker", () => {
    const entries = [
      makeEntry({ id: "snap-1", logged_at: "2026-12-07T10:00:00.000Z", source: "screenshot" }),
      makeEntry({ id: "snap-2", logged_at: "2026-12-07T15:00:00.000Z", source: "manual" }),
      makeEntry({ id: "snap-3", logged_at: "2026-12-07T15:00:00.000Z", source: "webhook" }),
      makeEntry({ id: "snap-4", logged_at: "2026-12-07T12:30:00.000Z", source: "screenshot" }),
    ];

    const sorted = sortSnapshotsReverseChronological(entries);
    expect(sorted.map((item) => item.id)).toEqual(["snap-3", "snap-2", "snap-4", "snap-1"]);
  });

  it("filters snapshots by accountId and source while preserving reverse-chronological order", () => {
    const entries = [
      makeEntry({ id: "snap-1", account_id: "acc-1", source: "screenshot", logged_at: "2026-12-07T10:00:00.000Z" }),
      makeEntry({ id: "snap-2", account_id: "acc-2", source: "manual", logged_at: "2026-12-07T14:00:00.000Z" }),
      makeEntry({ id: "snap-3", account_id: "acc-1", source: "manual", logged_at: "2026-12-07T16:00:00.000Z" }),
      makeEntry({ id: "snap-4", account_id: "acc-1", source: "screenshot", logged_at: "2026-12-07T12:00:00.000Z" }),
    ];

    expect(filterSnapshotHistory(entries, { accountId: "acc-1" }).map((item) => item.id)).toEqual([
      "snap-3",
      "snap-4",
      "snap-1",
    ]);

    expect(
      filterSnapshotHistory(entries, { accountId: "acc-1", source: "screenshot" }).map(
        (item) => item.id,
      ),
    ).toEqual(["snap-4", "snap-1"]);
  });

  it("summarizes burn-rate and limit-hit counts relative to explicit now", () => {
    const now = new Date("2026-12-07T18:00:00.000Z");
    const entries = [
      makeEntry({ id: "snap-1", source: "screenshot", remaining_value: 60, logged_at: "2026-12-07T17:30:00.000Z" }),
      makeEntry({ id: "snap-2", source: "manual", remaining_value: 0, logged_at: "2026-12-07T12:00:00.000Z" }),
      makeEntry({ id: "snap-3", source: "screenshot", remaining_value: 15, logged_at: "2026-12-03T10:00:00.000Z" }),
      makeEntry({ id: "snap-4", source: "webhook", remaining_value: 0, logged_at: "2026-11-25T10:00:00.000Z" }),
    ];

    expect(summarizeSnapshotHistory(entries, now)).toEqual({
      total: 4,
      limitHits: 2,
      screenshotCount: 2,
      manualCount: 1,
      webhookCount: 1,
      last24HoursCount: 2,
      last7DaysCount: 3,
    });
    expect(isLimitHitSnapshot(entries[1])).toBe(true);
    expect(isLimitHitSnapshot(entries[0])).toBe(false);
  });

  it("formats timestamps, relative ages, account labels, sources, and parsed context", () => {
    const now = new Date("2026-12-07T18:00:00.000Z");

    expect(formatSnapshotSourceLabel("screenshot")).toBe("Screenshot");
    expect(formatSnapshotSourceLabel("manual")).toBe("Manual");
    expect(formatSnapshotSourceLabel("webhook")).toBe("Webhook");

    expect(formatSnapshotUtcTimestamp("2026-12-07T14:05:09.123Z")).toBe("2026-12-07 14:05:09 UTC");
    expect(formatSnapshotUtcTimestamp(null)).toBeNull();
    expect(formatSnapshotUtcTimestamp("not-a-date")).toBeNull();

    expect(formatSnapshotRelativeAge("2026-12-07T17:59:30.000Z", now)).toBe("Just now");
    expect(formatSnapshotRelativeAge("2026-12-07T17:45:00.000Z", now)).toBe("15m ago");
    expect(formatSnapshotRelativeAge("2026-12-07T14:00:00.000Z", now)).toBe("4h ago");
    expect(formatSnapshotRelativeAge("2026-12-05T18:00:00.000Z", now)).toBe("2d ago");

    expect(formatSnapshotRemainingValue(42)).toBe("42");
    expect(formatSnapshotRemainingValue(12.5)).toBe("12.5");

    expect(
      formatSnapshotAccountDisplay(
        makeEntry({ account_provider: "Antigravity", account_label: "Work #1" }),
      ),
    ).toBe("Antigravity · Work #1");
    expect(
      formatSnapshotAccountDisplay(
        makeEntry({ account_id: null, account_provider: null, account_label: null }),
      ),
    ).toBe("Unassigned / deleted account");

    expect(
      extractParsedSnapshotContext({
        max_value: 100,
        quota_percent_remaining: 42,
        provider: "Antigravity",
        account_identifier: "Work #1",
      }),
    ).toEqual({
      maxValue: 100,
      percentRemaining: 42,
      provider: "Antigravity",
      accountIdentifier: "Work #1",
    });
    expect(extractParsedSnapshotContext(null)).toBeNull();
  });
});
