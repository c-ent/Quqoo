import { NextResponse } from "next/server";
import { z } from "zod";
import { SNAPSHOT_SOURCES } from "@/data/repository";
import type { RepositoryResolver } from "./accounts";
import { requireSessionUser, type AuthContextOptions } from "./auth";
import {
  databaseNotConfiguredResponse,
  formatZodIssues,
  handleApiError,
  jsonError,
} from "./http";

const optionalIdQueryParam = z.string().trim().min(1).optional();

export const listSnapshotsQuerySchema = z.object({
  account_id: optionalIdQueryParam,
  quota_id: optionalIdQueryParam,
  source: z.enum(SNAPSHOT_SOURCES).optional(),
  limit: z.coerce
    .number()
    .int("Limit must be a whole number.")
    .min(1, "Limit must be at least 1.")
    .max(500, "Limit cannot exceed 500.")
    .optional(),
  offset: z.coerce
    .number()
    .int("Offset must be a whole number.")
    .min(0, "Offset cannot be negative.")
    .optional(),
});

function readQueryParam(searchParams: URLSearchParams, key: string): string | undefined {
  const value = searchParams.get(key);
  if (value === null) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Builds testable Snapshot History handlers backed by the provided repository resolver.
 */
export function createSnapshotsHandlers(
  resolveRepo: RepositoryResolver,
  authOptions?: AuthContextOptions,
) {
  return {
    async listSnapshots(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, authOptions);
      if ("response" in auth) {
        return auth.response;
      }

      const url = new URL(request.url);
      const rawQuery = {
        account_id: readQueryParam(url.searchParams, "account_id"),
        quota_id: readQueryParam(url.searchParams, "quota_id"),
        source: readQueryParam(url.searchParams, "source"),
        limit: readQueryParam(url.searchParams, "limit"),
        offset: readQueryParam(url.searchParams, "offset"),
      };

      const parsed = listSnapshotsQuerySchema.safeParse(rawQuery);
      if (!parsed.success) {
        return jsonError(400, "Invalid snapshots query parameters.", {
          issues: formatZodIssues(parsed.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const snapshots = await repo.listSnapshots(
          {
            accountId: parsed.data.account_id,
            quotaId: parsed.data.quota_id,
            source: parsed.data.source,
            limit: parsed.data.limit,
            offset: parsed.data.offset,
          },
          auth.user.id,
        );

        return NextResponse.json({ snapshots }, { status: 200 });
      } catch (error) {
        return handleApiError(error);
      }
    },
  };
}
