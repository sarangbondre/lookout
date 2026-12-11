// The rules that decide who may change whom, against a real database.
//
// These are the mistakes that cannot be undone from inside the product — the
// last owner locking themselves out, an admin quietly demoting the person above
// them — so each one gets a test.
//
// Some of these need to control every owner in the database, so this file
// empties the users table. That is why it refuses to run anywhere but the
// throwaway test database: pointed at a real one it would delete real accounts.
// Run with `npm run test:db`, which sets DATABASE_URL for you.
import { run, one, pool } from "./db.ts";
import { invitePerson, changeRole, setActive, listUsers } from "./people.ts";
import { startSession, userForSession, type Role } from "./session.ts";
import type { SessionUser } from "./auth.ts";

const EXPECTED_DB = "lookout_test";
const here = await one<{ db: string }>(`select current_database() as db`);
if (here.db !== EXPECTED_DB) {
  console.error(
    `\nRefusing to run: these tests empty the users table, and this is "${here.db}", not "${EXPECTED_DB}".\n` +
      `Run them with \`npm run test:db\`, which points DATABASE_URL at the test database.\n`,
  );
  process.exit(1);
}

let failed = 0;
let ran = 0;
function check(name: string, ok: boolean, detail = "") {
  ran++;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

const DOMAIN = "people-test.example";
const ORIGIN = "http://localhost:3000";

/** Every scenario starts from an empty organisation. */
async function wipe() {
  await run(`delete from users`);
}
async function make(local: string, role: Role, active = true) {
  return one<{ id: string; email: string; role: Role }>(
    `insert into users (email, role, active) values ($1, $2, $3) returning id, email, role`,
    [`${local}@${DOMAIN}`, role, active],
  );
}
const actor = (u: { id: string; email: string; role: Role }): SessionUser => ({
  id: u.id,
  email: u.email,
  name: null,
  role: u.role,
});
const roleOf = async (id: string) => (await one<{ role: Role }>(`select role from users where id = $1`, [id])).role;
const activeOf = async (id: string) =>
  (await one<{ active: boolean }>(`select active from users where id = $1`, [id])).active;
const countTokens = async (email: string) =>
  (
    await one<{ n: number }>(
      `select count(*)::int as n from login_tokens where user_id = (select id from users where email = $1)`,
      [email],
    )
  ).n;

// --- inviting ------------------------------------------------------------
{
  await wipe();
  const admin = await make("admin", "admin");
  const r = await invitePerson(actor(admin), `NewPerson@${DOMAIN}`, "agent", ORIGIN);
  check("an admin can invite somebody", r.ok, r.message);
  const created = await one<{ email: string; role: Role }>(
    `select email, role from users where email = $1`,
    [`newperson@${DOMAIN}`],
  );
  check("the address is stored in lower case", created.email === `newperson@${DOMAIN}`);
  check("they get the role they were given", created.role === "agent");
  check("inviting issues one sign-in link", (await countTokens(`newperson@${DOMAIN}`)) === 1);
}
{
  await wipe();
  const agent = await make("agent", "agent");
  const r = await invitePerson(actor(agent), `x@${DOMAIN}`, "viewer", ORIGIN);
  check("an agent cannot invite", !r.ok, r.message);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const r = await invitePerson(actor(admin), `boss@${DOMAIN}`, "owner", ORIGIN);
  check("you cannot invite somebody above your own role", !r.ok, r.message);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const r = await invitePerson(actor(admin), "not-an-email", "viewer", ORIGIN);
  check("a malformed address is refused", !r.ok, r.message);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  await make("already", "viewer");
  const r = await invitePerson(actor(admin), `already@${DOMAIN}`, "viewer", ORIGIN);
  check("inviting somebody who already has access is refused", !r.ok, r.message);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const gone = await make("gone", "agent", false);
  const r = await invitePerson(actor(admin), `gone@${DOMAIN}`, "viewer", ORIGIN);
  check("inviting a deactivated person brings them back", r.ok, r.message);
  check("...with the new role", (await roleOf(gone.id)) === "viewer");
  check("...and active again", (await activeOf(gone.id)) === true);
}

// --- roles ---------------------------------------------------------------
{
  await wipe();
  const admin = await make("admin", "admin");
  const agent = await make("agent", "agent");
  const r = await changeRole(actor(admin), agent.id, "viewer");
  check("an admin can change a lower role", r.ok, r.message);
  check("...and it is stored", (await roleOf(agent.id)) === "viewer");
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const owner = await make("owner", "owner");
  const r = await changeRole(actor(admin), owner.id, "viewer");
  check("an admin cannot demote an owner", !r.ok, r.message);
  check("...and the owner is untouched", (await roleOf(owner.id)) === "owner");
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const other = await make("other", "agent");
  const r = await changeRole(actor(admin), other.id, "owner");
  check("you cannot promote somebody above your own role", !r.ok, r.message);
}
{
  await wipe();
  const owner = await make("owner", "owner");
  const r = await changeRole(actor(owner), owner.id, "admin");
  check("the only owner cannot demote themselves", !r.ok, r.message);
  check("...and keeps the role", (await roleOf(owner.id)) === "owner");
}
{
  await wipe();
  const owner = await make("owner", "owner");
  const second = await make("second", "owner");
  const r = await changeRole(actor(owner), second.id, "admin");
  check("an owner can demote another owner when one remains", r.ok, r.message);
  check("...and it is stored", (await roleOf(second.id)) === "admin");
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const r = await changeRole(actor(admin), "00000000-0000-0000-0000-000000000000", "viewer");
  check("changing somebody who does not exist is refused", !r.ok, r.message);
}

// --- deactivation --------------------------------------------------------
{
  await wipe();
  const admin = await make("admin", "admin");
  const agent = await make("agent", "agent");
  const token = await startSession(agent.id);
  check("the person is signed in to begin with", (await userForSession(token)) !== null);

  const r = await setActive(actor(admin), agent.id, false);
  check("an admin can deactivate somebody", r.ok, r.message);
  check("...they are marked inactive", (await activeOf(agent.id)) === false);
  check("...their session stops working at once", (await userForSession(token)) === null);

  const back = await setActive(actor(admin), agent.id, true);
  check("an admin can reactivate them", back.ok, back.message);
  check("...but the old session stays dead", (await userForSession(token)) === null);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const r = await setActive(actor(admin), admin.id, false);
  check("you cannot deactivate yourself", !r.ok, r.message);
}
{
  await wipe();
  const owner = await make("owner", "owner");
  const second = await make("second", "owner");
  const r = await setActive(actor(owner), second.id, false);
  check("an owner can deactivate another owner when one remains", r.ok, r.message);
  // Having deactivated the other owner, this one is now the last. They are
  // stopped by the self-check rather than the last-owner rule — only an owner
  // may deactivate an owner, so the last one can only ever be themselves. The
  // last-owner guard in setActive stays as a backstop, but this is the path
  // anybody actually hits.
  const r2 = await setActive(actor(owner), owner.id, false);
  check("the last owner cannot deactivate themselves", !r2.ok, r2.message);
  check("...and is still active", (await activeOf(owner.id)) === true);
}
{
  await wipe();
  const admin = await make("admin", "admin");
  const owner = await make("owner", "owner");
  const r = await setActive(actor(admin), owner.id, false);
  check("an admin cannot deactivate an owner", !r.ok, r.message);
}
{
  await wipe();
  const viewer = await make("viewer", "viewer");
  const other = await make("other", "viewer");
  const r = await setActive(actor(viewer), other.id, false);
  check("a viewer cannot deactivate anybody", !r.ok, r.message);
}

// --- listing -------------------------------------------------------------
{
  await wipe();
  await make("zz", "viewer");
  await make("aa", "admin", false);
  const list = await listUsers();
  check("listing returns everybody", list.length === 2);
  check("active people come first", list[0]?.active === true);
}

await wipe();
await pool().end();
console.log(`\npeople: ${failed ? `${failed} of ${ran} FAILED` : `all ${ran} tests passed`}`);
process.exit(failed ? 1 : 0);
