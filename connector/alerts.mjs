// Leadership alerts. Mirrors the rules in src/lib/triage.ts.
// One WhatsApp message per group per incident: a new alert is raised only when the
// group turns critical and no unresolved alert exists. It resolves when the group recovers.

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

export async function runAlerts(sock, db, log = console) {
  const now = Date.now();
  const since = new Date(now - 7 * 24 * 3600 * 1000).toISOString();
  const [g, m, a, t] = await Promise.all([
    db.from("groups").select("id, name, owner, sla_minutes").eq("muted", false),
    db.from("messages").select("group_id, is_team, body, sent_at").gte("sent_at", since)
      .order("sent_at", { ascending: false }).limit(5000),
    db.from("alerts").select("id, group_id").is("resolved_at", null),
    db.from("team_members").select("phone").eq("role", "leadership"),
  ]);
  if (g.error || m.error || a.error || t.error) {
    log.error("alerts: query failed", g.error?.message || m.error?.message || a.error?.message || t.error?.message);
    return;
  }

  const byGroup = new Map();
  for (const r of m.data ?? []) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push({ isTeam: r.is_team, body: r.body ?? "", at: new Date(r.sent_at).getTime() });
    byGroup.set(r.group_id, list);
  }
  const open = new Map((a.data ?? []).map((x) => [x.group_id, x.id]));
  const leaders = (t.data ?? []).map((x) => x.phone.replace(/\D/g, "")).filter(Boolean);

  for (const grp of g.data ?? []) {
    const res = assess(grp.sla_minutes, byGroup.get(grp.id) ?? [], now);
    const openId = open.get(grp.id);

    if (res.severity === "ok" && openId) {
      await db.from("alerts").update({ resolved_at: new Date().toISOString() }).eq("id", openId);
    } else if (res.severity === "critical" && !openId) {
      const { error } = await db.from("alerts").insert({ group_id: grp.id, severity: "critical", reason: res.reason });
      if (error) { log.error("alerts: insert failed", error.message); continue; }
      const text = `GroupWatch: ${grp.name} needs attention\n${res.reason}\nOwner: ${grp.owner ?? "Unassigned"}`;
      for (const phone of leaders) {
        await sock.sendMessage(`${phone}@s.whatsapp.net`, { text }).catch((e) =>
          log.error("alerts: send failed", phone, e.message),
        );
      }
      log.log(`Alert raised for ${grp.name}`);
    }
  }
}
