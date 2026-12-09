import { createClient } from "@supabase/supabase-js";
import { DEMO_GROUPS, type Group, type Msg } from "./triage";

// `media` says a file is attached and how to label it — never the file itself.
// The bytes are fetched from WhatsApp only when someone clicks, and go to their machine.
export type ThreadMedia = { kind: "image" | "video" | "audio" | "document" | "sticker"; name: string | null; bytes: number | null };
export type ThreadMsg = { id: string; sender: string; isTeam: boolean; body: string; at: string; media: ThreadMedia | null };

// History messages usually arrive without a push name, so fall back to the sender's id.
// WhatsApp increasingly identifies group members by a "LID" rather than their phone
// number; a LID is longer than any real number, and showing it as "+<digits>" would be
// a phone number that does not exist. Those get a neutral label instead.
const MAX_PHONE_DIGITS = 13; // country code + number

function senderName(name: string | null, phone: string | null, isTeam: boolean) {
  if (name) return name;
  if (isTeam) return "Your team";
  if (!phone) return "Unknown";
  if (phone.length <= MAX_PHONE_DIGITS) return `+${phone}`;
  return `Member ·${phone.slice(-4)}`; // enough to tell members apart, without faking a number
}
export type Thread = { id: string; name: string; owner: string | null; slaMinutes: number; canSend: boolean; messages: ThreadMsg[]; live: boolean };

// One group with its last 100 messages, oldest first. Demo fallback mirrors loadGroups.
export async function loadThread(id: string): Promise<Thread | null> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    const g = DEMO_GROUPS.find((x) => x.id === id);
    if (!g) return null;
    const now = Date.now();
    return {
      id: g.id, name: g.name, owner: g.owner, slaMinutes: g.slaMinutes, canSend: g.canSend, live: false,
      messages: [...g.messages].reverse().map((m, i) => ({
        id: `${g.id}-demo-${i}`, sender: m.sender, isTeam: m.isTeam, body: m.body, media: null,
        at: new Date(now - m.minutesAgo * 60000).toISOString(),
      })),
    };
  }
  const db = createClient(url, key);
  const { data: g } = await db.from("groups").select("id, name, owner, sla_minutes, can_send").eq("id", id).maybeSingle();
  if (!g) return null;
  const { data: m } = await db
    .from("messages").select("wa_message_id, sender_name, sender_phone, is_team, body, sent_at, media")
    .eq("group_id", id).order("sent_at", { ascending: false }).limit(100);
  return {
    id: g.id, name: g.name, owner: g.owner, slaMinutes: g.sla_minutes, canSend: g.can_send !== false, live: true,
    messages: (m ?? []).reverse().map((r) => ({
      id: r.wa_message_id,
      sender: senderName(r.sender_name, r.sender_phone, r.is_team),
      isTeam: r.is_team,
      body: r.body ?? "",
      at: r.sent_at,
      media: threadMedia(r.media),
    })),
  };
}

// Only what the thread needs to draw a label; the keys that fetch the file stay server-side.
function threadMedia(raw: unknown): ThreadMedia | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as { type?: string; fileName?: string | null; fileLength?: number | null };
  const kinds = ["image", "video", "audio", "document", "sticker"] as const;
  const kind = kinds.find((k) => k === d.type);
  if (!kind) return null;
  return { kind, name: d.fileName ?? null, bytes: typeof d.fileLength === "number" ? d.fileLength : null };
}

export type Loaded = { groups: Group[]; live: boolean; error?: string; notice?: string };

// Ceiling on how many recent messages one dashboard load pulls. If a busy account
// hits it, the oldest in the window are missing and some groups would look quiet,
// so we say so rather than quietly showing the wrong thing.
const MESSAGE_LIMIT = 10000;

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
      db.from("groups").select("id, name, kind, owner, sla_minutes, muted, can_send").eq("muted", false).eq("archived", false),
      db
        .from("messages")
        .select("group_id, sender_name, sender_phone, is_team, body, sent_at")
        .gte("sent_at", since)
        .order("sent_at", { ascending: false })
        .limit(MESSAGE_LIMIT),
    ]);
    if (g.error) throw new Error(g.error.message);
    if (m.error) throw new Error(m.error.message);

    const now = Date.now();
    const byGroup = new Map<string, Msg[]>();
    for (const r of m.data ?? []) {
      const list = byGroup.get(r.group_id) ?? [];
      list.push({
        sender: senderName(r.sender_name, r.sender_phone, r.is_team),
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
      owner: r.owner,
      canSend: r.can_send !== false,
      slaMinutes: r.sla_minutes,
      messages: byGroup.get(r.id) ?? [],
    }));
    const truncated = (m.data?.length ?? 0) >= MESSAGE_LIMIT;
    return {
      groups,
      live: true,
      notice: truncated
        ? `Only the ${MESSAGE_LIMIT.toLocaleString()} most recent messages were read, so older ones in the last 7 days are not counted here.`
        : undefined,
    };
  } catch (e) {
    return { groups: DEMO_GROUPS, live: false, error: e instanceof Error ? e.message : String(e) };
  }
}
