"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "../login/actions";
import { useConnector } from "./use-connector";

// Top bar on every page: navigation, live WhatsApp link indicator, sign out.
export function Nav() {
  const path = usePathname();
  if (path === "/login") return null;
  return <Bar path={path} />;
}

function Logo() {
  return (
    <Link href="/" className="mr-2 flex items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900">
        <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" aria-hidden="true">
          <path
            d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.6" fill="currentColor" />
        </svg>
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-slate-900">Lookout</span>
    </Link>
  );
}

function Bar({ path }: { path: string }) {
  const { data, running, loaded } = useConnector(10000);

  const linked = running && data?.status === "connected";

  let dot = "bg-slate-300";
  let text = "Checking WhatsApp…";
  if (loaded && !running) {
    dot = "bg-rose-500";
    text = "Connector not running";
  } else if (data?.status === "connected") {
    dot = "bg-emerald-500";
    text = `Linked${data.phone ? ` · +${data.phone}` : ""}`;
  } else if (data?.status === "qr") {
    dot = "bg-amber-500 animate-pulse";
    text = "Waiting for QR scan";
  } else if (data) {
    dot = "bg-amber-500 animate-pulse";
    text = "Connecting…";
  }

  const tab = (href: string, label: string) => (
    <Link
      href={href}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
        path === href ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-1 px-4 py-2.5 sm:px-6">
          <Logo />
          {/* Until a phone is linked there is no dashboard to show: onboarding only. */}
          {linked && tab("/", "Dashboard")}
          {linked && tab("/setup", "Groups")}
          {tab("/connect", linked ? "WhatsApp" : "Connect WhatsApp")}
          <Link
            href="/connect"
            className="ml-auto flex items-center gap-2 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-100"
          >
            <span className={`h-2 w-2 rounded-full ${dot}`} />
            <span className="hidden sm:inline">{text}</span>
          </Link>
          <form action={logout}>
            <button className="rounded-lg px-2.5 py-1.5 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-900">
              Sign out
            </button>
          </form>
        </div>
      </header>

      {/* Banners only once past onboarding; the Connect page says it better itself. */}
      {path !== "/connect" && loaded && !running && (
        <div className="bg-rose-600 px-6 py-2 text-center text-sm text-white">
          New WhatsApp messages are not coming in: the connector is not running.{" "}
          <Link href="/connect" className="underline underline-offset-2">
            What to do
          </Link>
        </div>
      )}
      {path !== "/connect" && running && data && data.status !== "connected" && (
        <div className="bg-amber-500 px-6 py-2 text-center text-sm text-white">
          WhatsApp is not linked right now, so new messages are not coming in.{" "}
          <Link href="/connect" className="underline underline-offset-2">
            Open Connect WhatsApp
          </Link>
        </div>
      )}
    </>
  );
}
