import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

const scrypt = (pw: string, salt: Buffer) => new Promise<Buffer>((res, rej) =>
  scryptCb(pw, salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scrypt(pw, salt)).toString('base64')}`;
}
const DUMMY = await hashPassword('timing-equaliser');
/** Always does the same work, so a missing account is not detectable by timing. */
export async function verifyPassword(pw: string, stored: string | null | undefined) {
  const [, salt, key] = (stored ?? DUMMY).split('$');
  const actual = await scrypt(pw, Buffer.from(salt!, 'base64'));
  return timingSafeEqual(actual, Buffer.from(key!, 'base64')) && !!stored;
}
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
export function safeEqual(a: string, b: string) {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}
