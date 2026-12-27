import { and, asc, desc, eq, gt, gte, ilike, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { contests } from '../../db/schema.js';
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
  handler: async ({ query }) => {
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
    const rows = await db.select().from(contests).where(cond)
      .orderBy(query.status === 'completed' ? desc(contests.startsAt) : asc(contests.startsAt), asc(contests.id))
      .limit(query.limit).offset((query.page - 1) * query.limit);
    return paged(rows.map((c) => withStatus(c, now)), query, await db.$count(contests, cond));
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
