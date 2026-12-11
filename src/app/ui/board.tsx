"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Severity } from "@/lib/triage";
import {SEVERITY, ORDER, humanMinutes, initials } from "@/lib/severity";
import { AutoRefresh } from "./auto-refresh";
import { ReplyBox } from "./reply-box";
import { GroupAvatar } from "./group-avatar";
import { GroupSettings } from "./group-settings";

export type BoardGroup = {
  id: string;
  name: string;
  kind: "client" | "internal";
  owner: string | null;
  slaMinutes: number;
  canSend: boolean;
  severity: Severity;
  reason: string;
  waitingMinutes: number;
  neverAnswered: boolean;
  last: { sender: string; body: string; isTeam: boolean } | null;
};

type Props = {
  groups: BoardGroup[];
  live: boolean;
  error?: string;
  notice?: string;
  linked: boolean; // WhatsApp connected, so replies can go out
  blocked?: string; // why replying is off
};

export function Board({ groups, live, error, notice, linked, blocked }: Props) {
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [query, setQuery] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [showQuiet, setShowQuiet] = useState(false);

  // Built from ORDER so adding a severity can never leave a tile counting nothing.
  const counts = useMemo(
    () =>
      Object.fromEntries(ORDER.map((s) => [s, groups.filter((g) => g.severity === s).length])) as Record<
        Severity,
        number
      >,
    [groups],
  );

  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter(
      (g) =>
        (filter === "all" || g.severity === filter) &&
        (!q || g.name.toLowerCase().includes(q) || (g.owner ?? "").toLowerCase().includes(q)),
    );
  }, [groups, filter, query]);

  // Silent groups are the long tail: kept out of the way until asked for, unless
  // you went looking for them with the filter or the search box.
  const asked = filter === "quiet" || query.trim().length > 0 || showQuiet;
  const shown = asked ? matched : matched.filter((g) => g.severity !== "quiet");
  const hiddenQuiet = matched.length - shown.length;

  const needsYou = counts.critical + counts.warning;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      {/* The one number that matters, carried on the MOB navy so it reads from
          across the room — the same treatment the website gives its headline. */}
      <section className="mb-6 overflow-hidden rounded-2xl bg-slate-900 px-5 py-6 text-white sm:px-7 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-brand-200 uppercase">Customer groups</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              {needsYou === 0 ? (
                <>
                  Nothing is waiting <span className="text-emerald-500">right now</span>
                </>
              ) : (
                <>
                  <span className="text-amber-500">{needsYou}</span>{" "}
                  {needsYou === 1 ? "group needs" : "groups need"} a reply
                </>
              )}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              {groups.length} {groups.length === 1 ? "group" : "groups"} watched on your company number.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                live ? "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30" : "bg-white/10 text-slate-300 ring-1 ring-white/20"
              }`}
              title={error ? `Database error: ${error}` : undefined}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-500" : "bg-slate-400"}`} />
              {live ? "Live" : "Demo data"}
            </span>
            <span className="text-xs text-slate-400">
              <AutoRefresh seconds={20} />
            </span>
          </div>
        </div>
      </section>

      {(notice || error) && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
          {error ? `Couldn't read live data: ${error}` : notice}
        </p>
      )}

      {/* Summary tiles, also the filter */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {ORDER.map((s) => {
          const look = SEVERITY[s];
          const active = filter === s;
          return (
            <button
              key={s}
              onClick={() => setFilter(active ? "all" : s)}
              className={`rise group rounded-2xl bg-gradient-to-br p-4 text-left ring-1 transition ${look.tile} ${
                active ? "ring-2 ring-slate-900" : "hover:-translate-y-0.5 hover:shadow-sm"
              }`}
            >
              <div className={`text-3xl font-semibold tabular-nums ${look.tileNum}`}>{counts[s]}</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                <span className={`h-2 w-2 shrink-0 rounded-full ${look.dot}`} />
                {look.label}
              </div>
              <div className="truncate text-xs text-slate-500">{look.blurb}</div>
            </button>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <svg className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.6" />
            <path d="m14 14 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search groups or owners"
            className="w-full rounded-full border-0 bg-white py-2 pr-3 pl-9 text-sm ring-1 ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none"
          />
        </div>
        <div className="thin-scroll flex gap-1 self-start overflow-x-auto rounded-full bg-white p-1 ring-1 ring-slate-200">
          {(["all", ...ORDER] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                filter === f ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              {f === "all" ? "All" : SEVERITY[f].label}
            </button>
          ))}
        </div>
      </div>

      {/* Groups */}
      <div className="space-y-3">
        {shown.length === 0 && (
          <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500 ring-1 ring-slate-200">
            Nothing matches that.
          </div>
        )}
        {shown.map((g) => (
          <Card
            key={g.id}
            g={g}
            linked={linked}
            blocked={blocked}
            open={replyTo === g.id}
            onToggle={() => setReplyTo(replyTo === g.id ? null : g.id)}
            settingsOpen={settingsFor === g.id}
            onSettings={() => setSettingsFor(settingsFor === g.id ? null : g.id)}
          />
        ))}

        {hiddenQuiet > 0 && (
          <button
            onClick={() => setShowQuiet(true)}
            className="w-full rounded-2xl bg-white/60 p-4 text-sm font-medium text-slate-500 ring-1 ring-slate-200 transition hover:bg-white hover:text-slate-900"
          >
            Show {hiddenQuiet} quiet {hiddenQuiet === 1 ? "group" : "groups"} — no messages in the last 7 days
          </button>
        )}
      </div>
    </main>
  );
}

function Card({
  g,
  linked,
  blocked,
  open,
  onToggle,
  settingsOpen,
  onSettings,
}: {
  g: BoardGroup;
  linked: boolean;
  blocked?: string;
  open: boolean;
  onToggle: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
}) {
  const look = SEVERITY[g.severity];
  const pct = g.slaMinutes ? Math.min(100, Math.round((g.waitingMinutes / g.slaMinutes) * 100)) : 0;

  return (
    <article className={`rise overflow-hidden rounded-2xl bg-white ring-1 transition ${look.ring}`}>
      <div className="flex">
        <div className={`w-1.5 shrink-0 ${look.stripe}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 p-4 sm:p-5">
          <div className="sm:flex sm:items-start sm:gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-3">
                <GroupAvatar id={g.id} name={g.name} className="h-11 w-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link
                      href={`/groups/${g.id}`}
                      className="truncate font-semibold text-slate-900 hover:text-brand-600"
                    >
                      {g.name}
                    </Link>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                      {g.kind}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${look.chip}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${look.dot}`} />
                      {look.label}
                    </span>
                    {g.neverAnswered && (
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-600 ring-1 ring-brand-200">
                        Never replied
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{g.reason}</p>
                </div>
              </div>

              {/* Waiting / SLA */}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                    {initials(g.owner ?? "?")}
                  </span>
                  {g.owner ?? "Unassigned"}
                </span>
                {/* A reply time means nothing in a group we cannot post in. */}
                {g.canSend ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="font-medium text-slate-700 tabular-nums">{humanMinutes(g.waitingMinutes)}</span>
                    waiting
                    <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                      <span className={`block h-full rounded-full ${look.stripe}`} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-slate-400">reply within {humanMinutes(g.slaMinutes)}</span>
                  </span>
                ) : (
                  <span className="text-slate-400">Read-only group</span>
                )}
              </div>

              {g.last && (
                <p className="mt-2 truncate text-sm text-slate-500">
                  <span className={g.last.isTeam ? "font-medium text-emerald-700" : "font-medium text-slate-700"}>
                    {g.last.sender}:
                  </span>{" "}
                  {g.last.body}
                </p>
              )}
            </div>

            {/* Actions: a row below on a phone, a column on the right on a wide screen. */}
            <div className="mt-3 flex shrink-0 gap-2 sm:mt-0">
              {/* An announcement group takes messages only from admins, so there is
                  nothing to open here — WhatsApp would refuse the send. */}
              {g.canSend ? (
                <button
                  onClick={onToggle}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition sm:flex-none ${
                    open ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {open ? "Close" : "Reply"}
                </button>
              ) : (
                <span
                  title="WhatsApp only lets admins post in this group"
                  className="flex-1 cursor-default rounded-lg bg-slate-50 px-3 py-1.5 text-center text-sm font-medium text-slate-400 sm:flex-none"
                >
                  Admins only
                </span>
              )}
              <Link
                href={`/groups/${g.id}`}
                className="flex-1 rounded-lg px-3 py-1.5 text-center text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 sm:flex-none"
              >
                Open
              </Link>
              <button
                onClick={onSettings}
                aria-label={`Settings for ${g.name}`}
                title="Mute, reply time, owner"
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-sm transition ${
                  settingsOpen ? "bg-slate-900 text-white" : "text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
                  <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.6" />
                  <path
                    d="M10 2.6v1.6M10 15.8v1.6M17.4 10h-1.6M4.2 10H2.6M15.2 4.8l-1.1 1.1M5.9 14.1l-1.1 1.1M15.2 15.2l-1.1-1.1M5.9 5.9 4.8 4.8"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
          </div>

          {open && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <ReplyBox
                groupId={g.id}
                groupName={g.name}
                canSend={linked && g.canSend}
                blocked={g.canSend ? blocked : "WhatsApp only lets admins post in this group."}
                compact
                autoFocus
              />
            </div>
          )}

          {settingsOpen && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <GroupSettings
                group={{
                  id: g.id,
                  name: g.name,
                  kind: g.kind,
                  owner: g.owner,
                  slaMinutes: g.slaMinutes,
                  muted: false, // muted groups never reach the board
                }}
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
