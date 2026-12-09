// Per-group settings: which groups Lookout watches, and how urgently.
// Everything a group is judged on (muted, kind, SLA, owner) is set here.
import { NextResponse, type NextRequest } from "next/server";
import { adminDb, currentUser } from "@/lib/auth";
import { parseGroupPatch } from "@/lib/group-patch";

export async function PATCH(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseGroupPatch(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { data, error } = await adminDb().from("groups").update(parsed.patch).in("id", parsed.ids).select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ updated: data?.length ?? 0 });
}
