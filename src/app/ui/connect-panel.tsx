"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ago, useConnector } from "./use-connector";

type StepState = "done" | "current" | "todo";

function Step({
  n,
  title,
  state,
  last,
  children,
}: {
  n: number;
  title: string;
  state: StepState;
  last?: boolean;
  children?: React.ReactNode;
}) {
  const circle =
    state === "done"
      ? "bg-emerald-500 text-white ring-emerald-500"
      : state === "current"
        ? "bg-slate-900 text-white ring-slate-900"
        : "bg-white text-slate-400 ring-slate-200";
  return (
    <li className="flex gap-4">
      <div className="flex flex-col items-center">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-2 ${circle}`}>
          {state === "done" ? "✓" : n}
        </div>
        {!last && <div className={`mt-1 w-px flex-1 ${state === "done" ? "bg-emerald-200" : "bg-slate-200"}`} />}
      </div>
      <div className="flex-1 pb-6">
        <div className={`font-medium ${state === "todo" ? "text-slate-400" : "text-slate-900"}`}>{title}</div>
        {children && <div className="mt-1.5 text-sm text-slate-600">{children}</div>}
      </div>
    </li>
  );
}

// What to do on the phone, spelled out so nobody has to guess.
function PhoneSteps() {
  const steps = [
    "Open WhatsApp on the company phone",
    "Tap Settings (iPhone) or ⋮ (Android)",
    "Tap Linked devices → Link a device",
    "Point the camera at this code",
  ];
  return (
    <ol className="mt-4 space-y-2 text-left">
      {steps.map((s, i) => (
        <li key={i} className="flex items-start gap-2.5 text-sm text-slate-600">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
            {i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}

export function ConnectPanel() {
  const { data, running, loaded, setupMissing, act } = useConnector(2000);
  const [busy, setBusy] = useState<"sync" | "relink" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();
  const leaving = useRef(false);

  const linked = running && data?.status === "connected";
  const synced = linked && !!data?.lastSyncAt;

  // First run: once the phone is linked and the groups are in, go straight to the dashboard.
  // The ref (not state) keeps this effect from re-running and cancelling its own timer.
  useEffect(() => {
    if (!synced || leaving.current) return;
    leaving.current = true;
    const t = setTimeout(() => router.push("/"), 1600);
    return () => clearTimeout(t);
  }, [synced, router]);

  const run = async (a: "sync" | "relink") => {
    if (a === "relink" && !confirm("Unlink this WhatsApp number and show a new QR code?")) return;
    setBusy(a);
    setNotice(null);
    try {
      const r = await act(a);
      if (r.queued)
        setNotice(
          a === "sync"
            ? "Sync requested. The connector picks it up within a few seconds."
            : "Unlinking. A new QR code appears in a few seconds.",
        );
      else setNotice(a === "sync" ? `Synced ${r.groups ?? 0} groups.` : "Old link removed. A new QR code appears in a few seconds.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const s1: StepState = running ? "done" : "current";
  const s2: StepState = linked ? "done" : running ? "current" : "todo";
  const s3: StepState = synced ? "done" : linked ? "current" : "todo";
  const lastCmd = data?.commands?.[0];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Connect WhatsApp</h1>
        <p className="mt-2 text-slate-500">
          Link the company number once. Lookout then watches every group for you — it takes about a minute.
        </p>
      </div>

      {setupMissing && (
        <p className="mx-auto mb-6 max-w-2xl rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          One-time setup: run <code className="font-mono">supabase/002_cloud.sql</code> in the Supabase SQL Editor so this
          page can see the connector wherever it runs.
        </p>
      )}

      <div className="grid gap-6 md:grid-cols-[1fr_minmax(0,22rem)]">
        {/* Steps */}
        <section className="rounded-2xl bg-white p-6 ring-1 ring-slate-200">
          <ol>
            <Step n={1} title="Connector running" state={s1}>
              {!loaded && "Checking…"}
              {loaded && !running && (
                <>
                  The WhatsApp connector isn&apos;t running. On the Mac: double-click <b>Lookout</b> on the Desktop. In the
                  cloud: open the <b>connector</b> service on Railway and check it&apos;s deployed and running.
                </>
              )}
              {running && (
                <>
                  Running{data?.host ? ` on ${data.host}` : ""}
                  {data?.label ? ` for “${data.label}”` : ""}.
                </>
              )}
            </Step>

            <Step n={2} title="Scan the code with the company phone" state={s2}>
              {running && !linked && (
                <>
                  The code is on the right. It refreshes by itself about every 20 seconds.
                  {data?.status !== "qr" && <div className="mt-1 text-slate-500">Preparing a fresh code…</div>}
                </>
              )}
              {linked && (
                <>
                  Linked to <b>+{data?.phone}</b> {data?.connectedAt ? `(${ago(data.connectedAt)})` : ""}.
                </>
              )}
              {!running && "Start the connector first."}
            </Step>

            <Step n={3} title="Groups sync" state={s3} last>
              {linked ? (
                <>
                  {data?.syncing
                    ? "Syncing…"
                    : synced
                      ? `${data?.groups.length ?? 0} groups synced ${ago(data?.lastSyncAt ?? null)}.`
                      : "Fetching your groups…"}{" "}
                  {data?.messagesStored
                    ? `${data.messagesStored} new messages saved since start, last ${ago(data.lastMessageAt)}.`
                    : "No new messages yet. Send one in a group to test."}
                </>
              ) : (
                "Happens by itself once the phone is linked."
              )}
            </Step>
          </ol>

          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <Link
              href="/"
              className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                synced ? "bg-slate-900 text-white hover:bg-slate-700" : "pointer-events-none bg-slate-100 text-slate-400"
              }`}
            >
              Open dashboard
            </Link>
            <button
              onClick={() => run("sync")}
              disabled={!linked || busy !== null}
              className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-40"
            >
              {busy === "sync" ? "Requesting…" : "Sync groups now"}
            </button>
            <button
              onClick={() => run("relink")}
              disabled={!running || busy !== null}
              className="rounded-lg px-4 py-2 text-sm font-medium text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-50 disabled:opacity-40"
            >
              {busy === "relink" ? "Unlinking…" : linked ? "Link a different phone" : "Get a new QR code"}
            </button>
          </div>
          {notice && <p className="mt-3 text-sm text-slate-600">{notice}</p>}
          {lastCmd?.result && lastCmd.result !== "running" && (
            <p className="mt-1 text-xs text-slate-400">
              Last request: {lastCmd.result} ({ago(lastCmd.done_at)})
            </p>
          )}
          {running && data?.lastError && <p className="mt-3 text-sm text-rose-600">Last problem: {data.lastError}</p>}
        </section>

        {/* QR / status panel */}
        <section className="rounded-2xl bg-white p-6 ring-1 ring-slate-200">
          {!running && (
            <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xl">⏾</div>
              <p className="text-sm text-slate-500">
                {loaded ? "Start the connector to see the QR code here." : "Checking…"}
              </p>
            </div>
          )}

          {running && !linked && data?.status === "qr" && data.qrSvg && (
            <div className="text-center">
              <div
                className="mx-auto w-fit rounded-2xl bg-white p-3 ring-1 ring-slate-200 [&>svg]:h-60 [&>svg]:w-60"
                dangerouslySetInnerHTML={{ __html: data.qrSvg }}
              />
              <PhoneSteps />
            </div>
          )}

          {running && !linked && !(data?.status === "qr" && data.qrSvg) && (
            <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
              <div className="mb-4 h-10 w-10 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
              <p className="text-sm text-slate-500">Getting a QR code from WhatsApp…</p>
            </div>
          )}

          {linked && (
            <div>
              <div className="mb-4 flex flex-col items-center text-center">
                <div className="halo mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-2xl text-white">
                  ✓
                </div>
                <p className="font-medium text-slate-900">{synced ? "You're all set" : "Phone linked"}</p>
                <p className="text-sm text-slate-500">
                  {synced ? "Taking you to the dashboard…" : "Fetching your groups…"}
                </p>
              </div>
              <h2 className="mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                Groups ({data?.groups.length ?? 0})
              </h2>
              <ul className="thin-scroll max-h-56 divide-y divide-slate-100 overflow-auto text-sm">
                {(data?.groups ?? []).map((g) => (
                  <li key={g.id ?? g.name} className="py-2">
                    {g.id ? (
                      <Link href={`/groups/${g.id}`} className="text-slate-700 hover:text-indigo-600">
                        {g.name}
                      </Link>
                    ) : (
                      <span className="text-slate-700">{g.name}</span>
                    )}
                  </li>
                ))}
                {!data?.groups.length && <li className="py-2 text-slate-400">No groups yet.</li>}
              </ul>
            </div>
          )}

          {running && !!data?.log?.length && (
            <details className="mt-6 text-xs text-slate-500">
              <summary className="cursor-pointer select-none">Activity</summary>
              <ul className="thin-scroll mt-2 max-h-40 space-y-1 overflow-auto font-mono">
                {data.log.map((l, i) => (
                  <li key={i} className={l.level === "error" ? "text-rose-600" : ""}>
                    {new Date(l.at).toLocaleTimeString()} {l.text}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}
