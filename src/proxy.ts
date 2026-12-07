// Runs before every page: sends signed-out visitors to /login and quietly refreshes
// an expiring session. The real access check happens on the server (src/lib/auth.ts).
import { NextResponse, type NextRequest } from "next/server";

const ACCESS = "gw_at";
const REFRESH = "gw_rt";

function expiresSoon(jwt: string | undefined) {
  if (!jwt) return true;
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp !== "number" || payload.exp * 1000 < Date.now() + 60_000;
  } catch {
    return true;
  }
}

function toLogin(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Signed out" }, { status: 401 });
  const url = new URL("/login", req.url);
  url.searchParams.set("next", path + req.nextUrl.search);
  const res = NextResponse.redirect(url);
  res.cookies.delete(ACCESS);
  res.cookies.delete(REFRESH);
  return res;
}

export async function proxy(req: NextRequest) {
  if (process.env.DASHBOARD_AUTH === "off") return NextResponse.next();

  const access = req.cookies.get(ACCESS)?.value;
  const refresh = req.cookies.get(REFRESH)?.value;
  if (!refresh && !access) return toLogin(req);
  if (!expiresSoon(access)) return NextResponse.next();
  if (!refresh) return toLogin(req);

  // Access token missing or about to expire: refresh it.
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refresh }),
  }).catch(() => null);
  if (!r?.ok) return toLogin(req);
  const s = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number };

  // Pass the fresh token to this request's server code, and save it in the browser.
  req.cookies.set(ACCESS, s.access_token);
  req.cookies.set(REFRESH, s.refresh_token);
  const res = NextResponse.next({ request: { headers: req.headers } });
  const base = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
  res.cookies.set(ACCESS, s.access_token, { ...base, maxAge: s.expires_in });
  res.cookies.set(REFRESH, s.refresh_token, { ...base, maxAge: 60 * 60 * 24 * 30 });
  return res;
}

export const config = {
  // Everything except sign-in pages, Next.js internals and static files.
  matcher: ["/((?!login|auth/|_next/|favicon.ico|.*\\.(?:svg|png|jpg|ico|css|js)$).*)"],
};
