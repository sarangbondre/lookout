import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";
import { mailConfigured } from "@/lib/email";

export const metadata: Metadata = { title: "Sign in · Lookout" };

export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  return (
    <main className="mx-auto mt-16 w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-slate-900">
      <h1 className="text-xl font-semibold">Sign in to Lookout</h1>
      <p className="mb-5 mt-1 text-sm text-slate-500">We&apos;ll email you a one-time link. No password needed.</p>
      <Suspense fallback={null}>
        <Form searchParams={searchParams} />
      </Suspense>
      <NoMailServer />
    </main>
  );
}

async function Form({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return <LoginForm next={safe} error={error} />;
}

// Says plainly that nothing was emailed. This reveals no more than the install's
// own configuration — never whether an address has an account — so it is safe to
// show to anyone who can reach the sign-in page.
function NoMailServer() {
  if (mailConfigured()) return null;
  return (
    <p className="mt-5 rounded-md bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
      <strong className="font-semibold">No mail server is set up on this installation.</strong> Sign-in links are
      written to the server log instead of being emailed. Whoever runs this server can read the link from there, or set{" "}
      <code className="rounded bg-amber-100 px-1">SMTP_HOST</code> to start sending mail.
    </p>
  );
}
