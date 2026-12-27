import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { assets, preferences, profiles, sessions, users } from '../../db/schema.js';
import { COOKIE, createRouter, uuidParam } from '../../common/http.js';
import { hashPassword, verifyPassword } from '../../common/crypto.js';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { clock, timezone } from '../../common/time.js';
import { password } from '../auth/routes.js';

const { router, route } = createRouter('Users');
export const usersRouter = router;

route({
  method: 'get', path: '/users/me', summary: 'Current user, profile and preferences', access: 'any',
  handler: async ({ auth }) => {
    const [row] = await db.select().from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .innerJoin(preferences, eq(preferences.userId, users.id))
      .where(eq(users.id, auth.userId));
    const { id, email, role, createdAt, emailVerifiedAt, passwordHash } = row!.users;
    return { id, email, role, createdAt, emailVerified: !!emailVerifiedAt, hasPassword: !!passwordHash, profile: row!.profiles, preferences: row!.preferences };
  },
});

route({
  method: 'patch', path: '/users/me/profile', summary: 'Update profile', access: 'web',
  body: z.strictObject({ displayName: z.string().trim().min(1).max(60), bio: z.string().max(500).nullable(), avatarAssetId: z.uuid().nullable() }).partial(),
  handler: async ({ auth, body }) => {
    if (body.avatarAssetId) {
      const [a] = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, body.avatarAssetId), eq(assets.userId, auth.userId)));
      if (!a) throw notFound('Asset');
    }
    const [p] = await db.update(profiles).set({ ...body, updatedAt: new Date() }).where(eq(profiles.userId, auth.userId)).returning();
    return p;
  },
});

route({
  method: 'patch', path: '/users/me/preferences', summary: 'Update preferences (timezone, quiet hours, alerts)', access: 'any',
  body: z.strictObject({
    timezone, weekStartsOn: z.number().int().min(1).max(7),
    quietStart: clock.nullable(), quietEnd: clock.nullable(),
    contestAlerts: z.boolean(),
    contestOffsets: z.array(z.number().int().min(1).max(10_080)).max(6).transform((a) => [...new Set(a)]),
    contestPlatforms: z.array(z.string().max(30)).max(20),
    potdReminderTime: clock.nullable(),
    emailNotifications: z.boolean(), pushNotifications: z.boolean(), announcements: z.boolean(), connectedNotifications: z.boolean(),
  }).partial(),
  handler: async ({ auth, body }) => {
    const [p] = await db.update(preferences).set({ ...body, updatedAt: new Date() }).where(eq(preferences.userId, auth.userId)).returning();
    return p;
  },
});

route({
  method: 'post', path: '/users/me/password', summary: 'Change password', access: 'web', limit: { max: 10, minutes: 15 },
  body: z.object({ currentPassword: z.string().max(200), newPassword: password }),
  handler: async ({ auth, body }) => {
    const [u] = await db.select().from(users).where(eq(users.id, auth.userId));
    if (!(await verifyPassword(body.currentPassword, u!.passwordHash))) throw badRequest('Current password is incorrect');
    await db.update(users).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(users.id, auth.userId));
    await db.delete(sessions).where(and(eq(sessions.userId, auth.userId), ne(sessions.id, auth.sessionId)));
    return { changed: true };
  },
});

route({
  method: 'get', path: '/users/me/sessions', summary: 'List active sessions', access: 'web',
  handler: async ({ auth }) => (await db.select({
    id: sessions.id, kind: sessions.kind, userAgent: sessions.userAgent, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt,
  }).from(sessions).where(eq(sessions.userId, auth.userId)).orderBy(desc(sessions.lastSeenAt)))
    .map((s) => ({ ...s, current: s.id === auth.sessionId })),
});

route({
  method: 'delete', path: '/users/me/sessions/:id', summary: 'Revoke a session', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => {
    const r = await db.delete(sessions).where(and(eq(sessions.id, params.id), eq(sessions.userId, auth.userId))).returning({ id: sessions.id });
    if (!r.length) throw notFound('Session');
    return null;
  },
});

route({
  method: 'delete', path: '/users/me', summary: 'Permanently delete the account and its data', access: 'web', limit: { max: 5, minutes: 15 },
  body: z.object({ confirm: z.literal('DELETE'), password: z.string().max(200).optional() }),
  handler: async ({ auth, body, res }) => {
    const [u] = await db.select().from(users).where(eq(users.id, auth.userId));
    if (u!.passwordHash) {
      if (!(await verifyPassword(body.password ?? '', u!.passwordHash))) throw badRequest('Password is incorrect');
    } else {
      // Google-only accounts must have signed in recently.
      const [s] = await db.select().from(sessions).where(eq(sessions.id, auth.sessionId));
      if (Date.now() - s!.createdAt.getTime() > 10 * 60_000) throw forbidden('Sign in again before deleting your account');
    }
    if (u!.role === 'SUPER_ADMIN' && (await db.$count(users, eq(users.role, 'SUPER_ADMIN'))) <= 1) {
      throw forbidden('The last super admin cannot be deleted');
    }
    await db.delete(users).where(eq(users.id, auth.userId));
    res.clearCookie(COOKIE, { path: '/' });
    return { deleted: true };
  },
});
