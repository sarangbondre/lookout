import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { loadThread } from "@/lib/data";
import { AutoRefresh } from "../../ui/auto-refresh";
import { requireUser } from "@/lib/auth";

export default function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="p-6 text-slate-500">Loading thread...</main>}>
      <Thread params={params} />
    </Suspense>
  );
}

async function Thread({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  await requireUser(`/groups/${id}`);
  const t = await loadThread(id);
  if (!t) notFound();

  return (
    <main className="mx-auto max-w-3xl p-6 text-slate-900">
      <div className="flex items-baseline justify-between">
        <Link href="/" className="text-sm text-slate-500 hover:underline">
          &larr; All groups
        </Link>
        <AutoRefresh seconds={20} />
      </div>
      <h1 className="mt-2 text-2xl font-semibold">{t.name}</h1>
      <p className="mb-6 text-sm text-slate-500">
        Owner: {t.owner} · SLA {t.slaMinutes} min · {t.live ? "Live data" : "Demo data"}
      </p>
      <p className="mb-4 text-xs text-slate-400">
        Grey, on the left: client messages (these can be flagged). Green, on the right: your team, including anything
        sent from the linked company phone; a team message counts as a reply and clears the flag.
      </p>
      <div className="space-y-2">
        {t.messages.length === 0 && <p className="text-slate-400">No messages yet.</p>}
        {t.messages.map((m, i) => (
          <div key={i} className={`flex ${m.isTeam ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[75%] rounded-lg px-3 py-2 text-sm ${m.isTeam ? "bg-emerald-100" : "bg-slate-100"}`}>
              <div className="text-xs font-medium text-slate-500">
                {m.sender} · {m.isTeam ? "Team" : "Client"} · {new Date(m.at).toLocaleString()}
              </div>
              {m.body}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
