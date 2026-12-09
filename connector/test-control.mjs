import { startControlServer } from "./control.mjs";
import { Writable } from "node:stream";
let relinked = 0;
let sent = null;
const srv = startControlServer(3099, {
  status: () => ({ status: "qr", qrSvg: "<svg/>" }),
  sync: async () => { throw new Error("WhatsApp is not connected yet"); },
  relink: async () => { relinked++; return { ok: true }; },
  reply: async ({ groupId, text } = {}) => {
    if (!groupId || !text) throw new Error("Nothing to send");
    sent = { groupId, text };
    return { ok: true, group: "Acme" };
  },
});
srv.on("error", () => {});
function call(method, url, origin, reqBody) {
  return new Promise((resolve) => {
    const req = { method, url, headers: origin ? { origin } : {} };
    // Only /reply reads a body; make it async-iterable like a real request.
    req[Symbol.asyncIterator] = async function* () { if (reqBody !== undefined) yield reqBody; };
    const headers = {}; let code = 200; let body = "";
    const res = {
      setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      writeHead: (c, h = {}) => { code = c; for (const k in h) headers[k.toLowerCase()] = h[k]; return res; },
      end: (b = "") => { body = b; resolve({ code, headers, json: body ? JSON.parse(body) : null }); },
    };
    srv.emit("request", req, res);
  });
}
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const D = "http://localhost:3000";
let r = await call("GET", "/status", D);
ok(r.code === 200 && r.json.status === "qr", "GET /status returns state");
ok(r.headers["access-control-allow-origin"] === D, "CORS allows the dashboard");
ok(r.headers["cache-control"] === "no-store", "status is never cached");
r = await call("POST", "/sync", D);
ok(r.code === 500 && r.json.error.includes("not connected"), "POST /sync reports errors");
r = await call("POST", "/relink", "http://evil.example");
ok(r.code === 403 && relinked === 0, "POST from another website is refused");
ok(r.headers["access-control-allow-origin"] === undefined, "no CORS header for other sites");
r = await call("POST", "/relink", D);
ok(r.code === 200 && relinked === 1, "POST /relink from the dashboard works");
r = await call("POST", "/reply", D, JSON.stringify({ groupId: "g1", text: "On it" }));
ok(r.code === 200 && sent?.groupId === "g1" && sent?.text === "On it", "POST /reply forwards the message");
r = await call("POST", "/reply", D, JSON.stringify({ groupId: "g1" }));
ok(r.code === 500 && r.json.error.includes("Nothing to send"), "POST /reply with no text is refused");
sent = null;
r = await call("POST", "/reply", "http://evil.example", JSON.stringify({ groupId: "g1", text: "hi" }));
ok(r.code === 403 && sent === null, "POST /reply from another website is refused");
r = await call("GET", "/nope");
ok(r.code === 404, "unknown path is 404");
r = await call("OPTIONS", "/relink", D);
ok(r.code === 204, "preflight answered");
srv.close(); process.exit();
