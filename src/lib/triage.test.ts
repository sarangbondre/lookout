// Run: node src/lib/triage.test.ts
import { triage, type Group, type Msg } from "./triage.ts";

const g = (messages: Msg[], slaMinutes = 30): Group => ({
  id: "t", name: "Test", kind: "client", owner: "Ops", slaMinutes, canSend: true, messages,
});
// A group where WhatsApp lets only admins post, so there is no reply we could make.
const announceOnly = (messages: Msg[], slaMinutes = 30): Group => ({ ...g(messages, slaMinutes), canSend: false });
const client = (body: string, minutesAgo = 1): Msg => ({ sender: "Client", isTeam: false, body, minutesAgo });
const team = (body: string, minutesAgo = 1): Msg => ({ sender: "Team", isTeam: true, body, minutesAgo });

let failed = 0;
const check = (ok: boolean, name: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
};

check(triage(g([client("This is urgent")])).severity === "critical", "client 'urgent' is flagged at once");
check(triage(g([client("URGENT!! payments failing")])).severity === "critical", "upper case and punctuation still flag");
check(triage(g([client("site is down")])).severity === "critical", "'down' flags");
check(triage(g([client("hi there")])).severity === "ok", "plain message within SLA stays green");
check(triage(g([team("This is urgent")])).severity === "ok", "team message is a reply, never a client flag");
check(triage(g([team("on it", 1), client("urgent", 5)])).severity === "ok", "team reply after the urgent message clears it");
check(triage(g([client("hello", 40)], 30)).severity === "warning", "unanswered past SLA is a warning");
check(triage(g([client("hello", 70)], 30)).severity === "critical", "unanswered past 2x SLA is critical");

// A group with nothing in it is unknown, not handled. Treating it as "ok" used to
// park silent groups at the top of the board.
check(triage(g([])).severity === "quiet", "a group with no messages is quiet, not on track");
check(triage(g([])).waitingMinutes === 0, "a quiet group is not waiting on anyone");
check(triage(g([team("fyi", 5)])).severity === "ok", "a group the team spoke in last is on track");

// Never answered: the team has not written in the group at all.
check(triage(g([client("hello", 70)], 30)).neverAnswered === true, "unanswered group is marked never answered");
check(
  triage(g([client("hello", 70)], 30)).reason.includes("never replied"),
  "never-answered reason says so",
);
check(triage(g([team("on it", 1), client("hi", 5)])).neverAnswered === false, "a group with a team reply is not");
check(triage(g([])).neverAnswered === false, "an empty group is not 'never answered'");

// Ordering: the rank the board sorts on must put escalations first and quiet last.
// Announcement groups: nothing here is ours to answer, so they never demand action.
check(triage(announceOnly([client("hi", 1)])).severity === "announce", "an admin-only group is its own state");
check(
  triage(announceOnly([client("URGENT payments down", 2)])).severity === "announce",
  "escalation words in an admin-only group do not make it an escalation",
);
check(
  triage(announceOnly([client("hello", 5000)], 30)).severity === "announce",
  "a long wait in an admin-only group is not overdue",
);
check(
  triage(announceOnly([client("URGENT payments down", 2)])).reason.includes("payments down"),
  "an admin-only group still says what arrived",
);
check(triage(announceOnly([client("hi", 1)])).waitingMinutes === 0, "an admin-only group is not waiting on us");
check(
  triage(announceOnly([client("hi", 1)])).neverAnswered === false,
  "an admin-only group is not marked never answered",
);
check(triage(announceOnly([])).severity === "quiet", "an admin-only group with no messages is still quiet");

const order = { critical: 0, warning: 1, ok: 2, announce: 3, quiet: 4 } as const;
const sorted = [
  g([]),
  announceOnly([client("notice", 2)]),
  g([client("hello", 40)], 30),
  g([client("urgent", 2)]),
  g([team("done", 2)]),
]
  .map(triage)
  .sort((a, b) => order[a.severity] - order[b.severity])
  .map((t) => t.severity);
check(
  JSON.stringify(sorted) === JSON.stringify(["critical", "warning", "ok", "announce", "quiet"]),
  "board order is escalate, overdue, on track, announcements, quiet",
);

console.log(failed ? `triage: ${failed} failed` : "triage: all 23 tests passed");
process.exit(failed ? 1 : 0);
