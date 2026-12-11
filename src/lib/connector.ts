// Server-side view of whether WhatsApp is actually linked.
// Used to send a first-time visitor to the Connect page instead of an empty dashboard.
// Never throws: a missing database or missing tables just means "not set up yet".
import { maybeOne } from "./db";

const STALE_MS = 45 * 1000; // no heartbeat for this long = connector not running

export type LinkState = {
  configured: boolean; // the database connection is configured
  linked: boolean; // a phone is connected right now
  running: boolean; // the connector process is alive
  phone: string | null;
};

export async function linkState(): Promise<LinkState> {
  if (!process.env.DATABASE_URL) return { configured: false, linked: false, running: false, phone: null };

  try {
    const data = await maybeOne<{ status: string; phone: string | null; heartbeat_at: Date | null }>(
      "select status, phone, heartbeat_at from connector_status where id = 1",
    );
    if (!data) return { configured: true, linked: false, running: false, phone: null };
    const running =
      !!data.heartbeat_at && Date.now() - new Date(data.heartbeat_at).getTime() < STALE_MS && data.status !== "offline";
    return {
      configured: true,
      running,
      linked: running && data.status === "connected",
      phone: data.phone ?? null,
    };
  } catch {
    return { configured: true, linked: false, running: false, phone: null };
  }
}
