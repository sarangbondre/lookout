import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { loadThread } from "@/lib/data";
import { linkState } from "@/lib/connector";
import { loadGroupSettings } from "@/lib/groups";
import { humanMinutes, initials, avatarColor } from "@/lib/severity";
import { AutoRefresh } from "../../ui/auto-refresh";
import { ReplyBox } from "../../ui/reply-box";
import { ThreadSettings } from "../../ui/thread-settings";
import { Attachment } from "../../ui/attachment";
import type { ThreadMsg } from "@/lib/data";
import { requireUser } from "@/lib/auth";

export default function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="mx-auto max-w-3xl px-4 py-8 text-slate-400">Loading thread…</main>}>
      <Thread params={params} />
    </Suspense>
  );
}

async function Thread({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  await requireUser(`/groups/${id}`);
  const [t, link, settings] = await Promise.all([loadThread(id), linkState(), loadGroupSettings(id)]);
  if (!t) notFound();

  // Oldest first, whatever order the source handed us.
  const ordered = [...t.messages].sort((a, b) => +new Date(a.at) - +new Date(b.at));
  const days = groupByDay(ordered);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-slate-500 transition hover:text-slate-900">
          <span aria-hidden="true">←</span> All groups
        </Link>
        <AutoRefresh seconds={20} />
      </div>

      {/* Group header */}
      <header className="mb-4 flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <div
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-base font-semibold ${avatarColor(t.id)}`}
          aria-hidden="true"
        >
          {initials(t.name)}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-slate-900">{t.name}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                {initials(t.owner ?? "?")}
              </span>
              {t.owner ?? "Unassigned"}
            </span>
            <span>Reply within {humanMinutes(t.slaMinutes)}</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium ${
                t.live ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${t.live ? "bg-emerald-500" : "bg-slate-400"}`} />
              {t.live ? "Live" : "Demo data"}
            </span>
          </p>
        </div>
        {settings && <ThreadSettings group={settings} />}
      </header>

      {/* Messages */}
      <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-5">
        {t.messages.length === 0 && <p className="py-10 text-center text-sm text-slate-400">No messages yet.</p>}
        {days.map(([day, msgs]) => (
          <section key={day}>
            <div className="my-4 flex items-center gap-3 first:mt-0">
              <span className="h-px flex-1 bg-slate-100" />
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">{day}</span>
              <span className="h-px flex-1 bg-slate-100" />
            </div>
            <div className="space-y-2">
              {msgs.map((m, i) => (
                <div key={i} className={`flex ${m.isTeam ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ring-1 ${
                      m.isTeam
                        ? "rounded-br-md bg-emerald-50 text-slate-800 ring-emerald-100"
                        : "rounded-bl-md bg-slate-50 text-slate-800 ring-slate-100"
                    }`}
                  >
                    <div className="mb-0.5 flex items-baseline gap-2">
                      <span className={`text-xs font-semibold ${m.isTeam ? "text-emerald-700" : "text-slate-700"}`}>
                        {m.sender}
                      </span>
                      <span className="text-[11px] text-slate-400" suppressHydrationWarning>
                        {new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </span>
                    </div>
                    {/* A bare "[image]" is the placeholder we stored, not something
                        worth showing once there is a real attachment to offer. */}
                    {!(m.media && /^\[(image|voice note|document)\]$/.test(m.body)) && (
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    )}
                    {m.media && <Attachment media={m.media} messageId={m.id} />}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Reply */}
      <div className="mt-3">
        <ReplyBox
          groupId={t.id}
          groupName={t.name}
          canSend={link.linked && t.canSend}
          blocked={
            !t.canSend
              ? "WhatsApp only lets admins post in this group, so replies can't go out from here."
              : link.configured
                ? "WhatsApp isn't linked right now, so replies can't go out. Open Connect WhatsApp to fix it."
                : "This is demo data. Connect WhatsApp to reply from here."
          }
        />
      </div>

      <p className="mt-3 text-center text-xs text-slate-400">
        Green, on the right: your team, including anything sent from the linked company phone. A team message counts as a
        reply and clears the flag.
      </p>
    </main>
  );
}


// Splits the thread into days so a long history stays readable.
function groupByDay(messages: ThreadMsg[]): [string, ThreadMsg[]][] {
  const out: [string, ThreadMsg[]][] = [];
  for (const m of messages) {
    const day = new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    const last = out[out.length - 1];
    if (last && last[0] === day) last[1].push(m);
    else out.push([day, [m]]);
  }
  return out;
}
