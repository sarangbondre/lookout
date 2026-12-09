// Hands one image or file from WhatsApp to the browser, which saves it wherever the
// person chooses. Nothing is written to the database or kept on this server: the bytes
// are streamed straight through, and only when someone clicks.
import { type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";

// The connector runs on the same machine as whoever is using the dashboard.
const CONNECTOR = process.env.CONNECTOR_URL ?? "http://127.0.0.1:3011";
const TIMEOUT_MS = 30_000; // a big video on a slow line, but not forever

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Signed out", { status: 401 });

  const { id } = await params;
  if (!id) return new Response("No message given", { status: 400 });

  try {
    const upstream = await fetch(`${CONNECTOR}/media?id=${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Origin: new URL(req.url).origin },
    });
    if (!upstream.ok || !upstream.body) {
      const why = await upstream.text().catch(() => "");
      // WhatsApp drops old media, so this is a normal outcome rather than a fault.
      return new Response(why || "That file could not be fetched from WhatsApp.", { status: upstream.status || 502 });
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
        "Content-Disposition": upstream.headers.get("content-disposition") ?? `attachment; filename="${id}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const why = e instanceof Error && e.name === "TimeoutError" ? "took too long" : "is not reachable";
    return new Response(`The WhatsApp connector ${why}. Is it running?`, { status: 503 });
  }
}
