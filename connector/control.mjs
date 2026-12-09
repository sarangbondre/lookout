// Small local HTTP server the dashboard's Connect page talks to.
// Listens on 127.0.0.1 only, so nothing outside this Mac can reach it.
//   GET  /status  -> link status, QR code (SVG), groups, recent log lines
//   POST /sync    -> sync groups now
//   POST /relink  -> log out, forget the login, show a fresh QR code
//   POST /resync-chats -> ask WhatsApp for chat state again (archived, etc)
//   POST /reply   -> send a message to a group: { groupId, text }
//   GET  /media    -> stream one image/file from WhatsApp: ?id=<wa_message_id>
//   GET  /icon     -> stream a group's picture: ?id=<group id>
import http from "node:http";

const ALLOWED_ORIGINS = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
const MAX_BODY = 16 * 1024;

// Reads a small JSON request body. Only /reply needs one.
async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) throw new Error("Message is too long");
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Could not read the request");
  }
}

export function startControlServer(port, actions) {
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
    res.setHeader("Cache-Control", "no-store");
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    // Only the dashboard (or a direct local request) may trigger actions.
    if (req.method === "POST" && origin && !ALLOWED_ORIGINS.has(origin)) return send(403, { error: "Not allowed" });

    const route = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
    try {
      if (route === "GET /status") return send(200, actions.status());
      if (route === "POST /sync") return send(200, await actions.sync());
      if (route === "POST /relink") return send(200, await actions.relink());
      if (route === "POST /resync-chats") return send(200, await actions.resyncChats());
      if (route === "POST /reply") return send(200, await actions.reply(await readJson(req)));
      if (route === "GET /media") {
        // Streamed, not buffered: a video should not sit in memory on the way past.
        const id = new URL(req.url, "http://127.0.0.1").searchParams.get("id");
        const { stream, mimetype, fileName } = await actions.media({ messageId: id });
        res.writeHead(200, {
          "Content-Type": mimetype,
          // The browser saves it; this server keeps no copy.
          "Content-Disposition": `attachment; filename="${fileName.replace(/[^\w.\-]/g, "_")}"`,
          "Cache-Control": "no-store",
        });
        stream.on("error", () => res.destroy());
        return stream.pipe(res);
      }
      if (route === "GET /icon") {
        const id = new URL(req.url, "http://127.0.0.1").searchParams.get("id");
        const { body, mimetype } = await actions.icon({ groupId: id });
        // Short-lived cache: a picture rarely changes, and this keeps repeat renders
        // of the board from asking WhatsApp again.
        res.writeHead(200, { "Content-Type": mimetype, "Cache-Control": "private, max-age=3600" });
        const { Readable } = await import("node:stream");
        return Readable.fromWeb(body).pipe(res);
      }
      return send(404, { error: "Not found" });
    } catch (e) {
      // Some failures are the client's (no such file), not this server's.
      return send(e?.status ?? 500, { error: e?.message ?? String(e) });
    }
  });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE")
    {
      // Two connectors on one WhatsApp login fight each other: stop this one.
      console.error(`Port ${port} is busy: another connector is already running. Close it, then start again.`);
      process.exit(1);
    }
    else console.error("Control server error:", e.message);
  });
  server.listen(port, "127.0.0.1", () => console.log(`Control server on http://127.0.0.1:${port}`));
  return server;
}
