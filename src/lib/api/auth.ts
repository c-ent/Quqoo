import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "@/data/db";
import { SNAPSHOT_SOURCES, getRepository, type QuqooRepository } from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";
import { QUOTA_TYPES } from "@/domain/quota";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
  SESSION_TTL_MS,
  buildSessionCookieHeader,
  encryptSecret,
  generateApiToken,
  generateSessionToken,
  getCurrentUserFromRequest,
  hashPassword,
  hashSessionToken,
  isOwnerEmail,
  parseCookieValue,
  toAuthenticatedUser,
  toPublicUser,
  verifyPassword,
  type AuthenticatedUser,
} from "@/lib/auth";
import { formatZodIssues, handleApiError, jsonError, parseJsonBody } from "./http";

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  return request.url.startsWith("https://");
}

const signupSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  name: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

const updateSettingsSchema = z.object({
  name: z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
  geminiApiKey: z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
  rotateApiToken: z.boolean().optional(),
});

const importGuestSchema = z.object({
  accounts: z
    .array(
      z.object({
        id: z.string().min(1),
        provider: z.string().trim().min(1).max(100),
        label: z.string().trim().min(1).max(120),
        profile_hint: z.string().max(240).nullable().optional(),
        notes: z.string().max(1000).nullable().optional(),
      }),
    )
    .max(100),
  quotas: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().trim().min(1).max(120),
        type: z.enum(QUOTA_TYPES),
        window_minutes: z.number().int().positive().nullable().optional(),
        remaining_value: z.number().finite().min(0),
        max_value: z.number().finite().min(0),
        resets_at: z.string().nullable().optional(),
        account_ids: z.array(z.string().min(1)).optional(),
      }),
    )
    .max(300),
  snapshots: z
    .array(
      z.object({
        quota_id: z.string().min(1),
        account_id: z.string().nullable().optional(),
        source: z.enum(SNAPSHOT_SOURCES),
        remaining_value: z.number().finite().min(0),
        resets_at: z.string().nullable().optional(),
        raw_parsed_json: z.record(z.string(), z.unknown()).nullable().optional(),
        logged_at: z.string().optional(),
      }),
    )
    .max(500)
    .optional(),
});

export interface AuthContextOptions {
  getUser?: (request: Request) => Promise<AuthenticatedUser | null>;
  userId?: string;
}

export async function requireSessionUser(
  request: Request,
  options?: AuthContextOptions,
): Promise<{ user: AuthenticatedUser } | { response: NextResponse }> {
  const user = options?.getUser
    ? await options.getUser(request)
    : await getCurrentUserFromRequest(request);

  if (!user) {
    return {
      response: jsonError(401, "Sign in required.", { code: "UNAUTHORIZED" }),
    };
  }
  return { user };
}

export interface AuthHandlersDeps {
  getRepo?: () => Promise<QuqooRepository>;
  getUser?: (request: Request) => Promise<AuthenticatedUser | null>;
}

async function defaultGetRepo(): Promise<QuqooRepository> {
  const pool = getPool();
  await ensureSchemaOnce(pool);
  return getRepository();
}

