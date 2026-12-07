// GroupWatch WhatsApp connector.
// Logs in via QR, syncs all groups, and stores every message in Supabase.
// Also runs a small control server on http://127.0.0.1:3001 that the dashboard's
// Connect page uses to show the QR code, the link status, and to relink or sync.
// Run: node --env-file=.env index.mjs   (or double-click GroupWatch.command)
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import { createClient } from "@supabase/supabase-js";
import qrcode from "qrcode-terminal";
import pino from "pino";
import { runAlerts } from "./alerts.mjs";
import { writeQrFile, clearQrFile, qrSvg } from "./qr-file.mjs";
import { startControlServer } from "./control.mjs";
import { appendFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.join(HERE, "auth");
const {
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  NUMBER_LABEL = "Primary",
  ALERTS_ENABLED,
  CONTROL_PORT = "3001",
} = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_KEY in connector/.env");
  process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
const log = pino({ level: "warn" });

// ---------- Logging: mirror everything to connector.log, keep a short tail for the UI ----------
const LOG_FILE = path.join(HERE, "connector.log");
const recent = [];
for (const level of ["log", "error"]) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    orig(...args);
    const line = args
      .map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a)))
      .join(" ");
    if (line.length >= 2000) return; // skip the big terminal QR drawing
    const stamped = `${new Date().toISOString()} ${level.toUpperCase()} ${line}`;
    try { appendFileSync(LOG_FILE, stamped + "\n"); } catch {}
    recent.push({ at: new Date().toISOString(), level, text: line.split("\n")[0] });
    if (recent.length > 30) recent.shift();
  };
}
process.on("unhandledRejection", (e) => console.error("Unexpected error (kept running):", e?.stack ?? e));
process.on("uncaughtException", (e) => console.error("Unexpected error (kept running):", e?.stack ?? e));
process.on("SIGINT", () => { console.log("Stopped (Ctrl+C)"); process.exit(0); });
process.on("SIGTERM", () => { console.log("Stopped"); process.exit(0); });
process.on("SIGHUP", () => { console.log("Stopped (Terminal window closed)"); process.exit(0); });
process.on("exit", (code) => { try { appendFileSync(LOG_FILE, `${new Date().toISOString()} EXIT code ${code}\n`); } catch {} });

// ---------- State shown on the Connect page ----------
const state = {
  status: "starting", // starting | qr | connecting | connected | reconnecting | logged_out
  qr: null, // latest QR text
  qrAt: null,
  phone: null,
  connectedAt: null,
  groups: [], // [{ name, id }]
  lastSyncAt: null,
  syncing: false,
  messagesStored: 0,
  lastMessageAt: null,
  lastError: null,
};

const digits = (jid = "") => jid.split("@")[0].split(":")[0];
let numberId = null;
let teamPhones = new Set();
const groupIds = new Map(); // wa_group_id -> groups.id
let sock = null;
let generation = 0; // bumps on every (re)start so stale sockets are ignored
let alertTimer = null;
let syncTimer = null;
let teamTimer = null;
let restartTimer = null;
let lastSyncStarted = 0;
let syncPausedUntil = 0;
const MIN_AUTO_SYNC_MS = 60 * 1000; // never fetch the full group list more than once a minute on its own
const MIN_MANUAL_SYNC_MS = 15 * 1000;
const RATE_LIMIT_PAUSE_MS = 5 * 60 * 1000;

async function loadTeam() {
  const { data } = await db.from("team_members").select("phone");
  teamPhones = new Set((data ?? []).map((t) => t.phone.replace(/\D/g, "")));
}

async function setStatus(status, phone) {
  const row = { label: NUMBER_LABEL, status, ...(phone ? { phone } : {}) };
  if (numberId) {
    await db.from("wa_numbers").update(row).eq("id", numberId);
  } else {
    const { data } = await db.from("wa_numbers").insert(row).select("id").single();
    numberId = data?.id ?? null;
  }
}
const saveStatus = (s, phone) => setStatus(s, phone).catch((e) => console.error("status update failed:", e.message));

