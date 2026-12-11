// The database, spoken to directly — the connector's half.
//
// Mirrors src/lib/db.ts. The two are deliberately separate: the connector is its
// own process with its own dependencies, and can be run on a different machine
// from the dashboard. Keep their behaviour in step when you change either.
import pg from "pg";

let shared = null;

export function pool() {
  if (shared) return shared;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must be set");
  shared = new pg.Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // An unhandled 'error' from the pool would end the process, taking the
  // WhatsApp session with it. A dropped connection is ordinary; log and go on.
  shared.on("error", (err) => console.error("database pool error:", err.message));
  return shared;
}

/** Every row the query returns. */
export async function many(text, params = []) {
  const res = await pool().query(text, params);
  return res.rows;
}

/** At most one row, or null. */
export async function maybeOne(text, params = []) {
  const rows = await many(text, params);
  if (rows.length > 1) throw new Error(`Expected at most one row, got ${rows.length}`);
  return rows[0] ?? null;
}

/** Exactly one row, or it throws. */
export async function one(text, params = []) {
  const row = await maybeOne(text, params);
  if (!row) throw new Error("Expected one row, got none");
  return row;
}

/** A statement run for its effect; returns how many rows it touched. */
export async function run(text, params = []) {
  const res = await pool().query(text, params);
  return res.rowCount ?? 0;
}

/** Several statements as one transaction, rolled back if any throws. */
export async function transaction(fn) {
  const client = await pool().connect();
  try {
    await client.query("begin");
    const q = {
      many: async (t, p = []) => (await client.query(t, p)).rows,
      maybeOne: async (t, p = []) => (await client.query(t, p)).rows[0] ?? null,
      one: async (t, p = []) => {
        const row = (await client.query(t, p)).rows[0];
        if (!row) throw new Error("Expected one row, got none");
        return row;
      },
      run: async (t, p = []) => (await client.query(t, p)).rowCount ?? 0,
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

/** Close the pool. Only for tests and shutdown. */
export async function close() {
  if (shared) await shared.end();
  shared = null;
}
