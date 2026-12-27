import { and, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { db } from '../../db/client.js';
import { announcements, contests, preferences, reminders, users } from '../../db/schema.js';
import { nextOccurrence } from '../../common/time.js';
import { notify } from './engine.js';

const human = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 90 ? `${m} minutes` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`;
};

/** One alert per passed offset; after downtime only the closest one is sent. */
export async function contestAlerts(now = new Date()) {
  const iso = now.toISOString();
  const due = await db.execute<{ user_id: string; contest_id: string; offset: number; name: string; url: string; starts_at: string; platform: string }>(sql`
    SELECT p.user_id, c.id AS contest_id, min(o.m)::int AS offset, c.name, c.url, c.starts_at, c.platform
    FROM contests c
    JOIN preferences p ON p.contest_alerts AND (cardinality(p.contest_platforms) = 0 OR c.platform = ANY(p.contest_platforms))
    JOIN users u ON u.id = p.user_id AND u.status = 'ACTIVE'
    CROSS JOIN LATERAL unnest(p.contest_offsets) AS o(m)
    WHERE NOT c.cancelled AND c.starts_at > ${iso} AND c.starts_at <= ${new Date(now.getTime() + 7 * 86_400_000).toISOString()}
      AND c.starts_at - make_interval(mins => o.m) <= ${iso}
    GROUP BY p.user_id, c.id`);
  let created = 0;
  for (const r of due.rows) {
    const start = new Date(r.starts_at);
    const n = await notify({
      userId: r.user_id, type: 'contest', title: `${r.name} starts in ${human(start.getTime() - now.getTime())}`,
      url: r.url, groupKey: `contest:${r.contest_id}`, dedupeKey: `contest:${r.contest_id}:${r.offset}:${start.getTime()}`, expiresAt: start,
    }, now);
    if (n) created++;
  }
  return { created };
}

export async function potdAlerts(now = new Date()) {
  const rows = await db.select({ userId: preferences.userId, tz: preferences.timezone, time: preferences.potdReminderTime })
    .from(preferences).innerJoin(users, and(eq(users.id, preferences.userId), eq(users.status, 'ACTIVE')))
    .where(isNotNull(preferences.potdReminderTime));
  const days = new Map<string, number>();
  let created = 0;
  for (const r of rows) {
    const local = DateTime.fromJSDate(now, { zone: r.tz });
    if (local.toFormat('HH:mm') < r.time!) continue;
    const day = local.toISODate()!;
    if (!days.has(day)) {
      const c = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM potd WHERE day = ${day}`);
      days.set(day, c.rows[0]!.n);
    }
    if (!days.get(day)) continue;
    const n = await notify({
      userId: r.userId, type: 'potd', title: 'Your problem of the day is ready', body: `${days.get(day)} problem(s) for ${day}`,
      groupKey: 'potd', dedupeKey: `potd:${day}`, expiresAt: local.endOf('day').toJSDate(),
    }, now);
    if (n) created++;
  }
  return { created };
}

export const fireTime = (startsAt: Date, rrule: string | null, zone: string, offsetMinutes: number, after: Date) => {
  const off = offsetMinutes * 60_000;
  const next = nextOccurrence(startsAt, rrule, zone, new Date(after.getTime() + off));
  return next ? new Date(next.getTime() - off) : null;
};

export async function fireReminders(now = new Date()) {
  // Follow contests that were rescheduled after the reminder was created.
  const moved = await db.select({ r: reminders, startsAt: contests.startsAt }).from(reminders)
    .innerJoin(contests, eq(contests.id, reminders.contestId))
    .where(and(isNotNull(reminders.nextFireAt), sql`${reminders.startsAt} <> ${contests.startsAt}`));
  for (const { r, startsAt } of moved) {
    await db.update(reminders).set({ startsAt, nextFireAt: new Date(startsAt.getTime() - r.offsetMinutes * 60_000) }).where(eq(reminders.id, r.id));
  }
  await db.update(reminders).set({ nextFireAt: null }).where(and(isNotNull(reminders.nextFireAt),
    sql`EXISTS (SELECT 1 FROM ${contests} WHERE ${contests.id} = ${reminders.contestId} AND ${contests.cancelled})`));
  const due = await db.select().from(reminders).where(lte(reminders.nextFireAt, now)).limit(500);
  let created = 0;
  for (const r of due) {
    const occurrence = new Date(r.nextFireAt!.getTime() + r.offsetMinutes * 60_000);
    const n = await notify({
      userId: r.userId, type: r.eventId ? 'calendar' : r.contestId ? 'contest' : 'reminder', title: r.title,
      body: r.offsetMinutes && occurrence > now ? `In ${human(occurrence.getTime() - now.getTime())}` : '',
      groupKey: `reminder:${r.id}`, dedupeKey: `reminder:${r.id}:${r.nextFireAt!.getTime()}`,
    }, now);
    if (n) created++;
    await db.update(reminders).set({ nextFireAt: r.rrule ? fireTime(r.startsAt, r.rrule, r.timezone, r.offsetMinutes, now) : null }).where(eq(reminders.id, r.id));
  }
  return { created };
}

export async function dispatchAnnouncements(now = new Date()) {
  const pending = await db.select().from(announcements).where(isNull(announcements.dispatchedAt));
  let created = 0;
  for (const a of pending) {
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const batch = await db.select({ id: users.id }).from(users).innerJoin(preferences, eq(preferences.userId, users.id))
        .where(and(eq(users.status, 'ACTIVE'), eq(preferences.announcements, true), gt(users.id, after))).orderBy(users.id).limit(200);
      if (!batch.length) break;
      for (const u of batch) {
        if (await notify({ userId: u.id, type: 'announcement', title: a.title, body: a.body, url: a.url, groupKey: 'announcement', dedupeKey: `announcement:${a.id}`, expiresAt: new Date(now.getTime() + 72 * 3600_000) }, now)) created++;
      }
      after = batch.at(-1)!.id;
    }
    await db.update(announcements).set({ dispatchedAt: now }).where(eq(announcements.id, a.id));
  }
  return { created };
}
