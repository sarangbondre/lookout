// Which groups this number may actually post in.
//
// WhatsApp "announcement" groups (metadata.announce) accept messages only from
// admins. Lookout used to offer a Reply box for every group, so a reply to one of
// these was queued, sent, and refused by WhatsApp.
import { digits } from "./history.mjs";

// The linked account appears in participant lists under its phone number or its LID,
// depending on the group's addressing mode, so collect both.
export function selfIds(user) {
  const out = new Set();
  for (const jid of [user?.id, user?.lid]) {
    const d = digits(jid || "");
    if (d) out.add(d);
  }
  return out;
}

export function isAdmin(participant) {
  return participant?.admin === "admin" || participant?.admin === "superadmin";
}

// Returns what to store for a group: whether it is announce-only, and whether we may post.
// When a group is announce-only and we cannot find ourselves among the admins, this says
// no — better a missing Reply box than one whose message WhatsApp bounces.
export function sendability(meta, me) {
  const announce = !!meta?.announce;
  if (!announce) return { announce: false, can_send: true };
  const can = (meta?.participants ?? []).some((p) => me.has(digits(p?.id || "")) && isAdmin(p));
  return { announce: true, can_send: can };
}
