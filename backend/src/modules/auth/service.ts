import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { authTokens, preferences, profiles, sessions, systemSettings, users } from '../../db/schema.js';
import { randomToken, sha256 } from '../../common/crypto.js';

export const byEmail = async (email: string) =>
  (await db.select().from(users).where(sql`lower(${users.email}) = ${email.toLowerCase()}`))[0];

export async function createUser(v: {
  email: string; displayName: string; passwordHash?: string; googleSub?: string;
  verified?: boolean; timezone?: string; role?: 'USER' | 'SUPER_ADMIN';
}) {
  return db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({
      email: v.email.toLowerCase(), passwordHash: v.passwordHash, googleSub: v.googleSub,
      role: v.role ?? 'USER', emailVerifiedAt: v.verified ? new Date() : null,
    }).returning();
    await tx.insert(profiles).values({ userId: u!.id, displayName: v.displayName });
    await tx.insert(preferences).values({ userId: u!.id, timezone: v.timezone ?? 'UTC' });
    return u!;
  });
}

export async function createSession(userId: string, opts: { kind?: 'web' | 'extension'; deviceId?: string; userAgent?: string } = {}) {
  const token = randomToken();
  const days = opts.kind === 'extension' ? 90 : 30;
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  await db.insert(sessions).values({
    userId, tokenHash: sha256(token), kind: opts.kind ?? 'web', deviceId: opts.deviceId,
    userAgent: opts.userAgent?.slice(0, 300), expiresAt,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  return { token, expiresAt };
}

type Purpose =
  | 'VERIFY_EMAIL'
  | 'LOGIN_OTP'
  | 'RESET_PASSWORD'
  | 'EXTENSION_PAIR'
  | 'CALENDAR_FEED';
export async function issueToken(userId: string, purpose: Purpose, minutes: number, token = randomToken()) {
  await db.delete(authTokens).where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose)));
  await db.insert(authTokens).values({ userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + minutes * 60_000) });
  return token;
}
/** Single use: the UPDATE only succeeds for one caller. */
export async function consumeToken(token: string, purpose: Purpose) {
  const [row] = await db.update(authTokens).set({ usedAt: new Date() }).where(and(
    eq(authTokens.tokenHash, sha256(token)), eq(authTokens.purpose, purpose),
    isNull(authTokens.usedAt), gt(authTokens.expiresAt, new Date()),
  )).returning();
  return row?.userId;
}

export async function registrationOpen() {
  const [s] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'registration_open'));
  return s?.value !== false;
}
