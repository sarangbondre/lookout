import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { loadAllGroups } from "@/lib/groups";
import { SetupList } from "../ui/setup-list";

export const metadata: Metadata = { title: "Group setup · Lookout" };

export default function SetupPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-5xl px-4 py-8 text-slate-400">Loading groups…</main>}>
      <Setup />
    </Suspense>
  );
}

async function Setup() {
  await connection();
  await requireUser("/setup");
  const { groups, live, error } = await loadAllGroups();

  if (!live) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Which groups should Lookout watch?</h1>
        <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          {error
            ? `Couldn't read your groups: ${error}`
            : "Connect WhatsApp first — there are no groups to set up yet."}
        </p>
      </main>
    );
  }
  return <SetupList groups={groups} />;
}
