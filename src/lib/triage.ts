export type Msg = { sender: string; isTeam: boolean; body: string; minutesAgo: number };
export type Group = {
  id: string;
  name: string;
  kind: "client" | "internal";
  owner: string | null; // null means nobody has been named yet
  slaMinutes: number;
  canSend: boolean; // false in an announcement group where we are not an admin
  messages: Msg[]; // newest first
};
// "quiet" means we have nothing to judge on — no messages in the window at all.
// It is deliberately NOT "ok": a group nobody has written in is not a group that was handled.
export type Severity = "critical" | "warning" | "ok" | "announce" | "quiet";
export type Triaged = Group & {
  severity: Severity;
  reason: string;
  waitingMinutes: number; // minutes the latest client message has gone unanswered
  neverAnswered: boolean; // no team message anywhere in the loaded history
  last: Msg | undefined;
};

const ESCALATION = /\b(urgent|asap|escalat\w*|outage|down|not working|broken|refund|legal|cancel\w*|angry|unacceptable|critical|blocker)\b/i;

// 140 -> "2h 20m", so a long wait reads at a glance.
export function humanMinutes(min: number) {
  if (!min) return "—";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function triage(g: Group): Triaged {
  const last = g.messages[0];

  // Nothing to go on. Saying "on track" here would be a guess dressed up as an answer,
  // and it used to push silent groups to the top of the board.
  if (!g.messages.length) {
    return {
      ...g,
      severity: "quiet",
      reason: "No messages in the last 7 days",
      waitingMinutes: 0,
      neverAnswered: false,
      last,
    };
  }

  // An announcement group takes messages only from admins. Nothing here is a task for
  // us — there is no reply to make — so it never becomes Escalate or Overdue. It still
  // says what arrived, because the content can matter even when answering is impossible.
  if (!g.canSend) {
    const hit = g.messages.find((m) => ESCALATION.test(m.body));
    return {
      ...g,
      severity: "announce",
      reason: hit
        ? `Announcements only — you can't reply here. Worth reading: “${hit.body.slice(0, 60)}”`
        : "Announcements only — you can't reply here",
      waitingMinutes: 0,
      neverAnswered: false,
      last,
    };
  }

  // Unanswered = newest messages from outside the team, back to the last team reply.
  const lastTeamIdx = g.messages.findIndex((m) => m.isTeam);
  const neverAnswered = lastTeamIdx === -1;
  const pending = neverAnswered ? g.messages : g.messages.slice(0, lastTeamIdx);
  const oldestPending = pending.length ? pending[pending.length - 1] : undefined;
  const waitingMinutes = oldestPending ? oldestPending.minutesAgo : 0;
  const hit = pending.find((m) => ESCALATION.test(m.body));

  // A group your team has never answered is worth saying out loud, whatever the wait.
  const tail = neverAnswered && pending.length ? " — your team has never replied here" : "";

  let severity: Severity = "ok";
  let reason = pending.length ? `Waiting for a reply, still within SLA${tail}` : "Your team has replied";
  if (hit) {
    severity = "critical";
    reason = `Escalation words: “${hit.body.slice(0, 70)}”`;
  } else if (waitingMinutes > g.slaMinutes * 2) {
    severity = "critical";
    reason = `No reply for ${humanMinutes(waitingMinutes)} — more than twice the SLA${tail}`;
  } else if (waitingMinutes > g.slaMinutes) {
    severity = "warning";
    reason = `No reply for ${humanMinutes(waitingMinutes)} — past the SLA${tail}`;
  }
  return { ...g, severity, reason, waitingMinutes, neverAnswered, last };
}

export const DEMO_GROUPS: Group[] = [
  { id: "1", name: "Acme Corp - Support", kind: "client", owner: "Priya", slaMinutes: 30, canSend: true, messages: [
    { sender: "Acme (Rahul)", isTeam: false, body: "Payments are down for all our users, this is urgent!", minutesAgo: 12 },
    { sender: "Acme (Rahul)", isTeam: false, body: "Anyone there?", minutesAgo: 9 },
    { sender: "Priya", isTeam: true, body: "Looking at the dashboard now", minutesAgo: 95 } ] },
  { id: "2", name: "Globex - Onboarding", kind: "client", owner: "Arun", slaMinutes: 60, canSend: true, messages: [
    { sender: "Globex (Mina)", isTeam: false, body: "Can you share the API docs again?", minutesAgo: 140 },
    { sender: "Arun", isTeam: true, body: "Welcome aboard!", minutesAgo: 400 } ] },
  { id: "3", name: "Initech - Ops", kind: "client", owner: "Priya", slaMinutes: 30, canSend: true, messages: [
    { sender: "Initech (Bill)", isTeam: false, body: "Thanks, got it", minutesAgo: 20 },
    { sender: "Priya", isTeam: true, body: "Fixed the sync, please recheck", minutesAgo: 25 } ] },
  { id: "4", name: "Umbrella - Escalations", kind: "client", owner: "Sam", slaMinutes: 15, canSend: true, messages: [
    { sender: "Umbrella (Alice)", isTeam: false, body: "Report export is slow again", minutesAgo: 22 },
    { sender: "Sam", isTeam: true, body: "On it", minutesAgo: 180 } ] },
  { id: "5", name: "Internal - Release war room", kind: "internal", owner: "Arun", slaMinutes: 30, canSend: true, messages: [
    { sender: "Arun", isTeam: true, body: "Deploy done", minutesAgo: 5 } ] },
];
