import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import multer from 'multer';
import { db, pool } from '../../db/client.js';
import {
  announcements, auditLogs, contests, deliveries, extensionDevices, jobRuns, jobState, platforms, potd, problems, profiles,
  releases, sessions, systemSettings, themeCategories, themes, users,
} from '../../db/schema.js';
import { createRouter, pageQuery, paged, uuidParam, type Auth } from '../../common/http.js';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import { sha256 } from '../../common/crypto.js';
import { mailEnabled } from '../../common/mail.js';
import { capabilities, hostAllowed } from '../../integrations/adapters.js';
import { like } from '../contests/routes.js';
import { upsertContests, upsertProblems } from '../platforms/sync.js';
import { pushEnabled } from '../notifications/engine.js';
import { readManifest, semver } from '../extension/releases.js';
import { JOBS, runJob } from '../jobs/runner.js';

const { router, route } = createRouter('Admin');
export const adminRouter = router;

const audit = (auth: Auth, action: string, target?: string, detail?: unknown) =>
  db.insert(auditLogs).values({ actorId: auth.userId, action, target, detail });
const one = <T>(rows: T[], what: string): T => { if (!rows[0]) throw notFound(what); return rows[0]; };
const platformRow = async (slug: string) => one(await db.select().from(platforms).where(eq(platforms.slug, slug)), 'Platform');

// ---- Users ----
route({
  method: 'get', path: '/admin/users', summary: 'Search users', access: 'admin', query: pageQuery.extend({ q: z.string().max(100).optional() }),
  handler: async ({ query }) => {
    const cond = query.q ? or(ilike(users.email, like(query.q)), ilike(profiles.displayName, like(query.q))) : undefined;
    const rows = await db.select({ id: users.id, email: users.email, displayName: profiles.displayName, role: users.role, status: users.status, createdAt: users.createdAt, lastLoginAt: users.lastLoginAt })
      .from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(cond).orderBy(desc(users.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit);
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(cond);
    return paged(rows, query, c!.n);
  },
});
route({
  method: 'put', path: '/admin/users/:id/role', summary: 'Change a role', access: 'super', params: uuidParam,
  body: z.object({ role: z.enum(['USER', 'ADMIN', 'SUPER_ADMIN']) }),
  handler: async ({ auth, params, body }) => {
    if (params.id === auth.userId) throw forbidden('You cannot change your own role');
    const u = one(await db.update(users).set({ role: body.role }).where(eq(users.id, params.id)).returning({ id: users.id, role: users.role }), 'User');
    await audit(auth, 'user.role', params.id, body);
    return u;
  },
});
route({
  method: 'put', path: '/admin/users/:id/status', summary: 'Suspend or reactivate', access: 'admin', params: uuidParam,
  body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().max(500).optional() }),
  handler: async ({ auth, params, body }) => {
    const target = one(await db.select().from(users).where(eq(users.id, params.id)), 'User');
    if (target.id === auth.userId) throw forbidden('You cannot suspend yourself');
    if (target.role !== 'USER' && auth.role !== 'SUPER_ADMIN') throw forbidden('Only a super admin can manage admins');
    await db.update(users).set({ status: body.status }).where(eq(users.id, target.id));
    if (body.status === 'SUSPENDED') await db.delete(sessions).where(eq(sessions.userId, target.id));
    await audit(auth, 'user.status', target.id, body);
    return { id: target.id, status: body.status };
  },
});

