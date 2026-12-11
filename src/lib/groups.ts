// Every group, muted ones included, for the setup screen. The dashboard's loader
// deliberately hides muted and archived groups, so it can't be reused here.
import { many, maybeOne } from "./db";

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

type GroupRow = {
  id: string;
  name: string;
  kind: string;
  owner: string | null;
  sla_minutes: number;
  muted: boolean;
  archived: boolean;
  messages: string; // count(*) comes back as a string from Postgres
  last_at: Date | null;
};

export async function loadAllGroups(): Promise<{ groups: SetupGroup[]; live: boolean; error?: string }> {
  if (!process.env.DATABASE_URL) return { groups: [], live: false };

  try {
    // Counting happens in the database. The previous version pulled every message
    // in the window across the wire to count them in JavaScript, which meant
    // twenty thousand rows to produce three hundred numbers.
    const rows = await many<GroupRow>(
      `select g.id, g.name, g.kind, g.owner, g.sla_minutes, g.muted, g.archived,
              count(m.id) as messages,
              max(m.sent_at) as last_at
         from groups g
         left join messages m
           on m.group_id = g.id
          and m.sent_at >= now() - ($1 || ' days')::interval
        group by g.id
        order by g.name`,
      [WINDOW_DAYS],
    );

    const groups: SetupGroup[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind === "internal" ? "internal" : "client",
      owner: r.owner,
      slaMinutes: r.sla_minutes,
      muted: !!r.muted,
      archived: !!r.archived,
      messages: Number(r.messages),
      lastAt: r.last_at ? new Date(r.last_at).toISOString() : null,
    }));
    return { groups, live: true };
  } catch (e) {
    return { groups: [], live: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// Just one group's settings, for the panel on its own page.
export async function loadGroupSettings(id: string) {
  if (!process.env.DATABASE_URL) return null; // demo mode has nothing to save against

  try {
    const row = await maybeOne<{
      id: string;
      name: string;
      kind: string;
      owner: string | null;
      sla_minutes: number;
      muted: boolean;
    }>(`select id, name, kind, owner, sla_minutes, muted from groups where id = $1`, [id]);
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind === "internal" ? ("internal" as const) : ("client" as const),
      owner: row.owner,
      slaMinutes: row.sla_minutes,
      muted: !!row.muted,
    };
  } catch {
    return null;
  }
}
