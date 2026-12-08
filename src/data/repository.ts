// Server-only PostgreSQL repository layer; never import from client bundles.

import { z } from "zod";
import {
  DEFAULT_ROLLING_WINDOW_MINUTES,
  QUOTA_TYPES,
  parseTimestamp,
  type QuotaMeter,
  type QuotaType,
  type TimestampInput,
} from "@/domain/quota";
import { getPool, withTransaction, type DbPoolLike, type QueryExecutor } from "./db";

export const SNAPSHOT_SOURCES = ["screenshot", "manual", "webhook"] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];

export interface UserRecord {
  id: string;
  email: string;
  name: string | null;
  password_hash: string;
  gemini_api_key_enc: string | null;
  api_token: string;
  is_owner: boolean;
  created_at: string;
}

export interface CreateUserInput {
  email: string;
  name?: string | null;
  password_hash: string;
  api_token: string;
  is_owner?: boolean;
}

export interface UpdateUserSettingsInput {
  name?: string | null;
  gemini_api_key_enc?: string | null;
  api_token?: string;
}

export interface AccountRecord {
  id: string;
  user_id?: string | null;
  provider: string;
  label: string;
  profile_hint: string | null;
  notes: string | null;
  created_at: string;
}

export interface QuotaRecord extends QuotaMeter {
  id: string;
  name: string;
  type: QuotaType;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
  resets_at: string | null;
  notified_at: string | null;
  updated_at: string;
}

export interface AccountWithQuotas extends AccountRecord {
  quotas: QuotaRecord[];
}

export interface QuotaWithAccountIds extends QuotaRecord {
  account_ids: string[];
}

export interface SnapshotRecord {
  id: string;
  quota_id: string;
  account_id: string | null;
  source: SnapshotSource;
  remaining_value: number;
  resets_at: string | null;
  raw_parsed_json: Record<string, unknown> | null;
  logged_at: string;
}

export interface SnapshotHistoryEntry extends SnapshotRecord {
  quota_name: string | null;
  quota_type: QuotaType | null;
  account_provider: string | null;
  account_label: string | null;
}

export interface CreateAccountInput {
  provider: string;
  label: string;
  profile_hint?: string | null;
  notes?: string | null;
}

export interface UpdateAccountInput {
  provider?: string;
  label?: string;
  profile_hint?: string | null;
  notes?: string | null;
}

export interface CreateQuotaInput {
  name: string;
  type: QuotaType;
  window_minutes?: number | null;
  remaining_value: number;
  max_value: number;
  resets_at?: TimestampInput;
  notified_at?: TimestampInput;
  account_ids?: readonly string[];
}

export interface UpdateQuotaInput {
  name?: string;
  type?: QuotaType;
  window_minutes?: number | null;
  remaining_value?: number;
  max_value?: number;
  resets_at?: TimestampInput;
  notified_at?: TimestampInput;
  updated_at?: string | Date;
}

export interface RecordSnapshotInput {
  quota_id: string;
  account_id?: string | null;
  source: SnapshotSource;
  remaining_value: number;
  resets_at?: TimestampInput;
  raw_parsed_json?: Record<string, unknown> | null;
  logged_at?: string | Date;
}

export interface RecordQuotaUpdateWithSnapshotInput {
  quota_id: string;
  account_id?: string | null;
  source: SnapshotSource;
  remaining_value: number;
  max_value?: number;
  resets_at?: TimestampInput;
  notified_at?: TimestampInput;
  clear_notified_at?: boolean;
  raw_parsed_json?: Record<string, unknown> | null;
  logged_at?: string | Date;
}

export interface ListSnapshotsFilter {
  accountId?: string;
  quotaId?: string;
  source?: SnapshotSource;
  limit?: number;
  offset?: number;
}

export interface DeleteAccountResult {
  deleted: boolean;
  deletedQuotaIds: string[];
}

export interface LinkQuotaResult {
  linked: boolean;
  created: boolean;
}

export class RepositoryValidationError extends Error {
  readonly issues: readonly z.core.$ZodIssue[];

  constructor(message: string, issues: readonly z.core.$ZodIssue[]) {
    super(message);
    this.name = "RepositoryValidationError";
    this.issues = issues;
  }
}

const nonEmptyTextSchema = z.string().trim().min(1);

const optionalNullableTextSchema = z
  .union([z.string(), z.null()])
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

const timestampValueSchema = z
  .union([z.string(), z.date(), z.null()])
  .optional()
  .superRefine((value, ctx) => {
    if (value === undefined || value === null) {
      return;
    }
    if (value === "" || parseTimestamp(value) === null) {
      ctx.addIssue({
        code: "custom",
        message: "Expected a valid ISO-8601 timestamp or Date.",
      });
    }
  });

const requiredTimestampSchema = z.union([z.string(), z.date()]).superRefine((value, ctx) => {
  if (value === "" || parseTimestamp(value) === null) {
    ctx.addIssue({
      code: "custom",
      message: "Expected a valid ISO-8601 timestamp or Date.",
    });
  }
});

