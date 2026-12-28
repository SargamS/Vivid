import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { db } from '../../db/client.js';
import { sessions, users } from '../../db/schema.js';
import { config, isProd } from '../../config.js';
import { COOKIE, createRouter } from '../../common/http.js';
import { hashPassword } from '../../common/crypto.js';
import { sendMail } from '../../common/mail.js';
import { log } from '../../common/log.js';
import {
  AppError,
  badRequest,
  forbidden,
  unauthorized,
  unavailable,
} from '../../common/errors.js';
import { timezone } from '../../common/time.js';
import {
  byEmail,
  consumeToken,
  createSession,
  createUser,
  issueToken,
  registrationOpen,
} from './service.js';
import type { Response } from 'express';

const { router, route } = createRouter('Auth');
export const authRouter = router;

const trySend = (...args: Parameters<typeof sendMail>) =>
  sendMail(...args).catch((err) =>
    log.error({ err: err.message }, 'email failed')
  );

export const password = z.string().min(10).max(200);
const email = z.email().max(254);
const strict = { max: 10, minutes: 15 };
const otp = z.string().regex(/^\d{6}$/, 'Enter a valid six-digit OTP');

const cookieOpts = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? 'none' : 'lax',
  path: '/',
} as const;

async function startSession(
  res: Response,
  userId: string,
  userAgent?: string
) {
  const s = await createSession(userId, { userAgent });

  res.cookie(COOKIE, s.token, {
    ...cookieOpts,
    expires: s.expiresAt,
  });

  return s;
}

