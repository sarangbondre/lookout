// Managing the people in the organisation: invitations, roles, and taking access
// away when somebody leaves.
//
// Every change here goes through one of the guards below rather than straight to
// SQL. The rules exist because the obvious mistakes are all permanent: an admin
// quietly demoting the owner, or the last owner deactivating themselves and
// leaving an installation nobody can administer.
import { maybeOne, one, run } from "./db.ts";
import { sendSignInEmail } from "./email.ts";
import { endAllSessions, issueLoginToken, listUsers, type Role, type User } from "./session.ts";
// Type-only, so this module never pulls auth.ts (and next/headers) in at run time.
import type { SessionUser } from "./auth.ts";
import { orgName } from "./org.ts";

export const ROLES: Role[] = ["owner", "admin", "agent", "viewer"];
const RANK: Record<Role, number> = { viewer: 0, agent: 1, admin: 2, owner: 3 };
const LINK_MINUTES = 15;

export type Result = { ok: boolean; message: string };
const no = (message: string): Result => ({ ok: false, message });
const yes = (message: string): Result => ({ ok: true, message });

export const DESCRIPTIONS: Record<Role, string> = {
  owner: "Everything, including managing other owners.",
  admin: "Manage people and group settings. Can reply.",
  agent: "Reply in groups and change what they own.",
  viewer: "Read-only. Can see groups and messages.",
};

export { listUsers };

/** How many owners could still administer this installation. */
async function activeOwners(exceptId?: string) {
  const row = await one<{ n: number }>(
    `select count(*)::int as n from users
      where role = 'owner' and active = true and ($1::uuid is null or id <> $1)`,
    [exceptId ?? null],
  );
  return row.n;
}

/**
 * Whether `actor` is allowed to act on `target` at all. Managing people needs
 * admin; nobody may act on someone ranked above them, and only an owner may act
 * on another owner — otherwise an admin could demote the person who hired them.
 */
function mayManage(actor: SessionUser, target: User): Result {
  if (RANK[actor.role] < RANK.admin) return no("You need to be an admin to manage people.");
  if (RANK[target.role] > RANK[actor.role]) return no(`Only an owner can change ${target.email}.`);
  if (target.role === "owner" && actor.role !== "owner") return no("Only an owner can change another owner.");
  return yes("");
}

// ------------------------------------------------------------------- inviting

/**
 * Create the account and send the sign-in link in one step. There is no separate
 * "pending invitation" state: the row is the invitation, and until they open the
 * link they simply have not signed in yet.
 */
export async function invitePerson(
  actor: SessionUser,
  rawEmail: string,
  role: Role,
  origin: string,
): Promise<Result> {
  if (RANK[actor.role] < RANK.admin) return no("You need to be an admin to invite people.");

  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return no("Enter a valid email address.");
  if (!ROLES.includes(role)) return no("Pick a role.");
  if (RANK[role] > RANK[actor.role]) return no(`You cannot give somebody a role above your own.`);

  const existing = await maybeOne<User>(`select id, email, name, role, active from users where email = $1`, [email]);
  if (existing?.active) return no(`${email} already has access.`);

  const user = existing
    ? await one<User>(
        `update users set active = true, deactivated_at = null, role = $2 where id = $1
         returning id, email, name, role, active`,
        [existing.id, role],
      )
    : await one<User>(
        `insert into users (email, role) values ($1, $2) returning id, email, name, role, active`,
        [email, role],
      );

  const token = await issueLoginToken(user.id);
  const base = (process.env.SITE_URL?.replace(/\/$/, "") || origin).replace(/\/$/, "");
  const link = `${base}/auth/callback?token=${encodeURIComponent(token)}&next=%2F`;
  const result = await sendSignInEmail(email, link, await orgName(), LINK_MINUTES);

  if (result.loggedInstead) {
    return yes(`${email} can now sign in. No mail server is set up, so their link is in the server log.`);
  }
  if (!result.sent) {
    // The account exists either way; say so, or they will invite again and wonder
    // why nothing changes.
    return no(`${email} was added, but the invitation email could not be sent: ${result.error ?? "unknown error"}`);
  }
  return yes(`Invitation sent to ${email}.`);
}

// ---------------------------------------------------------------------- roles

export async function changeRole(actor: SessionUser, userId: string, role: Role): Promise<Result> {
  if (!ROLES.includes(role)) return no("Pick a role.");
  const target = await maybeOne<User>(`select id, email, name, role, active from users where id = $1`, [userId]);
  if (!target) return no("That person no longer exists.");

  const allowed = mayManage(actor, target);
  if (!allowed.ok) return allowed;
  if (RANK[role] > RANK[actor.role]) return no("You cannot give somebody a role above your own.");
  if (target.role === role) return yes(`${target.email} is already ${role}.`);

  // Demoting the last owner would leave nobody who can manage people at all.
  if (target.role === "owner" && role !== "owner" && (await activeOwners(target.id)) === 0) {
    return no("This is the only owner. Make somebody else an owner first.");
  }

  await run(`update users set role = $2 where id = $1`, [userId, role]);
  return yes(`${target.email} is now ${role}.`);
}

// --------------------------------------------------------------- deactivation

export async function setActive(actor: SessionUser, userId: string, active: boolean): Promise<Result> {
  const target = await maybeOne<User>(`select id, email, name, role, active from users where id = $1`, [userId]);
  if (!target) return no("That person no longer exists.");

  const allowed = mayManage(actor, target);
  if (!allowed.ok) return allowed;
  if (!active && actor.id === target.id) return no("You cannot deactivate yourself.");
  if (!active && target.role === "owner" && (await activeOwners(target.id)) === 0) {
    return no("This is the only owner. Make somebody else an owner first.");
  }
  if (target.active === active) return yes(`${target.email} is already ${active ? "active" : "deactivated"}.`);

  if (active) {
    await run(`update users set active = true, deactivated_at = null where id = $1`, [userId]);
    return yes(`${target.email} can sign in again. They will need a new sign-in link.`);
  }

  // Order matters: take the sessions away first. Doing it the other way round
  // leaves a window where the row says deactivated but their browser still works.
  await endAllSessions(userId);
  await run(`update users set active = false, deactivated_at = now() where id = $1`, [userId]);
  return yes(`${target.email} is deactivated and has been signed out everywhere.`);
}
