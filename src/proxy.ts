// Runs before every page: sends signed-out visitors to /login.
//
// This only looks for the session cookie. Whether that session is real, still
// valid, and belongs to somebody who has not been deactivated is decided on the
// server by currentUser() in src/lib/auth.ts, which reads the database — which
// this cannot do. Treat a cookie here as "worth asking about", nothing more.
import { NextResponse, type NextRequest } from "next/server";

const SESSION = "lookout_session";

function toLogin(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Signed out" }, { status: 401 });
  const url = new URL("/login", req.url);
  url.searchParams.set("next", path + req.nextUrl.search);
  const res = NextResponse.redirect(url);
  res.cookies.delete(SESSION);
  return res;
}

export async function proxy(req: NextRequest) {
  if (process.env.DASHBOARD_AUTH === "off") return NextResponse.next();
  if (!req.cookies.get(SESSION)?.value) return toLogin(req);
  return NextResponse.next();
}

export const config = {
  // Everything except sign-in pages, Next.js internals and static files.
  matcher: ["/((?!login|auth/|_next/|favicon.ico|.*\\.(?:svg|png|jpg|ico|css|js)$).*)"],
};
