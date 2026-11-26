import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/config/database";
import { env } from "@/config/environment";
import { getSystemValue } from "@/lib/settings";

/**
 * Sign in with Google (OpenID Connect, authorization code flow with PKCE).
 *
 * An administrator registers BizFinder in Google Cloud and saves the client id and secret in
 * Settings → Accounts & security (or sets GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET on the server).
 * Each staff member then connects their own Google account in Settings → My account, and from then
 * on "Continue with Google" on the sign-in page opens their account. The Google account id ("sub")
 * identifies them, never the email alone.
 *
 * The answer from Google is only accepted by the browser that started the sign-in (state cookie),
 * once (the state row is deleted), within 10 minutes, and its ID token must be addressed to this
 * client and carry the nonce we sent. The token comes straight from Google's token endpoint over
 * TLS, so its claims are checked without a signature check (OpenID Connect Core 3.1.3.7).
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
// Overridable only so tests can stand in for Google.
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
export const STATE_COOKIE = "bizfinder_oauth";
const STATE_TTL_MIN = 10;

type Stored = { clientId?: string; clientSecret?: string; enabled?: boolean; autoLink?: boolean };
export type GoogleConfig = { source: "env" | "settings" | "none"; clientId: string; clientSecret: string; enabled: boolean; autoLink: boolean };

export const GOOGLE_SETTING = "auth.google";

export async function googleConfig(): Promise<GoogleConfig> {
  const stored = (await getSystemValue<Stored>(GOOGLE_SETTING))?.value ?? {};
  const enabled = stored.enabled ?? true;
  const autoLink = stored.autoLink ?? false;
  const envId = process.env.GOOGLE_CLIENT_ID?.trim();
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (envId && envSecret) return { source: "env", clientId: envId, clientSecret: envSecret, enabled, autoLink };
  if (stored.clientId && stored.clientSecret) return { source: "settings", clientId: stored.clientId, clientSecret: stored.clientSecret, enabled, autoLink };
  return { source: "none", clientId: stored.clientId ?? "", clientSecret: "", enabled, autoLink };
}

export const googleReady = (c: GoogleConfig) => c.source !== "none" && c.enabled;

/** The public site address (APP_URL); Google sends the browser back to this site. */
export const appOrigin = () => env.APP_URL.replace(/\/+$/, "");
export const redirectUri = () => `${appOrigin()}/api/auth/google/callback`;

const b64url = (buf: Buffer) => buf.toString("base64url");

export type GoogleMode = "login" | "link";

/** Starts a sign-in: remembers the request and returns Google's address to send the browser to. */
export async function beginGoogle(mode: GoogleMode, userId: string | null, next: string | null): Promise<{ url: string; state: string }> {
  const c = await googleConfig();
  if (!googleReady(c)) throw new GoogleFlowError("off");
  await sql`DELETE FROM oauth_states WHERE created_at < now() - make_interval(mins => ${STATE_TTL_MIN})`;
  const state = b64url(randomBytes(24));
  const nonce = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  await sql`
    INSERT INTO oauth_states (state, mode, user_id, nonce, code_verifier, next_path)
    VALUES (${state}, ${mode}, ${userId}, ${nonce}, ${verifier}, ${next})`;
  const params = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `${AUTH_URL}?${params}`, state };
}

export type GoogleProfile = { sub: string; email: string | null; emailVerified: boolean; name: string | null };
export type PendingGoogle = { mode: GoogleMode; userId: string | null; next: string | null };

export class GoogleFlowError extends Error {
  constructor(public reason: "off" | "state" | "expired" | "google" | "token", public mode: GoogleMode = "login", detail?: string) {
    super(detail ?? reason);
  }
}

/** Takes the request started by beginGoogle (once). Null when unknown or older than 10 minutes. */
export async function takeState(state: string): Promise<(PendingGoogle & { nonce: string; verifier: string }) | null> {
  if (!state || state.length > 100) return null;
  const [row] = await sql<{ mode: GoogleMode; user_id: string | null; next_path: string | null; nonce: string; code_verifier: string; fresh: boolean }[]>`
    DELETE FROM oauth_states WHERE state = ${state}
    RETURNING mode, user_id, next_path, nonce, code_verifier, created_at > now() - make_interval(mins => ${STATE_TTL_MIN}) AS fresh`;
  if (!row || !row.fresh) return null;
  return { mode: row.mode, userId: row.user_id, next: row.next_path, nonce: row.nonce, verifier: row.code_verifier };
}

export const sameState = (a: string | undefined, b: string | undefined) => {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Exchanges the code from Google for the signed-in Google account, checking every claim we rely on. */
export async function finishGoogle(code: string, pending: { mode: GoogleMode; nonce: string; verifier: string }): Promise<GoogleProfile> {
  const c = await googleConfig();
  if (!googleReady(c)) throw new GoogleFlowError("off", pending.mode);
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: c.clientId,
        client_secret: c.clientSecret,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new GoogleFlowError("google", pending.mode, `Google could not be reached: ${(err as Error).message}`);
  }
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) {
    throw new GoogleFlowError("google", pending.mode, `Google refused the sign-in: ${body.error ?? res.status}${body.error_description ? ` (${body.error_description})` : ""}`);
  }
  const claims = decodeIdToken(body.id_token);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const now = Date.now() / 1000;
  if (!ISSUERS.has(String(claims.iss))) throw new GoogleFlowError("token", pending.mode, "ID token from an unexpected issuer");
  if (!aud.includes(c.clientId)) throw new GoogleFlowError("token", pending.mode, "ID token for another application");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new GoogleFlowError("token", pending.mode, "ID token expired");
  if (claims.nonce !== pending.nonce) throw new GoogleFlowError("token", pending.mode, "ID token nonce does not match");
  if (typeof claims.sub !== "string" || !claims.sub) throw new GoogleFlowError("token", pending.mode, "ID token without an account id");
  return {
    sub: claims.sub,
    email: typeof claims.email === "string" ? claims.email.toLowerCase() : null,
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    name: typeof claims.name === "string" ? claims.name : null,
  };
}

function decodeIdToken(token: string): Record<string, unknown> {
  const part = token.split(".")[1];
  if (!part) throw new GoogleFlowError("token", "login", "Malformed ID token");
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new GoogleFlowError("token", "login", "Malformed ID token");
  }
}

/** Only paths on this site (never "//other.site"). */
export const safeNext = (next: unknown, fallback = "/admin") =>
  typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") && next.length < 500 ? next : fallback;
