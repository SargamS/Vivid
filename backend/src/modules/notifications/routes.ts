import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { deliveries, notifications, platforms, preferences, pushSubscriptions } from '../../db/schema.js';
import { createRouter, pageQuery, paged, uuidParam } from '../../common/http.js';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { config } from '../../config.js';
import { sha256 } from '../../common/crypto.js';
import { hostAllowed } from '../../integrations/adapters.js';
import { notify, pushEnabled } from './engine.js';

const { router, route } = createRouter('Notifications');
export const notificationsRouter = router;
const mine = (userId: string) => eq(notifications.userId, userId);
const unread = (userId: string) => and(mine(userId), isNull(notifications.readAt));

route({
  method: 'get', path: '/notifications', summary: 'Notification history', access: 'any',
  query: pageQuery.extend({ unread: z.enum(['true']).optional(), type: z.string().max(30).optional() }),
  handler: async ({ auth, query }) => {
    const cond = and(query.unread ? unread(auth.userId) : mine(auth.userId), query.type ? eq(notifications.type, query.type) : undefined);
    const rows = await db.select().from(notifications).where(cond).orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(query.limit).offset((query.page - 1) * query.limit);
    return paged(rows, query, await db.$count(notifications, cond));
  },
});

route({
  method: 'get', path: '/notifications/unread-count', summary: 'Unread count', access: 'any',
  handler: async ({ auth }) => ({ count: await db.$count(notifications, unread(auth.userId)) }),
});

route({
  method: 'get', path: '/notifications/groups', summary: 'Notifications grouped by topic', access: 'any',
  handler: async ({ auth }) => db.select({
    groupKey: notifications.groupKey, total: sql<number>`count(*)::int`,
    unread: sql<number>`(count(*) FILTER (WHERE ${notifications.readAt} IS NULL))::int`,
    latestTitle: sql<string>`(array_agg(${notifications.title} ORDER BY ${notifications.createdAt} DESC))[1]`,
    latestAt: sql<string>`max(${notifications.createdAt})`,
  }).from(notifications).where(mine(auth.userId)).groupBy(notifications.groupKey).orderBy(sql`max(${notifications.createdAt}) DESC`).limit(50),
});

route({
  method: 'post', path: '/notifications/read', summary: 'Mark some or all as read', access: 'any',
  body: z.union([z.object({ ids: z.array(z.uuid()).min(1).max(200), read: z.boolean().default(true) }), z.object({ all: z.literal(true) })]),
  handler: async ({ auth, body }) => {
    const all = 'all' in body;
    const r = await db.update(notifications).set({ readAt: all || body.read ? new Date() : null })
      .where(all ? unread(auth.userId) : and(mine(auth.userId), inArray(notifications.id, body.ids))).returning({ id: notifications.id });
    return { updated: r.length };
  },
});

route({
  method: 'delete', path: '/notifications/:id', summary: 'Delete a notification', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => {
    const r = await db.delete(notifications).where(and(mine(auth.userId), eq(notifications.id, params.id))).returning({ id: notifications.id });
    if (!r.length) throw notFound('Notification');
    return null;
  },
});

route({
  method: 'get', path: '/notifications/push/public-key', summary: 'VAPID public key',
  handler: async () => ({ enabled: pushEnabled, publicKey: config.VAPID_PUBLIC_KEY ?? null }),
});

route({
  method: 'get', path: '/notifications/push/status', summary: 'Current account push-notification status', access: 'web',
  handler: async ({ auth }) => {
    const [pref] = await db.select({ enabled: preferences.pushNotifications }).from(preferences).where(eq(preferences.userId, auth.userId));
    const subscriptions = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, auth.userId));
    return { configured: pushEnabled, enabled: !!pref?.enabled && subscriptions.length > 0, devices: subscriptions.length };
  },
});

route({
  method: 'post', path: '/notifications/push/test', summary: 'Queue a test system notification for this account', access: 'web', limit: { max: 3, minutes: 10 },
  body: z.object({}),
  handler: async ({ auth }) => {
    if (!pushEnabled) throw badRequest('Web Push is not configured on the VIVID server');
    const [pref] = await db.select({ enabled: preferences.pushNotifications }).from(preferences).where(eq(preferences.userId, auth.userId));
    const subscriptions = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, auth.userId));
    if (!pref?.enabled || !subscriptions.length) throw badRequest('Enable desktop notifications on this device first');
    const notice = await notify({ userId: auth.userId, type: 'reminder', title: 'VIVID test notification', body: 'Your desktop notifications are working.', url: '/', groupKey: 'push-test', dedupeKey: `push-test:${auth.userId}:${Date.now()}` });
    return { queued: !!notice, devices: subscriptions.length };
  },
});

// Restricting hosts stops a subscription being used to make the server call arbitrary URLs.
const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'updates.push.services.mozilla.com', 'notify.windows.com', 'web.push.apple.com'];
route({
  method: 'post', path: '/notifications/push/subscriptions', summary: 'Register a Web Push subscription', access: 'web', status: 201,
  body: z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) }),
  handler: async ({ auth, body }) => {
    if (!hostAllowed(body.endpoint, PUSH_HOSTS)) throw badRequest('Unknown push service');
    const v = { userId: auth.userId, endpoint: body.endpoint, ...body.keys };
    const [row] = await db.insert(pushSubscriptions).values(v).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: v }).returning({ id: pushSubscriptions.id });
    return row;
  },
});

route({
  method: 'delete', path: '/notifications/push/subscriptions', summary: 'Remove a subscription', access: 'web',
  body: z.object({ endpoint: z.string().max(1000) }),
  handler: async ({ auth, body }) => {
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, auth.userId), eq(pushSubscriptions.endpoint, body.endpoint)));
    return null;
  },
});

route({
  method: 'get', path: '/notifications/:id/deliveries', summary: 'Delivery attempts for a notification', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => db.select({ channel: deliveries.channel, status: deliveries.status, attempts: deliveries.attempts, nextAttemptAt: deliveries.nextAttemptAt })
    .from(deliveries).innerJoin(notifications, eq(notifications.id, deliveries.notificationId)).where(and(mine(auth.userId), eq(notifications.id, params.id))),
});

route({
  method: 'post', path: '/notifications/connected', summary: 'Extension relays a notification seen on a supported site (opt-in)', access: 'extension', status: 201,
  limit: { max: 60, minutes: 10 },
  body: z.object({ platform: z.string().max(30), externalId: z.string().min(1).max(200), title: z.string().min(1).max(200), body: z.string().max(1000).default(''), url: z.url().max(500) }),
  handler: async ({ auth, body }) => {
    const [pref] = await db.select().from(preferences).where(eq(preferences.userId, auth.userId));
    if (!pref!.connectedNotifications) throw forbidden('Connected-site notifications are turned off');
    const [pl] = await db.select().from(platforms).where(eq(platforms.slug, body.platform));
    if (!pl || !hostAllowed(body.url, pl.hosts)) throw badRequest('URL must belong to the named platform');
    const n = await notify({
      userId: auth.userId, type: 'connected', title: body.title, body: body.body, url: body.url,
      groupKey: `connected:${body.platform}`, dedupeKey: `connected:${body.platform}:${sha256(body.externalId)}`,
    });
    return { created: !!n };
  },
});
