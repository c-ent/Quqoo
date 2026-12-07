import { describe, expect, it } from "vitest";
import type { ParsedQuotaResult } from "./parse";
import {
  assessParsedQuotaConfidence,
  computeSyncedPercentText,
  computeSyncedRemainingText,
  deriveInitialConfirmValues,
  matchAccountForParsedQuota,
  matchMeterForParsedQuota,
  resolveParseConfirmKeyAction,
  validateConfirmDraft,
} from "./parse-confirm";
import type { QuotaMeter } from "./quota";

function makeMeter(overrides: Partial<QuotaMeter> = {}): QuotaMeter {
  return {
    id: "q-1",
    name: "5h Rolling Window",
    type: "rolling",
    window_minutes: 300,
    remaining_value: 100,
    max_value: 100,
    resets_at: null,
    ...overrides,
  };
}

function makeParsed(overrides: Partial<ParsedQuotaResult> = {}): ParsedQuotaResult {
  return {
    provider: "Claude",
    account_identifier: "Work #1",
    meter_type: "rolling",
    remaining_value: 35,
    max_value: 100,
    quota_percent_remaining: 35,
    resets_at: "2026-12-07T18:00:00.000Z",
    relative_reset_text: "resets in 2h",
    confidence: "high",
    notes: null,
    captured_at: "2026-12-07T16:00:00.000Z",
    ...overrides,
  };
}

