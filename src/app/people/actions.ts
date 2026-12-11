"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireRole } from "@/lib/auth";
import { changeRole, invitePerson, setActive, ROLES } from "@/lib/people";
import type { Role } from "@/lib/session";

export type ActionState = { ok: boolean; message: string } | null;

function asRole(value: unknown): Role | null {
  const r = String(value ?? "");
  return (ROLES as string[]).includes(r) ? (r as Role) : null;
}

/** Where sign-in links should point, taken from the request rather than guessed. */
async function origin() {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return process.env.SITE_URL?.replace(/\/$/, "") || `${proto}://${host}`;
}

export async function inviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireRole("admin", "/people");
  const role = asRole(form.get("role"));
  if (!role) return { ok: false, message: "Pick a role." };
  const result = await invitePerson(actor, String(form.get("email") ?? ""), role, await origin());
  if (result.ok) revalidatePath("/people");
  return result;
}

export async function roleAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireRole("admin", "/people");
  const role = asRole(form.get("role"));
  if (!role) return { ok: false, message: "Pick a role." };
  const result = await changeRole(actor, String(form.get("id") ?? ""), role);
  if (result.ok) revalidatePath("/people");
  return result;
}

export async function activeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireRole("admin", "/people");
  const result = await setActive(actor, String(form.get("id") ?? ""), form.get("active") === "true");
  if (result.ok) revalidatePath("/people");
  return result;
}
