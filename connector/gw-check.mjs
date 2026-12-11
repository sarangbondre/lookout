// Quick check: can we reach the database and see the main tables?
// Run: node --env-file-if-exists=.env gw-check.mjs
import { one, close } from "./db.mjs";

for (const t of ["wa_numbers", "groups", "messages", "team_members", "alerts"]) {
  try {
    // The table name is from the list above, never from input.
    const { n } = await one(`select count(*)::int as n from ${t}`);
    console.log(t, "ok, rows=" + n);
  } catch (e) {
    console.log(t, "ERROR " + e.message);
  }
}
await close();
