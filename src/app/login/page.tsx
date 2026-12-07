import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · GroupWatch" };

export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  return (
    <main className="mx-auto mt-16 w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-slate-900">
      <h1 className="text-xl font-semibold">Sign in to GroupWatch</h1>
      <p className="mb-5 mt-1 text-sm text-slate-500">We&apos;ll email you a one-time link. No password needed.</p>
      <Suspense fallback={null}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return <LoginForm next={safe} error={error} />;
}
