import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

// scrypt is built into Node, so there is no native dependency to compile on any platform. The cost follows
// the OWASP Password Storage Cheat Sheet (N=2^15, r=8, p=3: about 32 MiB per hash). Each hash keeps its own
// parameters, so older hashes still work and are upgraded at the next sign-in (see needsRehash).
const PARAMS = { N: 2 ** 15, r: 8, p: 3, maxmem: 96 * 1024 * 1024 };
const KEY_LENGTH = 64;

function scrypt(password: string, salt: Buffer, keylen: number, opts: typeof PARAMS) {
  return new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string) {
  const [alg, n, r, p, saltB64, keyB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** The hash was made with weaker settings than today's: store a new one once the password is known to be right. */
export function needsRehash(stored: string) {
  const [alg, n, r, p] = stored.split("$");
  return alg !== "scrypt" || Number(n) !== PARAMS.N || Number(r) !== PARAMS.r || Number(p) !== PARAMS.p;
}

let dummy: Promise<string> | undefined;
/** The hash of a random password, checked when no account uses the email: the answer takes as long either way. */
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(12).toString("hex")));

/** A readable temporary password for resets, e.g. "Mabuhay-Isla-4821". */
export function temporaryPassword() {
  const words = ["Mabuhay", "Isla", "Bayan", "Ilog", "Bundok", "Lungsod", "Dagat", "Araw", "Bituin", "Lawin", "Hangin", "Tala"];
  const pick = () => words[randomInt(words.length)];
  return `${pick()}-${pick()}-${randomInt(1000, 10_000)}`;
}
