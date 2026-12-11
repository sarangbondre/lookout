// Lookout WhatsApp connector.
// Logs in via QR, syncs all groups, and stores every message in Supabase.
// Runs the same on your Mac or on a cloud host (Railway): the WhatsApp login, the live
// status/QR code and the Connect-page buttons all go through Supabase.
// Run: node --env-file=.env index.mjs   (or double-click Lookout.command)
import makeWASocket, {
  downloadContentFromMessage,
  useMultiFileAuthState,
  migrateAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import pino from "pino";
import os from "node:os";
import { runAlerts } from "./alerts.mjs";
import { writeQrFile, clearQrFile, qrSvg } from "./qr-file.mjs";
import { startControlServer } from "./control.mjs";
import { useAuthState, clearAuthState } from "./pg-auth-state.mjs";
import { many, maybeOne, one, run, upsertMany } from "./db.mjs";
import { digits, textOf, mediaOf, usableHistory, historyRows } from "./history.mjs";
import { selfIds, sendability } from "./sending.mjs";
import { appendFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.join(HERE, "auth");
const {
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  NUMBER_LABEL = "Primary",
  ALERTS_ENABLED,
  CONTROL_PORT, // optional local control server (off unless set)
  AUTH_STORE = "supabase", // "supabase" (default) or "files"
} = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_KEY (in connector/.env, or in your host's settings)");
  process.exit(1);
}

const log = pino({ level: "warn" });
const HOST = process.env.RAILWAY_SERVICE_NAME ? `Railway (${process.env.RAILWAY_ENVIRONMENT_NAME ?? "cloud"})` : os.hostname();

// ---------- Logging: console + connector.log, and a short tail for the Connect page ----------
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
    try { appendFileSync(LOG_FILE, `${new Date().toISOString()} ${level.toUpperCase()} ${line}\n`); } catch {}
    recent.push({ at: new Date().toISOString(), level, text: line.split("\n")[0] });
    if (recent.length > 30) recent.shift();
    publish();
  };
}

// ---------- State shown on the Connect page ----------
const state = {
  status: "starting", // starting | qr | connecting | connected | reconnecting | logged_out | offline
  qr: null,
  qrAt: null,
  phone: null,
  connectedAt: null,
  groups: [], // [{ id, name }]
  lastSyncAt: null,
  syncing: false,
  messagesStored: 0,
  lastMessageAt: null,
  lastError: null,
};

let cloud = false; // true once the 002_cloud.sql tables are present
let publishTimer = null;
function publish() {
  if (!cloud || publishTimer) return;
  publishTimer = setTimeout(() => { publishTimer = null; publishNow().catch(() => {}); }, 400);
}
async function publishNow() {
  if (!cloud) return;
  const row = {
    id: 1,
    status: state.status,
    qr: state.status === "qr" && state.qr ? qrSvg(state.qr, 6, 2) : null,
    qr_at: state.qrAt,
    phone: state.phone,
    label: NUMBER_LABEL,
    connected_at: state.connectedAt,
    groups: state.groups,
    last_sync_at: state.lastSyncAt,
    syncing: state.syncing,
    messages_stored: state.messagesStored,
    last_message_at: state.lastMessageAt,
    last_error: state.lastError,
    log: recent.slice(-12),
    host: HOST,
    heartbeat_at: new Date().toISOString(),
  };
  try {
    await upsertMany("connector_status", [row], {
      conflict: "id",
      update: Object.keys(row).filter((k) => k !== "id"),
      json: ["groups", "log"],
    });
  } catch (e) {
    process.stderr.write(`status publish failed: ${e.message}\n`);
  }
}
function setState(patch) {
  Object.assign(state, patch);
  publish();
}

