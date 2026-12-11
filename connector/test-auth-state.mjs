// Run: node test-auth-state.mjs
// Checks that the WhatsApp login survives a round trip through the database store.
import { initAuthCreds } from "@whiskeysockets/baileys";
import { useAuthState, clearAuthState } from "./pg-auth-state.mjs";

// Minimal in-memory stand-in for where the login is kept, so the round trip can
// be checked without a database.
function fakeIo() {
  const rows = new Map(); // key -> value, held as plain JSON like jsonb would
  return {
    read: async (key) => (rows.has(key) ? rows.get(key) : null),
    readMany: async (keys) => keys.filter((k) => rows.has(k)).map((k) => ({ key: k, value: rows.get(k) })),
    write: async (list) => { for (const r of list) rows.set(r.key, JSON.parse(JSON.stringify(r.value))); },
    remove: async (keys) => { for (const k of keys) rows.delete(k); },
    clear: async () => rows.clear(),
    size: () => rows.size,
  };
}

let failed = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) failed++; };
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));

const db = fakeIo();
const first = await useAuthState(db);
ok(!first.state.creds.me, "fresh store starts with new, unlinked credentials");
first.state.creds.me = { id: "919999999999:1@s.whatsapp.net", name: "Company" };
await first.saveCreds();

const second = await useAuthState(db);
ok(second.state.creds.me?.id === "919999999999:1@s.whatsapp.net", "linked account survives a restart");
ok(same(second.state.creds.noiseKey.private, first.state.creds.noiseKey.private), "binary keys survive a restart byte for byte");
ok(Buffer.isBuffer(second.state.creds.signedIdentityKey.public), "binary keys come back as Buffers");

const key = Buffer.from([1, 2, 3, 250]);
await second.state.keys.set({ session: { "abc.0": { record: key } }, "pre-key": { "7": { public: key, private: key } } });
const got = await second.state.keys.get("session", ["abc.0", "missing"]);
ok(same(got["abc.0"].record, key), "signal keys round-trip");
ok(!("missing" in got), "unknown keys are left out");
const pre = await second.state.keys.get("pre-key", ["7"]);
ok(same(pre["7"].private, key), "pre-keys round-trip");

await second.state.keys.set({ "pre-key": { "7": null } });
ok(Object.keys(await second.state.keys.get("pre-key", ["7"])).length === 0, "setting a key to null deletes it");

await clearAuthState(db);
ok(db.size() === 0, "relink clears the whole login");
const third = await useAuthState(db);
ok(!third.state.creds.me, "after clearing, a new QR login starts fresh");
ok(initAuthCreds().noiseKey.private.length === first.state.creds.noiseKey.private.length, "fresh creds have the expected shape");

console.log(failed ? `auth state: ${failed} failed` : "auth state: all 11 tests passed");
process.exit(failed ? 1 : 0);
