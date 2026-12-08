import { NextResponse } from "next/server";
import { z } from "zod";
import { QUOTA_ACTIONS, applyQuotaAction } from "@/domain/actions";
import { QUOTA_TYPES, parseTimestamp } from "@/domain/quota";
import type { RepositoryResolver } from "./accounts";
import { requireSessionUser, type AuthContextOptions } from "./auth";
import {
  databaseNotConfiguredResponse,
  formatZodIssues,
  handleApiError,
  jsonError,
  nullableTimestampInputSchema,
  optionalIsoTimestampSchema,
  parseJsonBody,
} from "./http";

export const createQuotaBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Meter name is required.")
    .max(120, "Meter name must be 120 characters or fewer."),
  type: z.enum(QUOTA_TYPES),
  window_minutes: z
    .number()
    .int("Window minutes must be a whole number.")
    .positive("Window minutes must be greater than 0.")
    .max(525_600, "Window minutes cannot exceed 1 year.")
    .nullable()
    .optional(),
  remaining_value: z.number().finite().min(0, "Remaining value cannot be negative."),
  max_value: z.number().finite().positive("Max value must be greater than 0."),
  resets_at: nullableTimestampInputSchema,
  account_ids: z
    .array(z.string().trim().min(1, "Account id must be non-empty."))
    .optional(),
});

export const updateQuotaBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Meter name cannot be empty.")
      .max(120, "Meter name must be 120 characters or fewer.")
      .optional(),
    type: z.enum(QUOTA_TYPES).optional(),
    window_minutes: z
      .number()
      .int("Window minutes must be a whole number.")
      .positive("Window minutes must be greater than 0.")
      .max(525_600, "Window minutes cannot exceed 1 year.")
      .nullable()
      .optional(),
    remaining_value: z
      .number()
      .finite()
      .min(0, "Remaining value cannot be negative.")
      .optional(),
    max_value: z.number().finite().positive("Max value must be greater than 0.").optional(),
    resets_at: nullableTimestampInputSchema,
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.type !== undefined ||
      data.window_minutes !== undefined ||
      data.remaining_value !== undefined ||
      data.max_value !== undefined ||
      data.resets_at !== undefined,
    {
      message: "At least one quota field must be provided for update.",
    },
  );

export const accountQuotaLinkBodySchema = z.object({
  account_id: z.string().trim().min(1, "Account id is required."),
});

export const quotaActionBodySchema = z.object({
  action: z.enum(QUOTA_ACTIONS),
  account_id: z.string().trim().min(1, "Account id must be non-empty.").optional(),
  overwrite_active_window: z.boolean().optional(),
  now: optionalIsoTimestampSchema,
});

export const confirmQuotaBodySchema = z.object({
  account_id: z.string().trim().min(1, "Account id must be non-empty.").nullable().optional(),
  remaining_value: z.number().finite().min(0, "Remaining value cannot be negative."),
  max_value: z.number().finite().positive("Max value must be greater than 0.").optional(),
  resets_at: nullableTimestampInputSchema,
  raw_parsed_json: z.record(z.string(), z.unknown()).nullable().optional(),
  now: optionalIsoTimestampSchema,
});

export interface QuotasHandlersOptions extends AuthContextOptions {
  now?: () => Date;
}

/**
 * Builds testable Quota Meter & Shared Pool handlers backed by the provided repository resolver.
 */
