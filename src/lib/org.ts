// The organisation's own details. Kept apart from auth.ts because that module
// reaches for cookies and redirects, which ties it to a request — this is just a
// row in a table, and anything may read it.
import { maybeOne, run } from "./db.ts";

export async function orgName() {
  try {
    const row = await maybeOne<{ name: string }>(`select name from org where id = 1`);
    return row?.name ?? "Lookout";
  } catch {
    // Before the table exists — a fresh checkout mid-migration — a sensible name
    // beats an error on every page.
    return "Lookout";
  }
}

export async function setOrgName(name: string) {
  const clean = name.trim().slice(0, 100);
  if (!clean) return false;
  await run(`update org set name = $1 where id = 1`, [clean]);
  return true;
}