// ---- Themes ----
route({
  method: 'get', path: '/admin/themes/submissions', summary: 'Themes waiting for review', access: 'admin',
  handler: async () => db.select().from(themes).where(eq(themes.reviewStatus, 'pending')).orderBy(asc(themes.updatedAt)).limit(100),
});
route({
  method: 'post', path: '/admin/themes/:id/review', summary: 'Approve or reject a submission', access: 'admin', params: uuidParam,
  body: z.object({ decision: z.enum(['approved', 'rejected']), version: z.number().int().min(1) }),
  handler: async ({ auth, params, body }) => {
    // Matching the version stops an edit made during review from being approved unseen.
    const r = await db.update(themes).set({ reviewStatus: body.decision })
      .where(and(eq(themes.id, params.id), eq(themes.reviewStatus, 'pending'), eq(themes.currentVersion, body.version))).returning();
    if (!r.length) throw conflict('Not pending, or the theme changed since you looked at it');
    await audit(auth, `theme.${body.decision}`, params.id, { version: body.version });
    return r[0];
  },
});
route({
  method: 'delete', path: '/admin/themes/:id', summary: 'Remove a user theme', access: 'admin', params: uuidParam,
  handler: async ({ auth, params }) => {
    one(await db.delete(themes).where(and(eq(themes.id, params.id), eq(themes.isPreset, false))).returning(), 'User theme');
    await audit(auth, 'theme.delete', params.id);
    return null;
  },
});
route({
  method: 'put', path: '/admin/theme-categories/:slug', summary: 'Create or update a category', access: 'admin',
  params: z.object({ slug: z.string().regex(/^[a-z0-9-]{2,60}$/) }), body: z.object({ name: z.string().min(1).max(60), position: z.number().int().default(0) }),
  handler: async ({ auth, params, body }) => {
    const [c] = await db.insert(themeCategories).values({ ...params, ...body }).onConflictDoUpdate({ target: themeCategories.slug, set: body }).returning();
    await audit(auth, 'category.upsert', params.slug, body);
    return c;
  },
});
route({
  method: 'delete', path: '/admin/theme-categories/:slug', summary: 'Delete an unused category', access: 'admin', params: z.object({ slug: z.string() }),
  handler: async ({ auth, params }) => {
    if (await db.$count(themes, eq(themes.category, params.slug))) throw conflict('Category still has themes');
    one(await db.delete(themeCategories).where(eq(themeCategories.slug, params.slug)).returning(), 'Category');
    await audit(auth, 'category.delete', params.slug);
    return null;
  },
});

// ---- Platforms, contests, problems, POTD ----
route({
  method: 'get', path: '/admin/integrations', summary: 'Integration status and latest failures', access: 'admin',
  handler: async () => (await db.select().from(platforms).orderBy(platforms.slug)).map((p) => ({ ...p, capabilities: capabilities(p.slug) })),
});
route({
  method: 'patch', path: '/admin/platforms/:slug', summary: 'Enable, disable or set compatibility', access: 'admin', params: z.object({ slug: z.string() }),
  body: z.strictObject({ enabled: z.boolean(), themingSupported: z.boolean(), minExtensionVersion: z.string().regex(semver) }).partial(),
  handler: async ({ auth, params, body }) => {
    const p = one(await db.update(platforms).set(body).where(eq(platforms.slug, params.slug)).returning(), 'Platform');
    await audit(auth, 'platform.update', params.slug, body);
    return p;
  },
});