const createAccountInputSchema = z.object({
  provider: nonEmptyTextSchema,
  label: nonEmptyTextSchema,
  profile_hint: optionalNullableTextSchema,
  notes: optionalNullableTextSchema,
});

const updateAccountInputSchema = z.object({
  provider: nonEmptyTextSchema.optional(),
  label: nonEmptyTextSchema.optional(),
  profile_hint: optionalNullableTextSchema,
  notes: optionalNullableTextSchema,
});

const createQuotaInputSchema = z.object({
  name: nonEmptyTextSchema,
  type: z.enum(QUOTA_TYPES),
  window_minutes: z.number().int().positive().nullable().optional(),
  remaining_value: z.number().finite().min(0),
  max_value: z.number().finite().min(0),
  resets_at: timestampValueSchema,
  notified_at: timestampValueSchema,
  account_ids: z.array(nonEmptyTextSchema).optional(),
});

const updateQuotaInputSchema = z.object({
  name: nonEmptyTextSchema.optional(),
  type: z.enum(QUOTA_TYPES).optional(),
  window_minutes: z.number().int().positive().nullable().optional(),
  remaining_value: z.number().finite().min(0).optional(),
  max_value: z.number().finite().min(0).optional(),
  resets_at: timestampValueSchema,
  notified_at: timestampValueSchema,
  updated_at: requiredTimestampSchema.optional(),
});

const recordSnapshotInputSchema = z.object({
  quota_id: nonEmptyTextSchema,
  account_id: nonEmptyTextSchema.nullable().optional(),
  source: z.enum(SNAPSHOT_SOURCES),
  remaining_value: z.number().finite().min(0),
  resets_at: timestampValueSchema,
  raw_parsed_json: z.record(z.string(), z.unknown()).nullable().optional(),
  logged_at: requiredTimestampSchema.optional(),
});

const recordQuotaUpdateWithSnapshotInputSchema = z.object({
  quota_id: nonEmptyTextSchema,
  account_id: nonEmptyTextSchema.nullable().optional(),
  source: z.enum(SNAPSHOT_SOURCES),
  remaining_value: z.number().finite().min(0),
  max_value: z.number().finite().min(0).optional(),
  resets_at: timestampValueSchema,
  notified_at: timestampValueSchema,
  clear_notified_at: z.boolean().optional(),
  raw_parsed_json: z.record(z.string(), z.unknown()).nullable().optional(),
  logged_at: requiredTimestampSchema.optional(),
});

const listSnapshotsFilterSchema = z.object({
  accountId: nonEmptyTextSchema.optional(),
  quotaId: nonEmptyTextSchema.optional(),
  source: z.enum(SNAPSHOT_SOURCES).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  offset: z.number().int().min(0).optional(),
});

