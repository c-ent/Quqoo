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

function sanitizeErrorMessage(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgresql://***").trim();
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code.trim().length > 0) {
      return code.trim();
    }
  }
  return undefined;
}

/**
 * Maps repository or unexpected errors into safe, actionable JSON HTTP responses.
 */
export function handleApiError(error: unknown): NextResponse {
  if (error instanceof RepositoryValidationError) {
    return jsonError(400, error.message, {
      issues: formatZodIssues(error.issues),
    });
  }

  console.error("Quqoo API error:", error);

  const code = getErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : "";
  const sanitizedMessage = sanitizeErrorMessage(rawMessage);

  if (
    !isDatabaseConfigured() ||
    rawMessage.includes("DATABASE_URL environment variable is required")
  ) {
    return databaseNotConfiguredResponse();
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return jsonError(
      503,
      `Database host could not be resolved (${code}). Check the hostname in DATABASE_URL.`,
      { code },
    );
  }

  if (code === "ECONNREFUSED") {
    return jsonError(
      503,
      "Database connection was refused (ECONNREFUSED). Verify PostgreSQL is running and accessible.",
      { code },
    );
  }

  if (
    code === "ETIMEDOUT" ||
    code === "ENETUNREACH" ||
    code === "EHOSTUNREACH" ||
    code === "ECONNRESET"
  ) {
    return jsonError(
      503,
      `Database connection failed (${code}). Check your database host, port, and network settings.`,
      { code },
    );
  }

  if (code === "28P01" || code === "28000") {
    return jsonError(
      500,
      `Database authentication failed (${code}). Check the username and password in DATABASE_URL.`,
      { code },
    );
  }

  if (code === "3D000") {
    return jsonError(
      500,
      "Database does not exist (3D000). Check the database name in DATABASE_URL.",
      { code },
    );
  }

  if (code === "42P01") {
    return jsonError(
      500,
      "Database table is missing (42P01). Schema initialization failed or has not run.",
      { code },
    );
  }

  if (code === "23505") {
    return jsonError(409, "A conflicting record already exists (23505).", { code });
  }

  if (
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    /ssl|certificate|tls/i.test(rawMessage)
  ) {
    return jsonError(
      500,
      `Database SSL/TLS error${code ? ` (${code})` : ""}: ${sanitizedMessage || "Check sslmode in DATABASE_URL."}`,
      code ? { code } : undefined,
    );
  }

  if (sanitizedMessage.length > 0) {
    return jsonError(
      500,
      `Internal server error${code ? ` (${code})` : ""}: ${sanitizedMessage}`,
      code ? { code } : undefined,
    );
  }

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
