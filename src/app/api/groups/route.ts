// Per-group settings: which groups Lookout watches, and how urgently.
// Everything a group is judged on (muted, kind, SLA, owner) is set here.
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { many } from "@/lib/db";
import { parseGroupPatch } from "@/lib/group-patch";

export async function PATCH(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseGroupPatch(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  // Column names are never taken from the request. parseGroupPatch only produces
  // keys from this list, and anything else is dropped here too: the value goes in
  // as a parameter, and the column name is looked up rather than interpolated.
  const COLUMNS = { muted: "muted", kind: "kind", sla_minutes: "sla_minutes", owner: "owner" } as const;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(parsed.patch)) {
    const column = COLUMNS[key as keyof typeof COLUMNS];
    if (!column) continue;
    values.push(value);
    sets.push(column + " = $" + values.length);
  }
  if (!sets.length) return NextResponse.json({ updated: 0 });

  try {
    values.push(parsed.ids);
    const rows = await many<{ id: string }>(
      "update groups set " + sets.join(", ") + " where id = any($" + values.length + "::uuid[]) returning id",
      values,
    );
    return NextResponse.json({ updated: rows.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
