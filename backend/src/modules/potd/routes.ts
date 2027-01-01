import { and, arrayContains, asc, desc, eq, gte, ilike, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { db } from '../../db/client.js';
import { activityDays, platforms, potd, preferences, problems, progress } from '../../db/schema.js';
import { createRouter, pageQuery, paged, uuidParam } from '../../common/http.js';
import { badRequest, notFound } from '../../common/errors.js';
import { sha256 } from '../../common/crypto.js';
import { hostAllowed } from '../../integrations/adapters.js';
import { like } from '../contests/routes.js';

const { router, route } = createRouter('Problems & POTD');
export const problemsRouter = router;
const day = z.iso.date();

export const visibleTo = (userId?: string) => (userId ? or(isNull(problems.ownerId), eq(problems.ownerId, userId))! : isNull(problems.ownerId));

export const potdRows = (cond: SQL | undefined, limit: number, offset = 0) => db
  .select({ id: potd.id, day: potd.day, kind: potd.kind, platform: potd.platform, problem: problems })
  .from(potd).innerJoin(problems, eq(problems.id, potd.problemId)).where(cond)
  .orderBy(desc(potd.day), asc(potd.platform)).limit(limit).offset(offset);

route({
  method: 'get', path: '/potd', summary: "Problems of the day with signed-in user solved status", access: 'optional',
  query: z.object({ date: day.optional(), platform: z.string().max(30).optional() }),
  handler: async ({ query, auth }) => {
    const cond = and(eq(potd.day, query.date ?? new Date().toISOString().slice(0, 10)),
      query.platform ? eq(potd.platform, query.platform) : undefined);
    const join = and(eq(progress.problemId, problems.id), auth ? eq(progress.userId, auth.userId) : sql`false`);
    return db.select({ id: potd.id, day: potd.day, kind: potd.kind, platform: potd.platform, problem: problems,
      progress: { status: progress.status, solvedAt: progress.solvedAt, updatedAt: progress.updatedAt, notes: progress.notes, bookmarked: progress.bookmarked } })
      .from(potd).innerJoin(problems, eq(problems.id, potd.problemId)).leftJoin(progress, join)
      .where(cond).orderBy(asc(potd.platform)).limit(20);
  },
});

route({
  method: 'get', path: '/potd/history', summary: 'POTD history',
  query: pageQuery.extend({ platform: z.string().max(30).optional(), from: day.optional(), to: day.optional() }),
  handler: async ({ query }) => {
    const cond = and(
      query.platform ? eq(potd.platform, query.platform) : undefined,
      query.from ? gte(potd.day, query.from) : undefined,
      lte(potd.day, query.to ?? new Date().toISOString().slice(0, 10)));
    return paged(await potdRows(cond, query.limit, (query.page - 1) * query.limit), query, await db.$count(potd, cond));
  },
});

route({
  method: 'get', path: '/problems', summary: 'Search problems (includes my status when signed in)', access: 'optional',
  query: pageQuery.extend({
    platform: z.string().max(30).optional(), difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(),
    tag: z.string().max(60).optional(), q: z.string().max(100).optional(),
    minRating: z.coerce.number().int().optional(), maxRating: z.coerce.number().int().optional(),
    status: z.enum(['SOLVED', 'ATTEMPTED']).optional(), bookmarked: z.enum(['true']).optional(),
  }),
  handler: async ({ query, auth }) => {
    if ((query.status || query.bookmarked) && !auth) throw badRequest('Sign in to filter by your progress');
    const cond = and(
      visibleTo(auth?.userId),
      query.platform ? eq(problems.platform, query.platform) : undefined,
      query.difficulty ? eq(problems.difficulty, query.difficulty) : undefined,
      query.tag ? arrayContains(problems.tags, [query.tag]) : undefined,
      query.q ? ilike(problems.title, like(query.q)) : undefined,
      query.minRating !== undefined ? gte(problems.rating, query.minRating) : undefined,
      query.maxRating !== undefined ? lte(problems.rating, query.maxRating) : undefined,
      query.status ? eq(progress.status, query.status) : undefined,
      query.bookmarked ? eq(progress.bookmarked, true) : undefined);
    const join = and(eq(progress.problemId, problems.id), auth ? eq(progress.userId, auth.userId) : sql`false`);
    const rows = await db.select({ problem: problems, progress }).from(problems).leftJoin(progress, join)
      .where(cond).orderBy(asc(problems.platform), asc(problems.externalId)).limit(query.limit).offset((query.page - 1) * query.limit);
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(problems).leftJoin(progress, join).where(cond);
    return paged(rows, query, c!.n);
  },
});

route({
  method: 'post', path: '/problems', summary: 'Track a problem of my own (for platforms without a catalogue)', access: 'any', status: 201,
  body: z.object({ platform: z.string().max(30), title: z.string().trim().min(1).max(200), url: z.url().max(500), difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(), tags: z.array(z.string().max(60)).max(10).default([]) }),
  handler: async ({ auth, body }) => {
    const [pl] = await db.select().from(platforms).where(eq(platforms.slug, body.platform));
    if (!pl || !hostAllowed(body.url, pl.hosts)) throw badRequest('URL must be an https link on that platform');
    const [row] = await db.insert(problems).values({ ...body, externalId: `u:${auth.userId}:${sha256(body.url).slice(0, 24)}`, source: 'user', ownerId: auth.userId }).returning();
    return row;
  },
});

route({
  method: 'put', path: '/problems/:id/progress', summary: 'Set status, bookmark and notes', access: 'any', params: uuidParam,
  body: z.strictObject({ status: z.enum(['SOLVED', 'ATTEMPTED']).nullable(), bookmarked: z.boolean(), notes: z.string().max(5000).nullable() }).partial(),
  handler: async ({ auth, params, body }) => {
    const [p] = await db.select({ id: problems.id }).from(problems).where(and(eq(problems.id, params.id), visibleTo(auth.userId)));
    if (!p) throw notFound('Problem');
    const [prev] = await db.select().from(progress).where(and(eq(progress.userId, auth.userId), eq(progress.problemId, p.id)));
    const newlySolved = body.status === 'SOLVED' && prev?.status !== 'SOLVED';
    const values = { ...body, ...(newlySolved ? { solvedAt: new Date() } : body.status !== undefined && body.status !== 'SOLVED' ? { solvedAt: null } : {}), updatedAt: new Date() };
    const [row] = await db.insert(progress).values({ userId: auth.userId, problemId: p.id, ...values })
      .onConflictDoUpdate({ target: [progress.userId, progress.problemId], set: values }).returning();
    if (newlySolved) {
      const [pref] = await db.select({ tz: preferences.timezone }).from(preferences).where(eq(preferences.userId, auth.userId));
      await db.insert(activityDays).values({ userId: auth.userId, day: DateTime.now().setZone(pref!.tz).toISODate()! }).onConflictDoNothing();
    }
    return row;
  },
});

export async function streaks(userId: string, zone: string) {
  const rows = await db.select({ day: activityDays.day }).from(activityDays).where(eq(activityDays.userId, userId)).orderBy(asc(activityDays.day));
  let longest = 0, run = 0;
  let prev: DateTime | null = null;
  for (const { day: d } of rows) {
    const cur: DateTime = DateTime.fromISO(d, { zone: 'UTC' });
    run = prev && cur.diff(prev, 'days').days === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = cur;
  }
  const today = DateTime.fromISO(DateTime.now().setZone(zone).toISODate()!, { zone: 'UTC' });
  // A streak stays alive until the end of the day after the last solve.
  const current = prev && today.diff(prev, 'days').days <= 1 ? run : 0;
  return { current, longest, activeDays: rows.length, lastActiveDay: rows.at(-1)?.day ?? null };
}
