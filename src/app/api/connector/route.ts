// Connect page data: the connector's live status (GET) and its buttons (POST).
// Everything goes through the database, so it works wherever the connector runs.
import { connection, NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { many, maybeOne, one } from "@/lib/db";

const STALE_MS = 45 * 1000; // no heartbeat for this long = connector not running

type StatusRow = {
  status: string | null;
  qr: string | null;
  qr_at: Date | null;
  phone: string | null;
  label: string | null;
  host: string | null;
  connected_at: Date | null;
  groups: unknown;
  last_sync_at: Date | null;
  syncing: boolean | null;
  messages_stored: number | null;
  last_message_at: Date | null;
  last_error: string | null;
  heartbeat_at: Date | null;
  log: unknown;
};

export async function GET() {
  await connection(); // always live, never prerendered
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });

  let data: StatusRow | null;
  let cmds: unknown[];
  try {
    [data, cmds] = await Promise.all([
      maybeOne<StatusRow>(`select * from connector_status where id = 1`),
      many(`select id, action, created_at, done_at, result
              from connector_commands order by created_at desc limit 3`),
    ]);
  } catch (e) {
    // The connector tables have not been created yet.
    return NextResponse.json(
      { setup: "missing", error: e instanceof Error ? e.message : String(e) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const running =
    !!data?.heartbeat_at && Date.now() - new Date(data.heartbeat_at).getTime() < STALE_MS && data.status !== "offline";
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
      commands: cmds,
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

  try {
    if (payload) {
      // WhatsApp refuses a message to an announcement group from a non-admin, so don't
      // queue one. The UI hides the Reply box too; this covers a direct call.
      const g = await maybeOne<{ can_send: boolean }>(`select can_send from groups where id = $1`, [payload.groupId]);
      if (g?.can_send === false)
        return NextResponse.json({ error: "Only admins can post in that group" }, { status: 403 });
    } else {
      // Don't pile up the same request while one is still waiting.
      const pending = await maybeOne<{ id: string }>(
        `select id from connector_commands where action = $1 and done_at is null limit 1`,
        [action],
      );
      if (pending) return NextResponse.json({ queued: true, id: pending.id });
    }

    const row = await one<{ id: string }>(
      `insert into connector_commands (action, requested_by, payload)
       values ($1, $2, $3) returning id`,
      [action, user.email, payload ? JSON.stringify(payload) : null],
    );
    return NextResponse.json({ queued: true, id: row.id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
