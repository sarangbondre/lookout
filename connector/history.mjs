// Turning a batch of WhatsApp history messages into rows for the `messages` table.
// Kept apart from index.mjs so the mapping can be tested without a WhatsApp login:
// it is the part that is easy to get subtly wrong and only shows up on a real relink.

export const digits = (jid = "") => jid.split("@")[0].split(":")[0];

// The readable text of a message, or null when there is nothing to show.
export function textOf(m) {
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

// Group messages in this batch that are worth storing, with their group JID.
export function usableHistory(messages) {
  const out = [];
  for (const m of messages ?? []) {
    const jid = m?.key?.remoteJid;
    if (!jid?.endsWith("@g.us") || !m.key.id) continue; // groups only, and we need an id
    const body = textOf(m);
    if (body === null) continue;
    const ts = Number(m.messageTimestamp?.toString?.() ?? m.messageTimestamp ?? 0);
    if (!ts) continue; // no timestamp means we cannot place it in the thread
    out.push({ m, jid, body, ts });
  }
  return out;
}

// Rows for `messages`, one per message id. A repeated id inside one statement would
// abort the whole batch, so the last one wins and the rest are dropped here.
export function historyRows(usable, { groupIds, teamPhones = new Set() }) {
  const byId = new Map();
  for (const { m, jid, body, ts } of usable) {
    const groupId = groupIds.get(jid);
    if (!groupId) continue;
    const sender = digits(m.key.participant || m.participant || "");
    byId.set(m.key.id, {
      group_id: groupId,
      wa_message_id: m.key.id,
      sender_name: m.pushName ?? null,
      sender_phone: sender || null,
      is_team: !!m.key.fromMe || teamPhones.has(sender),
      body,
      sent_at: new Date(ts * 1000).toISOString(),
    });
  }
  return [...byId.values()];
}
