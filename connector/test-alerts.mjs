// Run: node test-alerts.mjs   (no WhatsApp or Supabase needed)
import assert from "node:assert/strict";
import { runAlerts } from "./alerts.mjs";

const mins = (n) => new Date(Date.now() - n * 60000).toISOString();

function fakeDb(state) {
  const table = (name) => {
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      limit: () => q,
      is: () => q,
      then: (res) => res({ data: state[name], error: null }),
      insert: async (row) => { state.inserted.push({ name, row }); return { error: null }; },
      update: (row) => ({ eq: async (_c, id) => { state.updated.push({ name, row, id }); return { error: null }; } }),
    };
    return q;
  };
  return { from: table };
}

const base = () => ({
  groups: [
    { id: "g1", name: "Acme", owner: "Priya", sla_minutes: 30 },
    { id: "g2", name: "Globex", owner: "Arun", sla_minutes: 60 },
    { id: "g3", name: "Initech", owner: "Sam", sla_minutes: 30 },
  ],
  messages: [
    { group_id: "g1", is_team: false, body: "Payments are down, urgent!", sent_at: mins(5) },
    { group_id: "g2", is_team: false, body: "Any update?", sent_at: mins(20) },
    { group_id: "g3", is_team: false, body: "thanks", sent_at: mins(10) },
    { group_id: "g3", is_team: true, body: "Fixed", sent_at: mins(15) },
  ],
  alerts: [],
  team_members: [{ phone: "+91 98765 43210" }],
  inserted: [],
  updated: [],
});
const silent = { log() {}, error: console.error };

// 1. Escalation word raises one alert and one WhatsApp message; healthy groups do not.
{
  const s = base(), sent = [];
  await runAlerts({ sendMessage: async (jid, c) => sent.push({ jid, c }) }, fakeDb(s), silent);
  assert.equal(s.inserted.length, 1);
  assert.equal(s.inserted[0].row.group_id, "g1");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, "919876543210@s.whatsapp.net");
  assert.match(sent[0].c.text, /Acme/);
}
// 2. An unresolved alert already exists: no second message (no repeat beeps).
{
  const s = base(); s.alerts = [{ id: "a1", group_id: "g1" }];
  const sent = [];
  await runAlerts({ sendMessage: async (j, c) => sent.push(c) }, fakeDb(s), silent);
  assert.equal(s.inserted.length, 0);
  assert.equal(sent.length, 0);
}
// 3. Group recovers (team replied): open alert is resolved.
{
  const s = base(); s.alerts = [{ id: "a3", group_id: "g3" }];
  await runAlerts({ sendMessage: async () => {} }, fakeDb(s), silent);
  assert.equal(s.updated.length, 1);
  assert.equal(s.updated[0].id, "a3");
}
// 4. Waiting more than twice the SLA is critical without any keyword.
{
  const s = base();
  s.messages = [{ group_id: "g2", is_team: false, body: "Any update?", sent_at: mins(130) }];
  await runAlerts({ sendMessage: async () => {} }, fakeDb(s), silent);
  assert.equal(s.inserted.length, 1);
  assert.equal(s.inserted[0].row.group_id, "g2");
}
console.log("alerts: all 4 tests passed");
