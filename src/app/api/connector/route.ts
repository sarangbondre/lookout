// Connect page data: the connector's live status (GET) and its buttons (POST).
// Everything goes through Supabase, so it works wherever the connector runs.
import { connection, NextResponse, type NextRequest } from "next/server";
import { adminDb, currentUser } from "@/lib/auth";

const STALE_MS = 45 * 1000; // no heartbeat for this long = connector not running

export async function GET() {
  await connection(); // always live, never prerendered
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });

  const db = adminDb();
  const [{ data, error }, cmds] = await Promise.all([
    db.from("connector_status").select("*").eq("id", 1).maybeSingle(),
    db.from("connector_commands").select("id, action, created_at, done_at, result").order("created_at", { ascending: false }).limit(3),
  ]);
  if (error) {
    // Tables from supabase/002_cloud.sql are missing.
    return NextResponse.json({ setup: "missing", error: error.message }, { headers: { "Cache-Control": "no-store" } });
  }
  const running = !!data?.heartbeat_at && Date.now() - new Date(data.heartbeat_at).getTime() < STALE_MS && data.status !== "offline";
  return NextResponse.json(
    {
      running,
      status: running ? data!.status : "offline",
      qrSvg: running && data!.status === "qr" ? data!.qr : null,
      qrAt: data?.qr_at ?? null,
      phone: data?.phone ?? null,
      label: data?.label ?? "",
      host: data?.host ?? null,
      connectedAt: data?.connected_at ?? null,
      groups: data?.groups ?? [],
      lastSyncAt: data?.last_sync_at ?? null,
      syncing: !!data?.syncing,
      messagesStored: data?.messages_stored ?? 0,
      lastMessageAt: data?.last_message_at ?? null,
      lastError: data?.last_error ?? null,
      heartbeatAt: data?.heartbeat_at ?? null,
      log: data?.log ?? [],
      commands: cmds.data ?? [],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; groupId?: string; text?: string };
  const { action } = body;
  if (action !== "sync" && action !== "relink" && action !== "reply")
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  // A reply carries what to send, and is never de-duplicated: two replies are two messages.
  let payload: { groupId: string; text: string } | null = null;
  if (action === "reply") {
    const text = (body.text ?? "").trim();
    if (!body.groupId || !text) return NextResponse.json({ error: "Nothing to send" }, { status: 400 });
    if (text.length > 4000) return NextResponse.json({ error: "Message is too long" }, { status: 400 });
    payload = { groupId: body.groupId, text };
  }

  const db = adminDb();
  if (payload) {
    // WhatsApp refuses a message to an announcement group from a non-admin, so don't
    // queue one. The UI hides the Reply box too; this covers a direct call.
    const { data: g } = await db.from("groups").select("can_send").eq("id", payload.groupId).maybeSingle();
    if (g?.can_send === false)
      return NextResponse.json({ error: "Only admins can post in that group" }, { status: 403 });
  }
  if (!payload) {
    // Don't pile up the same request while one is still waiting.
    const { data: pending } = await db.from("connector_commands").select("id").eq("action", action).is("done_at", null).limit(1);
    if (pending?.length) return NextResponse.json({ queued: true, id: pending[0].id });
  }
  const { data, error } = await db
    .from("connector_commands")
    .insert({ action, requested_by: user.email, ...(payload ? { payload } : {}) })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ queued: true, id: data.id });
}
