import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import { db } from '../../db/client.js';
import { sessions, users } from '../../db/schema.js';
import { config, isProd } from '../../config.js';
import { COOKIE, createRouter } from '../../common/http.js';
import { hashPassword, verifyPassword } from '../../common/crypto.js';
import { sendMail } from '../../common/mail.js';
import { log } from '../../common/log.js';
import { AppError, badRequest, forbidden, unauthorized, unavailable } from '../../common/errors.js';
import { timezone } from '../../common/time.js';
import { byEmail, consumeToken, createSession, createUser, issueToken, registrationOpen } from './service.js';
import type { Response } from 'express';

const { router, route } = createRouter('Auth');
const trySend = (...args: Parameters<typeof sendMail>) =>
  sendMail(...args).catch((err) => log.error({ err: err.message }, 'email failed'));
export const authRouter = router;

export const password = z.string().min(10).max(200);
const email = z.email().max(254);
const strict = { max: 10, minutes: 15 };
const cookieOpts = { httpOnly: true, secure: isProd, sameSite: isProd ? 'none' : 'lax', path: '/' } as const;

async function startSession(res: Response, userId: string, userAgent?: string) {
  const s = await createSession(userId, { userAgent });
  res.cookie(COOKIE, s.token, { ...cookieOpts, expires: s.expiresAt });
  return s;
}
async function sendVerification(userId: string, to: string) {
  const token = await issueToken(userId, 'VERIFY_EMAIL', 24 * 60);
  await trySend(to, 'Verify your VIVID email', `Confirm your address: ${config.APP_URL}/verify-email?token=${token}`);
}

route({
  method: 'post', path: '/auth/register', summary: 'Register with email and password', status: 202, limit: strict,
  body: z.object({ email, password, displayName: z.string().trim().min(1).max(60), timezone: timezone.optional() }),
  handler: async ({ body }) => {
    if (!(await registrationOpen())) throw forbidden('Registration is currently closed');
    const existing = await byEmail(body.email);
    const passwordHash = await hashPassword(body.password);
    if (existing) {
      await trySend(existing.email, 'VIVID sign-up attempt', 'Someone tried to register with your email. If it was you, use password reset.');
    } else {
      const u = await createUser({ ...body, passwordHash });
      await sendVerification(u.id, u.email);
    }
    // Same response either way, so addresses cannot be enumerated.
    return { message: 'Check your email to verify your account.' };
  },
});

route({
  method: 'post', path: '/auth/login', summary: 'Log in', limit: strict,
  body: z.object({ email, password: z.string().max(200) }),
  handler: async ({ body, req, res }) => {
    const u = await byEmail(body.email);
    if (!(await verifyPassword(body.password, u?.passwordHash))) throw unauthorized('Invalid email or password');
    if (u!.status !== 'ACTIVE') throw new AppError(403, 'SUSPENDED', 'Account suspended');
    if (!u!.emailVerifiedAt) throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before logging in');
    const s = await startSession(res, u!.id, req.headers['user-agent']);
    return { token: s.token, expiresAt: s.expiresAt, user: { id: u!.id, email: u!.email, role: u!.role } };
  },
});

route({
  method: 'post', path: '/auth/logout', summary: 'Log out', access: 'any',
  handler: async ({ auth, res }) => {
    await db.delete(sessions).where(eq(sessions.id, auth.sessionId));
    res.clearCookie(COOKIE, cookieOpts);
    return null;
  },
});

route({
  method: 'post', path: '/auth/verify-email', summary: 'Verify email with token', limit: strict,
  body: z.object({ token: z.string().min(1).max(200) }),
  handler: async ({ body }) => {
    const userId = await consumeToken(body.token, 'VERIFY_EMAIL');
    if (!userId) throw badRequest('Invalid or expired token');
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
    return { verified: true };
  },
});

route({
  method: 'post', path: '/auth/resend-verification', summary: 'Resend verification email', status: 202, limit: strict,
  body: z.object({ email }),
  handler: async ({ body }) => {
    const u = await byEmail(body.email);
    if (u && !u.emailVerifiedAt) await sendVerification(u.id, u.email);
    return { message: 'If that account needs verification, an email was sent.' };
  },
});

route({
  method: 'post', path: '/auth/forgot-password', summary: 'Request password reset', status: 202, limit: strict,
  body: z.object({ email }),
  handler: async ({ body }) => {
    const u = await byEmail(body.email);
    if (u) {
      const token = await issueToken(u.id, 'RESET_PASSWORD', 60);
      await trySend(u.email, 'Reset your VIVID password', `Reset link (1 hour): ${config.APP_URL}/reset-password?token=${token}`);
    }
    return { message: 'If that account exists, a reset email was sent.' };
  },
});

route({
  method: 'post', path: '/auth/reset-password', summary: 'Reset password and revoke all sessions', limit: strict,
  body: z.object({ token: z.string().min(1).max(200), password }),
  handler: async ({ body }) => {
    const userId = await consumeToken(body.token, 'RESET_PASSWORD');
    if (!userId) throw badRequest('Invalid or expired token');
    // Receiving the reset mail also proves ownership of the address.
    await db.update(users).set({ passwordHash: await hashPassword(body.password), emailVerifiedAt: new Date() }).where(eq(users.id, userId));
    await db.delete(sessions).where(eq(sessions.userId, userId));
    return { reset: true };
  },
});

const google = config.GOOGLE_CLIENT_ID ? new OAuth2Client(config.GOOGLE_CLIENT_ID) : null;
route({
  method: 'post', path: '/auth/google', summary: 'Sign in with a Google ID token (optional)', limit: strict,
  body: z.object({ idToken: z.string().min(1).max(5000) }),
  handler: async ({ body, req, res }) => {
    if (!google) throw unavailable('Google sign-in is not configured');
    const ticket = await google.verifyIdToken({ idToken: body.idToken, audience: config.GOOGLE_CLIENT_ID })
      .catch(() => { throw unauthorized('Invalid Google token'); });
    const p = ticket.getPayload();
    if (!p?.email || !p.email_verified) throw unauthorized('Google email is not verified');
    let [u] = await db.select().from(users).where(eq(users.googleSub, p.sub));
    if (!u) {
      const existing = await byEmail(p.email);
      if (existing) {
        // An unverified account may have been pre-registered by someone else: drop its password and sessions.
        if (!existing.emailVerifiedAt) await db.delete(sessions).where(eq(sessions.userId, existing.id));
        [u] = await db.update(users).set({
          googleSub: p.sub, emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
          ...(existing.emailVerifiedAt ? {} : { passwordHash: null }),
        }).where(eq(users.id, existing.id)).returning();
      } else {
        if (!(await registrationOpen())) throw forbidden('Registration is currently closed');
        u = await createUser({ email: p.email, displayName: (p.name ?? p.email.split('@')[0]!).slice(0, 60), googleSub: p.sub, verified: true });
      }
    }
    if (u!.status !== 'ACTIVE') throw new AppError(403, 'SUSPENDED', 'Account suspended');
    const s = await startSession(res, u!.id, req.headers['user-agent']);
    return { token: s.token, expiresAt: s.expiresAt, user: { id: u!.id, email: u!.email, role: u!.role } };
  },
});
