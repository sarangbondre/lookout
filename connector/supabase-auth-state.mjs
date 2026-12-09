// Stores the WhatsApp login in Supabase (table wa_session) instead of files,
// so the connector can run on any machine or cloud host and survive restarts.
// Mirrors Baileys' useMultiFileAuthState: one row for 'creds', one per signal key.
import { initAuthCreds, BufferJSON, proto } from "@whiskeysockets/baileys";

const encode = (value) => JSON.parse(JSON.stringify(value, BufferJSON.replacer));
const decode = (value) => JSON.parse(JSON.stringify(value), BufferJSON.reviver);

// How many key lookups fit comfortably in one request URL.
const KEY_BATCH = 80;

export async function useSupabaseAuthState(db) {
  const read = async (key) => {
    const { data, error } = await db.from("wa_session").select("value").eq("key", key).maybeSingle();
    if (error) throw new Error(`Reading WhatsApp login failed: ${error.message}`);
    return data ? decode(data.value) : null;
  };

  const creds = (await read("creds")) ?? initAuthCreds();

  const keys = {
    get: async (type, ids) => {
      const out = {};
      if (!ids.length) return out;
      const wanted = ids.map((id) => `${type}-${id}`);
      // These go into the URL, and a history sync asks for hundreds of keys at once,
      // which overruns the server's URI limit. Ask in batches instead.
      const rows = [];
      for (let i = 0; i < wanted.length; i += KEY_BATCH) {
        const { data, error } = await db
          .from("wa_session")
          .select("key, value")
          .in("key", wanted.slice(i, i + KEY_BATCH));
        if (error) throw new Error(`Reading WhatsApp keys failed: ${error.message}`);
        rows.push(...(data ?? []));
      }
      for (const row of rows) {
        const id = row.key.slice(type.length + 1);
        let value = decode(row.value);
        if (type === "app-state-sync-key" && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
        out[id] = value;
      }
      return out;
    },
    set: async (data) => {
      const upserts = [];
      const deletes = [];
      for (const type in data) {
        for (const id in data[type]) {
          const value = data[type][id];
          const key = `${type}-${id}`;
          if (value) upserts.push({ key, value: encode(value), updated_at: new Date().toISOString() });
          else deletes.push(key);
        }
      }
      for (let i = 0; i < upserts.length; i += 200) {
        const { error } = await db.from("wa_session").upsert(upserts.slice(i, i + 200), { onConflict: "key" });
        if (error) throw new Error(`Saving WhatsApp keys failed: ${error.message}`);
      }
      if (deletes.length) {
        const { error } = await db.from("wa_session").delete().in("key", deletes);
        if (error) throw new Error(`Removing WhatsApp keys failed: ${error.message}`);
      }
    },
  };

  return {
    state: { creds, keys },
    saveCreds: async () => {
      const { error } = await db
        .from("wa_session")
        .upsert({ key: "creds", value: encode(creds), updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) throw new Error(`Saving WhatsApp login failed: ${error.message}`);
    },
  };
}

// Forget the WhatsApp login entirely (used when the phone removes this device, or on relink).
export async function clearSupabaseAuthState(db) {
  const { error } = await db.from("wa_session").delete().neq("key", "");
  if (error) throw new Error(`Clearing WhatsApp login failed: ${error.message}`);
}