const contestBody = z.object({ platform: z.string(), externalId: z.string().min(1).max(100), name: z.string().min(1).max(300), url: z.url(), startsAt: z.coerce.date(), endsAt: z.coerce.date() });
route({
  method: 'post', path: '/admin/contests', summary: 'Add or correct a contest by hand', access: 'admin', body: contestBody, status: 201,
  handler: async ({ auth, body }) => {
    const p = await platformRow(body.platform);
    if (!hostAllowed(body.url, p.hosts)) throw badRequest('URL must be on the platform');
    if (body.endsAt <= body.startsAt) throw badRequest('endsAt must be after startsAt');
    await upsertContests([body], 'manual');
    await audit(auth, 'contest.upsert', `${body.platform}:${body.externalId}`);
    return one(await db.select().from(contests).where(and(eq(contests.platform, body.platform), eq(contests.externalId, body.externalId))), 'Contest');
  },
});
route({
  method: 'delete', path: '/admin/contests/:id', summary: 'Delete a contest', access: 'admin', params: uuidParam,
  handler: async ({ auth, params }) => { one(await db.delete(contests).where(eq(contests.id, params.id)).returning(), 'Contest'); await audit(auth, 'contest.delete', params.id); return null; },
});
route({
  method: 'post', path: '/admin/problems/import', summary: 'Bulk add real problems for platforms without a feed', access: 'admin',
  body: z.object({ problems: z.array(z.object({ platform: z.string(), externalId: z.string().min(1).max(100), title: z.string().min(1).max(300), url: z.url(), difficulty: z.enum(['Easy', 'Medium', 'Hard']).nullable().default(null), rating: z.number().int().nullable().default(null), tags: z.array(z.string().max(60)).max(15).default([]) })).min(1).max(500) }),
  handler: async ({ auth, body }) => {
    const hosts = new Map((await db.select().from(platforms)).map((p) => [p.slug, p.hosts]));
    const bad = body.problems.filter((p) => !hosts.has(p.platform) || !hostAllowed(p.url, hosts.get(p.platform)!));
    if (bad.length) throw badRequest('Every URL must be on its platform', bad.map((p) => p.externalId));
    const imported = await upsertProblems(body.problems, 'manual');
    await audit(auth, 'problem.import', undefined, { imported });
    return { imported };
  },
});
route({
  method: 'put', path: '/admin/potd', summary: 'Set the official POTD for a platform and date', access: 'admin',
  body: z.object({ platform: z.string(), day: z.iso.date(), problemId: z.uuid() }),
  handler: async ({ auth, body }) => {
    one(await db.select().from(problems).where(and(eq(problems.id, body.problemId), eq(problems.platform, body.platform), sql`${problems.ownerId} IS NULL`)), 'Catalogue problem');
    const v = { ...body, kind: 'official' };
    const [row] = await db.insert(potd).values(v).onConflictDoUpdate({ target: [potd.platform, potd.day], set: v }).returning();
    await audit(auth, 'potd.set', `${body.platform}:${body.day}`, body);
    return row;
  },
});
route({
  method: 'delete', path: '/admin/potd/:id', summary: 'Remove a POTD entry', access: 'admin', params: uuidParam,
  handler: async ({ auth, params }) => { one(await db.delete(potd).where(eq(potd.id, params.id)).returning(), 'POTD'); await audit(auth, 'potd.delete', params.id); return null; },
});

// ---- Extension releases ----
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const releaseCols = { version: releases.version, channel: releases.channel, published: releases.published, sha256: releases.sha256, size: releases.size, webStoreUrl: releases.webStoreUrl, createdAt: releases.createdAt };
route({
  method: 'get', path: '/admin/releases', summary: 'All releases', access: 'admin',
  handler: async () => db.select(releaseCols).from(releases).orderBy(desc(releases.createdAt)),
});
route({
  method: 'post', path: '/admin/releases', summary: 'Create a draft release (multipart: fields plus optional "file" zip)', access: 'super', status: 201,
  before: [upload.single('file')],
  body: z.object({ version: z.string().regex(semver), channel: z.enum(['stable', 'beta']).default('stable'), notes: z.string().max(5000).default(''), minChromeVersion: z.string().max(20).default('116'), webStoreUrl: z.url().refine((u) => hostAllowed(u, ['chromewebstore.google.com']), 'Must be a Chrome Web Store URL').optional() }),
  handler: async ({ auth, body, req }) => {
    const file = req.file?.buffer;
    if (!file && !body.webStoreUrl) throw badRequest('Provide a zip file or a webStoreUrl');
    if (file) {
      const m = await readManifest(file);
      if (m.manifest_version !== 3) throw badRequest('The extension must use Manifest V3');
      if (m.version !== body.version) throw badRequest(`manifest.json version ${m.version} does not match ${body.version}`);
    }
    await db.insert(releases).values({ ...body, file, sha256: file ? sha256(file) : null, size: file?.length });
    await audit(auth, 'release.create', body.version);
    return { version: body.version, sha256: file ? sha256(file) : null };
  },
});
route({
  method: 'put', path: '/admin/releases/:version/published', summary: 'Publish or withdraw a release', access: 'super',
  params: z.object({ version: z.string() }), body: z.object({ published: z.boolean() }),
  handler: async ({ auth, params, body }) => {
    const r = one(await db.update(releases).set({ published: body.published, publishedAt: body.published ? new Date() : null }).where(eq(releases.version, params.version)).returning(releaseCols), 'Release');
    await audit(auth, 'release.publish', params.version, body);
    return r;
  },
});

