// Checks the mail settings this installation will use for sign-in links.
//   npm run check:email              -- connect and authenticate only
//   npm run check:email you@you.com  -- also send a test message there
import { verifyMail, sendTestEmail, mailConfigured } from "../src/lib/email.ts";

const to = process.argv[2];

console.log("Mail settings in use:");
console.log(`  SMTP_HOST     ${process.env.SMTP_HOST || "(not set)"}`);
console.log(`  SMTP_PORT     ${process.env.SMTP_PORT || "587 (default)"}`);
console.log(`  SMTP_USER     ${process.env.SMTP_USER || "(none — sending without authentication)"}`);
console.log(`  SMTP_PASSWORD ${process.env.SMTP_PASSWORD ? "(set)" : "(not set)"}`);
console.log(`  SMTP_FROM     ${process.env.SMTP_FROM || "(default)"}`);
console.log("");

if (!mailConfigured()) {
  console.log("No mail server is configured, so sign-in links are written to the server log.");
  console.log("Set SMTP_HOST in .env.local to start sending them by email.");
  process.exit(1);
}

const check = await verifyMail();
console.log(check.ok ? `OK: ${check.detail}` : `FAILED: ${check.detail}`);
if (!check.ok) process.exit(1);

if (!to) {
  console.log("\nPass an address to send a test message, e.g. npm run check:email you@company.com");
  process.exit(0);
}

const sent = await sendTestEmail(to);
console.log(sent.sent ? `Test message sent to ${to}. Check that inbox.` : `Could not send: ${sent.error}`);
process.exit(sent.sent ? 0 : 1);
