/** The emails that protect staff accounts: sign-in codes, sign-in alerts, blocked sign-ins and changed addresses. */
import { describeUserAgent } from "@bizfinder/shared/format";
import { appOrigin } from "@/lib/auth/google";
import { requestIp, requestUserAgent } from "@/lib/request";
import { getSettings } from "@/lib/settings";
import type { Mail } from "./mailer";

export type CodePurpose = "login" | "email";

/** Part of a message: a paragraph, a code to type, a list of facts, or a link. */
type Block = string | { code: string } | { facts: [label: string, value: string][] } | { link: string; label: string };

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c]!);

function blockText(block: Block): string {
  if (typeof block === "string") return block;
  if ("code" in block) return `    ${block.code}`;
  if ("facts" in block) return block.facts.map(([label, value]) => `${label}: ${value}`).join("\n");
  return `${block.label}: ${block.link}`;
}

function blockHtml(block: Block): string {
  if (typeof block === "string") return `<p style="margin:0 0 14px">${escapeHtml(block)}</p>`;
  if ("code" in block) {
    const style = "margin:4px 0 18px;padding:16px 8px;border-radius:12px;background:#e9eefc;color:#1a3696;font:700 30px/1.2 Consolas,Menlo,monospace;letter-spacing:8px;text-align:center";
    return `<p style="${style}">${escapeHtml(block.code)}</p>`;
  }
  if ("facts" in block) {
    const cell = "padding:3px 16px 3px 0;vertical-align:top";
    const rows = block.facts
      .map(([label, value]) => `<tr><td style="${cell};color:#5a6070;white-space:nowrap">${escapeHtml(label)}</td><td style="${cell}">${escapeHtml(value)}</td></tr>`)
      .join("");
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:14px">${rows}</table>`;
  }
  const style = "display:inline-block;padding:11px 18px;border-radius:10px;background:#2349d6;color:#ffffff;font-weight:600;text-decoration:none";
  return `<p style="margin:4px 0 18px"><a href="${escapeHtml(block.link)}" style="${style}">${escapeHtml(block.label)}</a></p>`;
}

/** The same message as plain text and as HTML (inline styles and tables, which every mail program understands). */
function compose(site: string, to: string, subject: string, heading: string, blocks: Block[]): Mail {
  const footer = `${site}: staff console. This message was sent automatically; replies are not read.`;
  const text = `${[heading, ...blocks.map(blockText)].join("\n\n")}\n\n--\n${footer}\n`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f6f5f1;font:15px/1.55 -apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121621">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e5e1d7;border-radius:16px;text-align:left">
<tr><td style="padding:22px 26px 0;font-weight:700;color:#2349d6">${escapeHtml(site)}</td></tr>
<tr><td style="padding:10px 26px 12px"><h1 style="margin:0 0 14px;font-size:20px;line-height:1.3">${escapeHtml(heading)}</h1>
${blocks.map(blockHtml).join("\n")}</td></tr></table>
<p style="max-width:480px;margin:14px auto 0;font-size:12px;color:#5a6070">${escapeHtml(footer)}</p>
</td></tr></table></body></html>`;
  return { to, subject, text, html };
}

const whenFormat = new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Manila" });

/** When and from where the request came, for the person to recognise (or not). */
function origin(): Block {
  return {
    facts: [
      ["When", `${whenFormat.format(new Date())} (Philippine time)`],
      ["Device", describeUserAgent(requestUserAgent()).label],
      ["IP address", requestIp() ?? "unknown"],
    ],
  };
}

const hello = (fullName: string) => `Hi ${fullName.trim().split(/\s+/)[0] || "there"},`;
/** A button to a page of the console. */
const page = (path: string, label: string): Block => ({ link: `${appOrigin()}${path}`, label });
const ACCOUNT_PAGE = "/admin/settings/account";
const siteName = () => getSettings().then((s) => s["site.name"] || "BizFinder", () => "BizFinder");

export interface Recipient {
  email: string;
  fullName: string;
}

/** The six-digit code that finishes a sign-in or a change of the sign-in email. */
export async function codeMail(to: Recipient, code: string, purpose: CodePurpose, minutes: number): Promise<Mail> {
  const site = await siteName();
  const valid = `It works once, for ${minutes} minutes. Nobody from ${site} will ever ask you for it, so do not share it.`;
  if (purpose === "login") {
    return compose(site, to.email, `${code} is your ${site} sign-in code`, "Your sign-in code", [
      hello(to.fullName),
      "Enter this code to finish signing in:",
      { code },
      valid,
      origin(),
      "Not you? Then someone knows your password. They cannot get in without this code. Sign in yourself and change your password.",
    ]);
  }
  return compose(site, to.email, `${code} is your ${site} code`, "Confirm your new sign-in email", [
    hello(to.fullName),
    `Enter this code to sign in to ${site} with this email address from now on:`,
    { code },
    valid,
    "Not you? Ignore this email: nothing changes without the code.",
  ]);
}

/** After every sign-in, so that a sign-in by someone else does not go unnoticed. */
export async function loginAlertMail(to: Recipient, method: "password" | "google"): Promise<Mail> {
  const site = await siteName();
  return compose(site, to.email, `New sign-in to your ${site} account`, "New sign-in to your account", [
    hello(to.fullName),
    `Someone just signed in to your ${site} account${method === "google" ? " with Google" : ""}:`,
    origin(),
    "If this was you, there is nothing to do. If not, change your password now and sign out the devices you don't recognise.",
    page(ACCOUNT_PAGE, "Open my account"),
  ]);
}

/** After repeated failures (at the first block only, so that nobody can flood an inbox by failing on purpose). */
export async function blockedMail(to: Recipient, failures: number, minutes: number): Promise<Mail> {
  const site = await siteName();
  return compose(site, to.email, `Sign-in to your ${site} account was blocked`, "Sign-in was blocked for a few minutes", [
    hello(to.fullName),
    `After ${failures} wrong passwords or codes, sign-in to your ${site} account is blocked for ${minutes} minutes. The last attempt:`,
    origin(),
    "If this was you, wait and try again. Forgot your password? An administrator can give you a new one.",
    "If not, someone may be guessing your password. They did not get in. Make sure it is one you use nowhere else.",
  ]);
}

/** To the old address, which would otherwise never hear about it. */
export async function emailChangedMail(to: Recipient, newEmail: string, byAdministrator: boolean): Promise<Mail> {
  const site = await siteName();
  return compose(site, to.email, `Your ${site} sign-in email was changed`, "Your sign-in email was changed", [
    hello(to.fullName),
    `${byAdministrator ? "An administrator changed your sign-in email" : "Your sign-in email was changed"}. From now on you sign in to ${site} with ${newEmail}; this address no longer works.`,
    `If you did not expect this, contact a ${site} administrator right away.`,
  ]);
}

export async function testMail(to: Recipient): Promise<Mail> {
  const site = await siteName();
  return compose(site, to.email, `${site} test email`, "Email works", [
    hello(to.fullName),
    `This is the test email you asked for. ${site} can send sign-in codes and sign-in alerts.`,
  ]);
}
