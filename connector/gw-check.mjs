// Quick check: can we reach Supabase and see the five tables?
import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
for (const t of ["wa_numbers", "groups", "messages", "team_members", "alerts"]) {
  const { count, error } = await db.from(t).select("*", { count: "exact", head: true });
  console.log(t, error ? "ERROR " + error.message : "ok, rows=" + count);
}
