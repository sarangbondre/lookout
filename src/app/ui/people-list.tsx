"use client";

import { useActionState } from "react";
import { activeAction, inviteAction, roleAction, type ActionState } from "../people/actions";
import type { Role } from "@/lib/session";

export type Person = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  active: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  agent: "Agent",
  viewer: "Viewer",
};

const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including managing other owners",
  admin: "Manage people and group settings, and reply",
  agent: "Reply in groups and change what they own",
  viewer: "Read-only",
};

function when(iso: string | null) {
  if (!iso) return "never signed in";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function Message({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p className={`mt-2 text-sm ${state.ok ? "text-emerald-700" : "text-red-600"}`}>{state.message}</p>
  );
}

export function PeopleList({ people, canManage, meId }: { people: Person[]; canManage: boolean; meId: string }) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">People</h1>
      <p className="mt-2 text-sm text-slate-500">
        Everyone who can sign in to Lookout. Deactivating somebody ends their access immediately, on every device.
      </p>

      {canManage && <Invite />}

      <ul className="mt-8 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {people.map((p) => (
          <PersonRow key={p.id} person={p} canManage={canManage} isMe={p.id === meId} />
        ))}
        {!people.length && <li className="px-4 py-6 text-sm text-slate-500">Nobody yet.</li>}
      </ul>
    </main>
  );
}

function Invite() {
  const [state, action, pending] = useActionState<ActionState, FormData>(inviteAction, null);
  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Invite somebody</h2>
      <p className="mt-1 text-xs text-slate-500">
        They get an email with a sign-in link. No password — the link is the invitation.
      </p>
      <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
        <input
          name="email"
          type="email"
          required
          placeholder="them@company.com"
          className="min-w-56 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
        />
        <select
          name="role"
          defaultValue="agent"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          {(["admin", "agent", "viewer"] as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]} — {ROLE_HELP[r]}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send invitation"}
        </button>
      </form>
      <Message state={state} />
    </section>
  );
}

function PersonRow({ person, canManage, isMe }: { person: Person; canManage: boolean; isMe: boolean }) {
  const [roleState, doRole, roleBusy] = useActionState<ActionState, FormData>(roleAction, null);
  const [activeState, doActive, activeBusy] = useActionState<ActionState, FormData>(activeAction, null);

  return (
    <li className={`px-4 py-3 ${person.active ? "" : "bg-slate-50"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-48 flex-1">
          <p className="text-sm font-medium text-slate-900">
            {person.name ?? person.email}
            {isMe && <span className="ml-2 text-xs font-normal text-slate-400">you</span>}
            {!person.active && (
              <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600">
                Deactivated
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            {person.name ? `${person.email} · ` : ""}
            {person.active ? when(person.lastSeenAt) : "no longer has access"}
          </p>
        </div>

        {canManage ? (
          <>
            <form action={doRole}>
              <input type="hidden" name="id" value={person.id} />
              <select
                name="role"
                defaultValue={person.role}
                disabled={roleBusy || !person.active}
                onChange={(e) => e.currentTarget.form?.requestSubmit()}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-slate-900 disabled:opacity-50"
              >
                {(["owner", "admin", "agent", "viewer"] as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </form>
            <form action={doActive}>
              <input type="hidden" name="id" value={person.id} />
              <input type="hidden" name="active" value={person.active ? "false" : "true"} />
              <button
                type="submit"
                disabled={activeBusy || isMe}
                title={isMe ? "You cannot deactivate yourself" : undefined}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:opacity-40 ${
                  person.active
                    ? "text-red-700 ring-1 ring-red-200 hover:bg-red-50"
                    : "text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                }`}
              >
                {activeBusy ? "…" : person.active ? "Deactivate" : "Reactivate"}
              </button>
            </form>
          </>
        ) : (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            {ROLE_LABEL[person.role]}
          </span>
        )}
      </div>
      <Message state={roleState} />
      <Message state={activeState} />
    </li>
  );
}