async function syncGroups(s = sock, { manual = false } = {}) {
  if (!s || state.status !== "connected") throw new Error("WhatsApp is not connected yet");
  const now = Date.now();
  if (now < syncPausedUntil)
    throw new Error(`WhatsApp asked us to slow down; syncing resumes in ${Math.ceil((syncPausedUntil - now) / 60000)} min`);
  if (manual && now - lastSyncStarted < MIN_MANUAL_SYNC_MS) throw new Error("Just synced; try again in a few seconds");
  if (state.syncing) throw new Error("A sync is already running");
  lastSyncStarted = now;
  state.syncing = true;
  try {
    const all = await s.groupFetchAllParticipating();
    const rows = Object.values(all).map((g) => ({ wa_number_id: numberId, wa_group_id: g.id, name: g.subject }));
    if (rows.length) {
      // ignoreDuplicates keeps owner / SLA / kind edits made in the web app.
      const up = await db.from("groups").upsert(rows, { onConflict: "wa_group_id", ignoreDuplicates: true });
      if (up.error) throw new Error(up.error.message);
      const { data } = await db.from("groups").select("id, wa_group_id, name");
      for (const g of data ?? []) groupIds.set(g.wa_group_id, g.id);
      const known = new Map((data ?? []).map((g) => [g.wa_group_id, g.name]));
      for (const g of Object.values(all)) {
        const id = groupIds.get(g.id);
        if (id && known.get(g.id) !== g.subject) await db.from("groups").update({ name: g.subject }).eq("id", id);
      }
    }
    state.groups = Object.values(all)
      .map((g) => ({ id: groupIds.get(g.id) ?? null, name: g.subject }))
      .sort((a, b) => a.name.localeCompare(b.name));
    state.lastSyncAt = new Date().toISOString();
    state.lastError = null;
    console.log(`Synced ${rows.length} groups`);
    return rows.length;
  } catch (e) {
    if (/rate-overlimit/i.test(e?.message ?? "")) {
      syncPausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
      throw new Error("WhatsApp asked us to slow down; group sync paused for 5 minutes (messages still arrive)");
    }
    throw e;
  } finally {
    state.syncing = false;
  }
}

function scheduleSync(delay = 5000) {
  // Wait for a quiet moment, and never sync more often than once a minute on our own.
  clearTimeout(syncTimer);
  const wait = Math.max(delay, lastSyncStarted + MIN_AUTO_SYNC_MS - Date.now(), syncPausedUntil - Date.now());
  syncTimer = setTimeout(
    () => syncGroups().catch((e) => { state.lastError = e.message; console.error("group sync failed:", e.message); }),
    wait,
  );
}

// Group renames arrive as groups.update events. Note: fetching the group list makes the
// library emit groups.update for every group, so this must NOT trigger another fetch.
async function applyGroupUpdates(updates) {
  for (const u of updates) {
    if (!u?.id || typeof u.subject !== "string") continue;
    const known = state.groups.find((g) => g.id && groupIds.get(u.id) === g.id);
    if (known && known.name === u.subject) continue;
    const id = groupIds.get(u.id);
    if (!id) continue; // unknown group: the next sync picks it up
    await db.from("groups").update({ name: u.subject }).eq("id", id);
    if (known) known.name = u.subject;
  }
}

function textOf(m) {
  const c = m.message;
  if (!c) return null;
  return (
    c.conversation ||
    c.extendedTextMessage?.text ||
    c.imageMessage?.caption ||
    c.videoMessage?.caption ||
    c.documentMessage?.caption ||
    (c.imageMessage ? "[image]" : null) ||
    (c.audioMessage ? "[voice note]" : null) ||
    (c.documentMessage ? "[document]" : null) ||
    null
  );
}

async function storeMessage(s, m) {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith("@g.us")) return; // groups only
  let groupId = groupIds.get(jid);
  if (!groupId) {
    const meta = await s.groupMetadata(jid).catch(() => null);
    if (!meta) return;
    const { data } = await db
      .from("groups")
      .upsert({ wa_number_id: numberId, wa_group_id: jid, name: meta.subject }, { onConflict: "wa_group_id" })
      .select("id")
      .single();
    groupId = data?.id;
    if (!groupId) return;
    groupIds.set(jid, groupId);
    scheduleSync(2000);
  }
  const body = textOf(m);
  if (body === null) return;
  const sender = digits(m.key.participant || m.participant || "");
  const isTeam = m.key.fromMe || teamPhones.has(sender);
  const ts = Number(m.messageTimestamp?.toString?.() ?? m.messageTimestamp ?? Date.now() / 1000);
  const { error } = await db.from("messages").upsert(
    {
      group_id: groupId,
      wa_message_id: m.key.id,
      sender_name: m.pushName ?? null,
      sender_phone: sender || null,
      is_team: isTeam,
      body,
      sent_at: new Date(ts * 1000).toISOString(),
    },
    { onConflict: "wa_message_id", ignoreDuplicates: true },
  );
  if (error) {
    state.lastError = `Saving a message failed: ${error.message}`;
    console.error("store failed:", error.message);
    return;
  }
  state.messagesStored += 1;
  state.lastMessageAt = new Date().toISOString();
}