export function createAuthHandlers(deps: AuthHandlersDeps = {}) {
  const resolveRepo = deps.getRepo ?? defaultGetRepo;

  return {
    async signup(request: Request): Promise<NextResponse> {
      const parsedBody = await parseJsonBody(request);
      if (!parsedBody.ok) {
        return parsedBody.response;
      }

      const validated = signupSchema.safeParse(parsedBody.data);
      if (!validated.success) {
        return jsonError(400, "Validation failed.", {
          code: "VALIDATION_ERROR",
          issues: formatZodIssues(validated.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        const existing = await repo.getUserByEmail(validated.data.email);
        if (existing) {
          return jsonError(409, "An account with this email already exists.", {
            code: "EMAIL_IN_USE",
          });
        }

        const existingCount = await repo.countUsers();
        const configuredOwner = Boolean(process.env.OWNER_EMAIL?.trim());
        const isOwner = configuredOwner
          ? isOwnerEmail(validated.data.email)
          : existingCount === 0;

        const userRecord = await repo.createUser({
          email: validated.data.email,
          name: validated.data.name,
          password_hash: hashPassword(validated.data.password),
          api_token: generateApiToken(),
          is_owner: isOwner,
        });

        if (isOwner || existingCount === 0) {
          await repo.claimUnownedDataForUser(userRecord.id);
        }

        const rawToken = generateSessionToken();
        const expiresAtIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();
        await repo.createSession(hashSessionToken(rawToken), userRecord.id, expiresAtIso);

        const authUser = toAuthenticatedUser(userRecord);
        const response = NextResponse.json({ user: toPublicUser(authUser) }, { status: 201 });
        response.headers.append(
          "Set-Cookie",
          buildSessionCookieHeader(
            rawToken,
            SESSION_TTL_DAYS * 24 * 60 * 60,
            isHttpsRequest(request),
          ),
        );
        return response;
      } catch (error) {
        return handleApiError(error);
      }
    },

    async login(request: Request): Promise<NextResponse> {
      const parsedBody = await parseJsonBody(request);
      if (!parsedBody.ok) {
        return parsedBody.response;
      }

      const validated = loginSchema.safeParse(parsedBody.data);
      if (!validated.success) {
        return jsonError(400, "Validation failed.", {
          code: "VALIDATION_ERROR",
          issues: formatZodIssues(validated.error.issues),
        });
      }

      try {
        const repo = await resolveRepo();
        const userRecord = await repo.getUserByEmail(validated.data.email);
        if (!userRecord || !verifyPassword(validated.data.password, userRecord.password_hash)) {
          return jsonError(401, "Invalid email or password.", {
            code: "INVALID_CREDENTIALS",
          });
        }

        if (userRecord.is_owner || isOwnerEmail(userRecord.email)) {
          await repo.claimUnownedDataForUser(userRecord.id);
        }

        const rawToken = generateSessionToken();
        const expiresAtIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();
        await repo.createSession(hashSessionToken(rawToken), userRecord.id, expiresAtIso);

        const authUser = toAuthenticatedUser(userRecord);
        const response = NextResponse.json({ user: toPublicUser(authUser) }, { status: 200 });
        response.headers.append(
          "Set-Cookie",
          buildSessionCookieHeader(
            rawToken,
            SESSION_TTL_DAYS * 24 * 60 * 60,
            isHttpsRequest(request),
          ),
        );
        return response;
      } catch (error) {
        return handleApiError(error);
      }
    },

    async logout(request: Request): Promise<NextResponse> {
      const rawToken = parseCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME);
      if (rawToken) {
        const repo = await resolveRepo();
        await repo.deleteSession(hashSessionToken(rawToken));
      }

      const response = NextResponse.json({ ok: true }, { status: 200 });
      response.headers.append(
        "Set-Cookie",
        buildSessionCookieHeader("", 0, isHttpsRequest(request)),
      );
      return response;
    },

    async me(request: Request): Promise<NextResponse> {
      const user = deps.getUser
        ? await deps.getUser(request)
        : await getCurrentUserFromRequest(request);
      return NextResponse.json({ user: user ? toPublicUser(user) : null }, { status: 200 });
    },

    async updateSettings(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, { getUser: deps.getUser });
      if ("response" in auth) {
        return auth.response;
      }

      const parsedBody = await parseJsonBody(request);
      if (!parsedBody.ok) {
        return parsedBody.response;
      }

      const validated = updateSettingsSchema.safeParse(parsedBody.data);
      if (!validated.success) {
        return jsonError(400, "Validation failed.", {
          code: "VALIDATION_ERROR",
          issues: formatZodIssues(validated.error.issues),
        });
      }

      const repo = await resolveRepo();
      const updated = await repo.updateUserSettings(auth.user.id, {
        ...(validated.data.name !== undefined ? { name: validated.data.name } : {}),
        ...(validated.data.geminiApiKey !== undefined
          ? {
              gemini_api_key_enc: validated.data.geminiApiKey
                ? encryptSecret(validated.data.geminiApiKey)
                : null,
            }
          : {}),
        ...(validated.data.rotateApiToken ? { api_token: generateApiToken() } : {}),
      });

      if (!updated) {
        return jsonError(404, "User not found.");
      }

      const authUser = toAuthenticatedUser(updated);
      return NextResponse.json({ user: toPublicUser(authUser) }, { status: 200 });
    },

    async importGuestWorkspace(request: Request): Promise<NextResponse> {
      const auth = await requireSessionUser(request, { getUser: deps.getUser });
      if ("response" in auth) {
        return auth.response;
      }

      const parsedBody = await parseJsonBody(request);
      if (!parsedBody.ok) {
        return parsedBody.response;
      }

      const validated = importGuestSchema.safeParse(parsedBody.data);
      if (!validated.success) {
        return jsonError(400, "Validation failed.", {
          code: "VALIDATION_ERROR",
          issues: formatZodIssues(validated.error.issues),
        });
      }

      const repo = await resolveRepo();
      const accountIdMap = new Map<string, string>();
      const quotaIdMap = new Map<string, string>();

      for (const guestAcc of validated.data.accounts) {
        const created = await repo.createAccount(
          {
            provider: guestAcc.provider,
            label: guestAcc.label,
            profile_hint: guestAcc.profile_hint ?? null,
            notes: guestAcc.notes ?? null,
          },
          auth.user.id,
        );
        accountIdMap.set(guestAcc.id, created.id);
      }

      for (const guestQuota of validated.data.quotas) {
        const mappedAccountIds = (guestQuota.account_ids ?? [])
          .map((id) => accountIdMap.get(id))
          .filter((id): id is string => Boolean(id));

        const created = await repo.createQuota(
          {
            name: guestQuota.name,
            type: guestQuota.type,
            window_minutes: guestQuota.window_minutes ?? null,
            remaining_value: guestQuota.remaining_value,
            max_value: guestQuota.max_value,
            resets_at: guestQuota.resets_at ?? null,
            account_ids: mappedAccountIds,
          },
          auth.user.id,
        );
        quotaIdMap.set(guestQuota.id, created.id);
      }

      let importedSnapshots = 0;
      for (const guestSnap of validated.data.snapshots ?? []) {
        const mappedQuotaId = quotaIdMap.get(guestSnap.quota_id);
        if (!mappedQuotaId) {
          continue;
        }
        const mappedAccountId = guestSnap.account_id
          ? (accountIdMap.get(guestSnap.account_id) ?? null)
          : null;

        await repo.recordSnapshot(
          {
            quota_id: mappedQuotaId,
            account_id: mappedAccountId,
            source: guestSnap.source,
            remaining_value: guestSnap.remaining_value,
            resets_at: guestSnap.resets_at ?? null,
            raw_parsed_json: guestSnap.raw_parsed_json ?? null,
            logged_at: guestSnap.logged_at,
          },
          auth.user.id,
        );
        importedSnapshots += 1;
      }

      return NextResponse.json(
        {
          importedAccounts: accountIdMap.size,
          importedQuotas: quotaIdMap.size,
          importedSnapshots,
        },
        { status: 200 },
      );
    },
  };
}
