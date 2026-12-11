// Sign-in links and sessions, both built on the same idea: hand out a long random
// secret, keep only its hash, and look it up when it comes back.
//
// Nothing here is a signed token. A session is a row, so signing someone out —
// or deactivating them — takes effect on their very next request rather than
// whenever a token would have expired on its own.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { many, maybeOne, run, transaction } from "./db.ts";

// 32 bytes of randomness. Long enough that guessing is not a threat model.
const TOKEN_BYTES = 32;

// A sign-in link should be usable for long enough to switch to a phone and open
// the mail, and no longer.
const LINK_MINUTES = 15;

// How long a browser stays signed in without re-authenticating.
const SESSION_DAYS = 30;

export type Role = "owner" | "admin" | "agent" | "viewer";
export type User = { id: string; email: string; name: string | null; role: Role; active: boolean };

function newToken() {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

// Only the hash is stored. The database never holds anything that would let its
// reader sign in as somebody.
function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Compare two hex digests without leaking where they differ. */
export function sameDigest(a: string, b: string) {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

// ---------------------------------------------------------------- sign-in links

/**
 * Issue a one-time sign-in link for a user. Returns the raw token, which is the
 * only moment it exists outside the recipient's mailbox.
 */
export async function issueLoginToken(userId: string): Promise<string> {
  const token = newToken();
  // Any link already outstanding for this person stops working. Asking for a new
  // link is the thing people do when they think the old one went astray.
  await transaction(async (q) => {
    await q.run(`delete from login_tokens where user_id = $1`, [userId]);
    await q.run(
      `insert into login_tokens (user_id, token_hash, expires_at)
       values ($1, $2, now() + ($3 || ' minutes')::interval)`,
      [userId, hash(token), LINK_MINUTES],
    );
  });
  return token;
}

/**
 * Spend a sign-in link and return whose it was. A link works once: the row is
 * deleted as it is read, inside a transaction, so two simultaneous uses cannot
 * both succeed.
 */
export async function spendLoginToken(token: string): Promise<User | null> {
  if (!token) return null;
  return transaction(async (q) => {
    const row = await q.maybeOne<{ user_id: string }>(
      `delete from login_tokens
        where token_hash = $1 and used_at is null and expires_at > now()
        returning user_id`,
      [hash(token)],
    );
    if (!row) return null;
    return q.maybeOne<User>(
      `select id, email, name, role, active from users where id = $1 and active = true`,
      [row.user_id],
    );
  });
}

// ------------------------------------------------------------------- sessions

/** Start a session for a user and return the raw token for their cookie. */
export async function startSession(userId: string): Promise<string> {
  const token = newToken();
  await run(
    `insert into sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() + ($3 || ' days')::interval)`,
    [userId, hash(token), SESSION_DAYS],
  );
  return token;
}

/**
 * Whose session this is, or null. Deactivated people are refused here, so
 * turning someone off ends every browser they are signed in on at once.
 */
export async function userForSession(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const row = await maybeOne<User & { session_id: string }>(
    `select u.id, u.email, u.name, u.role, u.active, s.id as session_id
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.active = true`,
    [hash(token)],
  );
  if (!row) return null;

  // Keep the session alive while it is being used, and record that the person
  // was here. Written at most once a minute: every page view does not need a write.
  void run(
    `update sessions
        set last_seen_at = now(),
            expires_at = now() + ($2 || ' days')::interval
      where id = $1 and last_seen_at < now() - interval '1 minute'`,
    [row.session_id, SESSION_DAYS],
  ).catch(() => {});
  void run(
    `update users set last_seen_at = now()
      where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '1 minute')`,
    [row.id],
  ).catch(() => {});

  return { id: row.id, email: row.email, name: row.name, role: row.role, active: row.active };
}

/** End one session — the browser that asked to sign out. */
export async function endSession(token: string | undefined) {
  if (!token) return;
  await run(`delete from sessions where token_hash = $1`, [hash(token)]);
}

/** End every session a person has. Used when they are deactivated. */
export async function endAllSessions(userId: string) {
  return run(`delete from sessions where user_id = $1`, [userId]);
}

/**
 * Clear out sessions and links that have expired. Nothing depends on this for
 * correctness — expiry is checked on every read — it just stops the tables
 * growing without end.
 */
export async function sweepExpired() {
  const [sessions, tokens] = await Promise.all([
    run(`delete from sessions where expires_at < now()`),
    run(`delete from login_tokens where expires_at < now()`),
  ]);
  return { sessions, tokens };
}

/** Everyone on this installation, for the people screen. */
export async function listUsers(): Promise<(User & { lastSeenAt: string | null; createdAt: string })[]> {
  const rows = await many<{
    id: string; email: string; name: string | null; role: Role; active: boolean;
    last_seen_at: Date | null; created_at: Date;
  }>(`select id, email, name, role, active, last_seen_at, created_at
        from users order by active desc, email`);
  return rows.map((r) => ({
    id: r.id, email: r.email, name: r.name, role: r.role, active: r.active,
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}
