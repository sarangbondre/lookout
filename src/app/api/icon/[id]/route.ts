// A group's WhatsApp picture, fetched from WhatsApp when the browser asks for it.
// Nothing is stored: the bytes stream straight through. Groups with no picture give
// a 404, which the avatar treats as "fall back to initials".
import { type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";

const CONNECTOR = process.env.CONNECTOR_URL ?? "http://127.0.0.1:3011";
const TIMEOUT_MS = 10_000; // a small picture; if it is slow, show initials instead

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Signed out", { status: 401 });

  const { id } = await params;
  if (!id) return new Response("No group given", { status: 400 });

  try {
    const upstream = await fetch(`${CONNECTOR}/icon?id=${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Origin: new URL(req.url).origin },
    });
    if (!upstream.ok || !upstream.body) return new Response("No picture", { status: upstream.status || 404 });
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "image/jpeg",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    // The connector being down should not break the board; initials will do.
    return new Response("No picture", { status: 404 });
  }
}
