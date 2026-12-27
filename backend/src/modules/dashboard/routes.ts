import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { contests, notifications, potd, preferences, problems, progress } from '../../db/schema.js';
import { createRouter } from '../../common/http.js';
import { withStatus } from '../contests/routes.js';
import { potdRows, streaks } from '../potd/routes.js';

const { router, route } = createRouter('Dashboard');
export const dashboardRouter = router;

route({
  method: 'get', path: '/dashboard', summary: 'Upcoming and ongoing contests, today\'s POTD, streak and solve statistics', access: 'any',
  handler: async ({ auth }) => {
    const [pref] = await db.select().from(preferences).where(eq(preferences.userId, auth.userId));
    const now = new Date();
    const upcoming = await db.select().from(contests).where(and(eq(contests.cancelled, false), gt(contests.endsAt, now))).orderBy(asc(contests.startsAt)).limit(10);
    const solved = await db.select({ platform: problems.platform, difficulty: problems.difficulty, status: progress.status, n: sql<number>`count(*)::int` })
      .from(progress).innerJoin(problems, eq(problems.id, progress.problemId))
      .where(and(eq(progress.userId, auth.userId), isNotNull(progress.status)))
      .groupBy(problems.platform, problems.difficulty, progress.status);
    return {
      contests: upcoming.map((c) => withStatus(c, now)),
      // Daily problems roll over at 00:00 UTC.
      potd: await potdRows(eq(potd.day, now.toISOString().slice(0, 10)), 10),
      streak: await streaks(auth.userId, pref!.timezone),
      progress: solved,
      bookmarks: await db.$count(progress, and(eq(progress.userId, auth.userId), eq(progress.bookmarked, true))),
      unreadNotifications: await db.$count(notifications, and(eq(notifications.userId, auth.userId), isNull(notifications.readAt))),
    };
  },
});