// ---------- Shutdown: tell the dashboard we're offline ----------
let stopping = false;
async function shutdown(reason, code = 0) {
  if (stopping) return;
  stopping = true;
  console.log(reason);
  state.status = "offline";
  state.qr = null;
  await Promise.race([publishNow().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  process.exit(code);
}
process.on("unhandledRejection", (e) => console.error("Unexpected error (kept running):", e?.stack ?? e));
process.on("uncaughtException", (e) => console.error("Unexpected error (kept running):", e?.stack ?? e));
process.on("SIGINT", () => shutdown("Stopped (Ctrl+C)"));
process.on("SIGTERM", () => shutdown("Stopped"));
process.on("SIGHUP", () => shutdown("Stopped (Terminal window closed)"));
process.on("exit", (code) => { try { appendFileSync(LOG_FILE, `${new Date().toISOString()} EXIT code ${code}\n`); } catch {} });

// ---------- WhatsApp login storage ----------
async function detectCloudTables() {
  // Asked of the catalogue rather than by querying each table, so a table that
  // exists but happens to be empty is not mistaken for one that is missing.
  const wanted = ["wa_session", "connector_status", "connector_commands"];
  try {
    const found = await many(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name = any($1)`,
      [wanted],
    );
    const missing = wanted.filter((t) => !found.some((r) => r.table_name === t));
    if (missing.length) {
      console.error(
        `Database tables not found (${missing.join(", ")}). Apply the files in supabase/ to your database. ` +
          "Until then the login is kept on this machine and the Connect page can't see this connector.",
      );
      return false;
    }
    return true;
  } catch (e) {
    console.error(`Could not reach the database (${e.message}).`);
    return false;
  }
}

async function openAuthStore() {
  if (AUTH_STORE === "files" || !cloud) {
    const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    return { auth, saveCreds, clear: async () => rmSync(AUTH_DIR, { recursive: true, force: true }) };
  }
  const store = await useAuthState();
  // First run in the cloud setup: copy an existing login from this machine so no rescan is needed.
  if (!store.state.creds.me && existsSync(path.join(AUTH_DIR, "creds.json"))) {
    console.log("Moving the existing WhatsApp login from this Mac into the database...");
    const local = await useMultiFileAuthState(AUTH_DIR);
    const result = await migrateAuthState({ from: local.state, to: store.state, verify: false, skipExisting: false });
    await store.saveCreds();
    const copied = Object.values(result.counts).reduce((a, b) => a + b, 0);
    console.log(`Login moved (${copied} keys). The phone stays linked.`);
  }
  return { auth: store.state, saveCreds: store.saveCreds, clear: () => clearAuthState() };
}

// ---------- Groups and messages ----------
let numberId = null;
let teamPhones = new Set();
const groupIds = new Map(); // wa_group_id -> groups.id
let sock = null;
let store = null;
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
  const rows = await many(`select phone from team_members`);
  teamPhones = new Set(rows.map((t) => t.phone.replace(/\D/g, "")));
}

async function setNumberStatus(status, phone) {
  if (!numberId) {
    const existing = await maybeOne(`select id from wa_numbers where label = $1 limit 1`, [NUMBER_LABEL]);
    numberId = existing
      ? existing.id
      : (await one(`insert into wa_numbers (label, status, phone) values ($1, $2, $3) returning id`,
                   [NUMBER_LABEL, status, phone ?? null])).id;
    if (!existing) return; // the insert above already carries this status
  }
  // The phone number is only written when we have one: a reconnect should not
  // blank out the number that is already on the row.
  await run(
    `update wa_numbers set label = $2, status = $3, phone = coalesce($4, phone) where id = $1`,
    [numberId, NUMBER_LABEL, status, phone ?? null],
  );
}
const saveNumberStatus = (s, phone) =>
  setNumberStatus(s, phone).catch((e) => console.error("status update failed:", e.message));

async function syncGroups({ manual = false } = {}) {
  const s = sock;
  if (!s || state.status !== "connected") throw new Error("WhatsApp is not connected yet");
  const now = Date.now();
  if (now < syncPausedUntil)
    throw new Error(`WhatsApp asked us to slow down; syncing resumes in ${Math.ceil((syncPausedUntil - now) / 60000)} min`);
  if (manual && now - lastSyncStarted < MIN_MANUAL_SYNC_MS) throw new Error("Just synced; try again in a few seconds");
  if (state.syncing) throw new Error("A sync is already running");
  lastSyncStarted = now;
  setState({ syncing: true });
  try {
    const all = await s.groupFetchAllParticipating();
    const me = selfIds(s.user);
    const rows = Object.values(all).map((g) => ({
      wa_number_id: numberId,
      wa_group_id: g.id,
      name: g.subject,
      ...sendability(g, me),
    }));
    if (rows.length) {
      // Conflicts are ignored so owner / SLA / kind edits made in the web app survive.
      await upsertMany("groups", rows, { conflict: "wa_group_id" });
      const data = await many(`select id, wa_group_id, name, announce, can_send from groups`);
      for (const g of data) groupIds.set(g.wa_group_id, g.id);
      const known = new Map(data.map((g) => [g.wa_group_id, g]));
      // Name and posting rights come from WhatsApp, so an existing row is corrected
      // when they change there — unlike kind / owner / SLA, which the user owns.
      for (const g of Object.values(all)) {
        const id = groupIds.get(g.id);
        if (!id) continue;
        const was = known.get(g.id);
        const now = { name: g.subject, ...sendability(g, me) };
        const changed = !was || ["name", "announce", "can_send"].some((k) => was[k] !== now[k]);
        if (changed) {
          await run(`update groups set name = $2, announce = $3, can_send = $4 where id = $1`,
                    [id, now.name, now.announce, now.can_send]);
        }
      }
    }
    setState({
      groups: Object.values(all)
        .map((g) => ({ id: groupIds.get(g.id) ?? null, name: g.subject }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      lastSyncAt: new Date().toISOString(),
      lastError: null,
    });
    console.log(`Synced ${rows.length} groups`);
    return rows.length;
  } catch (e) {
    if (/rate-overlimit/i.test(e?.message ?? "")) {
      syncPausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
      throw new Error("WhatsApp asked us to slow down; group sync paused for 5 minutes (messages still arrive)");
    }
    throw e;
  } finally {
    setState({ syncing: false });
  }
}

function scheduleSync(delay = 5000) {
  // Wait for a quiet moment, and never sync more often than once a minute on our own.
  clearTimeout(syncTimer);
  const wait = Math.max(delay, lastSyncStarted + MIN_AUTO_SYNC_MS - Date.now(), syncPausedUntil - Date.now());
  syncTimer = setTimeout(
    () => syncGroups().catch((e) => { setState({ lastError: e.message }); console.error("group sync failed:", e.message); }),
    wait,
  );
}

// Group renames arrive as groups.update events. Fetching the group list makes the library
// emit groups.update for every group, so this must NOT trigger another fetch.
async function applyGroupUpdates(updates) {
  for (const u of updates) {
    if (!u?.id || typeof u.subject !== "string") continue;
    const id = groupIds.get(u.id);
    if (!id) continue; // unknown group: the next sync picks it up
    const known = state.groups.find((g) => g.id === id);
    if (known && known.name === u.subject) continue;
    await run(`update groups set name = $2 where id = $1`, [id, u.subject]);
    if (known) { known.name = u.subject; publish(); }
  }
}

async function storeMessage(s, m) {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith("@g.us")) return; // groups only
  let groupId = groupIds.get(jid);
  if (!groupId) {
    const meta = await s.groupMetadata(jid).catch(() => null);
    if (!meta) return;
    const data = await one(
      `insert into groups (wa_number_id, wa_group_id, name) values ($1, $2, $3)
       on conflict (wa_group_id) do update set name = excluded.name
       returning id`,
      [numberId, jid, meta.subject],
    );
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
  let error = null;
  try {
    await upsertMany(
      "messages",
      [
        {
          group_id: groupId,
          wa_message_id: m.key.id,
          sender_name: m.pushName ?? null,
          sender_phone: sender || null,
          is_team: isTeam,
          body,
          media: mediaOf(m),
          sent_at: new Date(ts * 1000).toISOString(),
        },
      ],
      { conflict: "wa_message_id", json: ["media"] },
    );
  } catch (e) {
    error = e;
  }
  if (error) {
    setState({ lastError: `Saving a message failed: ${error.message}` });
    console.error("store failed:", error.message);
    return;
  }
  setState({ messagesStored: state.messagesStored + 1, lastMessageAt: new Date().toISOString() });
  console.log(`Saved a ${isTeam ? "team" : "client"} message`);
}

// ---------- History backfill ----------
// WhatsApp hands over a batch of past messages when a device links (and in chunks
// afterwards). Without this the dashboard only ever knows what arrived since linking,
// so every older group looks silent and triage has nothing to judge on.
// This is a bulk path on purpose: one group lookup and chunked upserts, not a round
// trip per message, because a first sync can carry thousands.
const HISTORY_CHUNK = 500;

// Archived state only reaches us with history or a live chats.update — it is a
// per-person chat setting, not part of a group's metadata, so a sync cannot ask for it.
async function storeArchived(chats) {
  const all = chats ?? [];
  const rows = all.filter((c) => c?.id?.endsWith("@g.us") && typeof c.archive === "boolean");
  if (all.length && !rows.length) {
    // Worth saying: it means WhatsApp sent chat state that carried no archive flag,
    // which looks identical to "nothing is archived" unless we say so.
    const groups = all.filter((c) => c?.id?.endsWith("@g.us")).length;
    console.log(`Chat state: ${all.length} chats (${groups} groups), none carrying an archive flag`);
  }
  if (!rows.length) return 0;
  console.log(`Chat state: ${rows.length} group chats carry an archive flag`);
  let changed = 0;
  for (const c of rows) {
    const id = groupIds.get(c.id);
    if (!id) continue;
    const n = await run(`update groups set archived = $2 where id = $1 and archived = $3`,
                        [id, c.archive, !c.archive]).catch(() => 0);
    changed += n;
  }
  return changed;
}

async function storeHistory(messages, chats = []) {
  const usable = usableHistory(messages);
  if (!usable.length) return 0;

  // Make sure every group in this batch has a row, so no message is dropped for
  // want of one. Group names come from the history's own chat list when we have it.
  const jids = new Set(usable.map((u) => u.jid));
  if ([...jids].some((j) => !groupIds.has(j))) {
    const data = await many(`select id, wa_group_id from groups`);
    for (const g of data) groupIds.set(g.wa_group_id, g.id);
  }
  const missing = [...jids].filter((j) => !groupIds.has(j));
  if (missing.length) {
    const names = new Map((chats ?? []).map((c) => [c.id, c.name ?? c.subject]));
    const rows = missing.map((j) => ({ wa_number_id: numberId, wa_group_id: j, name: names.get(j) ?? j.split("@")[0] }));
    await upsertMany("groups", rows, { conflict: "wa_group_id" }).catch((e) =>
      console.error("history: adding groups failed:", e.message),
    );
    const data = await many(`select id, wa_group_id from groups where wa_group_id = any($1)`, [missing]);
    for (const g of data) groupIds.set(g.wa_group_id, g.id);
    scheduleSync(5000); // pick up proper names and membership on the next sync
  }

  const rows = historyRows(usable, { groupIds, teamPhones });
  if (!rows.length) return 0;

  let saved = 0;
  for (let i = 0; i < rows.length; i += HISTORY_CHUNK) {
    const chunk = rows.slice(i, i + HISTORY_CHUNK);
    try {
      // Conflicts update rather than being ignored: a re-sync then backfills `media`
      // on rows saved before it existed. Every column here is read from the same
      // message, so nothing is lost by overwriting.
      await upsertMany("messages", chunk, {
        conflict: "wa_message_id",
        update: ["sender_name", "sender_phone", "is_team", "body", "media", "sent_at"],
        json: ["media"],
      });
    } catch (e) {
      setState({ lastError: `Saving history failed: ${e.message}` });
      console.error("history chunk failed:", e.message);
      break;
    }
    saved += chunk.length;
  }
  if (saved) {
    const newest = rows.reduce((a, r) => (r.sent_at > a ? r.sent_at : a), state.lastMessageAt ?? "");
    setState({ messagesStored: state.messagesStored + saved, lastMessageAt: newest || state.lastMessageAt });
    console.log(`History: saved ${saved} past messages across ${jids.size} groups`);
  }
  return saved;
}

// ---------- Connection lifecycle ----------
function stopSocket() {
  clearInterval(alertTimer);
  clearTimeout(syncTimer);
  clearTimeout(restartTimer);
  const old = sock;
  sock = null;
  try { old?.ev.removeAllListeners(); } catch {}
  try { old?.end(undefined); } catch {}
}

async function forgetLogin() {
  await store?.clear().catch((e) => console.error(e.message));
  rmSync(AUTH_DIR, { recursive: true, force: true }); // never re-import a dead local login
  store = null;
  setState({ phone: null, groups: [], connectedAt: null, qr: null });
}

function restart(delay = 3000) {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => start().catch((e) => {
    setState({ lastError: e.message });
    console.error("restart failed:", e.message);
    restart(5000);
  }), delay);
}

async function start() {
  stopSocket();
  const gen = ++generation;
  setState({ status: "connecting", qr: null });
  await loadTeam().catch((e) => console.error("team load failed:", e.message));
  store ??= await openAuthStore();
  const { version } = await fetchLatestBaileysVersion();
  if (gen !== generation) return; // a newer start took over
  // syncFullHistory asks WhatsApp for past messages at link time, not just new ones.
  // Without it the board can only see what arrived since linking, so older groups
  // look silent. The history lands on 'messaging-history.set' below.
  const s = makeWASocket({ version, auth: store.auth, logger: log, syncFullHistory: true });
  sock = s;

  s.ev.on("creds.update", () => store?.saveCreds().catch((e) => console.error(e.message)));

  s.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (gen !== generation) return;
    if (qr) {
      setState({ status: "qr", qr, qrAt: new Date().toISOString() });
      console.log("New QR code ready: scan it on the Connect page");
      if (process.stdout.isTTY) qrcode.generate(qr, { small: true });
      try { writeQrFile(qr); } catch {}
      await saveNumberStatus("qr");
    }
    if (connection === "open") {
      setState({
        status: "connected",
        qr: null,
        phone: digits(s.user?.id),
        connectedAt: new Date().toISOString(),
        lastError: null,
      });
      console.log("Connected");
      try { clearQrFile(); } catch {}
      await saveNumberStatus("connected", state.phone);
      scheduleSync(1000);
      if (ALERTS_ENABLED === "true") {
        clearInterval(alertTimer);
        alertTimer = setInterval(() => runAlerts(s).catch(console.error), 60 * 1000);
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
        setState({ status: "logged_out" });
        await saveNumberStatus("disconnected");
        await forgetLogin();
        restart(1500);
        return;
      }
      setState({ status: "reconnecting" });
      restart(3000);
    }
  });

  s.ev.on("groups.upsert", () => scheduleSync()); // joined or created a group
  s.ev.on("groups.update", (u) => applyGroupUpdates(u).catch((e) => console.error("rename failed:", e.message)));
  s.ev.on("messages.upsert", async ({ messages }) => {
    for (const m of messages) await storeMessage(s, m).catch((e) => console.error(e.message));
  });

  // Past messages, in chunks, after linking. This is what gives each group a trail.
  s.ev.on("messaging-history.set", async ({ messages, chats, progress, isLatest }) => {
    if (gen !== generation) return;
    const pct = typeof progress === "number" ? ` (${Math.round(progress)}%)` : "";
    try {
      // Chats carry the archived flag and arrive whether or not the batch has
      // messages, so they are handled on their own.
      const flipped = await storeArchived(chats);
      if (flipped) console.log(`${flipped} group${flipped === 1 ? "" : "s"} marked archived or unarchived`);
      const saved = await storeHistory(messages, chats);
      if (saved || isLatest) console.log(`History sync${pct}: ${saved} messages saved${isLatest ? " — done" : ""}`);
    } catch (e) {
      console.error("history sync failed:", e.message);
    }
  });
  s.ev.on("chats.update", async (updates) => {
    if (gen !== generation) return;
    try {
      const n = await storeArchived(updates);
      if (n) console.log(`${n} group${n === 1 ? "" : "s"} archived or unarchived on the phone`);
    } catch (e) {
      console.error("chat update failed:", e.message);
    }
  });
  s.ev.on("messaging-history.status", ({ status }) => {
    if (gen === generation && status === "complete") console.log("History sync complete");
  });

  clearInterval(teamTimer);
  teamTimer = setInterval(() => loadTeam().catch(() => {}), 5 * 60 * 1000);
}

// ---------- Actions (Connect page buttons) ----------
const EXT = { image: "jpg", video: "mp4", audio: "ogg", sticker: "webp", document: "bin" };
const defaultName = (d, id) => {
  const fromMime = d.mimetype?.split(";")[0]?.split("/")[1];
  return `whatsapp-${d.type}-${id.slice(0, 8)}.${fromMime || EXT[d.type] || "bin"}`;
};

async function countArchived() {
  const row = await one(`select count(*)::int as n from groups where archived = true`);
  return row.n;
}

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
  sync: async () => ({ groups: await syncGroups({ manual: true }) }),
  // Send a message to a group from the dashboard. The reply comes back through
  // messages.upsert (fromMe), so it is stored as a team message like any other.
  reply: async ({ groupId, text } = {}) => {
    const body = typeof text === "string" ? text.trim() : "";
    if (!groupId || !body) throw new Error("Nothing to send");
    if (body.length > 4000) throw new Error("Message is too long");
    if (!sock || state.status !== "connected") throw new Error("WhatsApp is not linked right now");
    const g = await maybeOne(`select wa_group_id, name, can_send from groups where id = $1`, [groupId]);
    if (!g?.wa_group_id) throw new Error("That group isn't on this WhatsApp number");
    if (g.can_send === false) throw new Error("Only admins can post in that group");
    await sock.sendMessage(g.wa_group_id, { text: body });
    console.log(`Replied in ${g.name}`);
    return { ok: true, group: g.name };
  },
  // Fetch one file from WhatsApp, right now, because someone clicked it.
  // Nothing is written to the database or kept on disk here: the bytes are streamed
  // straight back to the browser, which saves them wherever the person chooses.
  media: async ({ messageId } = {}) => {
    if (!messageId) throw new Error("No message given");
    if (!sock || state.status !== "connected") throw new Error("WhatsApp is not linked right now");
    const m = await maybeOne(`select media, body from messages where wa_message_id = $1`, [messageId]);
    const d = m?.media;
    if (!d) {
      // Normal, not a fault: messages stored before media descriptors existed, and
      // plain text messages, have nothing to fetch.
      const e = new Error("No file is saved against that message");
      e.status = 404;
      throw e;
    }
    let stream;
    try {
      stream = await downloadContentFromMessage(
        { mediaKey: Buffer.from(d.mediaKey, "base64"), directPath: d.directPath, url: d.url },
        d.type,
      );
    } catch (err) {
      // WhatsApp keeps media for a limited time, so this is the ordinary ending for
      // anything old. The upstream message names internal URLs; don't pass it on.
      console.error(`media fetch failed for ${messageId}:`, err?.message ?? err);
      const e = new Error("WhatsApp no longer has this file. It only keeps media for a limited time.");
      e.status = 410;
      throw e;
    }
    return {
      stream,
      mimetype: d.mimetype || "application/octet-stream",
      fileName: d.fileName || defaultName(d, messageId),
    };
  },
  // A group's picture, fetched when the dashboard asks and not before.
  // Asking WhatsApp for 312 pictures on every sync is exactly the traffic that gets a
  // number banned, so this is one request, for one group, on demand. The bytes are
  // streamed through; nothing is stored here or in the database.
  icon: async ({ groupId } = {}) => {
    if (!groupId) throw new Error("No group given");
    if (!sock || state.status !== "connected") throw new Error("WhatsApp is not linked right now");
    const g = await maybeOne(`select wa_group_id from groups where id = $1`, [groupId]);
    if (!g?.wa_group_id) throw new Error("That group isn't on this WhatsApp number");

    // "preview" is the small version: a list of avatars should not pull full-size images.
    const url = await sock.profilePictureUrl(g.wa_group_id, "preview").catch(() => undefined);
    if (!url) {
      // Plenty of groups simply have no picture. Not a fault.
      const e = new Error("That group has no picture");
      e.status = 404;
      throw e;
    }
    const res = await fetch(url);
    if (!res.ok || !res.body) {
      const e = new Error("WhatsApp would not serve that picture");
      e.status = 502;
      throw e;
    }
    return { body: res.body, mimetype: res.headers.get("content-type") || "image/jpeg" };
  },
  // Pull chat state (archived, pinned, muted) from WhatsApp again without re-linking.
  // Archive lives in app state rather than group metadata, so this is the only way to
  // learn it for chats that were already archived before Lookout started watching.
  // The answer arrives as chats.update events, which storeArchived handles.
  resyncChats: async () => {
    if (!sock || state.status !== "connected") throw new Error("WhatsApp is not linked right now");
    const before = await countArchived();
    await sock.resyncAppState(["regular_high", "regular_low", "regular"], false);
    // The events land asynchronously, so give them a moment before reporting.
    await new Promise((r) => setTimeout(r, 4000));
    const after = await countArchived();
    console.log(`Chat resync done: ${after} archived group${after === 1 ? "" : "s"} (was ${before})`);
    return { ok: true, archived: after, was: before };
  },
  relink: async () => {
    // Log this device out (if linked), forget the login, and show a fresh QR code.
    console.log("Relink requested from the Connect page");
    const s = sock;
    generation++; // ignore events from the old socket
    try { if (s && state.status === "connected") await s.logout(); } catch {}
    stopSocket();
    await forgetLogin();
    await saveNumberStatus("disconnected");
    setState({ status: "starting" });
    restart(500);
    return { ok: true };
  },
};

// Commands queued by the dashboard (works wherever the connector runs).
let polling = false;
async function pollCommands() {
  if (!cloud || polling) return;
  polling = true;
  try {
    const data = await many(
      `select * from connector_commands where done_at is null order by created_at limit 5`,
    ).catch(() => []);
    for (const cmd of data) {
      // Claim it first so a command never runs twice. The update only matches a
      // command nobody has claimed, so two connectors cannot both take it.
      const claimed = await run(
        `update connector_commands set done_at = now(), result = 'running'
          where id = $1 and done_at is null`,
        [cmd.id],
      );
      if (!claimed) continue;
      let result;
      try {
        const r = await actions[cmd.action]?.(cmd.payload ?? undefined);
        result =
          cmd.action === "sync"
            ? `Synced ${r?.groups ?? 0} groups`
            : cmd.action === "reply"
              ? `Sent to ${r?.group ?? "the group"}`
              : "Old link removed; new QR code coming";
      } catch (e) {
        result = `Failed: ${e.message}`;
      }
      await run(`update connector_commands set result = $2, done_at = now() where id = $1`, [cmd.id, result]);
    }
  } finally {
    polling = false;
  }
}

// ---------- Boot ----------
console.log(`Connector starting on ${HOST}`);
if (CONTROL_PORT) startControlServer(Number(CONTROL_PORT), actions);
cloud = await detectCloudTables().catch(() => false);

// Only one connector may use the WhatsApp login at a time (two would knock each other off).
async function otherConnectorAlive() {
  const data = await maybeOne(`select status, host, heartbeat_at from connector_status where id = 1`);
  if (!data?.heartbeat_at || data.status === "offline" || data.host === HOST) return null;
  return Date.now() - new Date(data.heartbeat_at).getTime() < 45 * 1000 ? data.host : null;
}
if (cloud && process.env.ALLOW_SECOND_CONNECTOR !== "true") {
  for (;;) {
    const other = await otherConnectorAlive().catch(() => null);
    if (!other) break;
    console.error(`Another connector is already running on ${other}. Waiting for it to stop (checking every 30s)...`);
    await new Promise((r) => setTimeout(r, 30 * 1000));
  }
}

if (cloud) {
  // Old commands from before this start are stale: drop them.
  await run(
    `update connector_commands set done_at = now(), result = 'Skipped (connector restarted)' where done_at is null`,
  );
  setInterval(() => publishNow().catch(() => {}), 10 * 1000); // heartbeat
  setInterval(() => pollCommands().catch(() => {}), 3 * 1000);
  publish();
}
start().catch((e) => {
  setState({ lastError: e.message });
  console.error("Start failed:", e?.stack ?? e);
  restart(5000);
});
