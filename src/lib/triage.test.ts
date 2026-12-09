// Run: node src/lib/triage.test.ts
import { triage, type Group, type Msg } from "./triage.ts";

const g = (messages: Msg[], slaMinutes = 30): Group => ({
  id: "t", name: "Test", kind: "client", owner: "Ops", slaMinutes, messages,
});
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
const order = { critical: 0, warning: 1, ok: 2, quiet: 3 } as const;
const sorted = [g([]), g([client("hello", 40)], 30), g([client("urgent", 2)]), g([team("done", 2)])]
  .map(triage)
  .sort((a, b) => order[a.severity] - order[b.severity])
  .map((t) => t.severity);
check(
  JSON.stringify(sorted) === JSON.stringify(["critical", "warning", "ok", "quiet"]),
  "board order is escalate, overdue, on track, quiet",
);

console.log(failed ? `triage: ${failed} failed` : "triage: all 16 tests passed");
process.exit(failed ? 1 : 0);
