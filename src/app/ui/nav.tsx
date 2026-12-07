"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useConnector } from "./use-connector";

// Top bar on every page: navigation plus a live WhatsApp link indicator.
export function Nav() {
  const path = usePathname();
  const { data, reachable } = useConnector(5000);

  let dot = "bg-slate-300";
  let text = "Checking WhatsApp...";
  if (reachable === false) {
    dot = "bg-red-500";
    text = "Connector not running";
  } else if (data?.status === "connected") {
    dot = "bg-emerald-500";
    text = `WhatsApp linked${data.phone ? ` · +${data.phone}` : ""}`;
  } else if (data?.status === "qr") {
    dot = "bg-amber-500 animate-pulse";
    text = "Waiting for QR scan";
  } else if (data) {
    dot = "bg-amber-500 animate-pulse";
    text = "Connecting...";
  }

  const tab = (href: string, label: string) => (
    <Link
      href={href}
      className={`rounded-md px-3 py-1.5 text-sm ${
        path === href ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <>
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-6 py-3">
        <span className="mr-4 font-semibold text-slate-900">GroupWatch</span>
        {tab("/", "Dashboard")}
        {tab("/connect", "Connect WhatsApp")}
        <Link
          href="/connect"
          className="ml-auto flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
        >
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          {text}
        </Link>
      </div>
    </header>
    {reachable === false && (
      <div className="bg-red-600 px-6 py-2 text-center text-sm text-white">
        New WhatsApp messages are not coming in: the connector is not running. Double-click <b>GroupWatch</b> on
        your Desktop to start it.
      </div>
    )}
    {data && data.status !== "connected" && (
      <div className="bg-amber-500 px-6 py-2 text-center text-sm text-white">
        WhatsApp is not linked right now, so new messages are not coming in.{" "}
        <Link href="/connect" className="underline">Open Connect WhatsApp</Link>
      </div>
    )}
    </>
  );
}