// ---- Announcements ----
route({
  method: 'get', path: '/admin/announcements', summary: 'Past announcements', access: 'admin',
  handler: async () => db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(100),
});
route({
  method: 'post', path: '/admin/announcements', summary: 'Send an announcement to all opted-in users', access: 'admin', status: 201,
  body: z.object({ title: z.string().min(1).max(150), body: z.string().min(1).max(2000), url: z.url({ protocol: /^https$/ }).optional() }),
  handler: async ({ auth, body }) => {
    const [a] = await db.insert(announcements).values({ ...body, createdBy: auth.userId }).returning();
    await audit(auth, 'announcement.create', a!.id);
    return a;
  },
});

// ---- Operations ----
route({
  method: 'get', path: '/admin/jobs', summary: 'Scheduled jobs and recent runs', access: 'admin',
  handler: async () => ({
    jobs: Object.entries(JOBS).map(([name, j]) => ({ name, everyMinutes: j.everyMinutes })),
    state: await db.select().from(jobState),
    recent: await db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(100),
  }),
});
route({
  method: 'post', path: '/admin/jobs/:name/run', summary: 'Run a job now', access: 'admin', params: z.object({ name: z.string() }),
  handler: async ({ auth, params }) => {
    if (!Object.hasOwn(JOBS, params.name)) throw notFound('Job');
    await audit(auth, 'job.run', params.name);
    return runJob(params.name, true);
  },
});
route({
  method: 'get', path: '/admin/analytics', summary: 'Totals', access: 'admin',
  handler: async () => ({
    users: await db.$count(users), verifiedUsers: await db.$count(users, sql`${users.emailVerifiedAt} IS NOT NULL`),
    newUsers7d: await db.$count(users, sql`${users.createdAt} > now() - interval '7 days'`),
    activeDevices7d: await db.$count(extensionDevices, sql`${extensionDevices.lastSyncAt} > now() - interval '7 days'`),
    themes: await db.$count(themes), pendingThemes: await db.$count(themes, eq(themes.reviewStatus, 'pending')),
    contests: await db.$count(contests), problems: await db.$count(problems),
    deliveries: await db.select({ status: deliveries.status, n: sql<number>`count(*)::int` }).from(deliveries).groupBy(deliveries.status),
  }),
});
route({
  method: 'get', path: '/admin/audit-logs', summary: 'Audit trail', access: 'admin', query: pageQuery,
  handler: async ({ query }) => paged(await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit), query, await db.$count(auditLogs)),
});
route({
  method: 'get', path: '/admin/health', summary: 'System health', access: 'admin',
  handler: async () => {
    const started = Date.now();
    await pool.query('select 1');
    return {
      databaseMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()), mail: mailEnabled, webPush: pushEnabled,
      failingJobs: await db.select().from(jobState).where(sql`${jobState.failures} > 0`),
    };
  },
});
route({
  method: 'get', path: '/admin/settings', summary: 'System settings', access: 'admin',
  handler: async () => db.select().from(systemSettings),
});
route({
  method: 'put', path: '/admin/settings/registration_open', summary: 'Open or close sign-ups', access: 'super', body: z.object({ value: z.boolean() }),
  handler: async ({ auth, body }) => {
    const v = { key: 'registration_open', value: body.value };
    await db.insert(systemSettings).values(v).onConflictDoUpdate({ target: systemSettings.key, set: { value: body.value, updatedAt: new Date() } });
    await audit(auth, 'setting.update', v.key, body);
    return v;
  },
});
