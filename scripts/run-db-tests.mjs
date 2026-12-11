// Runs the tests that need a real database, against a throwaway one.
//
// They create and delete users, so pointing them at a working database would
// destroy real accounts. This picks the test database explicitly rather than
// inheriting DATABASE_URL, so running the tests can never be the thing that
// wipes somebody's organisation.
//
// Set TEST_DATABASE_URL to choose it yourself; otherwise this takes DATABASE_URL
// and swaps the database name for "lookout_test".
import { spawnSync } from "node:child_process";

const FILES = ["src/lib/session.test.ts", "src/lib/people.test.ts"];
const FALLBACK_NAME = "lookout_test";

function testDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) {
    console.error("Neither TEST_DATABASE_URL nor DATABASE_URL is set, so there is no database to test against.");
    process.exit(1);
  }
  let url;
  try {
    url = new URL(base);
  } catch {
    console.error(`DATABASE_URL is not a URL, so the test database cannot be derived from it.`);
    process.exit(1);
  }
  if (url.pathname.replace(/^\//, "") === FALLBACK_NAME) return base;
  url.pathname = `/${FALLBACK_NAME}`;
  return url.toString();
}

const url = testDatabaseUrl();
const shown = url.replace(/\/\/[^@]*@/, "//***@");
console.log(`Using ${shown}\n`);

let failed = 0;
for (const file of FILES) {
  const r = spawnSync(process.execPath, [file], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
  if (r.status !== 0) failed++;
  console.log("");
}
process.exit(failed ? 1 : 0);
