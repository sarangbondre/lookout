import type { Severity } from "./triage";

export { humanMinutes } from "./triage";

// One place for how each severity looks and what it's called, so the dashboard,
// the group thread and the summary tiles never drift apart.
export const SEVERITY: Record<
  Severity,
  {
    label: string; // short badge text
    blurb: string; // what it means, in plain words
    who: string; // who should act
    chip: string; // badge
    dot: string; // status dot
    stripe: string; // card's left edge
    tile: string; // summary tile
    tileNum: string;
    ring: string; // card hover/emphasis
  }
> = {
  critical: {
    label: "Escalate",
    blurb: "Leadership should step in",
    who: "Leadership",
    chip: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    dot: "bg-rose-500",
    stripe: "bg-rose-500",
    tile: "from-rose-50 to-white ring-rose-200",
    tileNum: "text-rose-600",
    ring: "ring-rose-200 hover:ring-rose-300",
  },
  warning: {
    label: "Overdue",
    blurb: "Ops should reply now",
    who: "Ops",
    chip: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    dot: "bg-amber-500",
    stripe: "bg-amber-400",
    tile: "from-amber-50 to-white ring-amber-200",
    tileNum: "text-amber-600",
    ring: "ring-amber-200 hover:ring-amber-300",
  },
  ok: {
    label: "On track",
    blurb: "Nothing is waiting",
    who: "No one",
    chip: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    dot: "bg-emerald-500",
    stripe: "bg-emerald-400",
    tile: "from-emerald-50 to-white ring-emerald-200",
    tileNum: "text-emerald-600",
    ring: "ring-slate-200 hover:ring-slate-300",
  },
  announce: {
    label: "Announcements",
    blurb: "Admins only — you can't reply",
    who: "No one",
    chip: "bg-violet-50 text-violet-700 ring-1 ring-violet-200",
    dot: "bg-violet-400",
    stripe: "bg-violet-300",
    tile: "from-violet-50 to-white ring-violet-200",
    tileNum: "text-violet-500",
    ring: "ring-slate-200 hover:ring-slate-300",
  },
  quiet: {
    label: "Quiet",
    blurb: "No messages in 7 days",
    who: "No one",
    chip: "bg-slate-100 text-slate-500 ring-1 ring-slate-200",
    dot: "bg-slate-300",
    stripe: "bg-slate-200",
    tile: "from-slate-50 to-white ring-slate-200",
    tileNum: "text-slate-400",
    ring: "ring-slate-200 hover:ring-slate-300",
  },
};

// Also the sort order on the board: act on these from left to right.
export const ORDER: Severity[] = ["critical", "warning", "ok", "announce", "quiet"];

// Initials for a group's avatar bubble: "Acme Corp - Support" -> "AC".
export function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return (words[0]?.[0] ?? "?").toUpperCase() + (words[1]?.[0] ?? "").toUpperCase();
}

// A stable colour per group, so the same group always looks the same.
const AVATARS = [
  "bg-indigo-100 text-indigo-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-teal-100 text-teal-700",
  "bg-fuchsia-100 text-fuchsia-700",
  "bg-cyan-100 text-cyan-700",
];
export function avatarColor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[h % AVATARS.length];
}
