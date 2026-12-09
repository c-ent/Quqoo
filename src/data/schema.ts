// Server-only idempotent PostgreSQL DDL schema helper.

import type { DbPoolLike, QueryExecutor } from "./db";

export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY DEFAULT concat(
      to_char(now() AT TIME ZONE 'utc', 'YYYYMMDDHH24MISSMS'),
      '-',
      gen_random_uuid()::text
    ),
    email TEXT NOT NULL UNIQUE,
    name TEXT,
    password_hash TEXT NOT NULL,
    gemini_api_key_enc TEXT,
    api_token TEXT NOT NULL UNIQUE,
    is_owner BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY DEFAULT concat(
      to_char(now() AT TIME ZONE 'utc', 'YYYYMMDDHH24MISSMS'),
      '-',
      gen_random_uuid()::text
    ),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    label TEXT NOT NULL,
    profile_hint TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS quotas (
    id TEXT PRIMARY KEY DEFAULT concat(
      to_char(now() AT TIME ZONE 'utc', 'YYYYMMDDHH24MISSMS'),
      '-',
      gen_random_uuid()::text
    ),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('rolling', 'weekly', 'credits')),
    window_minutes INTEGER CHECK (window_minutes IS NULL OR window_minutes > 0),
    remaining_value DOUBLE PRECISION NOT NULL CHECK (remaining_value >= 0),
    max_value DOUBLE PRECISION NOT NULL CHECK (max_value >= 0),
    resets_at TIMESTAMPTZ,
    notified_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS account_quotas (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    quota_id TEXT NOT NULL REFERENCES quotas(id) ON DELETE CASCADE,
    PRIMARY KEY (account_id, quota_id)
  )`,
  `CREATE TABLE IF NOT EXISTS snapshots (
    id TEXT PRIMARY KEY DEFAULT concat(
      to_char(now() AT TIME ZONE 'utc', 'YYYYMMDDHH24MISSMS'),
      '-',
      gen_random_uuid()::text
    ),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    quota_id TEXT NOT NULL REFERENCES quotas(id) ON DELETE CASCADE,
    account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    source TEXT NOT NULL CHECK (source IN ('screenshot', 'manual', 'webhook')),
    remaining_value DOUBLE PRECISION NOT NULL CHECK (remaining_value >= 0),
    resets_at TIMESTAMPTZ,
    raw_parsed_json JSONB,
    logged_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE`,
  `ALTER TABLE quotas ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE`,
  `ALTER TABLE snapshots ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE`,
  `CREATE INDEX IF NOT EXISTS users_email_lower_idx
    ON users (lower(email))`,
  `CREATE INDEX IF NOT EXISTS sessions_user_id_idx
    ON sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx
    ON sessions (expires_at)`,
  `CREATE INDEX IF NOT EXISTS accounts_user_id_idx
    ON accounts (user_id)`,
  `CREATE INDEX IF NOT EXISTS quotas_user_id_idx
    ON quotas (user_id)`,
  `CREATE INDEX IF NOT EXISTS snapshots_user_id_idx
    ON snapshots (user_id)`,
  `CREATE INDEX IF NOT EXISTS accounts_provider_label_idx
    ON accounts (provider, label)`,
  `CREATE INDEX IF NOT EXISTS accounts_label_lower_idx
    ON accounts (lower(label))`,
  `CREATE INDEX IF NOT EXISTS account_quotas_quota_id_idx
    ON account_quotas (quota_id)`,
  `CREATE INDEX IF NOT EXISTS snapshots_quota_logged_at_idx
    ON snapshots (quota_id, logged_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS snapshots_account_logged_at_idx
    ON snapshots (account_id, logged_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS snapshots_logged_at_idx
    ON snapshots (logged_at DESC, id DESC)`,
];

export const SCHEMA_SQL = `${SCHEMA_STATEMENTS.join(";\n\n")};`;

const initializedPools = new WeakMap<DbPoolLike, Promise<void>>();

/**
 * Reports whether runtime DDL initialization is disabled via `SKIP_SCHEMA_INIT`.
 */
export function isSchemaInitSkipped(): boolean {
  const value = process.env.SKIP_SCHEMA_INIT?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function isMultipleCommandsError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = "code" in error ? error.code : undefined;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return code === "42601" && message.toLowerCase().includes("multiple commands");
}

/**
 * Executes all idempotent DDL statements in a single round-trip when supported by the executor,
 * falling back to sequential statement execution when prepared-statement parsing rejects multi-command SQL.
 */
export async function ensureSchema(db: QueryExecutor): Promise<void> {
  if (typeof db.queryBatch === "function") {
    await db.queryBatch(SCHEMA_STATEMENTS);
    return;
  }

  try {
    await db.query(SCHEMA_SQL);
  } catch (error) {
    if (!isMultipleCommandsError(error)) {
      throw error;
    }
    for (const statement of SCHEMA_STATEMENTS) {
      await db.query(statement);
    }
  }
}

/**
 * Runs `ensureSchema` once per pool instance and shares the in-flight promise across callers.
 * Set `SKIP_SCHEMA_INIT=true` in production once the schema is provisioned to avoid cold-start DDL.
 */
export function ensureSchemaOnce(db: DbPoolLike): Promise<void> {
  if (isSchemaInitSkipped()) {
    return Promise.resolve();
  }

  const existing = initializedPools.get(db);
  if (existing) {
    return existing;
  }

  const initPromise = ensureSchema(db).catch((error) => {
    initializedPools.delete(db);
    throw error;
  });
  initializedPools.set(db, initPromise);
  return initPromise;
}
