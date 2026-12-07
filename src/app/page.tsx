import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { triage, type Severity } from "@/lib/triage";
import { loadGroups } from "@/lib/data";
import { AutoRefresh } from "./ui/auto-refresh";
import { requireUser } from "@/lib/auth";

const rank: Record<Severity, number> = { critical: 0, warning: 1, ok: 2 };
const badge: Record<Severity, string> = {
  critical: "bg-red-100 text-red-700 border-red-300",
  warning: "bg-amber-100 text-amber-700 border-amber-300",
  ok: "bg-emerald-100 text-emerald-700 border-emerald-300",
};
const label: Record<Severity, string> = { critical: "Needs leadership", warning: "Needs ops", ok: "All good" };

export default function Home() {
  return (
    <Suspense fallback={<main className="p-6 text-slate-500">Loading groups...</main>}>
      <Board />
    </Suspense>
  );
}

async function Board() {
  await connection(); // always fetch fresh data on each request
  await requireUser("/");
  const { groups: raw, live, error } = await loadGroups();
  const groups = raw.map(triage).sort(
    (a, b) => rank[a.severity] - rank[b.severity] || b.waitingMinutes - a.waitingMinutes,
  );
  const count = (s: Severity) => groups.filter((g) => g.severity === s).length;

  return (
    <main className="mx-auto max-w-5xl p-6 text-slate-900">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">All groups</h1>
        <AutoRefresh seconds={20} />
      </div>
      <p className="mb-6 text-slate-500">
        One view of every WhatsApp group. Sleep until something here turns red.{" "}
        <span className={live ? "text-emerald-600" : "text-amber-600"}>
          {live ? "Live data" : "Demo data"}
          {error ? ` (Supabase error: ${error})` : ""}
        </span>
      </p>

      <div className="mb-6 grid grid-cols-3 gap-4">
        {(["critical", "warning", "ok"] as Severity[]).map((s) => (
          <div key={s} className={`rounded-lg border p-4 ${badge[s]}`}>
            <div className="text-3xl font-bold">{count(s)}</div>
            <div className="text-sm">{label[s]}</div>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="p-3">Group</th>
              <th className="p-3">Status</th>
              <th className="p-3">Why</th>
              <th className="p-3">Owner</th>
              <th className="p-3">Waiting</th>
              <th className="p-3">Last message</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id} className="border-t border-slate-100 align-top">
                <td className="p-3 font-medium">
                  <Link href={`/groups/${g.id}`} className="hover:underline">
                    {g.name}
                  </Link>
                  <div className="text-xs font-normal text-slate-400">{g.kind}</div>
                </td>
                <td className="p-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${badge[g.severity]}`}>
                    {label[g.severity]}
                  </span>
                </td>
                <td className="p-3 text-slate-600">{g.reason}</td>
                <td className="p-3">{g.owner}</td>
                <td className="p-3">{g.waitingMinutes ? `${g.waitingMinutes} min` : "-"}</td>
                <td className="p-3 text-slate-600">
                  {g.last ? `${g.last.sender}: ${g.last.body}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