function stopSocket() {
  clearInterval(alertTimer);
  clearTimeout(syncTimer);
  clearTimeout(restartTimer);
  const old = sock;
  sock = null;
  try { old?.ev.removeAllListeners(); } catch {}
  try { old?.end(undefined); } catch {}
}

function wipeLogin() {
  rmSync(AUTH_DIR, { recursive: true, force: true });
  state.phone = null;
  state.groups = [];
  state.connectedAt = null;
}

function restart(delay = 3000) {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => start().catch((e) => {
    state.lastError = e.message;
    console.error("restart failed:", e.message);
    restart(5000);
  }), delay);
}

async function start() {
  stopSocket();
  const gen = ++generation;
  state.status = "connecting";
  state.qr = null;
  await loadTeam().catch((e) => console.error("team load failed:", e.message));
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  if (gen !== generation) return; // a newer start took over
  const s = makeWASocket({ version, auth, logger: log, syncFullHistory: false });
  sock = s;

  s.ev.on("creds.update", saveCreds);

  s.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (gen !== generation) return;
    if (qr) {
      state.status = "qr";
      state.qr = qr;
      state.qrAt = new Date().toISOString();
      console.log("New QR code ready: scan it on the Connect page (http://localhost:3000/connect)");
      qrcode.generate(qr, { small: true });
      writeQrFile(qr);
      await saveStatus("qr");
    }
    if (connection === "open") {
      state.status = "connected";
      state.qr = null;
      state.phone = digits(s.user?.id);
      state.connectedAt = new Date().toISOString();
      state.lastError = null;
      console.log("Connected");
      clearQrFile();
      await saveStatus("connected", state.phone);
      scheduleSync(1000);
      if (ALERTS_ENABLED === "true") {
        clearInterval(alertTimer);
        alertTimer = setInterval(() => runAlerts(s, db).catch(console.error), 60 * 1000);
        console.log("Leadership alerts on (checked every minute)");
      }
    }
    if (connection === "close") {
      clearInterval(alertTimer);
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log(`Connection closed (code ${code ?? "none"}: ${lastDisconnect?.error?.message ?? "no reason"})`);
      if (code === DisconnectReason.loggedOut) {
        // The phone removed this device. Forget the old login and show a fresh QR code.
        console.log("This device was removed from the phone. Clearing the old login and making a new QR code.");
        state.status = "logged_out";
        await saveStatus("disconnected");
        wipeLogin();
        restart(1500);
        return;
      }
      state.status = "reconnecting";
      restart(3000);
    }
  });

  s.ev.on("groups.upsert", () => scheduleSync()); // joined or created a group
  s.ev.on("groups.update", (u) => applyGroupUpdates(u).catch((e) => console.error("rename failed:", e.message)));
  s.ev.on("messages.upsert", async ({ messages }) => {
    for (const m of messages) await storeMessage(s, m).catch((e) => console.error(e.message));
  });

  clearInterval(teamTimer);
  teamTimer = setInterval(() => loadTeam().catch(() => {}), 5 * 60 * 1000);
}

// ---------- Actions for the Connect page ----------
const actions = {
  status: () => ({
    status: state.status,
    qrSvg: state.status === "qr" && state.qr ? qrSvg(state.qr, 6, 2) : null,
    qrAt: state.qrAt,
    phone: state.phone,
    connectedAt: state.connectedAt,
    groups: state.groups,
    lastSyncAt: state.lastSyncAt,
    syncing: state.syncing,
    messagesStored: state.messagesStored,
    lastMessageAt: state.lastMessageAt,
    lastError: state.lastError,
    label: NUMBER_LABEL,
    log: recent.slice(-12),
  }),
  sync: async () => ({ groups: await syncGroups(sock, { manual: true }) }),
  relink: async () => {
    // Log this device out (if linked), forget the login, and show a fresh QR code.
    console.log("Relink requested from the Connect page");
    const s = sock;
    generation++; // ignore events from the old socket
    try { if (s && state.status === "connected") await s.logout(); } catch {}
    stopSocket();
    wipeLogin();
    await saveStatus("disconnected");
    state.status = "starting";
    restart(500);
    return { ok: true };
  },
};

startControlServer(Number(CONTROL_PORT), actions);
console.log("Connector starting");
start().catch((e) => {
  state.lastError = e.message;
  console.error("Start failed:", e?.stack ?? e);
  restart(5000);
});
