"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export type ConnectorStatus = {
  running: boolean;
  status: "starting" | "qr" | "connecting" | "connected" | "reconnecting" | "logged_out" | "offline";
  qrSvg: string | null;
  qrAt: string | null;
  phone: string | null;
  label: string;
  host?: string | null;
  connectedAt: string | null;
  groups: { id: string | null; name: string }[];
  lastSyncAt: string | null;
  syncing: boolean;
  messagesStored: number;
  lastMessageAt: string | null;
  lastError: string | null;
  log: { at: string; level: string; text: string }[];
  commands?: { id: number; action: string; created_at: string; done_at: string | null; result: string | null }[];
  source: "cloud" | "local";
};

// Fallback for a connector on this Mac before supabase/002_cloud.sql has been run.
const localUrl = (path: string) =>
  `http://${typeof window === "undefined" ? "localhost" : window.location.hostname}:3001${path}`;

async function fetchStatus(): Promise<{ data: ConnectorStatus | null; setupMissing: boolean; signedOut?: boolean }> {
  const res = await fetch("/api/connector", { cache: "no-store" });
  if (res.status === 401) return { data: null, setupMissing: false, signedOut: true };
  const body = await res.json();
  if (body.setup !== "missing") return { data: { ...body, source: "cloud" }, setupMissing: false };
  try {
    const local = await fetch(localUrl("/status"), { cache: "no-store" });
    if (local.ok) return { data: { ...(await local.json()), running: true, source: "local" }, setupMissing: true };
  } catch {}
  return { data: null, setupMissing: true };
}

// Polls the connector status. `data.running` is false when it isn't running anywhere.
export function useConnector(intervalMs = 3000) {
  const [data, setData] = useState<ConnectorStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [setupMissing, setSetupMissing] = useState(false);
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      const r = await fetchStatus();
      if (r.signedOut) {
        router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      setData(r.data);
      setSetupMissing(r.setupMissing);
    } catch {
      setData(null);
    } finally {
      setLoaded(true);
    }
  }, [router]);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && document.visibilityState === "visible" && refresh();
    const first = setTimeout(() => alive && refresh(), 0);
    const t = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [refresh, intervalMs]);

  const act = useCallback(
    async (action: "sync" | "relink") => {
      let res: Response;
      if (data?.source === "local") res = await fetch(localUrl(`/${action}`), { method: "POST" });
      else
        res = await fetch("/api/connector", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
      const body = await res.json().catch(() => ({}));
      setTimeout(refresh, 1500);
      if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
      return body;
    },
    [data?.source, refresh],
  );

  const running = !!data?.running;
  return { data, running, loaded, setupMissing, refresh, act };
}

export function ago(iso: string | null) {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}
