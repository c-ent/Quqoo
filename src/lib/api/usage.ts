import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { AccountWithQuotas, QuotaRecord } from "@/data/repository";
import { QUOTA_TYPES, type QuotaType } from "@/domain/quota";
import type { RepositoryResolver } from "./accounts";
import {
  databaseNotConfiguredResponse,
  formatZodIssues,
  handleApiError,
  jsonError,
  nullableTimestampInputSchema,
  parseJsonBody,
} from "./http";

const optionalIdentifierSchema = (maxLength: number, fieldLabel: string) =>
  z
    .string()
    .trim()
    .min(1, `${fieldLabel} cannot be empty.`)
    .max(maxLength, `${fieldLabel} must be ${maxLength} characters or fewer.`)
    .nullable()
    .optional()
    .transform((value) => (value === null ? undefined : value));

export const usageIngestBodySchema = z
  .object({
    account_id: optionalIdentifierSchema(120, "Account id"),
    account_label: optionalIdentifierSchema(120, "Account label"),
    provider: optionalIdentifierSchema(100, "Provider"),
    meter_type: z.enum(QUOTA_TYPES),
    remaining_value: z.number().finite().min(0, "Remaining value cannot be negative."),
    max_value: z
      .number()
      .finite()
      .positive("Max value must be greater than 0.")
      .nullable()
      .optional()
      .transform((value) => (value === null ? undefined : value)),
    resets_at: nullableTimestampInputSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.account_id && !data.account_label) {
      ctx.addIssue({
        code: "custom",
        path: ["account_id"],
        message: "Either account_id or account_label is required.",
      });
    }
  });

export type UsageIngestPayload = z.output<typeof usageIngestBodySchema>;

export interface UsageHandlersOptions {
  getApiToken?: () => string | undefined;
  now?: () => Date;
}

function tokensMatch(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, providedBuf);
}

function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function selectMatchingMeter(
  quotas: readonly QuotaRecord[],
  meterType: QuotaType,
  maxValue?: number,
): QuotaRecord | null {
  const typeMatches = quotas.filter((meter) => meter.type === meterType);
  if (typeMatches.length === 0) {
    return null;
  }
  if (typeMatches.length === 1) {
    return typeMatches[0];
  }
  if (maxValue !== undefined) {
    const capacityMatch = typeMatches.find((meter) => meter.max_value === maxValue);
    if (capacityMatch) {
      return capacityMatch;
    }
  }
  return typeMatches[0];
}

function resolveAccountAndMeter(
  accounts: readonly AccountWithQuotas[],
  input: UsageIngestPayload,
):
  | { ok: true; account: AccountWithQuotas; meter: QuotaRecord }
  | { ok: false; response: NextResponse } {
  if (input.account_id) {
    const account = accounts.find((candidate) => candidate.id === input.account_id);
    if (!account) {
      return {
        ok: false,
        response: jsonError(404, `Account "${input.account_id}" was not found.`, {
          code: "ACCOUNT_NOT_FOUND",
        }),
      };
    }

    const meter = selectMatchingMeter(account.quotas, input.meter_type, input.max_value);
    if (!meter) {
      return {
        ok: false,
        response: jsonError(
          404,
          `No "${input.meter_type}" quota meter is attached to account "${account.label}".`,
          { code: "METER_NOT_FOUND" },
        ),
      };
    }

    return { ok: true, account, meter };
  }

  const targetLabel = input.account_label!.toLowerCase();
  const targetProvider = input.provider?.toLowerCase();

  const matchingAccounts = accounts.filter((candidate) => {
    if (candidate.label.trim().toLowerCase() !== targetLabel) {
      return false;
    }
    if (targetProvider && candidate.provider.trim().toLowerCase() !== targetProvider) {
      return false;
    }
    return true;
  });

  if (matchingAccounts.length === 0) {
    return {
      ok: false,
      response: jsonError(404, `Account "${input.account_label}" was not found.`, {
        code: "ACCOUNT_NOT_FOUND",
      }),
    };
  }

  for (const account of matchingAccounts) {
    const meter = selectMatchingMeter(account.quotas, input.meter_type, input.max_value);
    if (meter) {
      return { ok: true, account, meter };
    }
  }

  return {
    ok: false,
    response: jsonError(
      404,
      `No "${input.meter_type}" quota meter is attached to account "${matchingAccounts[0].label}".`,
      { code: "METER_NOT_FOUND" },
    ),
  };
}

