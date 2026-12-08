import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";
import { getPool } from "@/data/db";
import { getRepository, type UserRecord } from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";

export const SESSION_COOKIE_NAME = "quqoo_session";
export const SESSION_TTL_DAYS = 30;
export const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  hasGeminiKey: boolean;
  isOwner: boolean;
  apiToken: string;
}

export interface AuthenticatedUser extends PublicUser {
  geminiApiKey: string | null;
}

function getEncryptionKey(): Buffer {
  const secret =
    process.env.AUTH_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    "quqoo-local-dev-secret";
  return createHash("sha256").update(`quqoo-aes-v1:${secret}`).digest();
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateApiToken(): string {
  return `quqoo_${randomBytes(24).toString("base64url")}`;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) {
    return null;
  }
  const parts = payload.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivB64, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function isOwnerEmail(email: string): boolean {
  const configured = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!configured) {
    return false;
  }
  return email.trim().toLowerCase() === configured;
}

export function toAuthenticatedUser(record: UserRecord): AuthenticatedUser {
  const geminiApiKey = decryptSecret(record.gemini_api_key_enc);
  const ownerFlag = record.is_owner || isOwnerEmail(record.email);
  return {
    id: record.id,
    email: record.email,
    name: record.name,
    hasGeminiKey: Boolean(geminiApiKey),
    isOwner: ownerFlag,
    apiToken: record.api_token,
    geminiApiKey,
  };
}

export function toPublicUser(user: AuthenticatedUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasGeminiKey: user.hasGeminiKey,
    isOwner: user.isOwner,
    apiToken: user.apiToken,
  };
}

export function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      const raw = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function buildSessionCookieHeader(
  token: string,
  maxAgeSeconds: number,
  isSecure = process.env.NODE_ENV === "production",
): string {
  const secure = isSecure ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export async function getCurrentUserFromToken(
  token: string | null | undefined,
): Promise<AuthenticatedUser | null> {
  const trimmed = token?.trim();
  if (!trimmed) {
    return null;
  }
  const pool = getPool();
  await ensureSchemaOnce(pool);
  const repo = getRepository();
  const record = await repo.getSessionUser(hashSessionToken(trimmed), new Date().toISOString());
  return record ? toAuthenticatedUser(record) : null;
}

export async function getCurrentUserFromRequest(
  request: Request,
): Promise<AuthenticatedUser | null> {
  const token = parseCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  return getCurrentUserFromToken(token);
}

export async function getCurrentUserFromCookies(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getCurrentUserFromToken(token);
}