describe("parse-confirm domain helpers", () => {
  const accounts = [
    {
      id: "acc-1",
      provider: "Claude",
      label: "Personal",
      profile_hint: "personal@example.com",
      quotas: [makeMeter({ id: "q-claude-shared", type: "rolling" })],
    },
    {
      id: "acc-2",
      provider: "Claude",
      label: "Work #1",
      profile_hint: "claude --profile work",
      quotas: [
        makeMeter({ id: "q-claude-shared", type: "rolling" }),
        makeMeter({ id: "q-claude-weekly", name: "Weekly", type: "weekly" }),
      ],
    },
    {
      id: "acc-3",
      provider: "Antigravity",
      label: "Main",
      profile_hint: null,
      quotas: [makeMeter({ id: "q-ag-credits", name: "AI Credits", type: "credits", max_value: 500, remaining_value: 200 })],
    },
  ];

  it("prioritizes targeted card over parsed account_identifier and provider", () => {
    const match = matchAccountForParsedQuota({
      accounts,
      targetedAccountId: "acc-1",
      parsed: makeParsed({ account_identifier: "Work #1", provider: "Claude" }),
    });

    expect(match.reason).toBe("targeted");
    expect(match.account?.id).toBe("acc-1");
  });

  it("matches account_identifier against label or profile_hint when no card is targeted", () => {
    const byLabel = matchAccountForParsedQuota({
      accounts,
      targetedAccountId: null,
      parsed: makeParsed({ account_identifier: "work #1", provider: "Claude" }),
    });
    expect(byLabel.reason).toBe("account_identifier");
    expect(byLabel.account?.id).toBe("acc-2");

    const byHint = matchAccountForParsedQuota({
      accounts,
      targetedAccountId: null,
      parsed: makeParsed({ account_identifier: "personal@example.com", provider: "Claude" }),
    });
    expect(byHint.reason).toBe("account_identifier");
    expect(byHint.account?.id).toBe("acc-1");
  });

  it("matches unique provider when account_identifier is missing, and prompts when provider is ambiguous", () => {
    const uniqueProvider = matchAccountForParsedQuota({
      accounts,
      targetedAccountId: null,
      parsed: makeParsed({ provider: "Antigravity", account_identifier: null }),
    });
    expect(uniqueProvider.reason).toBe("provider");
    expect(uniqueProvider.account?.id).toBe("acc-3");

    const ambiguousProvider = matchAccountForParsedQuota({
      accounts,
      targetedAccountId: null,
      parsed: makeParsed({ provider: "Claude", account_identifier: null }),
    });
    expect(ambiguousProvider.reason).toBe("none");
    expect(ambiguousProvider.account).toBeNull();
  });

  it("selects target meter matching parsed meter_type and capacity", () => {
    const meter = matchMeterForParsedQuota({
      quotas: accounts[1].quotas,
      parsed: makeParsed({ meter_type: "weekly" }),
    });
    expect(meter?.id).toBe("q-claude-weekly");
  });

  it("opens in edit mode automatically on parse error, low confidence, or missing numeric values", () => {
    expect(
      assessParsedQuotaConfidence(makeParsed(), {
        code: "GEMINI_REQUEST_FAILED",
        error: "Rate limited",
      }),
    ).toEqual({
      editModeByDefault: true,
      reason: "parse_error",
      message: "Rate limited",
    });

    expect(
      assessParsedQuotaConfidence(makeParsed({ confidence: "low", notes: "Blurry text" })),
    ).toEqual({
      editModeByDefault: true,
      reason: "low_confidence",
      message: "Blurry text",
    });

    expect(
      assessParsedQuotaConfidence(
        makeParsed({
          confidence: "medium",
          remaining_value: null,
          quota_percent_remaining: null,
        }),
      ).editModeByDefault,
    ).toBe(true);

    expect(assessParsedQuotaConfidence(makeParsed({ confidence: "high" }))).toEqual({
      editModeByDefault: false,
      reason: "ok",
      message: null,
    });
  });

  it("derives initial values and keeps remaining_value and quota_percent_remaining synchronized", () => {
    const now = new Date("2026-12-07T16:00:00.000Z");
    const draft = deriveInitialConfirmValues({
      parsed: makeParsed({
        remaining_value: null,
        max_value: null,
        quota_percent_remaining: 40,
        resets_at: null,
      }),
      meter: accounts[2].quotas[0],
      now,
    });

    expect(draft).toEqual({
      remainingText: "200",
      maxText: "500",
      percentText: "40",
      resetsAtIso: null,
    });

    expect(computeSyncedPercentText("125", "500")).toBe("25");
    expect(computeSyncedRemainingText("15", "500")).toBe("75");
  });

  it("validates confirmation draft fields", () => {
    expect(
      validateConfirmDraft({
        accountId: "",
        quotaId: "q-1",
        remainingText: "10",
        maxText: "100",
        resetsAtIso: null,
      }),
    ).toEqual({ ok: false, error: "Select an account before confirming." });

    expect(
      validateConfirmDraft({
        accountId: "acc-1",
        quotaId: "q-1",
        remainingText: "-5",
        maxText: "100",
        resetsAtIso: null,
      }),
    ).toEqual({ ok: false, error: "Remaining value must be a non-negative number." });

    expect(
      validateConfirmDraft({
        accountId: "acc-1",
        quotaId: "q-1",
        remainingText: "42",
        maxText: "100",
        resetsAtIso: "2026-12-07T18:00:00+00:00",
      }),
    ).toEqual({
      ok: true,
      accountId: "acc-1",
      quotaId: "q-1",
      remainingValue: 42,
      maxValue: 100,
      resetsAtIso: "2026-12-07T18:00:00.000Z",
    });
  });

  it("supports Enter to confirm and Esc to cancel while ignoring dropdowns and multiline inputs", () => {
    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        target: { tagName: "BODY" },
        isInsideToast: false,
      }),
    ).toBe("confirm");

    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        target: { tagName: "INPUT", type: "number" },
        isInsideToast: true,
      }),
    ).toBe("confirm");

    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        target: { tagName: "SELECT" },
        isInsideToast: true,
      }),
    ).toBe("none");

    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        target: { tagName: "TEXTAREA" },
        isInsideToast: true,
      }),
    ).toBe("none");

    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        target: { tagName: "BUTTON" },
        isInsideToast: true,
      }),
    ).toBe("none");

    expect(
      resolveParseConfirmKeyAction({
        key: "Enter",
        isComposing: true,
        target: { tagName: "INPUT", type: "text" },
        isInsideToast: true,
      }),
    ).toBe("none");

    expect(
      resolveParseConfirmKeyAction({
        key: "Escape",
        target: { tagName: "SELECT" },
        isInsideToast: true,
      }),
    ).toBe("cancel");
  });
});
