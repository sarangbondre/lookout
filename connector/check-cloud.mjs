// Read-only check of the cloud tables. Run: node --env-file=.env check-cloud.mjs
import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
for (const t of ["wa_session", "connector_status", "connector_commands", "dashboard_users"]) {
  const { count, error } = await db.from(t).select("*", { head: true, count: "exact" });
  console.log(`${t}: ${error ? "ERROR " + error.message : count + " rows"}`);
}
const { data: creds } = await db.from("wa_session").select("key, updated_at").eq("key", "creds").maybeSingle();
console.log("login stored in Supabase:", creds ? `yes (updated ${creds.updated_at})` : "no");
const { data: st, error } = await db.from("connector_status").select("status, host, phone, heartbeat_at, messages_stored, last_error").eq("id", 1).maybeSingle();
if (!error) console.log("connector status:", JSON.stringify(st));
const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const { data: msgs } = await db.from("messages").select("is_team, body, sent_at").gte("sent_at", since).order("sent_at", { ascending: false }).limit(5);
console.log("messages in the last hour:", (msgs ?? []).map((m) => `${m.sent_at.slice(11, 16)} ${m.is_team ? "team" : "client"}: ${m.body.slice(0, 40)}`));
