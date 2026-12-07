import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { ConnectPanel } from "../ui/connect-panel";

export const metadata: Metadata = { title: "Connect WhatsApp · GroupWatch" };

export default function ConnectPage() {
  return (
    <Suspense fallback={<main className="p-6 text-slate-500">Loading...</main>}>
      <Guarded />
    </Suspense>
  );
}

async function Guarded() {
  await connection();
  await requireUser("/connect");
  return <ConnectPanel />;
}
