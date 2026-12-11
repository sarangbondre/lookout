// Sign-in links and sessions, exercised against a real database.
//
// These are the rules that keep people out, so they are tested against Postgres
// rather than a stand-in: single use, expiry, and the fact that deactivating
// somebody ends their access at once. Needs DATABASE_URL; run with `npm run test:db`.
import { run, one, pool } from "./db.ts";
import {
  issueLoginToken, spendLoginToken, startSession, userForSession,
  endSession, endAllSessions, sweepExpired, sameDigest,
} from "./session.ts";

let failed = 0;
let ran = 0;
function check(name: string, ok: boolean, detail = "") {
  ran++;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

const EMAIL = "session-test@example.test";

async function freshUser(role = "agent") {
  await run(`delete from users where email = $1`, [EMAIL]);
  return one<{ id: string }>(`insert into users (email, role) values ($1, $2) returning id`, [EMAIL, role]);
}

// --- sign-in links -------------------------------------------------------
{
  const user = await freshUser();
  const token = await issueLoginToken(user.id);
  check("a link is long enough to be unguessable", token.length >= 43, `${token.length} chars`);

  const raw = await one<{ token_hash: string }>(`select token_hash from login_tokens where user_id = $1`, [user.id]);
  check("the raw link is never stored", raw.token_hash !== token);
  check("the stored value is a sha256 digest", /^[0-9a-f]{64}$/.test(raw.token_hash));

  const first = await spendLoginToken(token);
  check("spending a link returns its owner", first?.email === EMAIL);

  const second = await spendLoginToken(token);
  check("the same link cannot be spent twice", second === null);

  const nonsense = await spendLoginToken("not-a-real-token");
  check("an invented link is refused", nonsense === null);
}

// --- expiry --------------------------------------------------------------
{
  const user = await freshUser();
  const token = await issueLoginToken(user.id);
  await run(`update login_tokens set expires_at = now() - interval '1 second' where user_id = $1`, [user.id]);
  check("an expired link is refused", (await spendLoginToken(token)) === null);
}

// --- a new link retires the old one --------------------------------------
{
  const user = await freshUser();
  const older = await issueLoginToken(user.id);
  const newer = await issueLoginToken(user.id);
  check("asking again invalidates the previous link", (await spendLoginToken(older)) === null);
  check("the newest link still works", (await spendLoginToken(newer))?.email === EMAIL);
}

// --- sessions ------------------------------------------------------------
{
  const user = await freshUser();
  const token = await startSession(user.id);
  check("a session identifies its user", (await userForSession(token))?.email === EMAIL);
  check("an unknown session is nobody", (await userForSession("made-up")) === null);
  check("no cookie is nobody", (await userForSession(undefined)) === null);

  const stored = await one<{ token_hash: string }>(`select token_hash from sessions where user_id = $1`, [user.id]);
  check("the raw session token is never stored", stored.token_hash !== token);

  await endSession(token);
  check("signing out ends that session", (await userForSession(token)) === null);
}

// --- deactivation --------------------------------------------------------
{
  const user = await freshUser();
  const a = await startSession(user.id);
  const b = await startSession(user.id);
  check("two browsers can be signed in at once", !!(await userForSession(a)) && !!(await userForSession(b)));

  await run(`update users set active = false where id = $1`, [user.id]);
  check("deactivating refuses one session", (await userForSession(a)) === null);
  check("deactivating refuses every session", (await userForSession(b)) === null);

  // Reactivating is enough to let an unexpired session back in, so there is no
  // need to make someone sign in again after an accidental deactivation.
  await run(`update users set active = true where id = $1`, [user.id]);
  check("reactivating restores access", (await userForSession(a))?.email === EMAIL);

  const ended = await endAllSessions(user.id);
  check("ending every session reports how many", ended === 2, `${ended} ended`);
}

// --- a deactivated person cannot start over ------------------------------
{
  const user = await freshUser();
  const token = await issueLoginToken(user.id);
  await run(`update users set active = false where id = $1`, [user.id]);
  check("a deactivated person cannot spend a link", (await spendLoginToken(token)) === null);
}

// --- expired sessions ----------------------------------------------------
{
  const user = await freshUser();
  const token = await startSession(user.id);
  await run(`update sessions set expires_at = now() - interval '1 second' where user_id = $1`, [user.id]);
  check("an expired session is refused", (await userForSession(token)) === null);
  const swept = await sweepExpired();
  check("sweeping clears expired rows", swept.sessions >= 1, `${swept.sessions} sessions`);
}

// --- digest comparison ---------------------------------------------------
{
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  check("equal digests compare equal", sameDigest(a, a));
  check("different digests compare unequal", !sameDigest(a, b));
  check("digests of different length do not throw", !sameDigest(a, "ff"));
}

await run(`delete from users where email = $1`, [EMAIL]);
await pool().end();
console.log(failed ? `\nsessions: ${failed} of ${ran} FAILED` : `\nsessions: all ${ran} tests passed`);
process.exit(failed ? 1 : 0);
