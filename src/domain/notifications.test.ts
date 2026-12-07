import { describe, expect, it } from "vitest";
import {
  buildOutboundWebhookPayload,
  evaluateQuotaResetNotification,
  findEligibleResetNotifications,
  formatResetAlertMessage,
  hasNotifiedForResetWindow,
  isQuotaResetNotificationEligible,
  validateWebhookUrl,
} from "./notifications";
import type { QuotaMeter } from "./quota";

function makeMeter(overrides: Partial<QuotaMeter> = {}): QuotaMeter {
  return {
    id: "q-1",
    name: "5h Rolling",
    type: "rolling",
    window_minutes: 300,
    remaining_value: 0,
    max_value: 100,
    resets_at: "2026-12-07T19:00:00.000Z",
    notified_at: null,
    updated_at: "2026-12-07T14:00:00.000Z",
    ...overrides,
  };
}

describe("reset notifications domain logic", () => {
  it("detects when a Cooling Down meter transitions to Available at resets_at", () => {
    const beforeReset = new Date("2026-12-07T18:59:59.000Z");
    const atReset = new Date("2026-12-07T19:00:00.000Z");
    const meter = makeMeter();

    expect(evaluateQuotaResetNotification(meter, beforeReset)).toMatchObject({
      eligible: false,
      reason: "not_reset_yet",
    });
    expect(isQuotaResetNotificationEligible(meter, beforeReset)).toBe(false);

    const atResetEval = evaluateQuotaResetNotification(meter, atReset);
    expect(atResetEval.eligible).toBe(true);
    expect(atResetEval.reason).toBe("cooling_down_reset");
    expect(isQuotaResetNotificationEligible(meter, atReset)).toBe(true);
  });

  it("prevents duplicate notifications for the same reset window using notified_at", () => {
    const resetAt = "2026-12-07T19:00:00.000Z";
    const now = new Date("2026-12-07T19:05:00.000Z");

    expect(hasNotifiedForResetWindow(null, resetAt)).toBe(false);
    expect(hasNotifiedForResetWindow("2026-12-07T14:00:00.000Z", resetAt)).toBe(false);
    expect(hasNotifiedForResetWindow("2026-12-07T19:00:00.000Z", resetAt)).toBe(true);
    expect(hasNotifiedForResetWindow("2026-12-07T19:00:05.000Z", resetAt)).toBe(true);

    const alreadyNotified = makeMeter({
      resets_at: resetAt,
      notified_at: "2026-12-07T19:00:01.000Z",
    });
    expect(evaluateQuotaResetNotification(alreadyNotified, now)).toMatchObject({
      eligible: false,
      reason: "already_notified",
    });

    // A prior-cycle notified_at older than the new resets_at allows notifying for the new cycle.
    const nextCycleMeter = makeMeter({
      resets_at: "2026-12-08T00:00:00.000Z",
      notified_at: "2026-12-07T19:00:01.000Z",
    });
    expect(
      isQuotaResetNotificationEligible(nextCycleMeter, new Date("2026-12-08T00:00:00.000Z")),
    ).toBe(true);
  });

  it("ignores meters that were not Cooling Down or have no reset timestamp", () => {
    const now = new Date("2026-12-07T19:05:00.000Z");

    const lowMeter = makeMeter({ remaining_value: 15, max_value: 100 });
    expect(evaluateQuotaResetNotification(lowMeter, now)).toMatchObject({
      eligible: false,
      reason: "not_cooling_down",
    });

    const availableMeter = makeMeter({ remaining_value: 80, max_value: 100 });
    expect(evaluateQuotaResetNotification(availableMeter, now)).toMatchObject({
      eligible: false,
      reason: "not_cooling_down",
    });

    const staticCredits = makeMeter({ type: "credits", remaining_value: 0, resets_at: null });
    expect(evaluateQuotaResetNotification(staticCredits, now)).toMatchObject({
      eligible: false,
      reason: "no_reset_timestamp",
    });

    expect(evaluateQuotaResetNotification(makeMeter(), new Date("invalid"))).toMatchObject({
      eligible: false,
      reason: "invalid_now",
    });
  });

  it("deduplicates shared meters and sorts eligible resets deterministically", () => {
    const now = new Date("2026-12-07T19:10:00.000Z");
    const later = makeMeter({
      id: "q-later",
      name: "Weekly",
      type: "weekly",
      resets_at: "2026-12-07T19:05:00.000Z",
    });
    const sooner = makeMeter({
      id: "q-sooner",
      name: "5h Rolling",
      resets_at: "2026-12-07T19:00:00.000Z",
    });
    const alreadyDone = makeMeter({
      id: "q-done",
      resets_at: "2026-12-07T19:00:00.000Z",
      notified_at: "2026-12-07T19:00:00.000Z",
    });

    const eligible = findEligibleResetNotifications(
      [later, sooner, sooner, alreadyDone],
      now,
    );
    expect(eligible.map((item) => item.meter.id)).toEqual(["q-sooner", "q-later"]);
  });

  it("validates and detects Discord, Telegram, and generic webhook URLs", () => {
    expect(validateWebhookUrl("")).toEqual({
      valid: false,
      error: "Webhook URL is required.",
    });

    expect(validateWebhookUrl("javascript:alert(1)")).toEqual({
      valid: false,
      error: "Webhook URL must use http:// or https://.",
    });

    const discord = validateWebhookUrl("https://discord.com/api/webhooks/12345/secret-token");
    expect(discord).toEqual({
      valid: true,
      url: "https://discord.com/api/webhooks/12345/secret-token",
      provider: "discord",
    });

    const missingChatId = validateWebhookUrl(
      "https://api.telegram.org/bot123456:ABC/sendMessage",
    );
    expect(missingChatId.valid).toBe(false);

    const telegram = validateWebhookUrl(
      "https://api.telegram.org/bot123456:ABC/sendMessage?chat_id=-100999",
    );
    expect(telegram).toEqual({
      valid: true,
      url: "https://api.telegram.org/bot123456:ABC/sendMessage?chat_id=-100999",
      provider: "telegram",
    });

    const generic = validateWebhookUrl("https://hooks.example.com/quqoo-reset");
    expect(generic).toEqual({
      valid: true,
      url: "https://hooks.example.com/quqoo-reset",
      provider: "generic",
    });
  });

  it("builds formatted payloads for Discord, Telegram, and generic webhooks", () => {
    const context = {
      quota: makeMeter({ id: "q-shared", name: "Claude 5h", max_value: 100 }),
      accountLabels: ["Claude · Web", "Claude · Code"],
      resetsAt: new Date("2026-12-07T19:00:00.000Z"),
      notifiedAt: new Date("2026-12-07T19:00:02.000Z"),
    };

    const message = formatResetAlertMessage(context);
    expect(message.title).toBe("Quota Ready: Claude 5h");
    expect(message.body).toContain("Claude · Web, Claude · Code");
    expect(message.body).toContain("2026-12-07 19:00 UTC");

    const discordPayload = buildOutboundWebhookPayload("discord", context);
    expect(discordPayload.content).toContain("Quota Ready: Claude 5h");
    expect(Array.isArray(discordPayload.embeds)).toBe(true);

    const telegramPayload = buildOutboundWebhookPayload(
      "telegram",
      context,
      "https://api.telegram.org/bot123:ABC/sendMessage?chat_id=-100999",
    );
    expect(telegramPayload).toEqual({
      chat_id: "-100999",
      text: `${message.title}\n${message.body}`,
      disable_web_page_preview: true,
    });

    const genericPayload = buildOutboundWebhookPayload("generic", context);
    expect(genericPayload.event).toBe("quota_reset");
    expect(genericPayload.accounts).toEqual(["Claude · Web", "Claude · Code"]);
  });
});
