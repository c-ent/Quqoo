import { neonConfig } from "@neondatabase/serverless";
import { describe, expect, it, vi } from "vitest";
import { projectQuota } from "@/domain/quota";
import {
  closePool,
  getPool,
  isNeonConnectionString,
  withTransaction,
  type DbPoolLike,
  type PoolClientLike,
  type QueryResultLike,
} from "./db";
import {
  RepositoryValidationError,
  createRepository,
  type AccountRecord,
  type QuotaRecord,
  type SnapshotRecord,
} from "./repository";
import { SCHEMA_SQL, SCHEMA_STATEMENTS, ensureSchema, ensureSchemaOnce } from "./schema";

interface DbState {
  accounts: Map<string, AccountRecord>;
  quotas: Map<string, QuotaRecord>;
  accountQuotas: Set<string>;
  snapshots: Map<string, SnapshotRecord>;
  seq: number;
}

function linkKey(accountId: string, quotaId: string): string {
  return `${accountId}::${quotaId}`;
}

function cloneState(state: DbState): DbState {
  return {
    accounts: new Map(
      Array.from(state.accounts.entries(), ([k, v]) => [k, { ...v }]),
    ),
    quotas: new Map(
      Array.from(state.quotas.entries(), ([k, v]) => [k, { ...v }]),
    ),
    accountQuotas: new Set(state.accountQuotas),
    snapshots: new Map(
      Array.from(state.snapshots.entries(), ([k, v]) => [
        k,
        {
          ...v,
          raw_parsed_json: v.raw_parsed_json ? { ...v.raw_parsed_json } : null,
        },
      ]),
    ),
    seq: state.seq,
  };
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

/**
 * Deterministic in-memory relational test double for PostgreSQL queries and transactions.
 */
function createInMemoryPgPool(): DbPoolLike & {
  executedSql: string[];
  state: DbState;
} {
  let activeState: DbState = {
    accounts: new Map(),
    quotas: new Map(),
    accountQuotas: new Set(),
    snapshots: new Map(),
    seq: 0,
  };
  let txSnapshot: DbState | null = null;
  const executedSql: string[] = [];

  function nextId(prefix: string): string {
    activeState.seq += 1;
    return `${prefix}-${String(activeState.seq).padStart(4, "0")}`;
  }

  function nextTimestamp(): string {
    const baseMs = Date.UTC(2026, 11, 7, 12, 0, 0);
    return new Date(baseMs + activeState.seq * 1000).toISOString();
  }

  async function runQuery<T = Record<string, unknown>>(
    rawSql: string,
    params: readonly unknown[] = [],
  ): Promise<QueryResultLike<T>> {
    const sql = normalizeSql(rawSql);
    executedSql.push(sql);

    if (sql === "BEGIN") {
      txSnapshot = cloneState(activeState);
      return { rows: [], rowCount: 0 };
    }
    if (sql === "COMMIT") {
      txSnapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (sql === "ROLLBACK") {
      if (txSnapshot) {
        activeState = txSnapshot;
        txSnapshot = null;
      }
      return { rows: [], rowCount: 0 };
    }

    if (
      sql.startsWith("CREATE TABLE") ||
      sql.startsWith("CREATE INDEX") ||
      sql.startsWith("ALTER TABLE")
    ) {
      return { rows: [], rowCount: 0 };
    }

    // Accounts
    if (sql.startsWith("INSERT INTO accounts")) {
      const [provider, label, profileHint, notes] = params as [
        string,
        string,
        string | null,
        string | null,
      ];
      const id = nextId("acc");
      const record: AccountRecord = {
        id,
        provider,
        label,
        profile_hint: profileHint,
        notes,
        created_at: nextTimestamp(),
      };
      activeState.accounts.set(id, record);
      return { rows: [{ ...record }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("SELECT id, provider, label, profile_hint, notes, created_at FROM accounts")) {
      const all = Array.from(activeState.accounts.values()).sort((a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      );
      if (sql.includes("WHERE id = $1")) {
        const match = activeState.accounts.get(String(params[0]));
        return { rows: match ? ([{ ...match }] as T[]) : [], rowCount: match ? 1 : 0 };
      }
      if (sql.includes("WHERE lower(label) = lower($1) AND lower(provider) = lower($2)")) {
        const label = String(params[0]).toLowerCase();
        const provider = String(params[1]).toLowerCase();
        const rows = all
          .filter((a) => a.label.toLowerCase() === label && a.provider.toLowerCase() === provider)
          .map((a) => ({ ...a }) as T);
        return { rows, rowCount: rows.length };
      }
      if (sql.includes("WHERE lower(label) = lower($1)")) {
        const label = String(params[0]).toLowerCase();
        const rows = all
          .filter((a) => a.label.toLowerCase() === label)
          .map((a) => ({ ...a }) as T);
        return { rows, rowCount: rows.length };
      }
      const rows = all.map((a) => ({ ...a }) as T);
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("UPDATE accounts SET")) {
      const id = String(params[params.length - 1]);
      const existing = activeState.accounts.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 };
      }
      const setClause = sql.slice(sql.indexOf("SET ") + 4, sql.indexOf(" WHERE "));
      const assignments = setClause.split(",").map((part) => part.trim());
      const updated = { ...existing };
      for (const assignment of assignments) {
        const [col, placeholder] = assignment.split("=").map((part) => part.trim());
        const idx = Number(placeholder.slice(1)) - 1;
        const val = params[idx];
        if (col === "provider") updated.provider = String(val);
        if (col === "label") updated.label = String(val);
        if (col === "profile_hint") updated.profile_hint = val === null ? null : String(val);
        if (col === "notes") updated.notes = val === null ? null : String(val);
      }
      activeState.accounts.set(id, updated);
      return { rows: [{ ...updated }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM accounts WHERE id = $1")) {
      const id = String(params[0]);
      if (!activeState.accounts.has(id)) {
        return { rows: [], rowCount: 0 };
      }
      activeState.accounts.delete(id);
      for (const key of Array.from(activeState.accountQuotas)) {
        if (key.startsWith(`${id}::`)) {
          activeState.accountQuotas.delete(key);
        }
      }
      for (const [snapId, snap] of activeState.snapshots.entries()) {
        if (snap.account_id === id) {
          activeState.snapshots.set(snapId, { ...snap, account_id: null });
        }
      }
      return { rows: [{ id }] as T[], rowCount: 1 };
    }

    // Account-Quotas join queries
    if (sql.includes("FROM quotas q WHERE NOT EXISTS")) {
      const linkedQuotaIds = new Set(
        Array.from(activeState.accountQuotas).map((key) => key.split("::")[1]),
      );
      const unshared = Array.from(activeState.quotas.keys())
        .filter((qId) => !linkedQuotaIds.has(qId))
        .map((qId) => ({ quota_id: qId }) as T);
      return { rows: unshared, rowCount: unshared.length };
    }

    if (sql.startsWith("SELECT aq.account_id, q.id, q.name")) {
      const rows = Array.from(activeState.accountQuotas)
        .map((key) => {
          const [accountId, quotaId] = key.split("::");
          const quota = activeState.quotas.get(quotaId);
          return quota ? { account_id: accountId, ...quota } : null;
        })
        .filter((row): row is NonNullable<typeof row> => row !== null)
        .sort(
          (a, b) =>
            b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
        ) as T[];
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("SELECT account_id, quota_id FROM account_quotas")) {
      const filterQuotaId = sql.includes("WHERE quota_id = $1") ? String(params[0]) : null;
      const rows = Array.from(activeState.accountQuotas)
        .map((key) => {
          const [account_id, quota_id] = key.split("::");
          return { account_id, quota_id };
        })
        .filter((row) => (filterQuotaId ? row.quota_id === filterQuotaId : true))
        .sort((a, b) => a.account_id.localeCompare(b.account_id)) as T[];
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("SELECT account_id FROM account_quotas WHERE quota_id = $1")) {
      const quotaId = String(params[0]);
      const rows = Array.from(activeState.accountQuotas)
        .map((key) => {
          const [account_id, qId] = key.split("::");
          return { account_id, qId };
        })
        .filter((row) => row.qId === quotaId)
        .sort((a, b) => a.account_id.localeCompare(b.account_id))
        .map((row) => ({ account_id: row.account_id }) as T);
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO account_quotas")) {
      const accountId = String(params[0]);
      const quotaId = String(params[1]);
      if (!activeState.accounts.has(accountId)) {
        throw new Error(`insert or update on table "account_quotas" violates foreign key constraint (account ${accountId})`);
      }
      if (!activeState.quotas.has(quotaId)) {
        throw new Error(`insert or update on table "account_quotas" violates foreign key constraint (quota ${quotaId})`);
      }
      const key = linkKey(accountId, quotaId);
      if (activeState.accountQuotas.has(key)) {
        return { rows: [], rowCount: 0 };
      }
      activeState.accountQuotas.add(key);
      return { rows: [{ account_id: accountId }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM account_quotas WHERE account_id = $1 AND quota_id = $2")) {
      const accountId = String(params[0]);
      const quotaId = String(params[1]);
      const key = linkKey(accountId, quotaId);
      if (!activeState.accountQuotas.has(key)) {
        return { rows: [], rowCount: 0 };
      }
      activeState.accountQuotas.delete(key);
      return { rows: [{ quota_id: quotaId }] as T[], rowCount: 1 };
    }

    // Quotas
    if (sql.startsWith("INSERT INTO quotas")) {
      const [name, type, windowMinutes, remainingValue, maxValue, resetsAt, notifiedAt, updatedAt] =
        params as [
          string,
          QuotaRecord["type"],
          number | null,
          number,
          number,
          string | null,
          string | null,
          string,
        ];
      const id = nextId("quota");
      const record: QuotaRecord = {
        id,
        name,
        type,
        window_minutes: windowMinutes,
        remaining_value: remainingValue,
        max_value: maxValue,
        resets_at: resetsAt,
        notified_at: notifiedAt,
        updated_at: updatedAt,
      };
      activeState.quotas.set(id, record);
      return { rows: [{ ...record }] as T[], rowCount: 1 };
    }

    if (
      sql.startsWith(
        "SELECT id, name, type, window_minutes, remaining_value, max_value, resets_at, notified_at, updated_at FROM quotas",
      )
    ) {
      if (sql.includes("WHERE id = $1")) {
        const match = activeState.quotas.get(String(params[0]));
        return { rows: match ? ([{ ...match }] as T[]) : [], rowCount: match ? 1 : 0 };
      }
      const rows = Array.from(activeState.quotas.values())
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id))
        .map((q) => ({ ...q }) as T);
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith("UPDATE quotas SET notified_at = $2, updated_at = $2 WHERE id = $1 AND")) {
      const id = String(params[0]);
      const notifiedAt = String(params[1]);
      const existing = activeState.quotas.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 };
      }
      const eligible =
        existing.notified_at === null ||
        (existing.resets_at !== null &&
          new Date(existing.notified_at).getTime() < new Date(existing.resets_at).getTime());
      if (!eligible) {
        return { rows: [], rowCount: 0 };
      }
      const updated: QuotaRecord = {
        ...existing,
        notified_at: notifiedAt,
        updated_at: notifiedAt,
      };
      activeState.quotas.set(id, updated);
      return { rows: [{ ...updated }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("UPDATE quotas SET notified_at = $2, updated_at = $3 WHERE id = $1")) {
      const id = String(params[0]);
      const notifiedAt = params[1] === null ? null : String(params[1]);
      const updatedAt = String(params[2]);
      const existing = activeState.quotas.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 };
      }
      const updated: QuotaRecord = {
        ...existing,
        notified_at: notifiedAt,
        updated_at: updatedAt,
      };
      activeState.quotas.set(id, updated);
      return { rows: [{ ...updated }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("UPDATE quotas SET")) {
      const id = String(params[params.length - 1]);
      const existing = activeState.quotas.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 };
      }
      const setClause = sql.slice(sql.indexOf("SET ") + 4, sql.indexOf(" WHERE "));
      const assignments = setClause.split(",").map((part) => part.trim());
      const updated = { ...existing };
      for (const assignment of assignments) {
        const [col, expr] = assignment.split("=").map((part) => part.trim());
        if (col === "notified_at" && expr === "NULL") {
          updated.notified_at = null;
          continue;
        }
        const idx = Number(expr.slice(1)) - 1;
        const val = params[idx];
        if (col === "name") updated.name = String(val);
        if (col === "type") updated.type = val as QuotaRecord["type"];
        if (col === "window_minutes") updated.window_minutes = val === null ? null : Number(val);
        if (col === "remaining_value") updated.remaining_value = Number(val);
        if (col === "max_value") updated.max_value = Number(val);
        if (col === "resets_at") updated.resets_at = val === null ? null : String(val);
        if (col === "notified_at") updated.notified_at = val === null ? null : String(val);
        if (col === "updated_at") updated.updated_at = String(val);
      }
      activeState.quotas.set(id, updated);
      return { rows: [{ ...updated }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("DELETE FROM quotas WHERE id = ANY($1::text[])")) {
      const ids = params[0] as string[];
      for (const id of ids) {
        activeState.quotas.delete(id);
        for (const key of Array.from(activeState.accountQuotas)) {
          if (key.endsWith(`::${id}`)) {
            activeState.accountQuotas.delete(key);
          }
        }
        for (const [snapId, snap] of activeState.snapshots.entries()) {
          if (snap.quota_id === id) {
            activeState.snapshots.delete(snapId);
          }
        }
      }
      return { rows: [], rowCount: ids.length };
    }

    if (sql.startsWith("DELETE FROM quotas WHERE id = $1")) {
      const id = String(params[0]);
      if (!activeState.quotas.has(id)) {
        return { rows: [], rowCount: 0 };
      }
      activeState.quotas.delete(id);
      for (const key of Array.from(activeState.accountQuotas)) {
        if (key.endsWith(`::${id}`)) {
          activeState.accountQuotas.delete(key);
        }
      }
      for (const [snapId, snap] of activeState.snapshots.entries()) {
        if (snap.quota_id === id) {
          activeState.snapshots.delete(snapId);
        }
      }
      return { rows: [{ id }] as T[], rowCount: 1 };
    }

    // Snapshots
    if (sql.startsWith("INSERT INTO snapshots")) {
      const [quotaId, accountId, source, remainingValue, resetsAt, rawJsonText, loggedAt] =
        params as [
          string,
          string | null,
          SnapshotRecord["source"],
          number,
          string | null,
          string | null,
          string,
        ];
      if (!activeState.quotas.has(quotaId)) {
        throw new Error(`insert on table "snapshots" violates foreign key constraint (quota ${quotaId})`);
      }
      if (accountId !== null && !activeState.accounts.has(accountId)) {
        throw new Error(`insert on table "snapshots" violates foreign key constraint (account ${accountId})`);
      }
      const id = nextId("snap");
      const record: SnapshotRecord = {
        id,
        quota_id: quotaId,
        account_id: accountId,
        source,
        remaining_value: remainingValue,
        resets_at: resetsAt,
        raw_parsed_json: rawJsonText ? (JSON.parse(rawJsonText) as Record<string, unknown>) : null,
        logged_at: loggedAt,
      };
      activeState.snapshots.set(id, record);
      return { rows: [{ ...record }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("SELECT s.id, s.quota_id, s.account_id, s.source")) {
      let items = Array.from(activeState.snapshots.values());

      const whereIdx = sql.indexOf(" WHERE ");
      const orderIdx = sql.indexOf(" ORDER BY ");
      if (whereIdx !== -1) {
        const whereClause = sql.slice(whereIdx + 7, orderIdx);
        const clauses = whereClause.split(" AND ").map((part) => part.trim());
        for (const clause of clauses) {
          const [col, placeholder] = clause.split("=").map((part) => part.trim());
          const idx = Number(placeholder.slice(1)) - 1;
          const val = params[idx];
          if (col === "s.account_id") items = items.filter((item) => item.account_id === val);
          if (col === "s.quota_id") items = items.filter((item) => item.quota_id === val);
          if (col === "s.source") items = items.filter((item) => item.source === val);
        }
      }

      const limit = Number(params[params.length - 2]);
      const offset = Number(params[params.length - 1]);

      const rows = items
        .sort(
          (a, b) =>
            new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime() ||
            b.id.localeCompare(a.id),
        )
        .slice(offset, offset + limit)
        .map((snap) => {
          const quota = activeState.quotas.get(snap.quota_id);
          const account = snap.account_id ? activeState.accounts.get(snap.account_id) : undefined;
          return {
            ...snap,
            quota_name: quota?.name ?? null,
            quota_type: quota?.type ?? null,
            account_provider: account?.provider ?? null,
            account_label: account?.label ?? null,
          } as T;
        });

      return { rows, rowCount: rows.length };
    }

    throw new Error(`Unhandled mock SQL: ${sql}`);
  }

  return {
    executedSql,
    get state() {
      return activeState;
    },
    query: runQuery,
    async connect(): Promise<PoolClientLike> {
      return {
        query: runQuery,
        release: () => undefined,
      };
    },
  };
}

describe("schema initialization and transactions", () => {
  it("runs all idempotent DDL statements for accounts, quotas, account_quotas, and snapshots", async () => {
    const pool = createInMemoryPgPool();
    await ensureSchema(pool);

    expect(pool.executedSql).toHaveLength(1);
    expect(pool.executedSql[0]).toBe(normalizeSql(SCHEMA_SQL));
    expect(SCHEMA_STATEMENTS.length).toBeGreaterThan(0);
    expect(SCHEMA_SQL).toContain("CREATE TABLE IF NOT EXISTS accounts");
    expect(SCHEMA_SQL).toContain("CREATE TABLE IF NOT EXISTS quotas");
    expect(SCHEMA_SQL).toContain("CREATE TABLE IF NOT EXISTS account_quotas");
    expect(SCHEMA_SQL).toContain("CREATE TABLE IF NOT EXISTS snapshots");
    expect(SCHEMA_SQL).toContain("notified_at TIMESTAMPTZ");
  });

  it("uses queryBatch when provided and falls back sequentially on 42601 multi-command errors", async () => {
    const queryBatch = vi.fn().mockResolvedValue(undefined);
    const querySpy = vi.fn();
    await ensureSchema({ query: querySpy, queryBatch });
    expect(queryBatch).toHaveBeenCalledTimes(1);
    expect(queryBatch).toHaveBeenCalledWith(SCHEMA_STATEMENTS);
    expect(querySpy).not.toHaveBeenCalled();

    const executed: string[] = [];
    const fallbackExecutor: DbPoolLike = {
      async query(sql: string) {
        executed.push(sql);
        if (sql === SCHEMA_SQL) {
          const error = Object.assign(
            new Error("cannot insert multiple commands into a prepared statement"),
            { code: "42601" },
          );
          throw error;
        }
        return { rows: [], rowCount: 0 };
      },
    };

    await ensureSchema(fallbackExecutor);
    expect(executed[0]).toBe(SCHEMA_SQL);
    expect(executed.slice(1)).toEqual([...SCHEMA_STATEMENTS]);
  });

  it("executes Neon schema DDL as a single HTTP transaction batch instead of multi-command query()", async () => {
    const prevDatabaseUrl = process.env.DATABASE_URL;
    const prevFetchFunction = neonConfig.fetchFunction;
    const prevPoolQueryViaFetch = neonConfig.poolQueryViaFetch;
    const fetchCalls: Array<{ url: string; body: { queries?: Array<{ query: string }> } }> = [];

    await closePool();
    process.env.DATABASE_URL =
      "postgresql://user:pass@ep-cool-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
    neonConfig.fetchFunction = async (input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === "string" ? init.body : "";
      const parsedBody = bodyText ? (JSON.parse(bodyText) as { queries?: Array<{ query: string }> }) : {};
      fetchCalls.push({ url: String(input), body: parsedBody });
      return new Response(
        JSON.stringify({
          results: (parsedBody.queries ?? []).map(() => ({
            command: "CREATE",
            rowCount: 0,
            rows: [],
            fields: [],
          })),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    try {
      const pool = getPool();
      await ensureSchema(pool);

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0]?.body.queries?.map((entry) => entry.query)).toEqual([...SCHEMA_STATEMENTS]);
    } finally {
      await closePool();
      neonConfig.fetchFunction = prevFetchFunction;
      neonConfig.poolQueryViaFetch = prevPoolQueryViaFetch;
      if (prevDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDatabaseUrl;
      }
    }
  });

  it("caches schema initialization per pool instance with ensureSchemaOnce", async () => {
    const pool = createInMemoryPgPool();
    const querySpy = vi.spyOn(pool, "query");

    await Promise.all([ensureSchemaOnce(pool), ensureSchemaOnce(pool)]);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it("skips schema initialization when SKIP_SCHEMA_INIT=true", async () => {
    const prev = process.env.SKIP_SCHEMA_INIT;
    process.env.SKIP_SCHEMA_INIT = "true";
    try {
      const pool = createInMemoryPgPool();
      const querySpy = vi.spyOn(pool, "query");

      await ensureSchemaOnce(pool);
      expect(querySpy).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) {
        delete process.env.SKIP_SCHEMA_INIT;
      } else {
        process.env.SKIP_SCHEMA_INIT = prev;
      }
    }
  });

  it("detects Neon connection strings for serverless HTTP/WebSocket pooling", () => {
    expect(
      isNeonConnectionString("postgresql://user:pass@ep-cool-123-pooler.ap-southeast-1.aws.neon.tech/neondb"),
    ).toBe(true);
    expect(isNeonConnectionString("postgresql://postgres:pass@db.example.supabase.co:5432/postgres")).toBe(
      false,
    );
  });

  it("commits on success and rolls back + releases client on failure in withTransaction", async () => {
    const release = vi.fn();
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const mockPool: DbPoolLike = {
      query,
      connect: vi.fn().mockResolvedValue({ query, release }),
    };

    const ok = await withTransaction(mockPool, async (tx) => {
      await tx.query("SELECT 1");
      return "done";
    });
    expect(ok).toBe("done");
    expect(query.mock.calls.map((c) => c[0])).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(release).toHaveBeenCalledTimes(1);

    const failingQuery = vi.fn().mockImplementation(async (sql: string) => {
      if (sql === "BOOM") {
        throw new Error("boom");
      }
      return { rows: [], rowCount: 0 };
    });
    const failingRelease = vi.fn();
    const failingPool: DbPoolLike = {
      query: failingQuery,
      connect: vi.fn().mockResolvedValue({ query: failingQuery, release: failingRelease }),
    };

    await expect(
      withTransaction(failingPool, async (tx) => {
        await tx.query("BOOM");
      }),
    ).rejects.toThrow("boom");

    expect(failingQuery.mock.calls.map((c) => c[0])).toEqual(["BEGIN", "BOOM", "ROLLBACK"]);
    expect(failingRelease).toHaveBeenCalledTimes(1);
  });
});

describe("accounts CRUD and unshared vs shared quota cleanup", () => {
  it("creates, reads, updates, finds by label, and allows duplicate labels under same provider", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    const first = await repo.createAccount({
      provider: "Antigravity",
      label: "Work #1",
      profile_hint: "  --profile=work  ",
      notes: "",
    });
    const duplicate = await repo.createAccount({
      provider: "Antigravity",
      label: "Work #1",
      profile_hint: "",
    });

    expect(first.profile_hint).toBe("--profile=work");
    expect(first.notes).toBeNull();
    expect(duplicate.profile_hint).toBeNull();

    const list = await repo.listAccounts();
    expect(list.map((a) => a.id)).toEqual([first.id, duplicate.id]);

    const matched = await repo.findAccountsByLabel("work #1", "antigravity");
    expect(matched).toHaveLength(2);

    const updated = await repo.updateAccount(first.id, {
      label: "Work Primary",
      notes: "Main IDE profile",
    });
    expect(updated?.label).toBe("Work Primary");
    expect(updated?.notes).toBe("Main IDE profile");
    expect(updated?.profile_hint).toBe("--profile=work");

    const loaded = await repo.getAccountById(first.id);
    expect(loaded?.label).toBe("Work Primary");
    expect(await repo.updateAccount("missing-id", { label: "Nope" })).toBeNull();
  });

  it("deletes unshared meters and their snapshots when deleting an account while keeping shared meters intact", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    const claudeWeb = await repo.createAccount({ provider: "Claude", label: "Claude Web" });
    const claudeCode = await repo.createAccount({ provider: "Claude", label: "Claude Code" });

    const sharedQuota = await repo.createQuota({
      name: "5h Shared Window",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      account_ids: [claudeWeb.id, claudeCode.id],
    });
    const unsharedQuota = await repo.createQuota({
      name: "Web Only Credits",
      type: "credits",
      remaining_value: 40,
      max_value: 100,
      account_ids: [claudeWeb.id],
    });

    await repo.recordSnapshot({
      quota_id: sharedQuota.id,
      account_id: claudeWeb.id,
      source: "manual",
      remaining_value: 0,
      resets_at: "2026-12-07T19:00:00.000Z",
      logged_at: "2026-12-07T14:00:00.000Z",
    });
    await repo.recordSnapshot({
      quota_id: unsharedQuota.id,
      account_id: claudeWeb.id,
      source: "screenshot",
      remaining_value: 40,
      logged_at: "2026-12-07T14:05:00.000Z",
    });

    const result = await repo.deleteAccount(claudeWeb.id);
    expect(result).toEqual({ deleted: true, deletedQuotaIds: [unsharedQuota.id] });

    expect(await repo.getQuotaById(unsharedQuota.id)).toBeNull();
    const remainingShared = await repo.getQuotaById(sharedQuota.id);
    expect(remainingShared).not.toBeNull();
    expect(remainingShared?.account_ids).toEqual([claudeCode.id]);

    const history = await repo.listSnapshots();
    expect(history).toHaveLength(1);
    expect(history[0]?.quota_id).toBe(sharedQuota.id);
    expect(history[0]?.account_id).toBeNull();
  });
});

describe("quotas CRUD and shared quota pools", () => {
  it("supports shared pools across surfaces and integrates with domain projection", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    const claudeWeb = await repo.createAccount({ provider: "Claude", label: "Claude Web" });
    const claudeCode = await repo.createAccount({ provider: "Claude", label: "Claude Code" });

    const rolling = await repo.createQuota({
      name: "5h Session",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      account_ids: [claudeWeb.id],
    });
    expect(rolling.window_minutes).toBe(300);

    const firstLink = await repo.linkAccountToQuota(claudeCode.id, rolling.id);
    const secondLink = await repo.linkAccountToQuota(claudeCode.id, rolling.id);
    expect(firstLink).toEqual({ linked: true, created: true });
    expect(secondLink).toEqual({ linked: true, created: false });

    await repo.updateQuota(rolling.id, {
      remaining_value: 0,
      resets_at: "2026-12-07T19:00:00.000Z",
      updated_at: "2026-12-07T14:00:00.000Z",
    });

    const accountsWithQuotas = await repo.listAccountsWithQuotas();
    expect(accountsWithQuotas).toHaveLength(2);

    const now = new Date("2026-12-07T14:00:00.000Z");
    for (const account of accountsWithQuotas) {
      expect(account.quotas).toHaveLength(1);
      const projected = projectQuota(account.quotas[0], now);
      expect(projected.status).toBe("Cooling Down");
      expect(projected.countdown).toBe("05:00:00");
    }

    const unlinked = await repo.unlinkAccountFromQuota(claudeWeb.id, rolling.id);
    expect(unlinked).toBe(true);
    expect(await repo.unlinkAccountFromQuota(claudeWeb.id, rolling.id)).toBe(false);

    expect(await repo.listQuotaAccountIds(rolling.id)).toEqual([claudeCode.id]);
    expect(await repo.getQuotaById(rolling.id)).not.toBeNull();

    expect(await repo.deleteQuota(rolling.id)).toBe(true);
    expect(await repo.deleteQuota(rolling.id)).toBe(false);
    expect(await repo.listQuotas()).toHaveLength(0);
  });
});

describe("notified_at tracking and snapshot history", () => {
  it("guards against duplicate reset notifications per reset cycle via notified_at", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    const account = await repo.createAccount({ provider: "ChatGPT", label: "Plus #1" });
    const quota = await repo.createQuota({
      name: "5h Window",
      type: "rolling",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T14:00:00.000Z",
      account_ids: [account.id],
    });

    const firstClaim = await repo.claimQuotaResetNotification(
      quota.id,
      "2026-12-07T14:00:01.000Z",
    );
    expect(firstClaim?.notified_at).toBe("2026-12-07T14:00:01.000Z");

    const duplicateClaim = await repo.claimQuotaResetNotification(
      quota.id,
      "2026-12-07T14:00:02.000Z",
    );
    expect(duplicateClaim).toBeNull();

    // A later reset window becomes eligible for a new notification.
    await repo.updateQuota(quota.id, {
      remaining_value: 0,
      resets_at: "2026-12-07T19:00:00.000Z",
    });

    const nextCycleClaim = await repo.claimQuotaResetNotification(
      quota.id,
      "2026-12-07T19:00:05.000Z",
    );
    expect(nextCycleClaim?.notified_at).toBe("2026-12-07T19:00:05.000Z");

    const cleared = await repo.updateQuotaNotifiedAt(quota.id, null);
    expect(cleared?.notified_at).toBeNull();
  });

  it("atomically updates quotas and logs reverse-chronological snapshot history with filters", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    const antigravity = await repo.createAccount({
      provider: "Antigravity",
      label: "Personal #1",
    });
    const gemini = await repo.createAccount({
      provider: "Gemini",
      label: "Pro #1",
    });

    const creditsQuota = await repo.createQuota({
      name: "AI Credits",
      type: "credits",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
      notified_at: "2026-12-07T10:00:00.000Z",
      account_ids: [antigravity.id],
    });
    const weeklyQuota = await repo.createQuota({
      name: "Weekly Pro",
      type: "weekly",
      window_minutes: 7 * 24 * 60,
      remaining_value: 50,
      max_value: 100,
      account_ids: [gemini.id],
    });

    const atomicResult = await repo.recordQuotaUpdateWithSnapshot({
      quota_id: creditsQuota.id,
      account_id: antigravity.id,
      source: "screenshot",
      remaining_value: 42,
      resets_at: null,
      clear_notified_at: true,
      raw_parsed_json: { provider: "Antigravity", remaining_value: 42 },
      logged_at: "2026-12-07T13:00:00.000Z",
    });

    expect(atomicResult?.quota.remaining_value).toBe(42);
    expect(atomicResult?.quota.notified_at).toBeNull();
    expect(atomicResult?.snapshot.source).toBe("screenshot");
    expect(atomicResult?.snapshot.raw_parsed_json).toEqual({
      provider: "Antigravity",
      remaining_value: 42,
    });

    await repo.recordSnapshot({
      quota_id: weeklyQuota.id,
      account_id: gemini.id,
      source: "manual",
      remaining_value: 0,
      resets_at: "2026-12-10T00:00:00.000Z",
      logged_at: "2026-12-07T15:00:00.000Z",
    });

    await repo.recordSnapshot({
      quota_id: creditsQuota.id,
      account_id: antigravity.id,
      source: "webhook",
      remaining_value: 18,
      logged_at: "2026-12-07T14:00:00.000Z",
    });

    const allHistory = await repo.listSnapshots();
    expect(allHistory.map((item) => item.source)).toEqual(["manual", "webhook", "screenshot"]);
    expect(allHistory[0]).toMatchObject({
      quota_name: "Weekly Pro",
      quota_type: "weekly",
      account_provider: "Gemini",
      account_label: "Pro #1",
    });

    const filteredByAccount = await repo.listSnapshots({ accountId: antigravity.id });
    expect(filteredByAccount.map((item) => item.remaining_value)).toEqual([18, 42]);

    const filteredBySource = await repo.listSnapshots({ source: "webhook" });
    expect(filteredBySource).toHaveLength(1);
    expect(filteredBySource[0]?.remaining_value).toBe(18);
  });

  it("throws RepositoryValidationError with Zod issues for invalid inputs", async () => {
    const pool = createInMemoryPgPool();
    const repo = createRepository(pool);

    await expect(
      repo.createAccount({ provider: "  ", label: "Work" }),
    ).rejects.toThrowError(RepositoryValidationError);

    try {
      await repo.createQuota({
        name: "Invalid",
        type: "rolling",
        remaining_value: -5,
        max_value: 100,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(RepositoryValidationError);
      const validationError = error as RepositoryValidationError;
      expect(validationError.issues.length).toBeGreaterThan(0);
    }
  });
});
