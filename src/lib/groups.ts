// Every group, muted ones included, for the setup screen. The dashboard's loader
// deliberately hides muted groups, so it can't be reused here.
import { createClient } from "@supabase/supabase-js";

export type SetupGroup = {
  id: string;
  name: string;
  kind: "client" | "internal";
  owner: string | null;
  slaMinutes: number;
  muted: boolean;
  archived: boolean; // archived on the phone, so kept off the board
  messages: number; // in the recent window, to show what is actually busy
  lastAt: string | null;
};

const WINDOW_DAYS = 30; // wider than the board's 7 days: dormant-looking groups still matter here
const MESSAGE_LIMIT = 20000;

export async function loadAllGroups(): Promise<{ groups: SetupGroup[]; live: boolean; error?: string }> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return { groups: [], live: false };

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const since = new Date(Date.now() - WINDOW_DAYS * 24 * 3600 * 1000).toISOString();
    const [g, m] = await Promise.all([
      db.from("groups").select("id, name, kind, owner, sla_minutes, muted, archived").order("name"),
      db.from("messages").select("group_id, sent_at").gte("sent_at", since).order("sent_at", { ascending: false }).limit(MESSAGE_LIMIT),
    ]);
    if (g.error) throw new Error(g.error.message);
    if (m.error) throw new Error(m.error.message);

    const counts = new Map<string, { n: number; last: string }>();
    for (const r of m.data ?? []) {
      const cur = counts.get(r.group_id);
      if (cur) cur.n++;
      else counts.set(r.group_id, { n: 1, last: r.sent_at }); // rows are newest first
    }

    const groups: SetupGroup[] = (g.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind === "internal" ? "internal" : "client",
      owner: r.owner,
      slaMinutes: r.sla_minutes,
      muted: !!r.muted,
      archived: !!r.archived,
      messages: counts.get(r.id)?.n ?? 0,
      lastAt: counts.get(r.id)?.last ?? null,
    }));
    return { groups, live: true };
  } catch (e) {
    return { groups: [], live: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// Just one group's settings, for the panel on its own page.
export async function loadGroupSettings(id: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null; // demo mode has nothing to save against

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db
      .from("groups")
      .select("id, name, kind, owner, sla_minutes, muted")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return null;
    return {
      id: data.id,
      name: data.name,
      kind: data.kind === "internal" ? ("internal" as const) : ("client" as const),
      owner: data.owner as string | null,
      slaMinutes: data.sla_minutes as number,
      muted: !!data.muted,
    };
  } catch {
    return null;
  }
}
