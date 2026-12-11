// Read-only check of the tables the connector needs, and what state it is in.
// Run: node --env-file-if-exists=.env check-cloud.mjs
import { one, maybeOne, close } from "./db.mjs";

for (const t of ["wa_session", "connector_status", "connector_commands", "dashboard_users", "users", "sessions"]) {
  try {
    // The table name is from the list above, never from input.
    const { n } = await one(`select count(*)::int as n from ${t}`);
    console.log(`${t}: ${n} rows`);
  } catch (e) {
    console.log(`${t}: ERROR ${e.message}`);
  }
}

const creds = await maybeOne(`select key, updated_at from wa_session where key = 'creds'`).catch(() => null);
console.log("login stored in the database:", creds ? `yes (updated ${creds.updated_at})` : "no");

const st = await maybeOne(
  `select status, host, phone, heartbeat_at, messages_stored, last_error from connector_status where id = 1`,
).catch(() => null);
if (st) console.log("connector status:", JSON.stringify(st));

const recent = await one(
  `select count(*)::int as n from messages where sent_at >= now() - interval '1 hour'`,
).catch(() => ({ n: "?" }));
console.log(`messages in the last hour: ${recent.n}`);

await close();
