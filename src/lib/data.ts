import { createClient } from "@supabase/supabase-js";
import { DEMO_GROUPS, type Group, type Msg } from "./triage";

export type ThreadMsg = { sender: string; isTeam: boolean; body: string; at: string };
export type Thread = { id: string; name: string; owner: string; slaMinutes: number; messages: ThreadMsg[]; live: boolean };

// One group with its last 100 messages, oldest first. Demo fallback mirrors loadGroups.
export async function loadThread(id: string): Promise<Thread | null> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    const g = DEMO_GROUPS.find((x) => x.id === id);
    if (!g) return null;
    const now = Date.now();
    return {
      id: g.id, name: g.name, owner: g.owner, slaMinutes: g.slaMinutes, live: false,
      messages: [...g.messages].reverse().map((m) => ({
        sender: m.sender, isTeam: m.isTeam, body: m.body,
        at: new Date(now - m.minutesAgo * 60000).toISOString(),
      })),
    };
  }
  const db = createClient(url, key);
  const { data: g } = await db.from("groups").select("id, name, owner, sla_minutes").eq("id", id).maybeSingle();
  if (!g) return null;
  const { data: m } = await db
    .from("messages").select("sender_name, is_team, body, sent_at")
    .eq("group_id", id).order("sent_at", { ascending: false }).limit(100);
  return {
    id: g.id, name: g.name, owner: g.owner ?? "Unassigned", slaMinutes: g.sla_minutes, live: true,
    messages: (m ?? []).reverse().map((r) => ({
      sender: r.sender_name ?? "Unknown", isTeam: r.is_team, body: r.body ?? "", at: r.sent_at,
    })),
  };
}

export type Loaded = { groups: Group[]; live: boolean; error?: string };

// Reads groups and recent messages from Supabase. Falls back to demo data when
// SUPABASE_URL / SUPABASE_SERVICE_KEY are not set, so the dashboard always renders.
export async function loadGroups(): Promise<Loaded> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return { groups: DEMO_GROUPS, live: false };

  try {
    const db = createClient(url, key);
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const [g, m] = await Promise.all([
      db.from("groups").select("id, name, kind, owner, sla_minutes, muted").eq("muted", false),
      db
        .from("messages")
        .select("group_id, sender_name, is_team, body, sent_at")
        .gte("sent_at", since)
        .order("sent_at", { ascending: false })
        .limit(5000),
    ]);
    if (g.error) throw new Error(g.error.message);
    if (m.error) throw new Error(m.error.message);

    const now = Date.now();
    const byGroup = new Map<string, Msg[]>();
    for (const r of m.data ?? []) {
      const list = byGroup.get(r.group_id) ?? [];
      list.push({
        sender: r.sender_name ?? "Unknown",
        isTeam: r.is_team,
        body: r.body ?? "",
        minutesAgo: Math.max(0, Math.round((now - new Date(r.sent_at).getTime()) / 60000)),
      });
      byGroup.set(r.group_id, list); // already newest first
    }
    const groups: Group[] = (g.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind === "internal" ? "internal" : "client",
      owner: r.owner ?? "Unassigned",
      slaMinutes: r.sla_minutes,
      messages: byGroup.get(r.id) ?? [],
    }));
    return { groups, live: true };
  } catch (e) {
    return { groups: DEMO_GROUPS, live: false, error: e instanceof Error ? e.message : String(e) };
  }
}
