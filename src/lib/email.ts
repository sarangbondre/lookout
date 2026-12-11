// Sending the sign-in link.
//
// Lookout runs on the customer's own server, so the mail server is theirs too.
// When none is configured the link is written to the server log instead of being
// dropped silently — otherwise a missing setting looks exactly like a mail server
// that is quietly refusing everything, and the first person to install this would
// be locked out with nothing to go on.
import nodemailer from "nodemailer";

export type SendResult = { sent: boolean; loggedInstead: boolean; error?: string };

function smtpConfigured() {
  return !!process.env.SMTP_HOST;
}

function transport() {
  const port = Number(process.env.SMTP_PORT ?? 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    // 465 is TLS from the first byte; everything else starts plain and upgrades.
    secure: port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" }
      : undefined,
  });
}

function textBody(link: string, org: string, minutes: number) {
  return [
    `Here is your sign-in link for ${org}:`,
    "",
    link,
    "",
    `It works once and expires in ${minutes} minutes.`,
    "If you did not ask to sign in, you can ignore this email — nobody can use the link without it.",
  ].join("\n");
}

function htmlBody(link: string, org: string, minutes: number) {
  // Deliberately plain. Mail clients mangle anything clever, and a sign-in email
  // that renders as a wall of broken layout looks exactly like a phishing attempt.
  return `<p>Here is your sign-in link for <strong>${escapeHtml(org)}</strong>:</p>
<p><a href="${escapeHtml(link)}">Sign in to ${escapeHtml(org)}</a></p>
<p>It works once and expires in ${minutes} minutes.</p>
<p style="color:#64748b">If you did not ask to sign in, you can ignore this email — nobody can use the link without it.</p>`;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

export async function sendSignInEmail(to: string, link: string, org: string, minutes: number): Promise<SendResult> {
  if (!smtpConfigured()) {
    // The link is a credential, so this only ever belongs in a local log.
    console.log(
      `\n  No SMTP_HOST is set, so the sign-in link was not emailed.\n` +
        `  Open it yourself to sign in as ${to}:\n\n  ${link}\n`,
    );
    return { sent: false, loggedInstead: true };
  }
  try {
    await transport().sendMail({
      to,
      from: process.env.SMTP_FROM ?? `Lookout <no-reply@${process.env.SMTP_HOST}>`,
      subject: `Your sign-in link for ${org}`,
      text: textBody(link, org, minutes),
      html: htmlBody(link, org, minutes),
    });
    return { sent: true, loggedInstead: false };
  } catch (e) {
    // Worth logging loudly: a mail server that rejects sign-in mail is the kind
    // of fault nobody notices until someone cannot get in.
    const error = e instanceof Error ? e.message : String(e);
    console.error("Sending the sign-in email failed:", error);
    return { sent: false, loggedInstead: false, error };
  }
}
