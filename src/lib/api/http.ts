import { NextResponse } from "next/server";
import { z } from "zod";
import { parseTimestamp } from "@/domain/quota";
import { getPool, isDatabaseConfigured } from "@/data/db";
import {
  RepositoryValidationError,
  getRepository,
  type QuqooRepository,
} from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";

export interface ApiErrorIssue {
  path: string;
  message: string;
  code: string;
}

/**
 * Formats Zod v4 validation issues into a consistent API error payload.
 */
export function formatZodIssues(issues: readonly z.core.$ZodIssue[]): ApiErrorIssue[] {
  return issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Returns a standardized JSON error response.
 */
export function jsonError(
  status: number,
  error: string,
  extras?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      error,
      ...extras,
    },
    { status },
  );
}

/**
 * Parses a JSON request body safely, returning a 400 NextResponse on malformed JSON.
 */
export async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: jsonError(400, "Invalid JSON request body."),
    };
  }
}

/**
 * Resolves the PostgreSQL repository after ensuring schema initialization.
 * Returns null when `DATABASE_URL` is not configured.
 */
export async function resolveConfiguredRepository(): Promise<QuqooRepository | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }

  const pool = getPool();
  await ensureSchemaOnce(pool);
  return getRepository();
}

/**
 * Returns a consistent 503 response when `DATABASE_URL` is not configured.
 */
export function databaseNotConfiguredResponse(): NextResponse {
  return jsonError(
    503,
    "Database is not configured. Set DATABASE_URL to enable PostgreSQL persistence.",
    { code: "DATABASE_NOT_CONFIGURED" },
  );
}

/**
 * Maps repository or unexpected errors into safe JSON HTTP responses.
 */
export function handleApiError(error: unknown): NextResponse {
  if (error instanceof RepositoryValidationError) {
    return jsonError(400, error.message, {
      issues: formatZodIssues(error.issues),
    });
  }

  console.error("Quqoo API error:", error);
  return jsonError(500, "Internal server error.");
}

export const nullableTimestampInputSchema = z
  .union([z.string(), z.null()])
  .optional()
  .superRefine((value, ctx) => {
    if (value === undefined || value === null || value === "") {
      return;
    }
    if (parseTimestamp(value) === null) {
      ctx.addIssue({
        code: "custom",
        message: "Expected a valid ISO-8601 timestamp or null.",
      });
    }
  })
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null || value === "") {
      return null;
    }
    return parseTimestamp(value)!.toISOString();
  });

export const optionalIsoTimestampSchema = z
  .string()
  .optional()
  .superRefine((value, ctx) => {
    if (value === undefined) {
      return;
    }
    if (value === "" || parseTimestamp(value) === null) {
      ctx.addIssue({
        code: "custom",
        message: "Expected a valid ISO-8601 timestamp.",
      });
    }
  });
