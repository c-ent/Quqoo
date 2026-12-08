import { NextResponse } from "next/server";
import { z } from "zod";
import type { QuqooRepository } from "@/data/repository";
import { requireSessionUser, type AuthContextOptions } from "./auth";
import {
  databaseNotConfiguredResponse,
  formatZodIssues,
  handleApiError,
  jsonError,
  parseJsonBody,
} from "./http";

const optionalTrimmedNullableString = (maxLength: number, fieldLabel: string) =>
  z
    .union([z.string().max(maxLength, `${fieldLabel} must be ${maxLength} characters or fewer.`), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      if (value === null) {
        return null;
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    });

export const createAccountBodySchema = z.object({
  provider: z
    .string()
    .trim()
    .min(1, "Provider is required.")
    .max(100, "Provider must be 100 characters or fewer."),
  label: z
    .string()
    .trim()
    .min(1, "Account label is required.")
    .max(120, "Account label must be 120 characters or fewer."),
  profile_hint: optionalTrimmedNullableString(240, "Profile hint"),
  notes: optionalTrimmedNullableString(1000, "Notes"),
  link_quota_ids: z
    .array(z.string().trim().min(1, "Quota id must be non-empty."))
    .optional(),
});

export const updateAccountBodySchema = z
  .object({
    provider: z
      .string()
      .trim()
      .min(1, "Provider cannot be empty.")
      .max(100, "Provider must be 100 characters or fewer.")
      .optional(),
    label: z
      .string()
      .trim()
      .min(1, "Account label cannot be empty.")
      .max(120, "Account label must be 120 characters or fewer.")
      .optional(),
    profile_hint: optionalTrimmedNullableString(240, "Profile hint"),
    notes: optionalTrimmedNullableString(1000, "Notes"),
  })
  .refine(
    (data) =>
      data.provider !== undefined ||
      data.label !== undefined ||
      data.profile_hint !== undefined ||
      data.notes !== undefined,
    {
      message: "At least one account field must be provided for update.",
    },
  );

export type RepositoryResolver = () => Promise<QuqooRepository | null>;

/**
 * Builds testable Account CRUD handlers backed by the provided repository resolver.
 */
export function createAccountsHandlers(
  resolveRepo: RepositoryResolver,
  authOptions?: AuthContextOptions,
) {
  return {
    async listAccounts(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const accounts = await repo.listAccountsWithQuotas(auth.user.id);
        return NextResponse.json({ accounts }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async createAccount(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = createAccountBodySchema.safeParse(bodyResult.data);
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

        const uniqueQuotaIds = Array.from(new Set(parsed.data.link_quota_ids ?? []));
        for (const quotaId of uniqueQuotaIds) {
          const existingQuota = await repo.getQuotaById(quotaId, auth.user.id);
          if (!existingQuota) {
            return jsonError(404, `Quota meter "${quotaId}" was not found.`);
          }
        }

        const account = await repo.createAccount(
          {
            provider: parsed.data.provider,
            label: parsed.data.label,
            profile_hint: parsed.data.profile_hint,
            notes: parsed.data.notes,
          },
          auth.user.id,
        );

        for (const quotaId of uniqueQuotaIds) {
          await repo.linkAccountToQuota(account.id, quotaId);
        }

        const accountsWithQuotas = await repo.listAccountsWithQuotas(auth.user.id);
        const createdAccount = accountsWithQuotas.find((item) => item.id === account.id) ?? {
          ...account,
          quotas: [],
        };

        return NextResponse.json({ account: createdAccount }, { status: 201 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async getAccount(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Account id is required.");
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const accounts = await repo.listAccountsWithQuotas(auth.user.id);
        const account = accounts.find((item) => item.id === trimmedId);
        if (!account) {
          return jsonError(404, "Account not found.");
        }

        return NextResponse.json({ account }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async updateAccount(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Account id is required.");
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = updateAccountBodySchema.safeParse(bodyResult.data);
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

        const updated = await repo.updateAccount(trimmedId, parsed.data, auth.user.id);
        if (!updated) {
          return jsonError(404, "Account not found.");
        }

        const accounts = await repo.listAccountsWithQuotas(auth.user.id);
        const accountWithQuotas = accounts.find((item) => item.id === updated.id) ?? {
          ...updated,
          quotas: [],
        };

        return NextResponse.json({ account: accountWithQuotas }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },

    async deleteAccount(request: Request, id: string): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      const trimmedId = id.trim();
      if (!trimmedId) {
        return jsonError(400, "Account id is required.");
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const result = await repo.deleteAccount(trimmedId, auth.user.id);
        if (!result.deleted) {
          return jsonError(404, "Account not found.");
        }

        return NextResponse.json(
          {
            deleted: true,
            deletedQuotaIds: result.deletedQuotaIds,
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },
  };
}
