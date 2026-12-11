// The database, spoken to directly.
//
// Lookout is installed on the customer's own server, so it talks to a plain
// Postgres rather than a hosted service. Queries are written as SQL: there is no
// query builder in the way, and nothing here imitates one. If you want to know
// what a function sends to the database, it is on the screen.
//
// Every query is parameterised. Never build SQL by concatenating a value in.
import { Pool, type QueryResultRow } from "pg";

// One pool per process. Next.js reloads modules in development, which would
// otherwise leave a trail of pools holding connections open.
const globalForDb = globalThis as unknown as { lookoutPool?: Pool };

export function pool(): Pool {
  if (globalForDb.lookoutPool) return globalForDb.lookoutPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must be set");
  const p = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // A pool that emits an unhandled 'error' takes the process down with it. A
  // dropped backend connection is ordinary; log it and let the pool reconnect.
  p.on("error", (err) => console.error("database pool error:", err.message));
  globalForDb.lookoutPool = p;
  return p;
}

/** Run a query and return every row. */
export async function many<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool().query<T>(text, params);
  return res.rows;
}

/** Run a query expecting at most one row. Returns null when there is none. */
export async function maybeOne<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await many<T>(text, params);
  if (rows.length > 1) throw new Error(`Expected at most one row, got ${rows.length}`);
  return rows[0] ?? null;
}

/** Run a query that must return exactly one row. */
export async function one<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T> {
  const row = await maybeOne<T>(text, params);
  if (!row) throw new Error("Expected one row, got none");
  return row;
}

/** Run a statement for its effect. Returns how many rows it touched. */
export async function run(text: string, params: unknown[] = []): Promise<number> {
  const res = await pool().query(text, params);
  return res.rowCount ?? 0;
}

/**
 * Run several statements as one transaction, rolling back if any of them throws.
 * Use this wherever a half-applied change would be worse than no change —
 * accepting an invite, for instance, which both consumes the invite and creates
 * the member.
 */
export async function transaction<T>(fn: (q: Querier) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    const q: Querier = {
      many: async (text, params = []) => (await client.query(text, params)).rows,
      maybeOne: async (text, params = []) => (await client.query(text, params)).rows[0] ?? null,
      one: async (text, params = []) => {
        const row = (await client.query(text, params)).rows[0];
        if (!row) throw new Error("Expected one row, got none");
        return row;
      },
      run: async (text, params = []) => (await client.query(text, params)).rowCount ?? 0,
    };
    const out = await fn(q);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export type Querier = {
  many: <T extends QueryResultRow>(text: string, params?: unknown[]) => Promise<T[]>;
  maybeOne: <T extends QueryResultRow>(text: string, params?: unknown[]) => Promise<T | null>;
  one: <T extends QueryResultRow>(text: string, params?: unknown[]) => Promise<T>;
  run: (text: string, params?: unknown[]) => Promise<number>;
};
