// The sign-in email links here. Swaps the one-time code for a session, then opens the dashboard.
import { NextResponse, type NextRequest } from "next/server";
import { completeSignIn } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const nextParam = req.nextUrl.searchParams.get("next") ?? "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const fail = (message: string) =>
    NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(message)}&next=${encodeURIComponent(next)}`, req.url));

  const linkError = req.nextUrl.searchParams.get("error_description");
  if (linkError) return fail(linkError);
  if (!code) return fail("That sign-in link is incomplete. Request a new one.");

  const result = await completeSignIn(code);
  if (!result.ok) return fail(result.message);
  return NextResponse.redirect(new URL(next, req.url));
}
