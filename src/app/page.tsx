import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { triage } from "@/lib/triage";
import { loadGroups } from "@/lib/data";
import { linkState } from "@/lib/connector";
import { requireUser } from "@/lib/auth";
import { Board, type BoardGroup } from "./ui/board";

// Escalations first, then what is merely overdue, then handled, then the silent ones.
const rank = { critical: 0, warning: 1, ok: 2, announce: 3, quiet: 4 } as const;

export default function Home() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  await connection(); // always fetch fresh data on each request
  await requireUser("/");

  // First run: with a real Supabase project but no phone linked yet, there is nothing
  // to show. Send people to the Connect page and walk them through the QR code instead.
  const link = await linkState();
  if (link.configured && !link.linked) redirect("/connect");

  const { groups: raw, live, error, notice } = await loadGroups();
  const groups: BoardGroup[] = raw
    .map(triage)
    .sort(
      (a, b) =>
        rank[a.severity] - rank[b.severity] ||
        // Within a band, the group that has never been answered comes first,
        // then the one that has been waiting longest.
        Number(b.neverAnswered) - Number(a.neverAnswered) ||
        b.waitingMinutes - a.waitingMinutes,
    )
    .map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      owner: g.owner,
      slaMinutes: g.slaMinutes,
      canSend: g.canSend,
      severity: g.severity,
      reason: g.reason,
      waitingMinutes: g.waitingMinutes,
      neverAnswered: g.neverAnswered,
      last: g.last ? { sender: g.last.sender, body: g.last.body, isTeam: g.last.isTeam } : null,
    }));

  return (
    <Board
      groups={groups}
      live={live}
      error={error}
      notice={notice}
      linked={link.linked}
      blocked={
        link.configured
          ? "WhatsApp isn't linked right now, so replies can't go out."
          : "This is demo data. Connect WhatsApp to reply from here."
      }
    />
  );
}

function Skeleton() {
  return (
    <main className="mx-auto w-full max-w-6xl animate-pulse px-4 py-8 sm:px-6">
      <div className="mb-6 h-9 w-40 rounded-lg bg-slate-200" />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-2xl bg-slate-200/70" />
        ))}
      </div>
      <div className="space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-slate-200/50" />
        ))}
      </div>
    </main>
  );
}
