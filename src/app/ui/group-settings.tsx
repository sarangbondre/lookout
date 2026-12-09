"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type GroupPatch = { muted?: boolean; kind?: "client" | "internal"; slaMinutes?: number; owner?: string | null };

// One place that talks to the groups API, so every control saves the same way.
export async function patchGroups(ids: string[], patch: GroupPatch) {
  const res = await fetch("/api/groups", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, ...patch }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Couldn't save (${res.status})`);
  return body as { updated: number };
}

export const SLA_CHOICES = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 30, label: "30 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
  { minutes: 240, label: "4 hours" },
  { minutes: 480, label: "8 hours" },
  { minutes: 1440, label: "1 day" },
  { minutes: 2880, label: "2 days" },
];

export type SettingsGroup = {
  id: string;
  name: string;
  kind: "client" | "internal";
  owner: string | null;
  slaMinutes: number;
  muted: boolean;
};

const field = "rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none";

// The controls behind the gear on a group card and on a group's own page.
export function GroupSettings({ group, onSaved }: { group: SettingsGroup; onSaved?: () => void }) {
  const [g, setG] = useState(group);
  const [owner, setOwner] = useState(group.owner ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const save = async (patch: GroupPatch) => {
    setState("saving");
    setError(null);
    try {
      await patchGroups([g.id], patch);
      setG((cur) => ({
        ...cur,
        ...(patch.muted !== undefined ? { muted: patch.muted } : {}),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.slaMinutes !== undefined ? { slaMinutes: patch.slaMinutes } : {}),
        ...(patch.owner !== undefined ? { owner: patch.owner } : {}),
      }));
      setState("saved");
      onSaved?.();
      router.refresh(); // a muted group drops off the board on the next render
      setTimeout(() => setState("idle"), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("idle");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => save({ muted: !g.muted })}
          disabled={state === "saving"}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${
            g.muted
              ? "bg-slate-900 text-white hover:bg-slate-700"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          {g.muted ? "Watch this group" : "Mute"}
        </button>
        <span className="text-xs text-slate-500">
          {g.muted ? "Muted — it never appears on the board." : "Watched — judged against the SLA below."}
        </span>
      </div>

      {!g.muted && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-500">
            <span className="mb-1 block">Type</span>
            <select
              value={g.kind}
              onChange={(e) => save({ kind: e.target.value as "client" | "internal" })}
              disabled={state === "saving"}
              className={field}
            >
              <option value="client">Client</option>
              <option value="internal">Internal</option>
            </select>
          </label>

          <label className="text-xs text-slate-500">
            <span className="mb-1 block">Reply within</span>
            <select
              value={g.slaMinutes}
              onChange={(e) => save({ slaMinutes: Number(e.target.value) })}
              disabled={state === "saving"}
              className={field}
            >
              {!SLA_CHOICES.some((c) => c.minutes === g.slaMinutes) && (
                <option value={g.slaMinutes}>{g.slaMinutes} minutes</option>
              )}
              {SLA_CHOICES.map((c) => (
                <option key={c.minutes} value={c.minutes}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs text-slate-500">
            <span className="mb-1 block">Owner</span>
            <input
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              onBlur={() => owner.trim() !== (g.owner ?? "") && save({ owner: owner.trim() || null })}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              placeholder="Unassigned"
              maxLength={100}
              className={`${field} w-36`}
            />
          </label>
        </div>
      )}

      <p className="text-xs text-slate-400">
        {error ? (
          <span className="text-rose-600">{error}</span>
        ) : state === "saving" ? (
          "Saving…"
        ) : state === "saved" ? (
          <span className="text-emerald-600">Saved.</span>
        ) : (
          "Changes save as you make them."
        )}
      </p>
    </div>
  );
}
