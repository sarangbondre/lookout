// Leadership alerts. Mirrors the rules in src/lib/triage.ts.
// One WhatsApp message per group per incident: a new alert is raised only when the
// group turns critical and no unresolved alert exists. It resolves when the group recovers.
import { many, run } from "./db.mjs";

const ESCALATION =
  /\b(urgent|asap|escalat\w*|outage|down|not working|broken|refund|legal|cancel\w*|angry|unacceptable|critical|blocker)\b/i;

function assess(slaMinutes, messages /* newest first: {isTeam, body, at} */, now) {
  const lastTeam = messages.findIndex((m) => m.isTeam);
  const pending = lastTeam === -1 ? messages : messages.slice(0, lastTeam);
  if (!pending.length) return { severity: "ok", reason: "" };
  const oldest = pending[pending.length - 1];
  const waiting = Math.round((now - oldest.at) / 60000);
  const hit = pending.find((m) => ESCALATION.test(m.body));
  if (hit) return { severity: "critical", reason: `Escalation language: "${hit.body.slice(0, 80)}"` };
  if (waiting > slaMinutes * 2)
    return { severity: "critical", reason: `Client unanswered ${waiting} min (SLA ${slaMinutes})` };
  if (waiting > slaMinutes) return { severity: "warning", reason: `Unanswered ${waiting} min (SLA ${slaMinutes})` };
  return { severity: "ok", reason: "" };
}

/**
 * Everything that touches the database, kept in one place and passed in, so the
 * rules above can be tested on their own. A test supplies its own version of
 * this; nothing else here knows that a database exists.
 */
export const databaseIo = {
  async load() {
    const [groups, messages, alerts, leaders] = await Promise.all([
      // Archived and announce-only groups are left out deliberately. Waking
      // leadership about a group nobody is allowed to reply in is pure noise,
      // and the board already stops flagging those.
      many(`select id, name, owner, sla_minutes from groups
             where muted = false and archived = false and can_send = true`),
      many(`select group_id, is_team, body, sent_at from messages
             where sent_at >= now() - interval '7 days'
             order by sent_at desc limit 5000`),
      many(`select id, group_id from alerts where resolved_at is null`),
      many(`select phone from team_members where role = 'leadership'`),
    ]);
    return { groups, messages, alerts, leaders };
  },
  raise: (groupId, reason) =>
    run(`insert into alerts (group_id, severity, reason) values ($1, 'critical', $2)`, [groupId, reason]),
  resolve: (alertId) => run(`update alerts set resolved_at = now() where id = $1`, [alertId]),
};

export async function runAlerts(sock, log = console, io = databaseIo) {
  const now = Date.now();
  let data;
  try {
    data = await io.load();
  } catch (e) {
    log.error("alerts: query failed", e.message);
    return;
  }

  const byGroup = new Map();
  for (const r of data.messages) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push({ isTeam: r.is_team, body: r.body ?? "", at: new Date(r.sent_at).getTime() });
    byGroup.set(r.group_id, list);
  }
  const open = new Map(data.alerts.map((x) => [x.group_id, x.id]));
  const leaders = data.leaders.map((x) => x.phone.replace(/\D/g, "")).filter(Boolean);

  for (const grp of data.groups) {
    const res = assess(grp.sla_minutes, byGroup.get(grp.id) ?? [], now);
    const openId = open.get(grp.id);

    if (res.severity === "ok" && openId) {
      await io.resolve(openId);
    } else if (res.severity === "critical" && !openId) {
      try {
        await io.raise(grp.id, res.reason);
      } catch (e) {
        log.error("alerts: insert failed", e.message);
        continue;
      }
      const text = `Lookout: ${grp.name} needs attention\n${res.reason}\nOwner: ${grp.owner ?? "Unassigned"}`;
      for (const phone of leaders) {
        await sock.sendMessage(`${phone}@s.whatsapp.net`, { text }).catch((e) =>
          log.error("alerts: send failed", phone, e.message),
        );
      }
      log.log(`Alert raised for ${grp.name}`);
    }
  }
}
