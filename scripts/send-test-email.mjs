// Sends a test email from this computer, from a Gmail account to itself: used by setup-email.ps1 to check the app
// password. SMTP_USER and SMTP_PASSWORD come from the environment, so they never appear on a command line.
// Exit codes: 0 sent, 2 the password was refused, 3 the mail server can't be reached, 1 anything else.
import { createTransport } from "nodemailer";

const UNREACHABLE = new Set(["ECONNECTION", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EDNS", "ESOCKET", "ETLS"]);
const { SMTP_USER = "", SMTP_PASSWORD = "", SMTP_HOST = "smtp.gmail.com", SMTP_PORT = "465" } = process.env;
const port = Number(SMTP_PORT);

try {
  await createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && SMTP_HOST !== "127.0.0.1" && SMTP_HOST !== "localhost",
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  }).sendMail({
    from: { name: "BizFinder", address: SMTP_USER },
    to: SMTP_USER,
    subject: "BizFinder test email 1 of 2",
    text: 'The Gmail address and its app password work. Go back to the "set up email" window for the next step.',
  });
} catch (err) {
  process.exitCode = err.code === "EAUTH" ? 2 : UNREACHABLE.has(err.code) ? 3 : 1;
}
