// Validation for a group settings change, kept apart from the route so it can be
// tested directly. Returns the database patch, or the message to send back.
export const MAX_IDS = 1000; // a bulk "mute everything" covers every group in one call
export const MAX_SLA = 60 * 24 * 7; // a week, in minutes
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GroupRowPatch = { muted?: boolean; kind?: string; sla_minutes?: number; owner?: string | null };
export type ParseResult = { ok: true; ids: string[]; patch: GroupRowPatch } | { ok: false; error: string };

export function parseGroupPatch(body: Record<string, unknown>): ParseResult {
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((i): i is string => typeof i === "string" && UUID.test(i))
    : [];
  if (!ids.length) return { ok: false, error: "No groups given" };
  if (ids.length > MAX_IDS) return { ok: false, error: "Too many groups at once" };

  // Only the fields actually sent are changed, so one control never clobbers another.
  const patch: GroupRowPatch = {};
  if (body.muted !== undefined) {
    if (typeof body.muted !== "boolean") return { ok: false, error: "muted must be true or false" };
    patch.muted = body.muted;
  }
  if (body.kind !== undefined) {
    if (body.kind !== "client" && body.kind !== "internal")
      return { ok: false, error: "kind must be client or internal" };
    patch.kind = body.kind;
  }
  if (body.slaMinutes !== undefined) {
    const n = Number(body.slaMinutes);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SLA)
      return { ok: false, error: `SLA must be between 1 and ${MAX_SLA} minutes` };
    patch.sla_minutes = n;
  }
  if (body.owner !== undefined) {
    if (body.owner !== null && typeof body.owner !== "string") return { ok: false, error: "owner must be text" };
    const o = typeof body.owner === "string" ? body.owner.trim().slice(0, 100) : "";
    patch.owner = o || null; // empty means unassigned, not the empty string
  }
  if (!Object.keys(patch).length) return { ok: false, error: "Nothing to change" };
  return { ok: true, ids, patch };
}
