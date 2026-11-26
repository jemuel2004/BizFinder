import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

// scrypt is built into Node, so there is no native dependency to compile on any platform.
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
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

/** A readable temporary password for resets, e.g. "Mabuhay-Isla-4821". */
export function temporaryPassword() {
  const words = ["Mabuhay", "Isla", "Bayan", "Ilog", "Bundok", "Lungsod", "Dagat", "Araw", "Bituin", "Lawin", "Hangin", "Tala"];
  const pick = () => words[randomBytes(1)[0] % words.length];
  return `${pick()}-${pick()}-${(randomBytes(2).readUInt16BE(0) % 9000) + 1000}`;
}
