// The sign-in email links here. Spends the one-time token, starts a session,
// then opens the dashboard.
import { NextResponse, type NextRequest } from "next/server";
import { completeSignIn } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  const nextParam = req.nextUrl.searchParams.get("next") ?? "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const fail = (message: string) =>
    NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(message)}&next=${encodeURIComponent(next)}`, req.url));

  if (!token) return fail("That sign-in link is incomplete. Request a new one.");

  const result = await completeSignIn(token);
  if (!result.ok) return fail(result.message);
  return NextResponse.redirect(new URL(next, req.url));
}