function parseOrThrow<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  input: unknown,
  label: string,
): z.output<TSchema> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new RepositoryValidationError(
      `Invalid ${label}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
      parsed.error.issues,
    );
  }
  return parsed.data;
}

function normalizeRequiredId(id: string, fieldName: string): string {
  return parseOrThrow(nonEmptyTextSchema, id, fieldName);
}

function toUtcIso(value: string | Date): string {
  const parsed = parseTimestamp(value);
  if (!parsed) {
    throw new Error(`Unexpected invalid timestamp value: ${String(value)}`);
  }
  return parsed.toISOString();
}

function toNullableUtcIso(value: TimestampInput): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  return toUtcIso(value);
}

function mapUserRow(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    name: row.name === null || row.name === undefined ? null : String(row.name),
    password_hash: String(row.password_hash),
    gemini_api_key_enc:
      row.gemini_api_key_enc === null || row.gemini_api_key_enc === undefined
        ? null
        : String(row.gemini_api_key_enc),
    api_token: String(row.api_token),
    is_owner: Boolean(row.is_owner),
    created_at: toUtcIso(row.created_at as string | Date),
  };
}

function mapAccountRow(row: Record<string, unknown>): AccountRecord {
  return {
    id: String(row.id),
    ...(row.user_id !== undefined
      ? { user_id: row.user_id === null ? null : String(row.user_id) }
      : {}),
    provider: String(row.provider),
    label: String(row.label),
    profile_hint: row.profile_hint === null || row.profile_hint === undefined ? null : String(row.profile_hint),
    notes: row.notes === null || row.notes === undefined ? null : String(row.notes),
    created_at: toUtcIso(row.created_at as string | Date),
  };
}

function mapQuotaRow(row: Record<string, unknown>): QuotaRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type as QuotaType,
    window_minutes:
      row.window_minutes === null || row.window_minutes === undefined
        ? null
        : Number(row.window_minutes),
    remaining_value: Number(row.remaining_value),
    max_value: Number(row.max_value),
    resets_at: toNullableUtcIso(row.resets_at as TimestampInput),
    notified_at: toNullableUtcIso(row.notified_at as TimestampInput),
    updated_at: toUtcIso(row.updated_at as string | Date),
  };
}

function parseRawJson(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    return JSON.parse(value) as Record<string, unknown>;
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function mapSnapshotRow(row: Record<string, unknown>): SnapshotRecord {
  return {
    id: String(row.id),
    quota_id: String(row.quota_id),
    account_id: row.account_id === null || row.account_id === undefined ? null : String(row.account_id),
    source: row.source as SnapshotSource,
    remaining_value: Number(row.remaining_value),
    resets_at: toNullableUtcIso(row.resets_at as TimestampInput),
    raw_parsed_json: parseRawJson(row.raw_parsed_json),
    logged_at: toUtcIso(row.logged_at as string | Date),
  };
}

function mapSnapshotHistoryRow(row: Record<string, unknown>): SnapshotHistoryEntry {
  return {
    ...mapSnapshotRow(row),
    quota_name: row.quota_name === null || row.quota_name === undefined ? null : String(row.quota_name),
    quota_type:
      row.quota_type === null || row.quota_type === undefined
        ? null
        : (row.quota_type as QuotaType),
    account_provider:
      row.account_provider === null || row.account_provider === undefined
        ? null
        : String(row.account_provider),
    account_label:
      row.account_label === null || row.account_label === undefined
        ? null
        : String(row.account_label),
  };
}

const USER_COLUMNS =
  "id, email, name, password_hash, gemini_api_key_enc, api_token, is_owner, created_at";
const ACCOUNT_COLUMNS = "id, provider, label, profile_hint, notes, created_at";
const QUOTA_COLUMNS =
  "id, name, type, window_minutes, remaining_value, max_value, resets_at, notified_at, updated_at";
const SNAPSHOT_COLUMNS =
  "id, quota_id, account_id, source, remaining_value, resets_at, raw_parsed_json, logged_at";

async function fetchAccountById(
  executor: QueryExecutor,
  id: string,
  userId?: string,
): Promise<AccountRecord | null> {
  const result = userId
    ? await executor.query(
        `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = $1 AND user_id = $2`,
        [id, userId],
      )
    : await executor.query(
        `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = $1`,
        [id],
      );
  return result.rows[0] ? mapAccountRow(result.rows[0]) : null;
}

async function fetchQuotaAccountIdsMap(
  executor: QueryExecutor,
  quotaId?: string,
): Promise<Map<string, string[]>> {
  const result = quotaId
    ? await executor.query(
        `SELECT account_id, quota_id FROM account_quotas WHERE quota_id = $1 ORDER BY account_id ASC`,
        [quotaId],
      )
    : await executor.query(
        `SELECT account_id, quota_id FROM account_quotas ORDER BY account_id ASC`,
      );

  const map = new Map<string, string[]>();
  for (const row of result.rows) {
    const qId = String(row.quota_id);
    const accId = String(row.account_id);
    const existing = map.get(qId);
    if (existing) {
      existing.push(accId);
    } else {
      map.set(qId, [accId]);
    }
  }
  return map;
}

/**
 * Creates a repository instance bound to the given database pool or query runner.
 */
export function createRepository(db: DbPoolLike) {
  return {
    async countUsers(): Promise<number> {
      const result = await db.query(`SELECT COUNT(*)::int AS count FROM users`);
      return Number(result.rows[0]?.count ?? 0);
    },

    async createUser(input: CreateUserInput): Promise<UserRecord> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const normalizedName = input.name?.trim() || null;
      const result = await db.query(
        `INSERT INTO users (email, name, password_hash, api_token, is_owner)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${USER_COLUMNS}`,
        [
          normalizedEmail,
          normalizedName,
          input.password_hash,
          input.api_token,
          Boolean(input.is_owner),
        ],
      );
      return mapUserRow(result.rows[0]);
    },

    async getUserByEmail(email: string): Promise<UserRecord | null> {
      const normalizedEmail = email.trim().toLowerCase();
      const result = await db.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1 LIMIT 1`,
        [normalizedEmail],
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async getUserById(id: string): Promise<UserRecord | null> {
      const userId = normalizeRequiredId(id, "user id");
      const result = await db.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async getUserByApiToken(token: string): Promise<UserRecord | null> {
      const trimmed = token.trim();
      if (!trimmed) {
        return null;
      }
      const result = await db.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE api_token = $1 LIMIT 1`,
        [trimmed],
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async getOwnerUser(): Promise<UserRecord | null> {
      const result = await db.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE is_owner = true ORDER BY created_at ASC LIMIT 1`,
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async updateUserSettings(
      userId: string,
      input: UpdateUserSettingsInput,
    ): Promise<UserRecord | null> {
      const validUserId = normalizeRequiredId(userId, "user id");
      const assignments: string[] = [];
      const values: unknown[] = [];

      if (input.name !== undefined) {
        values.push(input.name?.trim() || null);
        assignments.push(`name = $${values.length}`);
      }
      if (input.gemini_api_key_enc !== undefined) {
        values.push(input.gemini_api_key_enc);
        assignments.push(`gemini_api_key_enc = $${values.length}`);
      }
      if (input.api_token !== undefined) {
        values.push(input.api_token);
        assignments.push(`api_token = $${values.length}`);
      }

      if (assignments.length === 0) {
        return this.getUserById(validUserId);
      }

      values.push(validUserId);
      const result = await db.query(
        `UPDATE users
         SET ${assignments.join(", ")}
         WHERE id = $${values.length}
         RETURNING ${USER_COLUMNS}`,
        values,
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async createSession(sessionIdHash: string, userId: string, expiresAtIso: string): Promise<void> {
      await db.query(
        `INSERT INTO sessions (id, user_id, expires_at)
         VALUES ($1, $2, $3)`,
        [sessionIdHash, userId, expiresAtIso],
      );
    },

    async getSessionUser(sessionIdHash: string, nowIso: string): Promise<UserRecord | null> {
      const result = await db.query(
        `SELECT u.id, u.email, u.name, u.password_hash, u.gemini_api_key_enc, u.api_token, u.is_owner, u.created_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.id = $1 AND s.expires_at > $2
         LIMIT 1`,
        [sessionIdHash, nowIso],
      );
      return result.rows[0] ? mapUserRow(result.rows[0]) : null;
    },

    async deleteSession(sessionIdHash: string): Promise<void> {
      await db.query(`DELETE FROM sessions WHERE id = $1`, [sessionIdHash]);
    },

    async claimUnownedDataForUser(userId: string): Promise<void> {
      const validUserId = normalizeRequiredId(userId, "user id");
      await withTransaction(db, async (tx) => {
        await tx.query(`UPDATE accounts SET user_id = $1 WHERE user_id IS NULL`, [validUserId]);
        await tx.query(`UPDATE quotas SET user_id = $1 WHERE user_id IS NULL`, [validUserId]);
        await tx.query(`UPDATE snapshots SET user_id = $1 WHERE user_id IS NULL`, [validUserId]);
      });
    },

    async listAccounts(userId?: string): Promise<AccountRecord[]> {
      const result = userId
        ? await db.query(
            `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
            [userId],
          )
        : await db.query(
            `SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY created_at ASC, id ASC`,
          );
      return result.rows.map(mapAccountRow);
    },

    async listAccountsWithQuotas(userId?: string): Promise<AccountWithQuotas[]> {
      const accountsResult = userId
        ? await db.query(
            `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
            [userId],
          )
        : await db.query(
            `SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY created_at ASC, id ASC`,
          );
      const linksResult = userId
        ? await db.query(
            `SELECT aq.account_id, q.id, q.name, q.type, q.window_minutes, q.remaining_value, q.max_value, q.resets_at, q.notified_at, q.updated_at
             FROM account_quotas aq
             INNER JOIN quotas q ON q.id = aq.quota_id
             INNER JOIN accounts a ON a.id = aq.account_id
             WHERE a.user_id = $1
             ORDER BY q.updated_at DESC, q.id ASC`,
            [userId],
          )
        : await db.query(
            `SELECT aq.account_id, q.id, q.name, q.type, q.window_minutes, q.remaining_value, q.max_value, q.resets_at, q.notified_at, q.updated_at
             FROM account_quotas aq
             INNER JOIN quotas q ON q.id = aq.quota_id
             ORDER BY q.updated_at DESC, q.id ASC`,
          );

      const quotasByAccount = new Map<string, QuotaRecord[]>();
      for (const row of linksResult.rows) {
        const accountId = String(row.account_id);
        const quota = mapQuotaRow(row);
        const list = quotasByAccount.get(accountId);
        if (list) {
          list.push(quota);
        } else {
          quotasByAccount.set(accountId, [quota]);
        }
      }

      return accountsResult.rows.map((row) => {
        const account = mapAccountRow(row);
        return {
          ...account,
          quotas: quotasByAccount.get(account.id) ?? [],
        };
      });
    },

    async getAccountById(id: string, userId?: string): Promise<AccountRecord | null> {
      const accountId = normalizeRequiredId(id, "account id");
      return fetchAccountById(db, accountId, userId);
    },

    async findAccountsByLabel(
      label: string,
      provider?: string,
      userId?: string,
    ): Promise<AccountRecord[]> {
      const normalizedLabel = normalizeRequiredId(label, "account label");
      const normalizedProvider = provider?.trim();
      const conditions = ["lower(label) = lower($1)"];
      const values: unknown[] = [normalizedLabel];

      if (normalizedProvider) {
        values.push(normalizedProvider);
        conditions.push(`lower(provider) = lower($${values.length})`);
      }
      if (userId) {
        values.push(userId);
        conditions.push(`user_id = $${values.length}`);
      }

      const result = await db.query(
        `SELECT ${ACCOUNT_COLUMNS}
         FROM accounts
         WHERE ${conditions.join(" AND ")}
         ORDER BY created_at ASC, id ASC`,
        values,
      );
      return result.rows.map(mapAccountRow);
    },

    async createAccount(input: CreateAccountInput, userId?: string): Promise<AccountRecord> {
      const data = parseOrThrow(createAccountInputSchema, input, "createAccount input");
      const result = userId
        ? await db.query(
            `INSERT INTO accounts (user_id, provider, label, profile_hint, notes)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING ${ACCOUNT_COLUMNS}`,
            [userId, data.provider, data.label, data.profile_hint ?? null, data.notes ?? null],
          )
        : await db.query(
            `INSERT INTO accounts (provider, label, profile_hint, notes)
             VALUES ($1, $2, $3, $4)
             RETURNING ${ACCOUNT_COLUMNS}`,
            [data.provider, data.label, data.profile_hint ?? null, data.notes ?? null],
          );
      return mapAccountRow(result.rows[0]);
    },

    async updateAccount(
      id: string,
      input: UpdateAccountInput,
      userId?: string,
    ): Promise<AccountRecord | null> {
      const accountId = normalizeRequiredId(id, "account id");
      const data = parseOrThrow(updateAccountInputSchema, input, "updateAccount input");

      const assignments: string[] = [];
      const values: unknown[] = [];

      if (data.provider !== undefined) {
        values.push(data.provider);
        assignments.push(`provider = $${values.length}`);
      }
      if (data.label !== undefined) {
        values.push(data.label);
        assignments.push(`label = $${values.length}`);
      }
      if (data.profile_hint !== undefined) {
        values.push(data.profile_hint);
        assignments.push(`profile_hint = $${values.length}`);
      }
      if (data.notes !== undefined) {
        values.push(data.notes);
        assignments.push(`notes = $${values.length}`);
      }

      if (assignments.length === 0) {
        return fetchAccountById(db, accountId, userId);
      }

      values.push(accountId);
      const idParam = `$${values.length}`;
      let whereClause = `id = ${idParam}`;
      if (userId) {
        values.push(userId);
        whereClause += ` AND user_id = $${values.length}`;
      }

      const result = await db.query(
        `UPDATE accounts
         SET ${assignments.join(", ")}
         WHERE ${whereClause}
         RETURNING ${ACCOUNT_COLUMNS}`,
        values,
      );
      return result.rows[0] ? mapAccountRow(result.rows[0]) : null;
    },

    async deleteAccount(id: string, userId?: string): Promise<DeleteAccountResult> {
      const accountId = normalizeRequiredId(id, "account id");

      return withTransaction(db, async (tx) => {
        const deletedAccountResult = userId
          ? await tx.query(
              `DELETE FROM accounts WHERE id = $1 AND user_id = $2 RETURNING id`,
              [accountId, userId],
            )
          : await tx.query(
              `DELETE FROM accounts WHERE id = $1 RETURNING id`,
              [accountId],
            );
        if (deletedAccountResult.rows.length === 0) {
          return { deleted: false, deletedQuotaIds: [] };
        }

        const unsharedResult = await tx.query(
          userId
            ? `SELECT q.id AS quota_id
               FROM quotas q
               WHERE q.user_id = $1
                 AND NOT EXISTS (
                   SELECT 1 FROM account_quotas aq WHERE aq.quota_id = q.id
                 )`
            : `SELECT q.id AS quota_id
               FROM quotas q
               WHERE NOT EXISTS (
                 SELECT 1 FROM account_quotas aq WHERE aq.quota_id = q.id
               )`,
          userId ? [userId] : [],
        );

        const unsharedQuotaIds = unsharedResult.rows.map((row) => String(row.quota_id));

        if (unsharedQuotaIds.length > 0) {
          await tx.query(
            `DELETE FROM quotas WHERE id = ANY($1::text[])`,
            [unsharedQuotaIds],
          );
        }

        return { deleted: true, deletedQuotaIds: unsharedQuotaIds };
      });
    },

    async listQuotas(userId?: string): Promise<QuotaWithAccountIds[]> {
      const [quotasResult, accountIdsMap] = await Promise.all([
        userId
          ? db.query(
              `SELECT ${QUOTA_COLUMNS} FROM quotas WHERE user_id = $1 ORDER BY updated_at DESC, id ASC`,
              [userId],
            )
          : db.query(`SELECT ${QUOTA_COLUMNS} FROM quotas ORDER BY updated_at DESC, id ASC`),
        fetchQuotaAccountIdsMap(db),
      ]);

      return quotasResult.rows.map((row) => {
        const quota = mapQuotaRow(row);
        return {
          ...quota,
          account_ids: accountIdsMap.get(quota.id) ?? [],
        };
      });
    },

    async getQuotaById(id: string, userId?: string): Promise<QuotaWithAccountIds | null> {
      const quotaId = normalizeRequiredId(id, "quota id");
      const [quotaResult, accountIdsMap] = await Promise.all([
        userId
          ? db.query(
              `SELECT ${QUOTA_COLUMNS} FROM quotas WHERE id = $1 AND user_id = $2`,
              [quotaId, userId],
            )
          : db.query(`SELECT ${QUOTA_COLUMNS} FROM quotas WHERE id = $1`, [quotaId]),
        fetchQuotaAccountIdsMap(db, quotaId),
      ]);

      if (!quotaResult.rows[0]) {
        return null;
      }

      const quota = mapQuotaRow(quotaResult.rows[0]);
      return {
        ...quota,
        account_ids: accountIdsMap.get(quota.id) ?? [],
      };
    },

    async createQuota(input: CreateQuotaInput, userId?: string): Promise<QuotaWithAccountIds> {
      const data = parseOrThrow(createQuotaInputSchema, input, "createQuota input");
      const uniqueAccountIds = Array.from(new Set(data.account_ids ?? []));
      const windowMinutes =
        data.window_minutes !== undefined
          ? data.window_minutes
          : data.type === "rolling"
            ? DEFAULT_ROLLING_WINDOW_MINUTES
            : null;
      const nowIso = new Date().toISOString();

      return withTransaction(db, async (tx) => {
        const quotaResult = userId
          ? await tx.query(
              `INSERT INTO quotas (user_id, name, type, window_minutes, remaining_value, max_value, resets_at, notified_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               RETURNING ${QUOTA_COLUMNS}`,
              [
                userId,
                data.name,
                data.type,
                windowMinutes,
                data.remaining_value,
                data.max_value,
                toNullableUtcIso(data.resets_at),
                toNullableUtcIso(data.notified_at),
                nowIso,
              ],
            )
          : await tx.query(
              `INSERT INTO quotas (name, type, window_minutes, remaining_value, max_value, resets_at, notified_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               RETURNING ${QUOTA_COLUMNS}`,
              [
                data.name,
                data.type,
                windowMinutes,
                data.remaining_value,
                data.max_value,
                toNullableUtcIso(data.resets_at),
                toNullableUtcIso(data.notified_at),
                nowIso,
              ],
            );

        const quota = mapQuotaRow(quotaResult.rows[0]);

        for (const accountId of uniqueAccountIds) {
          await tx.query(
            `INSERT INTO account_quotas (account_id, quota_id)
             VALUES ($1, $2)
             ON CONFLICT (account_id, quota_id) DO NOTHING`,
            [accountId, quota.id],
          );
        }

        return {
          ...quota,
          account_ids: uniqueAccountIds,
        };
      });
    },

    async updateQuota(
      id: string,
      input: UpdateQuotaInput,
      userId?: string,
    ): Promise<QuotaRecord | null> {
      const quotaId = normalizeRequiredId(id, "quota id");
      const data = parseOrThrow(updateQuotaInputSchema, input, "updateQuota input");

      const assignments: string[] = [];
      const values: unknown[] = [];

      if (data.name !== undefined) {
        values.push(data.name);
        assignments.push(`name = $${values.length}`);
      }
      if (data.type !== undefined) {
        values.push(data.type);
        assignments.push(`type = $${values.length}`);
      }
      if (data.window_minutes !== undefined) {
        values.push(data.window_minutes);
        assignments.push(`window_minutes = $${values.length}`);
      }
      if (data.remaining_value !== undefined) {
        values.push(data.remaining_value);
        assignments.push(`remaining_value = $${values.length}`);
      }
      if (data.max_value !== undefined) {
        values.push(data.max_value);
        assignments.push(`max_value = $${values.length}`);
      }
      if (data.resets_at !== undefined) {
        values.push(toNullableUtcIso(data.resets_at));
        assignments.push(`resets_at = $${values.length}`);
      }
      if (data.notified_at !== undefined) {
        values.push(toNullableUtcIso(data.notified_at));
        assignments.push(`notified_at = $${values.length}`);
      }

      const updatedAtIso = data.updated_at ? toUtcIso(data.updated_at) : new Date().toISOString();
      values.push(updatedAtIso);
      assignments.push(`updated_at = $${values.length}`);

      values.push(quotaId);
      let whereClause = `id = $${values.length}`;
      if (userId) {
        values.push(userId);
        whereClause += ` AND user_id = $${values.length}`;
      }

      const result = await db.query(
        `UPDATE quotas
         SET ${assignments.join(", ")}
         WHERE ${whereClause}
         RETURNING ${QUOTA_COLUMNS}`,
        values,
      );

      return result.rows[0] ? mapQuotaRow(result.rows[0]) : null;
    },

    async deleteQuota(id: string, userId?: string): Promise<boolean> {
      const quotaId = normalizeRequiredId(id, "quota id");
      const result = userId
        ? await db.query(
            `DELETE FROM quotas WHERE id = $1 AND user_id = $2 RETURNING id`,
            [quotaId, userId],
          )
        : await db.query(
            `DELETE FROM quotas WHERE id = $1 RETURNING id`,
            [quotaId],
          );
      return result.rows.length > 0;
    },

    async linkAccountToQuota(accountId: string, quotaId: string): Promise<LinkQuotaResult> {
      const validAccountId = normalizeRequiredId(accountId, "account id");
      const validQuotaId = normalizeRequiredId(quotaId, "quota id");

      const result = await db.query(
        `INSERT INTO account_quotas (account_id, quota_id)
         VALUES ($1, $2)
         ON CONFLICT (account_id, quota_id) DO NOTHING
         RETURNING account_id`,
        [validAccountId, validQuotaId],
      );

      return {
        linked: true,
        created: result.rows.length > 0,
      };
    },

    async unlinkAccountFromQuota(accountId: string, quotaId: string): Promise<boolean> {
      const validAccountId = normalizeRequiredId(accountId, "account id");
      const validQuotaId = normalizeRequiredId(quotaId, "quota id");

      const result = await db.query(
        `DELETE FROM account_quotas
         WHERE account_id = $1 AND quota_id = $2
         RETURNING quota_id`,
        [validAccountId, validQuotaId],
      );

      return result.rows.length > 0;
    },

    async listQuotaAccountIds(quotaId: string): Promise<string[]> {
      const validQuotaId = normalizeRequiredId(quotaId, "quota id");
      const result = await db.query(
        `SELECT account_id
         FROM account_quotas
         WHERE quota_id = $1
         ORDER BY account_id ASC`,
        [validQuotaId],
      );
      return result.rows.map((row) => String(row.account_id));
    },

    async updateQuotaNotifiedAt(
      quotaId: string,
      notifiedAt: TimestampInput,
    ): Promise<QuotaRecord | null> {
      const validQuotaId = normalizeRequiredId(quotaId, "quota id");
      const validated = parseOrThrow(timestampValueSchema, notifiedAt ?? null, "notified_at");
      const notifiedIso = toNullableUtcIso(validated);
      const updatedAtIso = new Date().toISOString();

      const result = await db.query(
        `UPDATE quotas
         SET notified_at = $2, updated_at = $3
         WHERE id = $1
         RETURNING ${QUOTA_COLUMNS}`,
        [validQuotaId, notifiedIso, updatedAtIso],
      );
      return result.rows[0] ? mapQuotaRow(result.rows[0]) : null;
    },

    async claimQuotaResetNotification(
      quotaId: string,
      notifiedAt: string | Date,
      userId?: string,
    ): Promise<QuotaRecord | null> {
      const validQuotaId = normalizeRequiredId(quotaId, "quota id");
      const validated = parseOrThrow(requiredTimestampSchema, notifiedAt, "notifiedAt");
      const notifiedIso = toUtcIso(validated);

      const result = userId
        ? await db.query(
            `UPDATE quotas
             SET notified_at = $2, updated_at = $2
             WHERE id = $1
               AND user_id = $3
               AND (
                 notified_at IS NULL
                 OR (resets_at IS NOT NULL AND notified_at < resets_at)
               )
             RETURNING ${QUOTA_COLUMNS}`,
            [validQuotaId, notifiedIso, userId],
          )
        : await db.query(
            `UPDATE quotas
             SET notified_at = $2, updated_at = $2
             WHERE id = $1
               AND (
                 notified_at IS NULL
                 OR (resets_at IS NOT NULL AND notified_at < resets_at)
               )
             RETURNING ${QUOTA_COLUMNS}`,
            [validQuotaId, notifiedIso],
          );

      return result.rows[0] ? mapQuotaRow(result.rows[0]) : null;
    },

    async recordSnapshot(input: RecordSnapshotInput, userId?: string): Promise<SnapshotRecord> {
      const data = parseOrThrow(recordSnapshotInputSchema, input, "recordSnapshot input");
      const loggedAtIso = data.logged_at ? toUtcIso(data.logged_at) : new Date().toISOString();
      const rawJsonText =
        data.raw_parsed_json !== undefined && data.raw_parsed_json !== null
          ? JSON.stringify(data.raw_parsed_json)
          : null;

      const result = userId
        ? await db.query(
            `INSERT INTO snapshots (user_id, quota_id, account_id, source, remaining_value, resets_at, raw_parsed_json, logged_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
             RETURNING ${SNAPSHOT_COLUMNS}`,
            [
              userId,
              data.quota_id,
              data.account_id ?? null,
              data.source,
              data.remaining_value,
              toNullableUtcIso(data.resets_at),
              rawJsonText,
              loggedAtIso,
            ],
          )
        : await db.query(
            `INSERT INTO snapshots (quota_id, account_id, source, remaining_value, resets_at, raw_parsed_json, logged_at)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
             RETURNING ${SNAPSHOT_COLUMNS}`,
            [
              data.quota_id,
              data.account_id ?? null,
              data.source,
              data.remaining_value,
              toNullableUtcIso(data.resets_at),
              rawJsonText,
              loggedAtIso,
            ],
          );

      return mapSnapshotRow(result.rows[0]);
    },

    async recordQuotaUpdateWithSnapshot(
      input: RecordQuotaUpdateWithSnapshotInput,
      userId?: string,
    ): Promise<{ quota: QuotaRecord; snapshot: SnapshotRecord } | null> {
      const data = parseOrThrow(
        recordQuotaUpdateWithSnapshotInputSchema,
        input,
        "recordQuotaUpdateWithSnapshot input",
      );
      const timestampIso = data.logged_at ? toUtcIso(data.logged_at) : new Date().toISOString();
      const resetsAtIso =
        data.resets_at !== undefined ? toNullableUtcIso(data.resets_at) : undefined;
      const rawJsonText =
        data.raw_parsed_json !== undefined && data.raw_parsed_json !== null
          ? JSON.stringify(data.raw_parsed_json)
          : null;

      return withTransaction(db, async (tx) => {
        const assignments: string[] = [];
        const values: unknown[] = [];

        values.push(data.remaining_value);
        assignments.push(`remaining_value = $${values.length}`);

        if (data.max_value !== undefined) {
          values.push(data.max_value);
          assignments.push(`max_value = $${values.length}`);
        }
        if (resetsAtIso !== undefined) {
          values.push(resetsAtIso);
          assignments.push(`resets_at = $${values.length}`);
        }
        if (data.clear_notified_at) {
          assignments.push(`notified_at = NULL`);
        } else if (data.notified_at !== undefined) {
          values.push(toNullableUtcIso(data.notified_at));
          assignments.push(`notified_at = $${values.length}`);
        }

        values.push(timestampIso);
        assignments.push(`updated_at = $${values.length}`);

        values.push(data.quota_id);
        let whereClause = `id = $${values.length}`;
        if (userId) {
          values.push(userId);
          whereClause += ` AND user_id = $${values.length}`;
        }

        const quotaResult = await tx.query(
          `UPDATE quotas
           SET ${assignments.join(", ")}
           WHERE ${whereClause}
           RETURNING ${QUOTA_COLUMNS}`,
          values,
        );

        if (!quotaResult.rows[0]) {
          return null;
        }

        const updatedQuota = mapQuotaRow(quotaResult.rows[0]);
        const snapshotResult = userId
          ? await tx.query(
              `INSERT INTO snapshots (user_id, quota_id, account_id, source, remaining_value, resets_at, raw_parsed_json, logged_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
               RETURNING ${SNAPSHOT_COLUMNS}`,
              [
                userId,
                data.quota_id,
                data.account_id ?? null,
                data.source,
                data.remaining_value,
                resetsAtIso !== undefined ? resetsAtIso : updatedQuota.resets_at,
                rawJsonText,
                timestampIso,
              ],
            )
          : await tx.query(
              `INSERT INTO snapshots (quota_id, account_id, source, remaining_value, resets_at, raw_parsed_json, logged_at)
               VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
               RETURNING ${SNAPSHOT_COLUMNS}`,
              [
                data.quota_id,
                data.account_id ?? null,
                data.source,
                data.remaining_value,
                resetsAtIso !== undefined ? resetsAtIso : updatedQuota.resets_at,
                rawJsonText,
                timestampIso,
              ],
            );

        return {
          quota: updatedQuota,
          snapshot: mapSnapshotRow(snapshotResult.rows[0]),
        };
      });
    },

    async listSnapshots(
      filter: ListSnapshotsFilter = {},
      userId?: string,
    ): Promise<SnapshotHistoryEntry[]> {
      const parsedFilter = parseOrThrow(listSnapshotsFilterSchema, filter, "listSnapshots filter");
      const conditions: string[] = [];
      const values: unknown[] = [];

      if (userId) {
        values.push(userId);
        conditions.push(`s.user_id = $${values.length}`);
      }
      if (parsedFilter.accountId !== undefined) {
        values.push(parsedFilter.accountId);
        conditions.push(`s.account_id = $${values.length}`);
      }
      if (parsedFilter.quotaId !== undefined) {
        values.push(parsedFilter.quotaId);
        conditions.push(`s.quota_id = $${values.length}`);
      }
      if (parsedFilter.source !== undefined) {
        values.push(parsedFilter.source);
        conditions.push(`s.source = $${values.length}`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const limit = parsedFilter.limit ?? 100;
      const offset = parsedFilter.offset ?? 0;

      values.push(limit);
      const limitParam = `$${values.length}`;
      values.push(offset);
      const offsetParam = `$${values.length}`;

      const result = await db.query(
        `SELECT
           s.id,
           s.quota_id,
           s.account_id,
           s.source,
           s.remaining_value,
           s.resets_at,
           s.raw_parsed_json,
           s.logged_at,
           q.name AS quota_name,
           q.type AS quota_type,
           a.provider AS account_provider,
           a.label AS account_label
         FROM snapshots s
         LEFT JOIN quotas q ON q.id = s.quota_id
         LEFT JOIN accounts a ON a.id = s.account_id
         ${whereClause}
         ORDER BY s.logged_at DESC, s.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        values,
      );

      return result.rows.map(mapSnapshotHistoryRow);
    },
  };
}

export type QuqooRepository = ReturnType<typeof createRepository>;

/**
 * Returns a repository backed by the shared PostgreSQL pool from `DATABASE_URL`.
 */
export function getRepository(): QuqooRepository {
  return createRepository(getPool());
}
