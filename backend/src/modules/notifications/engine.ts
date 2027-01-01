import { and, eq, inArray, sql } from 'drizzle-orm';
import { sendNotification, setVapidDetails } from 'web-push';
import { db } from '../../db/client.js';
import { deliveries, notifications, preferences, pushSubscriptions, users } from '../../db/schema.js';
import { config } from '../../config.js';
import { mailEnabled, sendMail } from '../../common/mail.js';
import { afterQuietHours } from '../../common/time.js';

export interface Notice {
  userId: string; type: 'contest' | 'potd' | 'reminder' | 'calendar' | 'announcement' | 'connected' | 'extension';
  title: string; body?: string; url?: string | null; groupKey?: string;
  /** Unique per user: the same key is never delivered twice. */
  dedupeKey: string;
  expiresAt?: Date;
}

export const pushEnabled = !!(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY);
if (pushEnabled) setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY!, config.VAPID_PRIVATE_KEY!);

export async function notify(n: Notice, now = new Date()) {
  const { expiresAt = new Date(now.getTime() + 24 * 3600_000), ...values } = n;
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(notifications).values(values).onConflictDoNothing().returning();
    if (!row) return null;
    const [r] = await tx.select({ p: preferences, email: users.email, verified: users.emailVerifiedAt, status: users.status }).from(preferences)
      .innerJoin(users, eq(users.id, preferences.userId)).where(eq(preferences.userId, n.userId));
    if (!r || r.status !== 'ACTIVE') return row;
    const at = afterQuietHours(now, r.p.timezone, r.p.quietStart, r.p.quietEnd);
    const targets: Array<{ channel: 'web_push' | 'email'; target: string }> = [];
    if (r.p.pushNotifications) {
      const subs = await tx.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, n.userId));
      targets.push(...subs.map((s) => ({ channel: 'web_push' as const, target: s.id })));
    }
    if (r.p.emailNotifications && r.verified && (mailEnabled || config.NODE_ENV === 'test')) targets.push({ channel: 'email', target: r.email });
    if (targets.length) {
      await tx.insert(deliveries).values(targets.map((t) => ({ ...t, notificationId: row.id, nextAttemptAt: at, expiresAt }))).onConflictDoNothing();
    }
    return row;
  });
}

export const senders = {
  async web_push(sub: typeof pushSubscriptions.$inferSelect, payload: string) {
    if (!pushEnabled) throw new Error('VAPID keys not configured');
    await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 3600, timeout: 15_000 });
  },
  email: sendMail,
};

const MAX_ATTEMPTS = 5;

/** Claims due deliveries with a lease, so a crashed worker's rows are picked up again. */
export async function processDeliveries(now = new Date(), batch = 50) {
  await db.update(deliveries).set({ status: 'expired' })
    .where(and(inArray(deliveries.status, ['pending', 'sending']), sql`${deliveries.expiresAt} <= ${now.toISOString()}`));
  const lease = new Date(now.getTime() + 5 * 60_000).toISOString();
  const claimed = await db.execute<{ id: string }>(sql`
    UPDATE deliveries SET status = 'sending', attempts = attempts + 1, next_attempt_at = ${lease}
    WHERE id IN (SELECT id FROM deliveries WHERE status IN ('pending','sending') AND next_attempt_at <= ${now.toISOString()}
                 ORDER BY next_attempt_at LIMIT ${batch} FOR UPDATE SKIP LOCKED)
    RETURNING id`);
  const ids = claimed.rows.map((r) => r.id);
  if (!ids.length) return { sent: 0, failed: 0 };
  const rows = await db.select({ d: deliveries, n: notifications }).from(deliveries)
    .innerJoin(notifications, eq(notifications.id, deliveries.notificationId)).where(inArray(deliveries.id, ids));
  let sent = 0, failed = 0;
  for (const { d, n } of rows) {
    const done = (v: Partial<typeof deliveries.$inferInsert>) => db.update(deliveries).set(v).where(eq(deliveries.id, d.id));
    try {
      if (d.channel === 'web_push') {
        const [sub] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, d.target));
        if (!sub) { await done({ status: 'expired' }); continue; }
        await senders.web_push(sub, JSON.stringify({ id: n.id, type: n.type, title: n.title, body: n.body, url: n.url, tag: n.groupKey }));
      } else {
        await senders.email(d.target, n.title, [n.body, n.url].filter(Boolean).join('\n\n'));
      }
      await done({ status: 'sent', lastError: null });
      sent++;
    } catch (e: any) {
      failed++;
      if (e.statusCode === 404 || e.statusCode === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, d.target));
        await done({ status: 'failed', lastError: 'Subscription gone' });
      } else {
        await done({
          status: d.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
          nextAttemptAt: new Date(now.getTime() + 2 ** d.attempts * 60_000),
          lastError: String(e.message).slice(0, 300),
        });
      }
    }
  }
  return { sent, failed };
}
