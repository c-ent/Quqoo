import {
  computeRemainingPercent,
  parseTimestamp,
  type QuotaMeter,
  type TimestampInput,
} from "./quota";

export const WEBHOOK_PROVIDERS = ["discord", "telegram", "generic"] as const;
export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];

export interface ResetNotificationSettings {
  browserEnabled: boolean;
  webhookEnabled: boolean;
  webhookUrl: string;
}

export type ResetEligibilityReason =
  | "cooling_down_reset"
  | "invalid_now"
  | "no_reset_timestamp"
  | "not_reset_yet"
  | "not_cooling_down"
  | "already_notified";

export type ResetNotificationEvaluation =
  | {
      eligible: true;
      reason: "cooling_down_reset";
      resetsAt: Date;
    }
  | {
      eligible: false;
      reason: Exclude<ResetEligibilityReason, "cooling_down_reset">;
      resetsAt: Date | null;
      notifiedAt?: Date | null;
    };

export interface EligibleResetNotification<T extends QuotaMeter = QuotaMeter> {
  meter: T;
  resetsAt: Date;
}

export interface ResetAlertContext {
  quota: Pick<QuotaMeter, "id" | "name" | "type" | "max_value" | "remaining_value">;
  accountLabels: readonly string[];
  resetsAt: Date;
  notifiedAt: Date;
}

export interface ResetAlertMessage {
  title: string;
  body: string;
  summary: string;
}

export type WebhookUrlValidationResult =
  | {
      valid: true;
      url: string;
      provider: WebhookProvider;
    }
  | {
      valid: false;
      error: string;
    };

function isValidDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * Returns true when `notified_at` already covers the reset window ending at `resets_at`.
 * Any `notified_at >= resets_at` suppresses duplicate alerts for that reset cycle.
 */
export function hasNotifiedForResetWindow(
  notifiedAtInput: TimestampInput,
  resetsAtInput: TimestampInput,
): boolean {
  const resetsAt = parseTimestamp(resetsAtInput);
  if (resetsAt === null) {
    return false;
  }

  const notifiedAt = parseTimestamp(notifiedAtInput);
  if (notifiedAt === null) {
    return false;
  }

  return notifiedAt.getTime() >= resetsAt.getTime();
}

/**
 * Evaluates whether a meter was Cooling Down (`0%` remaining) and has transitioned to
 * Available at `now` without having been notified yet for this reset window.
 */
export function evaluateQuotaResetNotification(
  meter: QuotaMeter,
  now: Date,
): ResetNotificationEvaluation {
  if (!isValidDate(now)) {
    return {
      eligible: false,
      reason: "invalid_now",
      resetsAt: null,
    };
  }

  const resetsAt = parseTimestamp(meter.resets_at);
  if (resetsAt === null) {
    return {
      eligible: false,
      reason: "no_reset_timestamp",
      resetsAt: null,
    };
  }

  if (resetsAt.getTime() > now.getTime()) {
    return {
      eligible: false,
      reason: "not_reset_yet",
      resetsAt,
    };
  }

  const remainingValue = Number.isFinite(meter.remaining_value) ? meter.remaining_value : 0;
  const maxValue = Number.isFinite(meter.max_value) ? Math.max(0, meter.max_value) : 0;
  const remainingPercent = computeRemainingPercent(remainingValue, maxValue);
  const wasCoolingDown = remainingValue <= 0 || (maxValue > 0 && remainingPercent <= 0);

  if (!wasCoolingDown) {
    return {
      eligible: false,
      reason: "not_cooling_down",
      resetsAt,
    };
  }

  const notifiedAt = parseTimestamp(meter.notified_at);
  if (notifiedAt !== null && notifiedAt.getTime() >= resetsAt.getTime()) {
    return {
      eligible: false,
      reason: "already_notified",
      resetsAt,
      notifiedAt,
    };
  }

  return {
    eligible: true,
    reason: "cooling_down_reset",
    resetsAt,
  };
}

/**
 * Convenience predicate returning true when a meter should trigger a reset alert at `now`.
 */
export function isQuotaResetNotificationEligible(meter: QuotaMeter, now: Date): boolean {
  return evaluateQuotaResetNotification(meter, now).eligible;
}

/**
 * Finds unique meters eligible for a reset notification at `now`, sorted deterministically.
 */
export function findEligibleResetNotifications<T extends QuotaMeter>(
  meters: readonly T[],
  now: Date,
): EligibleResetNotification<T>[] {
  if (!isValidDate(now)) {
    return [];
  }

  const seenIds = new Set<string>();
  const eligible: EligibleResetNotification<T>[] = [];

  for (const meter of meters) {
    if (seenIds.has(meter.id)) {
      continue;
    }
    seenIds.add(meter.id);

    const evaluation = evaluateQuotaResetNotification(meter, now);
    if (evaluation.eligible) {
      eligible.push({
        meter,
        resetsAt: evaluation.resetsAt,
      });
    }
  }

  eligible.sort((a, b) => {
    const resetDiff = a.resetsAt.getTime() - b.resetsAt.getTime();
    if (resetDiff !== 0) {
      return resetDiff;
    }
    const nameDiff = a.meter.name.localeCompare(b.meter.name);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return a.meter.id.localeCompare(b.meter.id);
  });

  return eligible;
}

