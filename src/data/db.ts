// Server-only PostgreSQL pool and transaction helpers; never import from client bundles.

import { Pool as NeonPool, neon, neonConfig } from "@neondatabase/serverless";
import { Pool as PgPool, type PoolConfig } from "pg";

export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface QueryExecutor {
  query<T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<QueryResultLike<T>>;
  queryBatch?(statements: readonly string[]): Promise<void>;
}

export interface PoolClientLike extends QueryExecutor {
  release(): void;
}

export interface DbPoolLike extends QueryExecutor {
  connect?(): Promise<PoolClientLike>;
}

export interface ManagedDbPool extends DbPoolLike {
  end(): Promise<void>;
}

const globalForDb = globalThis as typeof globalThis & {
  __quqooPgPool?: ManagedDbPool;
};

/**
 * Reports whether `DATABASE_URL` is configured in the server environment.
 */
export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Reports whether a PostgreSQL connection string targets Neon's serverless endpoints.
 */
export function isNeonConnectionString(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname.endsWith(".neon.tech");
  } catch {
    return connectionString.includes(".neon.tech");
  }
}

function createPool(): ManagedDbPool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is required to connect to PostgreSQL.");
  }

  if (isNeonConnectionString(connectionString)) {
    // Route single-shot pool.query() calls over HTTPS fetch to avoid cold-start TCP/TLS handshakes,
    // while pool.connect() still uses WebSockets for multi-statement transactions.
    neonConfig.poolQueryViaFetch = true;
    const pool = new NeonPool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }) as unknown as ManagedDbPool;
    const sql = neon(connectionString);
    pool.queryBatch = async (statements: readonly string[]) => {
      if (statements.length === 0) {
        return;
      }
      await sql.transaction((txn) => statements.map((statement) => txn.query(statement)));
    };
    return pool;
  }

  const config: PoolConfig = {
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };

  return new PgPool(config);
}

/**
 * Returns the shared PostgreSQL connection pool, initializing it lazily on first use.
 */
export function getPool(): ManagedDbPool {
  if (!globalForDb.__quqooPgPool) {
    globalForDb.__quqooPgPool = createPool();
  }
  return globalForDb.__quqooPgPool;
}

/**
 * Closes and clears the cached singleton pool if one has been created.
 */
export async function closePool(): Promise<void> {
  if (globalForDb.__quqooPgPool) {
    const pool = globalForDb.__quqooPgPool;
    globalForDb.__quqooPgPool = undefined;
    await pool.end();
  }
}

/**
 * Runs a unit of work inside a PostgreSQL transaction when the pool supports `connect()`.
 * Lightweight query-only mocks without `connect()` execute directly against the executor.
 */
export async function withTransaction<T>(
  db: DbPoolLike,
  fn: (executor: QueryExecutor) => Promise<T>,
): Promise<T> {
  if (typeof db.connect !== "function") {
    return fn(db);
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original failure when rollback itself fails on a broken connection.
    }
    throw error;
  } finally {
    client.release();
  }
}
