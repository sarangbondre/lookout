import { parseGroupPatch, MAX_IDS, MAX_SLA } from "./group-patch.ts";

let pass = 0;
const fail: string[] = [];
function check(name: string, cond: boolean) {
  if (cond) pass++;
  else fail.push(name);
}

const ID = "27e0ccbd-b896-4058-829a-cbe3c1cbe800";
const ID2 = "11111111-2222-3333-4444-555555555555";
const ok = (b: Record<string, unknown>) => {
  const r = parseGroupPatch(b);
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r;
};
const err = (b: Record<string, unknown>) => {
  const r = parseGroupPatch(b);
  return r.ok ? null : r.error;
};

// ids
check("rejects missing ids", err({ muted: true }) === "No groups given");
check("rejects empty ids", err({ ids: [], muted: true }) === "No groups given");
check("rejects non-array ids", err({ ids: ID, muted: true }) === "No groups given");
check("drops non-uuid ids", err({ ids: ["; drop table groups; --"], muted: true }) === "No groups given");
check("drops bad ids but keeps good ones", ok({ ids: [ID, "nope"], muted: true }).ids.length === 1);
check("accepts several ids", ok({ ids: [ID, ID2], muted: true }).ids.length === 2);
check("accepts uppercase uuid", ok({ ids: [ID.toUpperCase()], muted: true }).ids.length === 1);
check(
  "rejects too many ids",
  err({ ids: Array.from({ length: MAX_IDS + 1 }, () => ID), muted: true }) === "Too many groups at once",
);

// muted
check("accepts muted true", ok({ ids: [ID], muted: true }).patch.muted === true);
check("accepts muted false", ok({ ids: [ID], muted: false }).patch.muted === false);
check("rejects muted as string", err({ ids: [ID], muted: "true" }) === "muted must be true or false");

// kind
check("accepts client", ok({ ids: [ID], kind: "client" }).patch.kind === "client");
check("accepts internal", ok({ ids: [ID], kind: "internal" }).patch.kind === "internal");
check("rejects unknown kind", err({ ids: [ID], kind: "vendor" }) === "kind must be client or internal");

// sla
check("accepts an sla", ok({ ids: [ID], slaMinutes: 120 }).patch.sla_minutes === 120);
check("accepts a numeric string sla", ok({ ids: [ID], slaMinutes: "60" }).patch.sla_minutes === 60);
check("rejects zero sla", err({ ids: [ID], slaMinutes: 0 })?.startsWith("SLA must be") === true);
check("rejects negative sla", err({ ids: [ID], slaMinutes: -5 })?.startsWith("SLA must be") === true);
check("rejects fractional sla", err({ ids: [ID], slaMinutes: 1.5 })?.startsWith("SLA must be") === true);
check("rejects sla over the cap", err({ ids: [ID], slaMinutes: MAX_SLA + 1 })?.startsWith("SLA must be") === true);
check("accepts sla at the cap", ok({ ids: [ID], slaMinutes: MAX_SLA }).patch.sla_minutes === MAX_SLA);
check("rejects nonsense sla", err({ ids: [ID], slaMinutes: "soon" })?.startsWith("SLA must be") === true);

// owner
check("trims owner", ok({ ids: [ID], owner: "  Sarang  " }).patch.owner === "Sarang");
check("empty owner becomes null", ok({ ids: [ID], owner: "" }).patch.owner === null);
check("blank owner becomes null", ok({ ids: [ID], owner: "   " }).patch.owner === null);
check("explicit null owner stays null", ok({ ids: [ID], owner: null }).patch.owner === null);
check("caps owner length", ok({ ids: [ID], owner: "x".repeat(300) }).patch.owner?.length === 100);
check("rejects owner as number", err({ ids: [ID], owner: 7 }) === "owner must be text");

// patch shape
check("rejects an empty patch", err({ ids: [ID] }) === "Nothing to change");
check("only sends the fields given", Object.keys(ok({ ids: [ID], muted: true }).patch).join() === "muted");
check(
  "carries every field at once",
  Object.keys(ok({ ids: [ID], muted: false, kind: "internal", slaMinutes: 240, owner: "Ana" }).patch).sort().join() ===
    "kind,muted,owner,sla_minutes",
);

if (fail.length) {
  console.error(`group patch: ${fail.length} FAILED:\n  ${fail.join("\n  ")}`);
  process.exit(1);
}
console.log(`group patch: all ${pass} tests passed`);
