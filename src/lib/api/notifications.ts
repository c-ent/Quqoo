import { NextResponse } from "next/server";
import { z } from "zod";
import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import {
  buildOutboundWebhookPayload,
  evaluateQuotaResetNotification,
  formatResetAlertMessage,
  validateWebhookUrl,
  type ResetAlertContext,
  type WebhookProvider,
} from "@/domain/notifications";
import type { RepositoryResolver } from "./accounts";
import { requireSessionUser, type AuthContextOptions } from "./auth";
import {
  databaseNotConfiguredResponse,
  formatZodIssues,
  handleApiError,
  jsonError,
  parseJsonBody,
} from "./http";

const WEBHOOK_TIMEOUT_MS = 5000;

export const resetNotificationsBodySchema = z
  .object({
    quota_ids: z
      .array(z.string().trim().min(1, "Quota id must be non-empty."))
      .min(1, "At least one quota id is required.")
      .max(50, "Cannot process more than 50 quota meters per request.")
      .optional(),
    webhook_url: z.union([z.string(), z.null()]).optional(),
    test: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.test && (!data.quota_ids || data.quota_ids.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["quota_ids"],
        message: "At least one quota_id is required.",
      });
    }
  });

export interface WebhookDispatchResult {
  attempted: boolean;
  sent: boolean;
  provider?: WebhookProvider;
  status?: number;
  error?: string;
  reason?: string;
}

export interface NotificationsHandlersOptions extends AuthContextOptions {
  now?: () => Date;
  fetchImpl?: typeof fetch;
  defaultWebhookUrl?: string;
}

async function dispatchOutboundWebhook(input: {
  webhookUrl: string;
  provider: WebhookProvider;
  context: ResetAlertContext;
  fetchImpl: typeof fetch;
}): Promise<WebhookDispatchResult> {
  const payload = buildOutboundWebhookPayload(
    input.provider,
    input.context,
    input.webhookUrl,
  );
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

  try {
    const response = await input.fetchImpl(input.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorMessage = `Webhook responded with HTTP ${response.status}.`;
      console.error("Quqoo reset webhook failed:", errorMessage);
      return {
        attempted: true,
        sent: false,
        provider: input.provider,
        status: response.status,
        error: errorMessage,
      };
    }

    return {
      attempted: true,
      sent: true,
      provider: input.provider,
      status: response.status,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Webhook delivery failed.";
    console.error("Quqoo reset webhook failed:", errorMessage);
    return {
      attempted: true,
      sent: false,
      provider: input.provider,
      error: errorMessage,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildAccountLabelMap(accounts: readonly AccountRecord[]): Map<string, string> {
  return new Map(accounts.map((acc) => [acc.id, `${acc.provider} · ${acc.label}`]));
}

function resolveAccountLabelsForQuota(
  quota: Pick<QuotaWithAccountIds, "account_ids">,
  accountLabelById: Map<string, string>,
): string[] {
  return quota.account_ids
    .map((id) => accountLabelById.get(id))
    .filter((label): label is string => Boolean(label));
}

/**
 * Builds testable Reset Notification & Webhook handlers backed by the repository resolver.
 */
export function createNotificationsHandlers(
  resolveRepo: RepositoryResolver,
  options: NotificationsHandlersOptions = {},
) {
  const getNow = options.now ?? (() => new Date());
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async triggerResetAlerts(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = resetNotificationsBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      const rawRequestWebhook =
        typeof parsed.data.webhook_url === "string"
          ? parsed.data.webhook_url.trim()
          : "";
      const fallbackEnvWebhook =
        parsed.data.webhook_url === undefined
          ? (options.defaultWebhookUrl ?? process.env.QUQOO_RESET_WEBHOOK_URL ?? "").trim()
          : "";

      let resolvedWebhook: { url: string; provider: WebhookProvider } | null = null;
      const candidateWebhookUrl = rawRequestWebhook || fallbackEnvWebhook;

      if (candidateWebhookUrl) {
        const validation = validateWebhookUrl(candidateWebhookUrl);
        if (!validation.valid) {
          return jsonError(400, "Validation failed.", {
            issues: [
              {
                path: "webhook_url",
                message: validation.error,
                code: "custom",
              },
            ],
          });
        }
        resolvedWebhook = { url: validation.url, provider: validation.provider };
      }

      const now = getNow();

      if (parsed.data.test) {
        if (!resolvedWebhook) {
          return NextResponse.json(
            {
              test: true,
              webhook: {
                attempted: false,
                sent: false,
                reason: "not_configured",
              } satisfies WebhookDispatchResult,
            },
            { status: 200 },
          );
        }

        const testContext: ResetAlertContext = {
          quota: {
            id: "test-quota",
            name: "Test Reset Alert",
            type: "rolling",
            remaining_value: 100,
            max_value: 100,
          },
          accountLabels: ["Quqoo · Test Account"],
          resetsAt: now,
          notifiedAt: now,
        };

        const webhook = await dispatchOutboundWebhook({
          webhookUrl: resolvedWebhook.url,
          provider: resolvedWebhook.provider,
          context: testContext,
          fetchImpl,
        });

        return NextResponse.json({ test: true, webhook }, { status: 200 });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const uniqueQuotaIds = Array.from(new Set(parsed.data.quota_ids ?? []));
        const accounts = await repo.listAccounts(auth.user.id);
        const accountLabelById = buildAccountLabelMap(accounts);

        const results = [];
        for (const quotaId of uniqueQuotaIds) {
          const existingQuota = await repo.getQuotaById(quotaId, auth.user.id);
          if (!existingQuota) {
            results.push({
              quota_id: quotaId,
              claimed: false,
              reason: "not_found",
              quota: null,
              notification: null,
              webhook: null,
            });
            continue;
          }

          const evaluation = evaluateQuotaResetNotification(existingQuota, now);
          if (!evaluation.eligible) {
            results.push({
              quota_id: quotaId,
              claimed: false,
              reason: evaluation.reason,
              quota: existingQuota,
              notification: null,
              webhook: null,
            });
            continue;
          }

          const claimedRecord = await repo.claimQuotaResetNotification(
            quotaId,
            now,
            auth.user.id,
          );
          if (!claimedRecord) {
            const latestQuota = await repo.getQuotaById(quotaId, auth.user.id);
            results.push({
              quota_id: quotaId,
              claimed: false,
              reason: "already_notified",
              quota: latestQuota ?? existingQuota,
              notification: null,
              webhook: null,
            });
            continue;
          }

          const accountLabels = resolveAccountLabelsForQuota(existingQuota, accountLabelById);
          const alertContext: ResetAlertContext = {
            quota: claimedRecord,
            accountLabels,
            resetsAt: evaluation.resetsAt,
            notifiedAt: now,
          };
          const notification = formatResetAlertMessage(alertContext);

          const webhook: WebhookDispatchResult = resolvedWebhook
            ? await dispatchOutboundWebhook({
                webhookUrl: resolvedWebhook.url,
                provider: resolvedWebhook.provider,
                context: alertContext,
                fetchImpl,
              })
            : {
                attempted: false,
                sent: false,
                reason: "not_configured",
              };

          results.push({
            quota_id: quotaId,
            claimed: true,
            reason: "cooling_down_reset",
            quota: {
              ...claimedRecord,
              account_ids: existingQuota.account_ids,
            },
            notification,
            webhook,
          });
        }

        return NextResponse.json(
          {
            results,
            now: now.toISOString(),
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },
  };
}