export function createQuotasHandlers(
  resolveRepo: RepositoryResolver,
  options: QuotasHandlersOptions = {},
) {
  const getNow = options.now ?? (() => new Date());

  async function resolveQuotaAndLinkedAccount(
    repo: NonNullable<Awaited<ReturnType<RepositoryResolver>>>,
    quotaId: string,
    accountId: string | null | undefined,
    userId: string,
  ) {
    const existingQuota = await repo.getQuotaById(quotaId, userId);
    if (!existingQuota) {
      return { ok: false as const, response: jsonError(404, "Quota meter not found.") };
    }

    if (accountId && !existingQuota.account_ids.includes(accountId)) {
      const existingAccount = await repo.getAccountById(accountId, userId);
      if (!existingAccount) {
        return { ok: false as const, response: jsonError(404, "Account not found.") };
      }
      return {
        ok: false as const,
        response: jsonError(400, "Account is not linked to this quota meter."),
      };
    }

    return { ok: true as const, existingQuota };
  }

  return {
    async listQuotas(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const quotas = await repo.listQuotas(auth.user.id);
        return NextResponse.json({ quotas }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async createQuota(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = createQuotaBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const uniqueAccountIds = Array.from(new Set(parsed.data.account_ids ?? []));
        for (const accountId of uniqueAccountIds) {
          const existingAccount = await repo.getAccountById(accountId, auth.user.id);
          if (!existingAccount) {
            return jsonError(404, `Account "${accountId}" was not found.`);
          }
        }

        const quota = await repo.createQuota(
          {
            name: parsed.data.name,
            type: parsed.data.type,
            window_minutes:
              parsed.data.type === "rolling"
                ? parsed.data.window_minutes
                : parsed.data.window_minutes ?? null,
            remaining_value: parsed.data.remaining_value,
            max_value: parsed.data.max_value,
            resets_at: parsed.data.resets_at,
            account_ids: uniqueAccountIds,
          },
          auth.user.id,
        );

        return NextResponse.json({ quota }, { status: 201 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async getQuota(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Quota id is required.");
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const quota = await repo.getQuotaById(trimmedId, auth.user.id);
        if (!quota) {
          return jsonError(404, "Quota meter not found.");
        }

        return NextResponse.json({ quota }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async updateQuota(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Quota id is required.");
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = updateQuotaBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const updated = await repo.updateQuota(
          trimmedId,
          {
            ...parsed.data,
            ...(parsed.data.resets_at !== undefined ? { notified_at: null } : {}),
          },
          auth.user.id,
        );
        if (!updated) {
          return jsonError(404, "Quota meter not found.");
        }

        const quota = await repo.getQuotaById(trimmedId, auth.user.id);
        return NextResponse.json({ quota }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async deleteQuota(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Quota id is required.");
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const deleted = await repo.deleteQuota(trimmedId, auth.user.id);
        if (!deleted) {
          return jsonError(404, "Quota meter not found.");
        }

        return NextResponse.json({ deleted: true }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async linkAccount(request: Request, quotaId: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedQuotaId = quotaId.trim();
      if (!trimmedQuotaId) {
        return jsonError(400, "Quota id is required.");
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = accountQuotaLinkBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const [existingQuota, existingAccount] = await Promise.all([
          repo.getQuotaById(trimmedQuotaId, auth.user.id),
          repo.getAccountById(parsed.data.account_id, auth.user.id),
        ]);

        if (!existingQuota) {
          return jsonError(404, "Quota meter not found.");
        }
        if (!existingAccount) {
          return jsonError(404, "Account not found.");
        }

        const linkResult = await repo.linkAccountToQuota(parsed.data.account_id, trimmedQuotaId);
        const quota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);

        return NextResponse.json(
          {
            linked: linkResult.linked,
            created: linkResult.created,
            quota,
          },
          { status: linkResult.created ? 201 : 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },

    async unlinkAccount(request: Request, quotaId: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedQuotaId = quotaId.trim();
      if (!trimmedQuotaId) {
        return jsonError(400, "Quota id is required.");
      }

      const url = new URL(request.url);
      const queryAccountId = url.searchParams.get("account_id");

      let rawBody: unknown;
      if (queryAccountId !== null) {
        rawBody = { account_id: queryAccountId };
      } else {
        const bodyResult = await parseJsonBody(request);
        if (!bodyResult.ok) {
          return bodyResult.response;
        }
        rawBody = bodyResult.data;
      }

      const parsed = accountQuotaLinkBodySchema.safeParse(rawBody);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const existingQuota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);
        if (!existingQuota) {
          return jsonError(404, "Quota meter not found.");
        }

        const unlinked = await repo.unlinkAccountFromQuota(
          parsed.data.account_id,
          trimmedQuotaId,
        );
        if (!unlinked) {
          return jsonError(404, "Account is not linked to this quota meter.");
        }

        const quota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);
        return NextResponse.json(
          {
            unlinked: true,
            quota,
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },

    async applyAction(request: Request, quotaId: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedQuotaId = quotaId.trim();
      if (!trimmedQuotaId) {
        return jsonError(400, "Quota id is required.");
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = quotaActionBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const targetResult = await resolveQuotaAndLinkedAccount(
          repo,
          trimmedQuotaId,
          parsed.data.account_id,
          auth.user.id,
        );
        if (!targetResult.ok) {
          return targetResult.response;
        }
        const { existingQuota } = targetResult;

        const actionNow = parsed.data.now
          ? parseTimestamp(parsed.data.now)!
          : getNow();

        const transition = applyQuotaAction(existingQuota, parsed.data.action, {
          now: actionNow,
          overwriteActiveWindow: parsed.data.overwrite_active_window,
        });

        if (!transition.ok) {
          if (transition.reason === "confirmation_required") {
            return jsonError(409, transition.message, {
              code: "ACTIVE_WINDOW_CONFIRMATION_REQUIRED",
              active_resets_at: transition.activeResetsAt,
            });
          }
          return jsonError(400, transition.message, {
            code: transition.reason.toUpperCase(),
          });
        }

        if (transition.update.shouldLogSnapshot) {
          const updated = await repo.recordQuotaUpdateWithSnapshot(
            {
              quota_id: trimmedQuotaId,
              account_id: parsed.data.account_id ?? null,
              source: transition.update.snapshotSource ?? "manual",
              remaining_value: transition.update.remaining_value,
              resets_at: transition.update.resets_at,
              clear_notified_at: transition.update.clear_notified_at,
              logged_at: actionNow.toISOString(),
            },
            auth.user.id,
          );
          if (!updated) {
            return jsonError(404, "Quota meter not found.");
          }

          const quota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);
          return NextResponse.json(
            {
              quota,
              snapshot: updated.snapshot,
            },
            { status: 200 },
          );
        }

        const updated = await repo.updateQuota(
          trimmedQuotaId,
          {
            remaining_value: transition.update.remaining_value,
            resets_at: transition.update.resets_at,
            notified_at: null,
            updated_at: actionNow.toISOString(),
          },
          auth.user.id,
        );
        if (!updated) {
          return jsonError(404, "Quota meter not found.");
        }

        const quota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);
        return NextResponse.json(
          {
            quota,
            snapshot: null,
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },

    async confirmParsedQuota(request: Request, quotaId: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, options);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedQuotaId = quotaId.trim();
      if (!trimmedQuotaId) {
        return jsonError(400, "Quota id is required.");
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = confirmQuotaBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const targetResult = await resolveQuotaAndLinkedAccount(
          repo,
          trimmedQuotaId,
          parsed.data.account_id,
          auth.user.id,
        );
        if (!targetResult.ok) {
          return targetResult.response;
        }

        const confirmedAt = parsed.data.now ? parseTimestamp(parsed.data.now)! : getNow();
        const updated = await repo.recordQuotaUpdateWithSnapshot(
          {
            quota_id: trimmedQuotaId,
            account_id: parsed.data.account_id ?? null,
            source: "screenshot",
            remaining_value: parsed.data.remaining_value,
            max_value: parsed.data.max_value,
            resets_at: parsed.data.resets_at,
            clear_notified_at: true,
            raw_parsed_json: parsed.data.raw_parsed_json ?? null,
            logged_at: confirmedAt.toISOString(),
          },
          auth.user.id,
        );
        if (!updated) {
          return jsonError(404, "Quota meter not found.");
        }

        const quota = await repo.getQuotaById(trimmedQuotaId, auth.user.id);
        return NextResponse.json(
          {
            quota,
            snapshot: updated.snapshot,
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },
  };
}
