"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sendSignInLink, signOut } from "@/lib/auth";

export type LoginState = { ok: boolean; message: string } | null;

function safeNext(next: unknown) {
  const n = typeof next === "string" ? next : "/";
  return n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

export async function requestLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const origin = process.env.SITE_URL?.replace(/\/$/, "") || `${proto}://${host}`;
  return sendSignInLink(String(form.get("email") ?? ""), origin, safeNext(form.get("next")));
}

export async function logout() {
  await signOut();
  redirect("/login");
}
