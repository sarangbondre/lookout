"use client";

import { useCallback, useEffect, useState } from "react";

export type ConnectorStatus = {
  status: "starting" | "qr" | "connecting" | "connected" | "reconnecting" | "logged_out";
  qrSvg: string | null;
  qrAt: string | null;
  phone: string | null;
  connectedAt: string | null;
  groups: { id: string | null; name: string }[];
  lastSyncAt: string | null;
  syncing: boolean;
  messagesStored: number;
  lastMessageAt: string | null;
  lastError: string | null;
  label: string;
  log: { at: string; level: string; text: string }[];
};

// The connector's control server runs on this Mac, next to the dashboard.
function controlUrl(path: string) {
  const host = typeof window === "undefined" ? "localhost" : window.location.hostname;
  return `http://${host}:3001${path}`;
}

// Polls the connector every 2 seconds. `data` is null while it can't be reached.
export function useConnector(intervalMs = 2000) {
  const [data, setData] = useState<ConnectorStatus | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(controlUrl("/status"), { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as ConnectorStatus);
      setReachable(true);
    } catch {
      setReachable(false);
      setData(null);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && refresh();
    tick();
    const t = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refresh, intervalMs]);

  const act = useCallback(
    async (action: "sync" | "relink") => {
      const res = await fetch(controlUrl(`/${action}`), { method: "POST" });
      const body = await res.json().catch(() => ({}));
      await refresh();
      if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
      return body;
    },
    [refresh],
  );

  return { data, reachable, refresh, act };
}

export function ago(iso: string | null) {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}