/**
 * Builds testable webhook usage ingestion handlers backed by the provided repository resolver.
 */
export function createUsageHandlers(
  resolveRepo: RepositoryResolver,
  options: UsageHandlersOptions = {},
) {
  const getApiToken = options.getApiToken ?? (() => process.env.QUQOO_API_TOKEN);
  const getNow = options.now ?? (() => new Date());

  return {
    async ingestUsage(request: Request): Promise<NextResponse> {
      const configuredToken = getApiToken()?.trim();
      const providedToken = extractBearerToken(request.headers.get("authorization"));

      if (!providedToken) {
        return jsonError(401, "Unauthorized: missing or invalid bearer token.", {
          code: "UNAUTHORIZED",
        });
      }

      const isUserScopedToken = providedToken.startsWith("quqoo_");
      const matchesLegacyToken = Boolean(
        configuredToken && tokensMatch(configuredToken, providedToken),
      );

      if (!isUserScopedToken && !matchesLegacyToken) {
        return jsonError(401, "Unauthorized: missing or invalid bearer token.", {
          code: "UNAUTHORIZED",
        });
      }

      const bodyResult = await parseJsonBody(request);
      if (!bodyResult.ok) {
        return bodyResult.response;
      }

      const parsed = usageIngestBodySchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return jsonError(400, "Validation failed.", {
          code: "VALIDATION_ERROR",
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        let targetUserId: string | undefined;
        if (isUserScopedToken) {
          const tokenUser = await repo.getUserByApiToken(providedToken);
          if (!tokenUser && !matchesLegacyToken) {
            return jsonError(401, "Unauthorized: missing or invalid bearer token.", {
              code: "UNAUTHORIZED",
            });
          }
          targetUserId = tokenUser?.id;
        } else {
          const ownerUser = await repo.getOwnerUser();
          targetUserId = ownerUser?.id;
        }
        const accounts = await repo.listAccountsWithQuotas(targetUserId);
        const match = resolveAccountAndMeter(accounts, parsed.data);
        if (!match.ok) {
          return match.response;
        }

        const { account, meter } = match;
        const now = getNow();
        const resetsAtChanged =
          parsed.data.resets_at !== undefined && parsed.data.resets_at !== meter.resets_at;

        const rawPayload: Record<string, unknown> = {
          provider: parsed.data.provider ?? account.provider,
          account_identifier: parsed.data.account_label ?? account.label,
          meter_type: parsed.data.meter_type,
          remaining_value: parsed.data.remaining_value,
          max_value: parsed.data.max_value ?? meter.max_value,
          resets_at:
            parsed.data.resets_at !== undefined ? parsed.data.resets_at : meter.resets_at,
        };

        const updated = await repo.recordQuotaUpdateWithSnapshot(
          {
            quota_id: meter.id,
            account_id: account.id,
            source: "webhook",
            remaining_value: parsed.data.remaining_value,
            max_value: parsed.data.max_value,
            resets_at: parsed.data.resets_at,
            clear_notified_at: resetsAtChanged,
            raw_parsed_json: rawPayload,
            logged_at: now.toISOString(),
          },
          targetUserId,
        );

        if (!updated) {
          return jsonError(404, "Quota meter not found.", {
            code: "METER_NOT_FOUND",
          });
        }

        const quota = await repo.getQuotaById(meter.id, targetUserId);

        return NextResponse.json(
          {
            account: {
              id: account.id,
              provider: account.provider,
              label: account.label,
            },
            quota: quota ?? {
              ...updated.quota,
              account_ids: [account.id],
            },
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
