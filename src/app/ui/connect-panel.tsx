"use client";

import Link from "next/link";
import { useState } from "react";
import { ago, useConnector } from "./use-connector";

type StepState = "done" | "current" | "todo";

function Step({ n, title, state, children }: { n: number; title: string; state: StepState; children?: React.ReactNode }) {
  const circle =
    state === "done"
      ? "bg-emerald-500 text-white border-emerald-500"
      : state === "current"
        ? "bg-white text-slate-900 border-slate-900"
        : "bg-white text-slate-400 border-slate-300";
  return (
    <li className="flex gap-4">
      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold ${circle}`}>
        {state === "done" ? "✓" : n}
      </div>
      <div className="flex-1 pb-6">
        <div className={`font-medium ${state === "todo" ? "text-slate-400" : "text-slate-900"}`}>{title}</div>
        {children && <div className="mt-2 text-sm text-slate-600">{children}</div>}
      </div>
    </li>
  );
}

export function ConnectPanel() {
  const { data, reachable, act } = useConnector(2000);
  const [busy, setBusy] = useState<"sync" | "relink" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (a: "sync" | "relink") => {
    if (a === "relink" && !confirm("Unlink this WhatsApp number and show a new QR code?")) return;
    setBusy(a);
    setNotice(null);
    try {
      const r = await act(a);
      setNotice(a === "sync" ? `Synced ${r.groups ?? 0} groups.` : "Old link removed. A new QR code will appear in a few seconds.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const running = reachable === true;
  const linked = data?.status === "connected";
  const synced = linked && !!data?.lastSyncAt;
  const s1: StepState = running ? "done" : "current";
  const s2: StepState = linked ? "done" : running ? "current" : "todo";
  const s3: StepState = synced ? "done" : linked ? "current" : "todo";

  return (
    <main className="mx-auto grid max-w-5xl gap-6 p-6 text-slate-900 md:grid-cols-[1fr_1fr]">
      <section>
        <h1 className="text-2xl font-semibold">Connect WhatsApp</h1>
        <p className="mb-6 text-slate-500">Link the company number once; GroupWatch then keeps your groups in sync.</p>

        <ol>
          <Step n={1} title="Start GroupWatch" state={s1}>
            {reachable === null && "Checking..."}
            {reachable === false && (
              <>
                The connector isn&apos;t running. Double-click <b>GroupWatch</b> on your Desktop (or run
                <code className="mx-1 rounded bg-slate-100 px-1">GroupWatch.command</code>) and keep its window open.
              </>
            )}
            {running && <>Connector running{data?.label ? ` for “${data.label}”` : ""}.</>}
          </Step>

          <Step n={2} title="Scan the QR code with the company phone" state={s2}>
            {running && !linked && (
              <>
                On the phone: <b>WhatsApp › Settings › Linked devices › Link a device</b>, then point it at the code.
                {data?.status !== "qr" && <div className="mt-1 text-slate-500">Preparing a fresh code...</div>}
              </>
            )}
            {linked && (
              <>
                Linked to <b>+{data?.phone}</b> {data?.connectedAt ? `(${ago(data.connectedAt)})` : ""}.
              </>
            )}
          </Step>

          <Step n={3} title="Sync groups" state={s3}>
            {linked && (
              <>
                {data?.syncing
                  ? "Syncing..."
                  : synced
                    ? `${data?.groups.length ?? 0} groups synced ${ago(data?.lastSyncAt ?? null)}.`
                    : "Fetching your groups..."}
                {" "}
                {data?.messagesStored
                  ? `${data.messagesStored} new messages saved, last ${ago(data.lastMessageAt)}.`
                  : "No new messages yet. Send one in a group to test."}
              </>
            )}
          </Step>
        </ol>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className={`rounded-md px-4 py-2 text-sm font-medium ${
              synced ? "bg-slate-900 text-white hover:bg-slate-700" : "pointer-events-none bg-slate-200 text-slate-400"
            }`}
          >
            Open dashboard
          </Link>
          <button
            onClick={() => run("sync")}
            disabled={!linked || busy !== null}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-40"
          >
            {busy === "sync" ? "Syncing..." : "Sync groups now"}
          </button>
          <button
            onClick={() => run("relink")}
            disabled={!running || busy !== null}
            className="rounded-md border border-red-200 px-4 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-40"
          >
            {busy === "relink" ? "Unlinking..." : linked ? "Link a different phone" : "Get a new QR code"}
          </button>
        </div>
        {notice && <p className="mt-3 text-sm text-slate-600">{notice}</p>}
        {data?.lastError && <p className="mt-3 text-sm text-red-600">Last problem: {data.lastError}</p>}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6">
        {!running && (
          <div className="flex h-full min-h-72 items-center justify-center text-center text-slate-400">
            Start GroupWatch to see the QR code here.
          </div>
        )}
        {running && data?.status === "qr" && data.qrSvg && (
          <div className="text-center">
            <div
              className="mx-auto w-fit rounded-lg border border-slate-200 p-2 [&>svg]:h-72 [&>svg]:w-72"
              dangerouslySetInnerHTML={{ __html: data.qrSvg }}
            />
            <p className="mt-3 text-xs text-slate-500">The code refreshes by itself about every 20 seconds.</p>
          </div>
        )}
        {running && !linked && data?.status !== "qr" && (
          <div className="flex h-full min-h-72 items-center justify-center text-slate-400">Getting a QR code from WhatsApp...</div>
        )}
        {linked && (
          <div>
            <div className="mb-3 flex items-center gap-2 text-emerald-700">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Linked and listening
            </div>
            <h2 className="mb-2 text-sm font-medium text-slate-500">Groups ({data?.groups.length ?? 0})</h2>
            <ul className="max-h-72 divide-y divide-slate-100 overflow-auto text-sm">
              {(data?.groups ?? []).map((g) => (
                <li key={g.id ?? g.name} className="py-2">
                  {g.id ? (
                    <Link href={`/groups/${g.id}`} className="hover:underline">
                      {g.name}
                    </Link>
                  ) : (
                    g.name
                  )}
                </li>
              ))}
              {!data?.groups.length && <li className="py-2 text-slate-400">No groups yet.</li>}
            </ul>
          </div>
        )}

        {running && !!data?.log.length && (
          <details className="mt-6 text-xs text-slate-500">
            <summary className="cursor-pointer">Activity</summary>
            <ul className="mt-2 space-y-1 font-mono">
              {data.log.map((l, i) => (
                <li key={i} className={l.level === "error" ? "text-red-600" : ""}>
                  {new Date(l.at).toLocaleTimeString()} {l.text}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </main>
  );
}