/**
 * Detects whether a parsed URL targets Discord, Telegram Bot API, or a generic JSON webhook.
 */
export function detectWebhookProvider(url: URL): WebhookProvider {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();

  if (
    (host === "discord.com" ||
      host.endsWith(".discord.com") ||
      host === "discordapp.com" ||
      host.endsWith(".discordapp.com")) &&
    /^\/api\/(?:v\d+\/)?webhooks\//.test(path)
  ) {
    return "discord";
  }

  if (host === "api.telegram.org" && /^\/bot[^/]+/i.test(url.pathname)) {
    return "telegram";
  }

  return "generic";
}

/**
 * Validates an outbound webhook URL and resolves its provider flavor.
 */
export function validateWebhookUrl(rawUrl: string): WebhookUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Webhook URL is required." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Enter a valid http:// or https:// webhook URL." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { valid: false, error: "Webhook URL must use http:// or https://." };
  }

  const provider = detectWebhookProvider(parsed);

  if (provider === "telegram") {
    const chatId = parsed.searchParams.get("chat_id")?.trim();
    if (!chatId) {
      return {
        valid: false,
        error:
          "Telegram Bot API URLs must include a chat_id query parameter (for example ?chat_id=123456789).",
      };
    }
  }

  return {
    valid: true,
    url: parsed.toString(),
    provider,
  };
}

/**
 * Formats a concise human-readable reset alert title and body.
 */
export function formatResetAlertMessage(context: ResetAlertContext): ResetAlertMessage {
  const maxValue = Number.isFinite(context.quota.max_value)
    ? Math.max(0, context.quota.max_value)
    : 0;
  const targetAccounts =
    context.accountLabels.length > 0 ? context.accountLabels.join(", ") : "Linked account";
  const resetIso = context.resetsAt.toISOString().replace("T", " ").slice(0, 16);

  const title = `Quota Ready: ${context.quota.name}`;
  const body = `${targetAccounts} — ${context.quota.name} (${context.quota.type}) reset at ${resetIso} UTC and is Available (${maxValue}/${maxValue}).`;
  const summary = `${targetAccounts} · ${context.quota.name}`;

  return { title, body, summary };
}

/**
 * Builds a provider-specific JSON payload for Discord, Telegram, or generic webhooks.
 */
export function buildOutboundWebhookPayload(
  provider: WebhookProvider,
  context: ResetAlertContext,
  webhookUrl?: string,
): Record<string, unknown> {
  const message = formatResetAlertMessage(context);
  const maxValue = Number.isFinite(context.quota.max_value)
    ? Math.max(0, context.quota.max_value)
    : 0;
  const accountText =
    context.accountLabels.length > 0 ? context.accountLabels.join(", ") : "Linked account";

  if (provider === "discord") {
    return {
      username: "Quqoo",
      content: `**${message.title}**\n${message.body}`,
      embeds: [
        {
          title: message.title,
          description: message.body,
          color: 0x10b981,
          fields: [
            { name: "Accounts", value: accountText, inline: true },
            { name: "Meter", value: `${context.quota.name} (${context.quota.type})`, inline: true },
            { name: "Capacity", value: `${maxValue} / ${maxValue}`, inline: true },
          ],
          timestamp: context.notifiedAt.toISOString(),
        },
      ],
    };
  }

  if (provider === "telegram") {
    let chatId: string | undefined;
    if (webhookUrl) {
      try {
        const parsed = new URL(webhookUrl);
        const param = parsed.searchParams.get("chat_id")?.trim();
        if (param) {
          chatId = param;
        }
      } catch {
        // Ignore unparseable URL and omit chat_id fallback.
      }
    }

    return {
      ...(chatId ? { chat_id: chatId } : {}),
      text: `${message.title}\n${message.body}`,
      disable_web_page_preview: true,
    };
  }

  return {
    event: "quota_reset",
    title: message.title,
    message: message.body,
    text: `${message.title}\n${message.body}`,
    content: `${message.title}: ${message.body}`,
    accounts: [...context.accountLabels],
    quota: {
      id: context.quota.id,
      name: context.quota.name,
      type: context.quota.type,
      remaining_value: maxValue,
      max_value: maxValue,
      resets_at: context.resetsAt.toISOString(),
      notified_at: context.notifiedAt.toISOString(),
    },
  };
}
