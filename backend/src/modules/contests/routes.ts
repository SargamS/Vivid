import { and, asc, desc, eq, gt, gte, ilike, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { contestBookmarks, contestParticipation, contests } from '../../db/schema.js';
import { createRouter, pageQuery, paged, uuidParam } from '../../common/http.js';
import { notFound } from '../../common/errors.js';

const { router, route } = createRouter('Contests');
export const contestsRouter = router;

export const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

export const withStatus = (c: typeof contests.$inferSelect, now = new Date()) => ({
  ...c,
  durationSeconds: (c.endsAt.getTime() - c.startsAt.getTime()) / 1000,
  status: c.cancelled ? 'cancelled' : now < c.startsAt ? 'upcoming' : now < c.endsAt ? 'ongoing' : 'completed',
});

route({
  method: 'get', path: '/contests', summary: 'List contests with filters and search',
  query: pageQuery.extend({
    platform: z.string().max(30).optional(),
    status: z.enum(['upcoming', 'ongoing', 'completed']).optional(),
    q: z.string().max(100).optional(),
    from: z.coerce.date().optional(), to: z.coerce.date().optional(),
  }),
  access: 'optional',
  handler: async ({ query, auth }) => {
    const now = new Date();
    const where: SQL[] = [eq(contests.cancelled, false)];
    if (query.platform) where.push(eq(contests.platform, query.platform));
    if (query.status === 'upcoming') where.push(gt(contests.startsAt, now));
    if (query.status === 'ongoing') where.push(lte(contests.startsAt, now), gt(contests.endsAt, now));
    if (query.status === 'completed') where.push(lte(contests.endsAt, now));
    if (query.q) where.push(ilike(contests.name, like(query.q)));
    if (query.from) where.push(gte(contests.startsAt, query.from));
    if (query.to) where.push(lte(contests.startsAt, query.to));
    const cond = and(...where);
    const rows = await db.select({ contest: contests, participated: contestParticipation.contestId })
      .from(contests).leftJoin(contestParticipation, and(eq(contestParticipation.contestId, contests.id), auth ? eq(contestParticipation.userId, auth.userId) : sql`false`))
      .where(cond).orderBy(query.status === 'completed' ? desc(contests.startsAt) : asc(contests.startsAt), asc(contests.id))
      .limit(query.limit).offset((query.page - 1) * query.limit);
    return paged(rows.map(({ contest, participated }) => ({ ...withStatus(contest, now), participated: !!participated })), query, await db.$count(contests, cond));
  },
});


route({
  method: 'get', path: '/contests/bookmarks', summary: 'List my bookmarked contest IDs', access: 'any',
  handler: async ({ auth }) => (await db.select({ contestId: contestBookmarks.contestId })
    .from(contestBookmarks).where(eq(contestBookmarks.userId, auth.userId))).map((row) => row.contestId),
});

route({
  method: 'put', path: '/contests/:id/bookmark', summary: 'Save or remove a contest bookmark', access: 'web',
  params: uuidParam, body: z.object({ bookmarked: z.boolean() }),
  handler: async ({ auth, params, body }) => {
    const [contest] = await db.select({ id: contests.id }).from(contests).where(eq(contests.id, params.id));
    if (!contest) throw notFound('Contest');
    if (body.bookmarked) {
      await db.insert(contestBookmarks).values({ userId: auth.userId, contestId: contest.id }).onConflictDoNothing();
    } else {
      await db.delete(contestBookmarks).where(and(
        eq(contestBookmarks.userId, auth.userId), eq(contestBookmarks.contestId, contest.id)));
    }
    return { contestId: contest.id, bookmarked: body.bookmarked };
  },
});

route({
  method: 'get', path: '/contests/:id', summary: 'One contest', params: uuidParam,
  handler: async ({ params }) => {
    const [c] = await db.select().from(contests).where(eq(contests.id, params.id));
    if (!c) throw notFound('Contest');
    return withStatus(c);
  },
});
