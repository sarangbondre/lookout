import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { atLeast, requireUser } from "@/lib/auth";
import { listUsers } from "@/lib/people";
import { PeopleList } from "../ui/people-list";

export const metadata: Metadata = { title: "People · Lookout" };

export default function PeoplePage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-4xl px-4 py-8 text-slate-400">Loading people…</main>}>
      <People />
    </Suspense>
  );
}

async function People() {
  await connection();
  // Everybody may see who is in the organisation — knowing who can read the
  // groups is not a privilege. Changing anything needs admin, which the actions
  // check again on the server; this only decides what to draw.
  const me = await requireUser("/people");
  const people = await listUsers();
  return <PeopleList people={people} canManage={atLeast(me, "admin")} meId={me.id} />;
}
