import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, params, (error, hash) => error ? reject(error) : resolve(hash));
  });
}
const params = { N: 65_536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 };
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(32);

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function matchesPassword(password: string, encoded: string | null | undefined) {
  const [salt, hash] = encoded
    ? encoded.split(":").map((part) => Buffer.from(part, "hex"))
    : [dummySalt, dummyHash];
  const attempt = await derive(password, salt);
  return Boolean(encoded) && timingSafeEqual(hash, attempt);
}
