import { describe, expect, it } from "vitest";
import { inferWindowMinutesForMeter, type ParsedQuotaResult } from "./parse";
import {
  CREATE_NEW_METER_TARGET,
  assessParsedQuotaConfidence,
  buildInitialMeterPlans,
  computeSyncedPercentText,
  computeSyncedRemainingText,
  deriveInitialConfirmValues,
  matchAccountForParsedQuota,
  matchMeterForParsedItem,
  matchMeterForParsedQuota,
  resolveParseConfirmKeyAction,
  validateConfirmDraft,
  validateMultiMeterPlans,
  type ConfirmAccountCandidate,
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
        code: "OCR_FAILED",
        error: "OCR worker failed",
      }),
    ).toEqual({
      editModeByDefault: true,
      reason: "parse_error",
      message: "OCR worker failed",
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

  it("auto-plans creation of all detected meters on a 0-meter account and avoids family collisions", () => {
    const emptyGeminiAccount: ConfirmAccountCandidate = {
      id: "acc-gemini",
      provider: "Gemini",
      label: "haze@gmail.com",
      quotas: [],
    };

    const multiParsed = makeParsed({
      provider: "Gemini",
      account_identifier: null,
      meters: [
        {
          name: "Gemini Models - Weekly limit",
          meter_type: "weekly",
          remaining_value: null,
          max_value: null,
          quota_percent_remaining: 30,
          resets_at: "2026-12-13T13:11:54.000Z",
          relative_reset_text: "Resets in 5d 20h",
        },
        {
          name: "Gemini Models - 5h limit",
          meter_type: "rolling",
          remaining_value: null,
          max_value: null,
          quota_percent_remaining: 61,
          resets_at: "2026-12-07T19:28:54.000Z",
          relative_reset_text: "Resets in 2h 17m",
        },
        {
          name: "Claude and GPT models - 5h limit",
          meter_type: "rolling",
          remaining_value: null,
          max_value: null,
          quota_percent_remaining: 100,
          resets_at: null,
          relative_reset_text: null,
        },
      ],
    });

    const createPlans = buildInitialMeterPlans({
      account: emptyGeminiAccount,
      parsed: multiParsed,
      now: new Date("2026-12-07T17:11:54.000Z"),
    });

    expect(createPlans).toHaveLength(3);
    expect(createPlans.every((p) => p.targetQuotaId === CREATE_NEW_METER_TARGET)).toBe(true);
    expect(createPlans[0]).toMatchObject({
      name: "Gemini Models - Weekly limit",
      meterType: "weekly",
      remainingText: "30",
      maxText: "100",
    });
    expect(createPlans[1]).toMatchObject({
      name: "Gemini Models - 5h limit",
      meterType: "rolling",
      remainingText: "61",
      maxText: "100",
    });

    const partialAccount: ConfirmAccountCandidate = {
      id: "acc-gemini",
      provider: "Gemini",
      label: "haze@gmail.com",
      quotas: [
        {
          id: "q-gemini-5h",
          name: "Gemini Models - 5h limit",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 50,
          max_value: 100,
          resets_at: null,
        },
      ],
    };

    const claudeMatch = matchMeterForParsedItem({
      quotas: partialAccount.quotas,
      item: multiParsed.meters![2],
    });
    expect(claudeMatch).toBeNull();

    const mixedFamilyMatch = matchMeterForParsedItem({
      quotas: [
        {
          id: "q-mixed",
          name: "Gemini Models · % Claude and GPT",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 50,
          max_value: 100,
          resets_at: null,
        },
      ],
      item: multiParsed.meters![1],
    });
    expect(mixedFamilyMatch).toBeNull();

    const partialPlans = buildInitialMeterPlans({
      account: partialAccount,
      parsed: multiParsed,
      now: new Date("2026-12-07T17:11:54.000Z"),
    });
    expect(partialPlans[0].targetQuotaId).toBe(CREATE_NEW_METER_TARGET);
    expect(partialPlans[1].targetQuotaId).toBe("q-gemini-5h");
    expect(partialPlans[2].targetQuotaId).toBe(CREATE_NEW_METER_TARGET);

    const validated = validateMultiMeterPlans({
      accountId: partialAccount.id,
      plans: partialPlans,
    });
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.items.map((i) => i.mode)).toEqual(["create", "update", "create"]);
    }

    expect(inferWindowMinutesForMeter("Gemini Models - 5h limit", "rolling")).toBe(300);
    expect(inferWindowMinutesForMeter("Gemini Models - Weekly limit", "weekly")).toBeNull();
  });

  it("matches Claude 'This week' and 'Current session' against starter 'Weekly limit' and '5h Session' meters", () => {
    const claudeAccount: ConfirmAccountCandidate = {
      id: "acc-claude",
      provider: "Claude",
      label: "Main",
      quotas: [
        {
          id: "q-weekly",
          name: "Weekly limit",
          type: "weekly",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
          resets_at: null,
        },
        {
          id: "q-5h",
          name: "5h Session",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 100,
          max_value: 100,
          resets_at: null,
        },
      ],
    };

    const parsed = makeParsed({
      provider: "Claude",
      meters: [
        {
          name: "Current session",
          meter_type: "rolling",
          remaining_value: 82,
          max_value: 100,
          quota_percent_remaining: 82,
          resets_at: "2026-12-07T19:00:00.000Z",
          relative_reset_text: null,
        },
        {
          name: "This week",
          meter_type: "weekly",
          remaining_value: 64,
          max_value: 100,
          quota_percent_remaining: 64,
          resets_at: "2026-12-13T00:00:00.000Z",
          relative_reset_text: null,
        },
      ],
    });

    const plans = buildInitialMeterPlans({
      account: claudeAccount,
      parsed,
      now: new Date("2026-12-07T17:11:54.000Z"),
    });

    expect(plans).toHaveLength(2);
    expect(plans[0]?.targetQuotaId).toBe("q-5h");
    expect(plans[1]?.targetQuotaId).toBe("q-weekly");
  });
});
