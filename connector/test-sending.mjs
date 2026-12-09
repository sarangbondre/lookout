import { selfIds, isAdmin, sendability } from "./sending.mjs";

let pass = 0;
const failed = [];
const ok = (cond, name) => (cond ? pass++ : failed.push(name));

const ME_PN = "15555550100";   // reserved for fiction, not a real number
const ME_LID = "100000000000001"; // made-up LID
const user = { id: `${ME_PN}:12@s.whatsapp.net`, lid: `${ME_LID}:12@lid` };
const me = selfIds(user);

// selfIds
ok(me.has(ME_PN), "the linked phone number is one of my ids");
ok(me.has(ME_LID), "my LID is one of my ids");
ok(me.size === 2, "no extra ids are collected");
ok(selfIds(undefined).size === 0, "a missing user is not a crash");
ok(selfIds({ id: "" }).size === 0, "an empty jid is skipped");
ok(selfIds({ id: `${ME_PN}@s.whatsapp.net` }).size === 1, "a jid with no device part still works");

// isAdmin
ok(isAdmin({ admin: "admin" }), "an admin is an admin");
ok(isAdmin({ admin: "superadmin" }), "a superadmin is an admin");
ok(!isAdmin({ admin: null }), "a plain member is not an admin");
ok(!isAdmin({}), "a participant with no admin field is not an admin");
ok(!isAdmin(undefined), "a missing participant is not a crash");

// an ordinary group
const open = { announce: false, participants: [{ id: `${ME_PN}@s.whatsapp.net`, admin: null }] };
ok(sendability(open, me).can_send === true, "anyone may post in an ordinary group");
ok(sendability(open, me).announce === false, "an ordinary group is not marked announce");
ok(sendability({ participants: [] }, me).can_send === true, "a group with no announce flag is open");

// announcement groups
const asMember = {
  announce: true,
  participants: [
    { id: `${ME_PN}@s.whatsapp.net`, admin: null },
    { id: "15555550199@s.whatsapp.net", admin: "superadmin" },
  ],
};
ok(sendability(asMember, me).can_send === false, "a member may not post in an announcement group");
ok(sendability(asMember, me).announce === true, "an announcement group is marked announce");

const asAdmin = {
  announce: true,
  participants: [
    { id: `${ME_PN}@s.whatsapp.net`, admin: "admin" },
    { id: "15555550199@s.whatsapp.net", admin: "superadmin" },
  ],
};
ok(sendability(asAdmin, me).can_send === true, "an admin may post in an announcement group");

const asSuperAdminByLid = {
  announce: true,
  participants: [{ id: `${ME_LID}@lid`, admin: "superadmin" }],
};
ok(sendability(asSuperAdminByLid, me).can_send === true, "an admin identified by LID may post");

const otherAdmins = {
  announce: true,
  participants: [{ id: "15555550199@s.whatsapp.net", admin: "admin" }],
};
ok(sendability(otherAdmins, me).can_send === false, "someone else being admin does not let me post");

// failing closed
ok(sendability({ announce: true }, me).can_send === false, "an announcement group with no participant list is closed");
ok(sendability({ announce: true, participants: [] }, me).can_send === false, "an empty participant list is closed");
ok(sendability({ announce: true, participants: [{ admin: "admin" }] }, me).can_send === false,
   "an admin with no id is not assumed to be me");
ok(sendability(undefined, me).can_send === true, "missing metadata is treated as an ordinary group");

if (failed.length) {
  console.error(`sending: ${failed.length} FAILED:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
console.log(`sending: all ${pass} tests passed`);
