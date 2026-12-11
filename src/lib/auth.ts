// Dashboard sign-in: one-time email links (Supabase Auth), limited to an allowlist.
// Session tokens live in httpOnly cookies; src/proxy.ts refreshes them.
import { createClient, type SupportedStorage } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { maybeOne } from "./db";

export const ACCESS_COOKIE = "gw_at";
export const REFRESH_COOKIE = "gw_rt";
export const PKCE_COOKIE = "gw_pkce";
const STORAGE_KEY = "gw";

export function authDisabled() {
  return process.env.DASHBOARD_AUTH === "off";
}

function env() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
  return { url, key };
}

// Server-only admin client (service key). Never import this into client components.
// The dashboard_users allowlist, read straight from Postgres. Returns the same
// { data, error } shape the caller already handles, so sign-in behaviour does not
// change while the rest of auth still runs through Supabase.
async function dashboardUser(email: string) {
  try {
    const row = await maybeOne<{ email: string }>("select email from dashboard_users where email = $1", [email]);
    return { data: row, error: null as { message: string } | null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
}

export function adminDb() {
  const { url, key } = env();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// In-memory storage so the PKCE verifier can be carried between requests in a cookie.
function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage: SupportedStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  return { storage, dump: () => Object.fromEntries(map) };
}

function authClient(initial?: Record<string, string>) {
  const { url, key } = env();
  const mem = memoryStorage(initial);
  const client = createClient(url, key, {
    auth: {
      flowType: "pkce",
      storage: mem.storage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return { client, dump: mem.dump };
}

function adminEmails() {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export async function isAllowed(email: string) {
  const e = email.trim().toLowerCase();
  if (adminEmails().includes(e)) return true;
  const { data, error } = await dashboardUser(e);
  return !error && !!data;
}

const secure = () => process.env.NODE_ENV === "production";

// Step 1 (login form): email a sign-in link if the address is allowed.
export async function sendSignInLink(email: string, origin: string, next: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, message: "Enter a valid email address." };
  // Same answer whether or not the email is allowed, so the form can't be used to probe who has access.
  const generic = { ok: true, message: `If ${e} has access, a sign-in link is on its way. Open it on this device.` };
  if (!(await isAllowed(e))) return generic;
  const { client, dump } = authClient();
  const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
  const { error } = await client.auth.signInWithOtp({ email: e, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } });
  if (error) return { ok: false, message: `Couldn't send the link: ${error.message}` };
  (await cookies()).set(PKCE_COOKIE, JSON.stringify(dump()), {
    httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: 60 * 60,
  });
  return generic;
}

// Step 2 (link opened): swap the one-time code for a session and store it in cookies.
export async function completeSignIn(code: string) {
  const jar = await cookies();
  const saved = jar.get(PKCE_COOKIE)?.value;
  if (!saved) return { ok: false as const, message: "This link must be opened in the same browser you requested it from." };
  const { client } = authClient(JSON.parse(saved));
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  jar.delete(PKCE_COOKIE);
  if (error || !data.session) return { ok: false as const, message: error?.message ?? "Sign-in failed" };
  if (!(await isAllowed(data.user.email ?? ""))) return { ok: false as const, message: "This email doesn't have access." };
  setSessionCookies(jar, data.session.access_token, data.session.refresh_token, data.session.expires_in);
  return { ok: true as const };
}

type Jar = Awaited<ReturnType<typeof cookies>>;
export function setSessionCookies(jar: Pick<Jar, "set">, access: string, refresh: string, expiresIn: number) {
  const base = { httpOnly: true, secure: secure(), sameSite: "lax" as const, path: "/" };
  jar.set(ACCESS_COOKIE, access, { ...base, maxAge: expiresIn });
  jar.set(REFRESH_COOKIE, refresh, { ...base, maxAge: 60 * 60 * 24 * 30 });
}

export async function signOut() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

export type SessionUser = { email: string; local?: boolean };

// The real check, used by every page and API route that shows data.
export async function currentUser(): Promise<SessionUser | null> {
  if (authDisabled()) return { email: "local", local: true };
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  const { data, error } = await adminDb().auth.getUser(token);
  const email = data.user?.email;
  if (error || !email) return null;
  return (await isAllowed(email)) ? { email } : null;
}

export async function requireUser(path = "/"): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  return user;
}