function generateOtp() {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

async function sendVerification(userId: string, to: string) {
  const code = generateOtp();

  await issueToken(userId, 'VERIFY_EMAIL', 10, code);

  await trySend(
    to,
    'Your VIVID email verification code',
    `Your VIVID verification code is: ${code}

This code expires in 10 minutes.
If you did not create a VIVID account, ignore this email.

Do not share this code with anyone.`
  );
}

async function sendLoginOtp(userId: string, to: string) {
  const code = generateOtp();

  await issueToken(userId, 'LOGIN_OTP', 10, code);

  await trySend(
    to,
    'Your VIVID sign-in code',
    `Your VIVID sign-in code is: ${code}

This code expires in 10 minutes.
If you did not request this code, ignore this email.

Do not share this code with anyone.`
  );
}

async function sendPasswordResetOtp(userId: string, to: string) {
  const code = generateOtp();

  await issueToken(userId, 'RESET_PASSWORD', 10, code);

  await trySend(
    to,
    'Reset your VIVID password',
    `Your VIVID password reset code is: ${code}

This code expires in 10 minutes.
If you did not request a password reset, ignore this email.

Do not share this code with anyone.`
  );
}

// SIGN UP
route({
  method: 'post',
  path: '/auth/register',
  summary: 'Register with email and password',
  status: 202,
  limit: strict,
  body: z.object({
    email,
    password,
    displayName: z.string().trim().min(1).max(60),
    timezone: timezone.optional(),
  }),
  handler: async ({ body }) => {
    if (!(await registrationOpen())) {
      throw forbidden('Registration is currently closed');
    }

    const existing = await byEmail(body.email);

    if (existing) {
      if (!existing.emailVerifiedAt && existing.status === 'ACTIVE') {
        await sendVerification(existing.id, existing.email);
      }

      return {
        message: 'If registration is possible, a verification code has been sent.',
      };
    }

    const passwordHash = await hashPassword(body.password);

    const u = await createUser({
      ...body,
      passwordHash,
    });

    await sendVerification(u.id, u.email);

    return {
      message: 'Check your email for your six-digit verification code.',
    };
  },
});

// VERIFY SIGN-UP OTP AND LOG IN
route({
  method: 'post',
  path: '/auth/verify-email',
  summary: 'Verify email with six-digit OTP and create session',
  limit: strict,
  body: z.object({
    token: otp,
  }),
  handler: async ({ body, req, res }) => {
    const userId = await consumeToken(body.token, 'VERIFY_EMAIL');

    if (!userId) {
      throw badRequest('Invalid or expired verification code');
    }

    const [u] = await db
      .update(users)
      .set({ emailVerifiedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!u) {
      throw badRequest('Account not found');
    }

    if (u.status !== 'ACTIVE') {
      throw new AppError(403, 'SUSPENDED', 'Account suspended');
    }

    const s = await startSession(
      res,
      u.id,
      req.headers['user-agent']
    );

    return {
      verified: true,
      token: s.token,
      expiresAt: s.expiresAt,
      user: {
        id: u.id,
        email: u.email,
        role: u.role,
      },
    };
  },
});

// RESEND SIGN-UP OTP
route({
  method: 'post',
  path: '/auth/resend-verification',
  summary: 'Resend verification OTP',
  status: 202,
  limit: strict,
  body: z.object({ email }),
  handler: async ({ body }) => {
    const u = await byEmail(body.email);

    if (u && !u.emailVerifiedAt && u.status === 'ACTIVE') {
      await sendVerification(u.id, u.email);
    }

    return {
      message: 'If that account needs verification, a code was sent.',
    };
  },
});


// REQUEST PASSWORDLESS LOGIN OTP
route({
  method: 'post',
  path: '/auth/login/request',
  summary: 'Request passwordless login OTP',
  status: 202,
  limit: strict,
  body: z.object({ email }),
  handler: async ({ body }) => {
    const u = await byEmail(body.email);

    if (u && u.status === 'ACTIVE' && !u.emailVerifiedAt) {
      await sendVerification(u.id, u.email);

      return {
        message: 'Verify your email before signing in.',
        needsVerification: true,
      };
    }

    if (u && u.emailVerifiedAt && u.status === 'ACTIVE') {
      await sendLoginOtp(u.id, u.email);
    }

    return {
      message: 'If that account is eligible, a sign-in code was sent.',
    };
  },
});

// VERIFY LOGIN OTP AND CREATE SESSION
route({
  method: 'post',
  path: '/auth/login/verify',
  summary: 'Verify login OTP',
  limit: strict,
  body: z.object({
    email,
    token: otp,
  }),
  handler: async ({ body, req, res }) => {
    const u = await byEmail(body.email);
    const userId = await consumeToken(body.token, 'LOGIN_OTP');

    if (!u || !userId || userId !== u.id) {
      throw unauthorized('Invalid or expired sign-in code');
    }

    if (u.status !== 'ACTIVE') {
      throw new AppError(403, 'SUSPENDED', 'Account suspended');
    }

    if (!u.emailVerifiedAt) {
      throw new AppError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verify your email before signing in'
      );
    }

    const s = await startSession(
      res,
      u.id,
      req.headers['user-agent']
    );

    return {
      token: s.token,
      expiresAt: s.expiresAt,
      user: {
        id: u.id,
        email: u.email,
        role: u.role,
      },
    };
  },
});

// LOG OUT
route({
  method: 'post',
  path: '/auth/logout',
  summary: 'Log out',
  access: 'any',
  handler: async ({ auth, res }) => {
    await db.delete(sessions).where(eq(sessions.id, auth.sessionId));
    res.clearCookie(COOKIE, cookieOpts);
    return null;
  },
});

// REQUEST PASSWORD RESET OTP
route({
  method: 'post',
  path: '/auth/forgot-password',
  summary: 'Request password reset OTP',
  status: 202,
  limit: strict,
  body: z.object({ email }),
  handler: async ({ body }) => {
    const u = await byEmail(body.email);

    if (u && u.status === 'ACTIVE') {
      await sendPasswordResetOtp(u.id, u.email);
    }

    return {
      message: 'If that account exists, a password reset code was sent.',
    };
  },
});

// RESET PASSWORD USING OTP
route({
  method: 'post',
  path: '/auth/reset-password',
  summary: 'Reset password and revoke all sessions',
  limit: strict,
  body: z.object({
    token: otp,
    password,
  }),
  handler: async ({ body }) => {
    const userId = await consumeToken(body.token, 'RESET_PASSWORD');

    if (!userId) {
      throw badRequest('Invalid or expired password reset code');
    }

    await db
      .update(users)
      .set({
        passwordHash: await hashPassword(body.password),
        emailVerifiedAt: new Date(),
      })
      .where(eq(users.id, userId));

    await db.delete(sessions).where(eq(sessions.userId, userId));

    return { reset: true };
  },
});

// GOOGLE SIGN-IN
const google = config.GOOGLE_CLIENT_ID
  ? new OAuth2Client(config.GOOGLE_CLIENT_ID)
  : null;

route({
  method: 'post',
  path: '/auth/google',
  summary: 'Sign in with a Google ID token (optional)',
  limit: strict,
  body: z.object({
    idToken: z.string().min(1).max(5000),
  }),
  handler: async ({ body, req, res }) => {
    if (!google) {
      throw unavailable('Google sign-in is not configured');
    }

    const ticket = await google
      .verifyIdToken({
        idToken: body.idToken,
        audience: config.GOOGLE_CLIENT_ID,
      })
      .catch(() => {
        throw unauthorized('Invalid Google token');
      });

    const p = ticket.getPayload();

    if (!p?.email || !p.email_verified) {
      throw unauthorized('Google email is not verified');
    }

    let [u] = await db
      .select()
      .from(users)
      .where(eq(users.googleSub, p.sub));

    if (!u) {
      const existing = await byEmail(p.email);

      if (existing) {
        if (!existing.emailVerifiedAt) {
          await db
            .delete(sessions)
            .where(eq(sessions.userId, existing.id));
        }

        [u] = await db
          .update(users)
          .set({
            googleSub: p.sub,
            emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
            ...(existing.emailVerifiedAt
              ? {}
              : { passwordHash: null }),
          })
          .where(eq(users.id, existing.id))
          .returning();
      } else {
        if (!(await registrationOpen())) {
          throw forbidden('Registration is currently closed');
        }

        u = await createUser({
          email: p.email,
          displayName: (p.name ?? p.email.split('@')[0]!).slice(0, 60),
          googleSub: p.sub,
          verified: true,
        });
      }
    }

    if (u!.status !== 'ACTIVE') {
      throw new AppError(403, 'SUSPENDED', 'Account suspended');
    }

    const s = await startSession(
      res,
      u!.id,
      req.headers['user-agent']
    );

    return {
      token: s.token,
      expiresAt: s.expiresAt,
      user: {
        id: u!.id,
        email: u!.email,
        role: u!.role,
      },
    };
  },
});
