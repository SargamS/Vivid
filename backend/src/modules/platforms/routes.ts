import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { platformAccounts, platforms } from '../../db/schema.js';
import { createRouter } from '../../common/http.js';
import { badRequest, notFound } from '../../common/errors.js';
import { capabilities } from '../../integrations/adapters.js';
import { syncAccount } from './sync.js';

const { router, route } = createRouter('Platforms');
export const platformsRouter = router;
const platformParam = z.object({ platform: z.string().max(30) });

route({
  method: 'get', path: '/platforms', summary: 'Platform registry with what each integration can actually do',
  handler: async () => (await db.select().from(platforms).where(eq(platforms.enabled, true)).orderBy(asc(platforms.name)))
    .map(({ lastError, ...p }) => ({ ...p, healthy: !lastError, capabilities: capabilities(p.slug) })),
});

route({
  method: 'get', path: '/platform-accounts', summary: 'My linked platform handles', access: 'any',
  handler: async ({ auth }) => db.select().from(platformAccounts).where(eq(platformAccounts.userId, auth.userId)),
});

route({
  method: 'put', path: '/platform-accounts/:platform', summary: 'Link a public handle (used to read public submissions only)', access: 'web',
  params: platformParam, body: z.object({ handle: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/) }),
  handler: async ({ auth, params, body }) => {
    if (capabilities(params.platform).solvedSync.source === null) throw badRequest('Solved-status sync is not supported for this platform; mark problems manually');
    const [row] = await db.insert(platformAccounts).values({ userId: auth.userId, platform: params.platform, handle: body.handle })
      .onConflictDoUpdate({ target: [platformAccounts.userId, platformAccounts.platform], set: { handle: body.handle, lastSyncAt: null } }).returning();
    return row;
  },
});

route({
  method: 'delete', path: '/platform-accounts/:platform', summary: 'Unlink a handle', access: 'web', params: platformParam,
  handler: async ({ auth, params }) => {
    const r = await db.delete(platformAccounts).where(and(eq(platformAccounts.userId, auth.userId), eq(platformAccounts.platform, params.platform))).returning();
    if (!r.length) throw notFound('Linked account');
    return null;
  },
});

route({
  method: 'post', path: '/platform-accounts/:platform/sync', summary: 'Sync my solved problems now', access: 'web',
  params: platformParam, limit: { max: 4, minutes: 10 },
  handler: async ({ auth, params }) => syncAccount(auth.userId, params.platform),
});
