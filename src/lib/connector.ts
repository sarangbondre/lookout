// Server-side view of whether WhatsApp is actually linked.
// Used to send a first-time visitor to the Connect page instead of an empty dashboard.
// Never throws: a missing Supabase project or missing tables just means "not set up yet".
import { createClient } from "@supabase/supabase-js";

const STALE_MS = 45 * 1000; // no heartbeat for this long = connector not running

export type LinkState = {
  configured: boolean; // Supabase credentials are present
  linked: boolean; // a phone is connected right now
  running: boolean; // the connector process is alive
  phone: string | null;
};

export async function linkState(): Promise<LinkState> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return { configured: false, linked: false, running: false, phone: null };

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db.from("connector_status").select("*").eq("id", 1).maybeSingle();
    if (error || !data) return { configured: true, linked: false, running: false, phone: null };
    const running =
      !!data.heartbeat_at && Date.now() - new Date(data.heartbeat_at).getTime() < STALE_MS && data.status !== "offline";
    return {
      configured: true,
      running,
      linked: running && data.status === "connected",
      phone: data.phone ?? null,
    };
  } catch {
    return { configured: true, linked: false, running: false, phone: null };
  }
}
