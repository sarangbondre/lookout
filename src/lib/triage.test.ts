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

console.log(failed ? `triage: ${failed} failed` : "triage: all 8 tests passed");
process.exit(failed ? 1 : 0);
