"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { SetupGroup } from "@/lib/groups";
import { patchGroups, SLA_CHOICES, type GroupPatch } from "./group-settings";
import { initials, avatarColor } from "@/lib/severity";

type Tab = "watching" | "muted" | "all";

function ago(iso: string | null) {
  if (!iso) return "no messages";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  return `${d} days ago`;
}

export function SetupList({ groups: initial }: { groups: SetupGroup[] }) {
  const [groups, setGroups] = useState(initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const watching = groups.filter((g) => !g.muted).length;
  const muted = groups.length - watching;

  // Busiest first: the groups worth a decision are the ones people actually use.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups
      .filter((g) => (tab === "all" || (tab === "watching" ? !g.muted : g.muted)) && (!q || g.name.toLowerCase().includes(q)))
      .sort((a, b) => b.messages - a.messages || a.name.localeCompare(b.name));
  }, [groups, tab, query]);

  const apply = async (ids: string[], patch: GroupPatch) => {
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    const before = groups;
    // Move the UI first; put it back if the save fails.
    setGroups((cur) =>
      cur.map((g) =>
        ids.includes(g.id)
          ? {
              ...g,
              ...(patch.muted !== undefined ? { muted: patch.muted } : {}),
              ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
              ...(patch.slaMinutes !== undefined ? { slaMinutes: patch.slaMinutes } : {}),
              ...(patch.owner !== undefined ? { owner: patch.owner } : {}),
            }
          : g,
      ),
    );
    try {
      await patchGroups(ids, patch);
      router.refresh();
    } catch (e) {
      setGroups(before);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const selectedIds = [...selected];
  const allShownSelected = shown.length > 0 && shown.every((g) => selected.has(g.id));
  const toggleAllShown = () =>
    setSelected(allShownSelected ? new Set() : new Set(shown.map((g) => g.id)));

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Which groups should Lookout watch?</h1>
        <p className="mt-2 text-slate-500">
          Every group starts watched, with a 30 minute reply time — so personal groups get flagged like client ones.
          Mute what isn&apos;t work, and set a realistic reply time for the rest.
        </p>
      </div>

      {/* The fast path for an account with hundreds of groups. */}
      {muted === 0 && groups.length > 20 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl bg-indigo-50 p-4 ring-1 ring-indigo-200">
          <p className="flex-1 text-sm text-indigo-900">
            All {groups.length} groups are being watched. Quickest way: mute everything, then switch on just the ones
            that are work.
          </p>
          <button
            onClick={() => apply(groups.map((g) => g.id), { muted: true })}
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            Mute all {groups.length}
          </button>
        </div>
      )}

      {error && (
        <p className="mb-4 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-700 ring-1 ring-rose-200">{error}</p>
      )}

      {/* Tabs and search */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex gap-1 self-start rounded-full bg-white p-1 ring-1 ring-slate-200">
          {(
            [
              ["all", `All ${groups.length}`],
              ["watching", `Watching ${watching}`],
              ["muted", `Muted ${muted}`],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                tab === t ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search groups"
          className="w-full rounded-full border-0 bg-white px-4 py-2 text-sm ring-1 ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-400 focus:outline-none sm:max-w-xs"
        />
        <Link
          href="/"
          className="self-start rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 sm:ml-auto"
        >
          Done
        </Link>
      </div>

      {/* Bulk bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} className="h-4 w-4 rounded" />
          {selected.size ? `${selected.size} selected` : `Select all ${shown.length} shown`}
        </label>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => apply(selectedIds, { muted: false })}
              disabled={busy}
              className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              Watch
            </button>
            <button
              onClick={() => apply(selectedIds, { muted: true })}
              disabled={busy}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-200 disabled:opacity-50"
            >
              Mute
            </button>
            <select
              value=""
              disabled={busy}
              onChange={(e) => e.target.value && apply(selectedIds, { slaMinutes: Number(e.target.value) })}
              className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700 focus:ring-2 focus:ring-indigo-400 focus:outline-none"
            >
              <option value="">Reply within…</option>
              {SLA_CHOICES.map((c) => (
                <option key={c.minutes} value={c.minutes}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value=""
              disabled={busy}
              onChange={(e) => e.target.value && apply(selectedIds, { kind: e.target.value as "client" | "internal" })}
              className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700 focus:ring-2 focus:ring-indigo-400 focus:outline-none"
            >
              <option value="">Type…</option>
              <option value="client">Client</option>
              <option value="internal">Internal</option>
            </select>
            <button onClick={() => setSelected(new Set())} className="text-xs text-slate-500 hover:text-slate-900">
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Rows */}
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        {shown.length === 0 && <p className="p-8 text-center text-sm text-slate-400">Nothing matches that.</p>}
        {shown.map((g) => (
          <div
            key={g.id}
            className={`flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0 ${
              g.muted ? "bg-slate-50/60" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={selected.has(g.id)}
              onChange={(e) =>
                setSelected((cur) => {
                  const next = new Set(cur);
                  if (e.target.checked) next.add(g.id);
                  else next.delete(g.id);
                  return next;
                })
              }
              className="h-4 w-4 shrink-0 rounded"
            />
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                g.muted ? "bg-slate-100 text-slate-400" : avatarColor(g.id)
              }`}
              aria-hidden="true"
            >
              {initials(g.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className={`truncate text-sm font-medium ${g.muted ? "text-slate-400" : "text-slate-900"}`}>
                {g.name}
              </div>
              <div className="text-xs text-slate-400">
                {g.messages ? `${g.messages} messages · ${ago(g.lastAt)}` : "no messages in 30 days"}
                {!g.muted && ` · reply within ${slaLabel(g.slaMinutes)}`}
                {!g.muted && g.owner ? ` · ${g.owner}` : ""}
              </div>
            </div>
            <button
              onClick={() => apply([g.id], { muted: !g.muted })}
              disabled={busy}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                g.muted
                  ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
              }`}
            >
              {g.muted ? "Muted" : "Watching"}
            </button>
          </div>
        ))}
      </div>
    </main>
  );
}

function slaLabel(min: number) {
  return SLA_CHOICES.find((c) => c.minutes === min)?.label ?? `${min} minutes`;
}
