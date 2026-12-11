// Dashboard sign-in: one-time email links, verified here rather than by anyone else.
//
// A signed-in browser holds one opaque token in an httpOnly cookie. It is not a
// JWT and carries no claims: it names a row in `sessions`, which is read on every
// request. That costs one indexed lookup and buys the thing this product needs —
// when somebody leaves, deactivating them ends their access immediately instead
// of whenever a token would have run out.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { maybeOne, one, run } from "./db";
import { sendSignInEmail } from "./email";
import { endSession, issueLoginToken, spendLoginToken, startSession, userForSession, type Role, type User } from "./session";

export const SESSION_COOKIE = "lookout_session";
const LINK_MINUTES = 15; // kept in step with session.ts, only for what the email says

export function authDisabled() {
  return process.env.DASHBOARD_AUTH === "off";
}

const secure = () => process.env.NODE_ENV === "production";

// ------------------------------------------------------------------ first run

/**
 * The addresses allowed to sign in before anyone has been invited. On a fresh
 * install there are no users at all, so without this nobody could ever get in.
 * The first of them to sign in becomes the owner.
 */
function firstRunEmails() {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Find the user for an address, creating them on first run if the installation
 * has no owner yet. Returns null when the address has no business signing in.
 */
async function userForSignIn(email: string): Promise<User | null> {
  const existing = await maybeOne<User>(
    `select id, email, name, role, active from users where email = $1`,
    [email],
  );
  if (existing) return existing.active ? existing : null;

  // Nobody by that name. Only the first-run allowlist can bring a user into
  // being, and only while the installation still has no owner — after that,
  // accounts come from invitations.
  if (!firstRunEmails().includes(email)) return null;
  const owner = await maybeOne<{ id: string }>(`select id from users where role = 'owner' limit 1`);
  if (owner) return null;

  return one<User>(
    `insert into users (email, role) values ($1, 'owner')
     returning id, email, name, role, active`,
    [email],
  );
}

// -------------------------------------------------------------------- sign-in

/** Step 1 (login form): email a sign-in link if the address may have one. */
export async function sendSignInLink(email: string, origin: string, next: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, message: "Enter a valid email address." };

  // The same answer either way, so the form cannot be used to find out who has
  // access to this installation.
  const generic = {
    ok: true,
    message: `If ${e} has access, a sign-in link is on its way. Open it on this device.`,
  };

  const user = await userForSignIn(e);
  if (!user) return generic;

  const token = await issueLoginToken(user.id);
  const base = process.env.SITE_URL?.replace(/\/$/, "") || origin;
  const link = `${base}/auth/callback?token=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`;
  const org = await orgName();
  const result = await sendSignInEmail(e, link, org, LINK_MINUTES);

  // A mail server that is configured but failing is worth saying out loud: the
  // person is waiting for an email that is never going to arrive.
  if (!result.sent && !result.loggedInstead) {
    return { ok: false, message: "The sign-in email could not be sent. Check the mail settings on the server." };
  }
  return generic;
}

/** Step 2 (link opened): spend the one-time token and start a session. */
export async function completeSignIn(token: string) {
  const user = await spendLoginToken(token);
  if (!user) {
    return { ok: false as const, message: "That sign-in link has been used already or has expired. Request a new one." };
  }
  const session = await startSession(user.id);
  (await cookies()).set(SESSION_COOKIE, session, {
    httpOnly: true,
    secure: secure(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return { ok: true as const };
}

export async function signOut() {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
}

// --------------------------------------------------------------- who is here

export type SessionUser = { id: string; email: string; name: string | null; role: Role; local?: boolean };

/** The real check, used by every page and API route that shows data. */
export async function currentUser(): Promise<SessionUser | null> {
  if (authDisabled()) {
    return { id: "local", email: "local", name: "Local", role: "owner", local: true };
  }
  const user = await userForSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

export async function requireUser(path = "/"): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  return user;
}

/** Refuse anyone below the role a page or route needs. */
const RANK: Record<Role, number> = { viewer: 0, agent: 1, admin: 2, owner: 3 };
export function atLeast(user: SessionUser | null, role: Role) {
  return !!user && RANK[user.role] >= RANK[role];
}

export async function requireRole(role: Role, path = "/"): Promise<SessionUser> {
  const user = await requireUser(path);
  if (!atLeast(user, role)) redirect("/");
  return user;
}

// ------------------------------------------------------------------- the org

export async function orgName() {
  try {
    const row = await maybeOne<{ name: string }>(`select name from org where id = 1`);
    return row?.name ?? "Lookout";
  } catch {
    return "Lookout";
  }
}

export async function setOrgName(name: string) {
  const clean = name.trim().slice(0, 100);
  if (!clean) return false;
  await run(`update org set name = $1 where id = 1`, [clean]);
  return true;
}
