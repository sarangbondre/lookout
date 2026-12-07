// Run: node test-auth-state.mjs
// Checks that the WhatsApp login survives a round trip through the database store.
import { initAuthCreds } from "@whiskeysockets/baileys";
import { useSupabaseAuthState, clearSupabaseAuthState } from "./supabase-auth-state.mjs";

// Minimal in-memory stand-in for the parts of the Supabase client we use.
function fakeDb() {
  const rows = new Map(); // key -> value (stored as plain JSON, like jsonb)
  const table = () => {
    const q = { filters: [] };
    const api = {
      select: () => api,
      eq: (col, v) => (q.filters.push((r) => r[col] === v), api),
      in: (col, vs) => (q.filters.push((r) => vs.includes(r[col])), api),
      neq: (col, v) => (q.filters.push((r) => r[col] !== v), api),
      maybeSingle: async () => {
        const hit = [...rows].map(([key, value]) => ({ key, value })).find((r) => q.filters.every((f) => f(r)));
        return { data: hit ? { value: hit.value } : null, error: null };
      },
      then: (resolve) => {
        const data = [...rows].map(([key, value]) => ({ key, value })).filter((r) => q.filters.every((f) => f(r)));
        if (q.del) for (const r of data) rows.delete(r.key);
        resolve({ data, error: null });
      },
      upsert: async (input) => {
        for (const r of [].concat(input)) rows.set(r.key, JSON.parse(JSON.stringify(r.value)));
        return { error: null };
      },
      delete: () => ((q.del = true), api),
    };
    return api;
  };
  return { from: () => table(), rows };
}

let failed = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) failed++; };
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));

const db = fakeDb();
const first = await useSupabaseAuthState(db);
ok(!first.state.creds.me, "fresh store starts with new, unlinked credentials");
first.state.creds.me = { id: "919999999999:1@s.whatsapp.net", name: "Company" };
await first.saveCreds();

const second = await useSupabaseAuthState(db);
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

await clearSupabaseAuthState(db);
ok(db.rows.size === 0, "relink clears the whole login");
const third = await useSupabaseAuthState(db);
ok(!third.state.creds.me, "after clearing, a new QR login starts fresh");
ok(initAuthCreds().noiseKey.private.length === first.state.creds.noiseKey.private.length, "fresh creds have the expected shape");

console.log(failed ? `auth state: ${failed} failed` : "auth state: all 11 tests passed");
process.exit(failed ? 1 : 0);
