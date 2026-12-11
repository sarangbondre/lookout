// Stores the WhatsApp login in Postgres (table wa_session) instead of files, so
// the connector survives restarts and can be moved to another machine.
// Mirrors Baileys' useMultiFileAuthState: one row for 'creds', one per signal key.
//
// These rows are the WhatsApp account. Anyone holding them can send as that
// number, so they are worth protecting at the database rather than only here:
// encrypting them at rest is still to do.
import { initAuthCreds, BufferJSON, proto } from "@whiskeysockets/baileys";
import { many, maybeOne, run, upsertMany } from "./db.mjs";

const encode = (value) => JSON.parse(JSON.stringify(value, BufferJSON.replacer));
const decode = (value) => JSON.parse(JSON.stringify(value), BufferJSON.reviver);

/**
 * Where the login is kept. Passed in so the round trip can be tested without a
 * database; everything above it is storage-agnostic.
 */
export const databaseIo = {
  async read(key) {
    const row = await maybeOne(`select value from wa_session where key = $1`, [key]);
    return row ? row.value : null;
  },
  // One statement however many keys are asked for. Baileys requests hundreds at
  // once during a history sync — the previous version put them all in a request
  // URL and had to batch to stay under its length limit. A parameter has no such
  // ceiling, so that whole class of failure is gone rather than worked around.
  readMany(keys) {
    return many(`select key, value from wa_session where key = any($1)`, [keys]);
  },
  write(rows) {
    return upsertMany("wa_session", rows, { conflict: "key", update: ["value", "updated_at"], json: ["value"] });
  },
  remove(keys) {
    return run(`delete from wa_session where key = any($1)`, [keys]);
  },
  clear() {
    return run(`delete from wa_session`);
  },
};

export async function useAuthState(io = databaseIo) {
  const stored = await io.read("creds").catch((e) => {
    throw new Error(`Reading WhatsApp login failed: ${e.message}`);
  });
  const creds = stored ? decode(stored) : initAuthCreds();

  const keys = {
    get: async (type, ids) => {
      const out = {};
      if (!ids.length) return out;
      let rows;
      try {
        rows = await io.readMany(ids.map((id) => `${type}-${id}`));
      } catch (e) {
        throw new Error(`Reading WhatsApp keys failed: ${e.message}`);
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
      const writes = [];
      const deletes = [];
      const now = new Date().toISOString();
      for (const type in data) {
        for (const id in data[type]) {
          const value = data[type][id];
          const key = `${type}-${id}`;
          if (value) writes.push({ key, value: encode(value), updated_at: now });
          else deletes.push(key);
        }
      }
      if (writes.length) {
        try {
          await io.write(writes);
        } catch (e) {
          throw new Error(`Saving WhatsApp keys failed: ${e.message}`);
        }
      }
      if (deletes.length) {
        try {
          await io.remove(deletes);
        } catch (e) {
          throw new Error(`Removing WhatsApp keys failed: ${e.message}`);
        }
      }
    },
  };

  return {
    state: { creds, keys },
    saveCreds: async () => {
      try {
        await io.write([{ key: "creds", value: encode(creds), updated_at: new Date().toISOString() }]);
      } catch (e) {
        throw new Error(`Saving WhatsApp login failed: ${e.message}`);
      }
    },
  };
}

// Forget the WhatsApp login entirely (used when the phone removes this device, or on relink).
export async function clearAuthState(io = databaseIo) {
  try {
    await io.clear();
  } catch (e) {
    throw new Error(`Clearing WhatsApp login failed: ${e.message}`);
  }
}
