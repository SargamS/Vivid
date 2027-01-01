import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import yazl from 'yazl';
import { api, resetDatabase, signUp, tokenFrom } from './helpers.js';
import { db, pool } from '../src/db/client.js';
import { deliveries, notifications, problems, pushSubscriptions } from '../src/db/schema.js';
import { syncContests, syncProblems } from '../src/modules/platforms/sync.js';
import { contestAlerts, fireReminders } from '../src/modules/notifications/producers.js';
import { processDeliveries, senders, notify } from '../src/modules/notifications/engine.js';
import { pickDaily } from '../src/modules/potd/service.js';
import { runJob, JOBS } from '../src/modules/jobs/runner.js';
import { adapters, codeforces } from '../src/integrations/adapters.js';

type User = Awaited<ReturnType<typeof signUp>>;
let user: User, other: User, admin: User, root: User;

beforeAll(async () => {
  await resetDatabase();
  user = await signUp('user@example.test');
  other = await signUp('other@example.test');
  admin = await signUp('admin@example.test', 'ADMIN');
  root = await signUp('root@example.test', 'SUPER_ADMIN');
}, 120_000);
afterAll(async () => { await pool.end(); });

describe('database', () => {
  it('has RLS enabled on every table', async () => {
    const r = await db.execute(sql`select tablename from pg_tables where schemaname='public' and not rowsecurity`);
    expect(r.rows).toEqual([]);
  });
});

describe('auth and access control', () => {
  it('does not reveal whether an email exists', async () => {
    const r = await api().post('/api/v1/auth/register').send({ email: user.email, password: 'another-password-1', displayName: 'x' });
    expect(r.status).toBe(202);
    await api().post('/api/v1/auth/login').send({ email: user.email, password: 'another-password-1' }).expect(401);
  });
  it('enforces roles and CSRF origin', async () => {
    await api().get('/api/v1/users/me').expect(401);
    await api().get('/api/v1/admin/users').set(user.auth).expect(403);
    await api().get('/api/v1/admin/users').set(admin.auth).expect(200);
    await api().put(`/api/v1/admin/users/${user.id}/role`).set(admin.auth).send({ role: 'ADMIN' }).expect(403);
    await api().patch('/api/v1/users/me/profile').set('Cookie', user.cookie).send({ bio: 'x' }).expect(403);
    await api().patch('/api/v1/users/me/profile').set('Cookie', user.cookie).set('Origin', 'http://localhost:3000').send({ bio: 'x' }).expect(200);
  });
  it('resets a password once and revokes sessions', async () => {
    const u = await signUp('reset@example.test');
    await api().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(202);
    const token = tokenFrom(u.email);
    await api().post('/api/v1/auth/reset-password').send({ token, password: 'brand-new-password' }).expect(200);
    await api().post('/api/v1/auth/reset-password').send({ token, password: 'brand-new-password2' }).expect(400);
    await api().get('/api/v1/users/me').set(u.auth).expect(401);
  });
  it('suspends and deletes accounts', async () => {
    const u = await signUp('gone@example.test');
    await api().put(`/api/v1/admin/users/${u.id}/status`).set(admin.auth).send({ status: 'SUSPENDED' }).expect(200);
    await api().get('/api/v1/users/me').set(u.auth).expect(401);
    const d = await signUp('delete@example.test');
    await api().delete('/api/v1/users/me').set(d.auth).send({ confirm: 'DELETE', password: 'wrong' }).expect(400);
    await api().delete('/api/v1/users/me').set(d.auth).send({ confirm: 'DELETE', password: d.password }).expect(200);
    await api().post('/api/v1/auth/login').send({ email: d.email, password: d.password }).expect(401);
  });
});

describe('platforms, contests, problems, POTD', () => {
  const soon = () => Math.floor(Date.now() / 1000) + 50 * 60;
  it('syncs from the Codeforces API shape (mocked network) without duplicates', async () => {
    const start = soon();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('contest.list')
      ? { status: 'OK', result: [{ id: 1, name: 'Fixture Round', phase: 'BEFORE', durationSeconds: 7200, startTimeSeconds: start }] }
      : url.includes('problemset') ? { status: 'OK', result: { problems: [{ contestId: 1, index: 'A', name: 'Fixture Problem', rating: 900, tags: ['math'] }] } }
      : url.includes('problems.json') ? [] : {})));
    await syncContests(); await syncContests(); await syncProblems();
    vi.unstubAllGlobals();
    const r = await api().get('/api/v1/contests?status=upcoming&q=fixture').expect(200);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.meta.total).toBe(1);
  }, 30_000);
  it('offers backend profile sync for all eight coding platforms and stores fetched profile data', async () => {
    const platforms = (await api().get('/api/v1/platforms').expect(200)).body.data;
    const expected = ['leetcode', 'codeforces', 'codechef', 'atcoder', 'geeksforgeeks', 'hackerrank', 'topcoder', 'code360'];
    for (const slug of expected) {
      expect(platforms.find((p: any) => p.slug === slug)?.capabilities.profileSync.status).toBe('automatic');
      expect(adapters.some((adapter) => adapter.platforms.includes(slug) && typeof adapter.profile === 'function' && adapter.configured())).toBe(true);
    }

    await api().put('/api/v1/platform-accounts/codeforces').set(user.auth).send({ handle: 'tourist' }).expect(200);
    const profileSpy = vi.spyOn(codeforces, 'profile').mockResolvedValue({
      handle: 'tourist', displayName: 'Tourist', profileUrl: 'https://codeforces.com/profile/tourist',
      rating: 3900, maxRating: 4000, rank: 'legendary grandmaster', contestsParticipated: 200,
      source: 'test fixture', coverage: 'full',
    });
    const submissionsSpy = vi.spyOn(codeforces, 'submissions').mockResolvedValue([]);
    await api().post('/api/v1/platform-accounts/codeforces/sync').set(user.auth).expect(200);
    const status = (await api().get('/api/v1/platform-accounts/status').set(user.auth).expect(200)).body.data;
    expect(status.find((p: any) => p.platform === 'codeforces')?.profileData?.displayName).toBe('Tourist');
    expect(status.find((p: any) => p.platform === 'codeforces')?.profileSyncAt).toBeTruthy();
    profileSpy.mockRestore(); submissionsSpy.mockRestore();
  });

  it('records a source failure without losing data', async () => {
    const spy = vi.spyOn(codeforces, 'contests').mockRejectedValue(new Error('codeforces.com responded 503'));
    await expect(syncContests()).rejects.toThrow('503');
    spy.mockRestore();
    const r = await api().get('/api/v1/admin/integrations').set(admin.auth);
    expect(r.body.data.find((p: any) => p.slug === 'codeforces').lastError).toContain('503');
    expect((await api().get('/api/v1/contests')).body.meta.total).toBe(1);
  });
  it('picks a labelled daily problem, tracks progress, streaks and private problems', async () => {
    await pickDaily();
    const potd = (await api().get('/api/v1/potd').expect(200)).body.data;
    expect(potd[0].kind).toBe('vivid_pick');
    await api().put(`/api/v1/problems/${potd[0].problem.id}/progress`).set(user.auth).send({ status: 'SOLVED', bookmarked: true, notes: 'ok' }).expect(200);
    const dash = (await api().get('/api/v1/dashboard').set(user.auth).expect(200)).body.data;
    expect(dash.streak.current).toBe(1);
    expect(dash.bookmarks).toBe(1);
    const mine = await api().post('/api/v1/problems').set(user.auth).send({ platform: 'leetcode', title: 'Mine', url: 'https://leetcode.com/problems/x/' }).expect(201);
    await api().post('/api/v1/problems').set(user.auth).send({ platform: 'leetcode', title: 'Bad', url: 'https://evil.example/x' }).expect(400);
    await api().put(`/api/v1/problems/${mine.body.data.id}/progress`).set(other.auth).send({ status: 'SOLVED' }).expect(404);
    expect((await api().get('/api/v1/problems?platform=leetcode').set(other.auth)).body.meta.total).toBe(0);
    expect((await api().get('/api/v1/problems?status=SOLVED').set(user.auth)).body.meta.total).toBe(1);
  });
});

describe('calendar, reminders, notifications', () => {
  it('returns views, recurring events and round-trips ICS', async () => {
    const e = await api().post('/api/v1/calendar/events').set(user.auth).send({ title: 'Practice, daily; ok', startsAt: '2027-02-01T04:00:00Z', endsAt: '2027-02-01T05:00:00Z', rrule: 'FREQ=DAILY;COUNT=3' }).expect(201);
    const month = await api().get('/api/v1/calendar?view=month&date=2027-02-10&type=event').set(user.auth).expect(200);
    expect(month.body.data.items).toHaveLength(3);
    expect((await api().get('/api/v1/calendar?view=day&date=2027-02-02&type=event').set(user.auth)).body.data.items).toHaveLength(1);
    await api().get(`/api/v1/calendar/events/${e.body.data.id}`).set(other.auth).expect(404);
    const feed = await api().post('/api/v1/calendar/feed').set(user.auth).expect(200);
    const ics = await api().get(new URL(feed.body.data.url).pathname).expect(200);
    expect(ics.text).toContain('BEGIN:VCALENDAR');
    const imp = await api().post('/api/v1/calendar/import').set(other.auth).attach('file', Buffer.from(ics.text), 'a.ics').expect(200);
    expect(imp.body.data.imported).toBeGreaterThan(0);
    const again = await api().post('/api/v1/calendar/import').set(other.auth).attach('file', Buffer.from(ics.text), 'a.ics').expect(200);
    expect(again.body.data.imported).toBe(0);
  });
  it('sends one contest alert per offset, even when run repeatedly', async () => {
    await contestAlerts(); await contestAlerts();
    const r = await api().get('/api/v1/notifications?type=contest').set(user.auth);
    expect(r.body.meta.total).toBe(1); // 50 minutes out: only the closest passed offset (60)
    await contestAlerts(new Date(Date.now() + 40 * 60_000));
    expect((await api().get('/api/v1/notifications?type=contest').set(user.auth)).body.meta.total).toBe(2);
  });
  it('fires recurring reminders once per occurrence', async () => {
    const at = new Date(Date.now() + 60_000).toISOString();
    await api().post('/api/v1/reminders').set(user.auth).send({ title: 'Stretch', at, rrule: 'FREQ=DAILY' }).expect(201);
    const later = new Date(Date.now() + 120_000);
    expect((await fireReminders(later)).created).toBe(1);
    expect((await fireReminders(later)).created).toBe(0);
    const [r] = (await api().get('/api/v1/reminders').set(user.auth)).body.data;
    expect(Date.parse(r.nextFireAt)).toBeGreaterThan(later.getTime());
  });
  it('retries failed push delivery and drops dead subscriptions', async () => {
    await api().post('/api/v1/notifications/push/subscriptions').set(user.auth).send({ endpoint: 'https://internal.example/x', keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) } }).expect(400);
    await api().post('/api/v1/notifications/push/subscriptions').set(user.auth).send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) } }).expect(201);
    await db.delete(deliveries);
    const n = await notify({ userId: user.id, type: 'reminder', title: 't', dedupeKey: 'retry-test' });
    expect(await notify({ userId: user.id, type: 'reminder', title: 't', dedupeKey: 'retry-test' })).toBeNull();
    const spy = vi.spyOn(senders, 'web_push').mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }));
    expect(await processDeliveries()).toEqual({ sent: 0, failed: 1 });
    expect((await db.select().from(deliveries).where(eq(deliveries.notificationId, n!.id)))[0]!.status).toBe('pending');
    await processDeliveries(new Date(Date.now() + 3 * 60_000));
    expect(await db.select().from(pushSubscriptions)).toEqual([]);
    spy.mockRestore();
    await api().post('/api/v1/notifications/read').set(user.auth).send({ all: true }).expect(200);
    expect((await api().get('/api/v1/notifications/unread-count').set(user.auth)).body.data.count).toBe(0);
    await api().get('/api/v1/notifications/groups').set(user.auth).expect(200);
  });
  it('delivers admin announcements once', async () => {
    await api().post('/api/v1/admin/announcements').set(admin.auth).send({ title: 'Hello', body: 'World' }).expect(201);
    await runJob('announcements', true); await runJob('announcements', true);
    expect((await api().get('/api/v1/notifications?type=announcement').set(user.auth)).body.meta.total).toBe(1);
  });
});

describe('themes', () => {
  it('searches, previews, applies and favourites presets', async () => {
    const r = await api().get('/api/v1/themes?category=cosmos-neon&limit=100').expect(200);
    expect(r.body.meta.total).toBe(6);
    const id = r.body.data[0].id;
    const svg = await api().get(`/api/v1/themes/${id}/preview.svg`).buffer(true).expect(200);
    expect(Buffer.from(svg.body).toString()).toContain('<svg');
    await api().post(`/api/v1/themes/${id}/apply`).set(user.auth).send({}).expect(200);
    await api().post(`/api/v1/themes/${id}/apply`).set(user.auth).send({ platform: 'codeforces' }).expect(200);
    await api().put(`/api/v1/themes/${id}/favorite`).set(user.auth).expect(200);
    expect((await api().get('/api/v1/themes/recent').set(user.auth)).body.data).toHaveLength(1);
    expect((await api().get('/api/v1/themes/popular')).body.data[0].popularity).toBe(1);
  });
  it('versions, shares, reviews and protects custom themes', async () => {
    const preset = (await api().get('/api/v1/themes?q=paper')).body.data[0];
    const copy = (await api().post(`/api/v1/themes/${preset.id}/duplicate`).set(user.auth).send({ name: 'Mine' }).expect(201)).body.data;
    await api().get(`/api/v1/themes/${copy.id}`).set(other.auth).expect(404);
    await api().patch(`/api/v1/themes/${preset.id}`).set(user.auth).send({ name: 'hijack' }).expect(404);
    const tokens = { ...copy.tokens, mode: 'dark' };
    expect((await api().patch(`/api/v1/themes/${copy.id}`).set(user.auth).send({ tokens }).expect(200)).body.data.version).toBe(2);
    expect((await api().post(`/api/v1/themes/${copy.id}/versions/1/restore`).set(user.auth).expect(200)).body.data.version).toBe(3);
    const share = (await api().put(`/api/v1/themes/${copy.id}/visibility`).set(user.auth).send({ visibility: 'public' }).expect(200)).body.data;
    await api().get(`/api/v1/themes/${copy.id}`).set(other.auth).expect(404);
    const slug = share.shareUrl.split('/').pop();
    await api().get(`/api/v1/themes/shared/${slug}`).expect(200);
    await api().post(`/api/v1/themes/shared/${slug}/copy`).set(other.auth).expect(201);
    await api().post(`/api/v1/admin/themes/${copy.id}/review`).set(admin.auth).send({ decision: 'approved', version: 3 }).expect(200);
    await api().get(`/api/v1/themes/${copy.id}`).set(other.auth).expect(200);
    const exported = JSON.parse((await api().get(`/api/v1/themes/${copy.id}/export`).set(user.auth).expect(200)).text);
    await api().post('/api/v1/themes/import').set(other.auth).send(exported).expect(201);
  });
  it('accepts only real images and only your own as backgrounds', async () => {
    await api().post('/api/v1/assets').set(user.auth).attach('file', Buffer.from('<svg/>'), 'x.png').expect(400);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const a = (await api().post('/api/v1/assets').set(user.auth).attach('file', png, 'x.png').expect(201)).body.data;
    const preset = (await api().get('/api/v1/themes?q=slate')).body.data[0];
    const t = (await api().get(`/api/v1/themes/${preset.id}`)).body.data.tokens;
    const body = { name: 'Img', category: 'nature-earth', tokens: { ...t, background: { ...t.background, type: 'image', imageAssetId: a.id } } };
    await api().post('/api/v1/themes').set(other.auth).send(body).expect(400);
    await api().post('/api/v1/themes').set(user.auth).send(body).expect(201);
    await api().delete(`/api/v1/assets/${a.id}`).set(user.auth).expect(409);
  });
});

const zip = (files: Record<string, string>) => new Promise<Buffer>((resolve) => {
  const z = new yazl.ZipFile();
  for (const [n, c] of Object.entries(files)) z.addBuffer(Buffer.from(c), n);
  z.end();
  const parts: Buffer[] = [];
  z.outputStream.on('data', (d: Buffer) => parts.push(d)).on('end', () => resolve(Buffer.concat(parts)));
});

describe('extension', () => {
  it('publishes a release, serves a verifiable download, pairs, syncs and revokes', async () => {
    expect((await api().get('/api/v1/extension/install-info')).body.data.available).toBe(false);
    const file = await zip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'VIVID', version: '1.2.0' }) });
    await api().post('/api/v1/admin/releases').set(admin.auth).field('version', '1.2.0').attach('file', file, 'e.zip').expect(403);
    await api().post('/api/v1/admin/releases').set(root.auth).field('version', '1.3.0').attach('file', file, 'e.zip').expect(400);
    const created = (await api().post('/api/v1/admin/releases').set(root.auth).field('version', '1.2.0').attach('file', file, 'e.zip').expect(201)).body.data;
    await api().get('/api/v1/extension/releases/1.2.0/download').expect(404);
    await api().put('/api/v1/admin/releases/1.2.0/published').set(root.auth).send({ published: true }).expect(200);
    const dl = await api().get('/api/v1/extension/releases/1.2.0/download').buffer(true).parse((res, cb) => { const p: Buffer[] = []; res.on('data', (d) => p.push(d)); res.on('end', () => cb(null, Buffer.concat(p))); }).expect(200);
    expect(dl.headers['x-checksum-sha256']).toBe(created.sha256);
    expect(Buffer.compare(dl.body, file)).toBe(0);
    expect((await api().get('/api/v1/extension/version-check?version=1.0.0')).body.data.updateAvailable).toBe(true);

    const { code } = (await api().post('/api/v1/extension/pairing-code').set(user.auth).expect(200)).body.data;
    const pair = { code, installId: 'install-0001', name: 'Laptop', extensionVersion: '1.0.0' };
    const paired = (await api().post('/api/v1/extension/pair').send(pair).expect(201)).body.data;
    await api().post('/api/v1/extension/pair').send(pair).expect(400);
    const ext = { Authorization: `Bearer ${paired.token}` };
    const sync = await api().get('/api/v1/extension/sync?version=1.0.0').set(ext).expect(200);
    expect(sync.body.data.themes.global.tokens).toBeDefined();
    expect(sync.body.data.themes.perPlatform.codeforces).toBeDefined();
    expect(sync.body.data.platforms).toHaveLength(6);
    await api().get('/api/v1/extension/sync?version=1.0.0').set(ext).set('If-None-Match', sync.headers.etag!).expect(304);
    await api().get('/api/v1/admin/users').set(ext).expect(403);
    await api().delete('/api/v1/users/me').set(ext).send({ confirm: 'DELETE' }).expect(403);
    await api().post('/api/v1/notifications/connected').set(ext).send({ platform: 'codeforces', externalId: '1', title: 't', url: 'https://codeforces.com/x' }).expect(403);
    await runJob('release-check', true);
    expect((await api().get('/api/v1/notifications?type=extension').set(ext)).body.meta.total).toBe(1);
    await api().delete(`/api/v1/extension/devices/${paired.deviceId}`).set(user.auth).expect(200);
    await api().get('/api/v1/extension/sync?version=1.0.0').set(ext).expect(401);
  });
});

describe('jobs, admin and docs', () => {
  it('locks jobs by due time and protects the cron endpoint', async () => {
    expect((await runJob('cleanup', true)).ran).toBe(true);
    expect((await runJob('cleanup')).ran).toBe(false);
    await api().post('/internal/jobs/tick').expect(401);
    expect(Object.keys(JOBS).length).toBeGreaterThan(8);
  });
  it('serves every admin read endpoint', async () => {
    for (const p of ['users', 'themes/submissions', 'integrations', 'releases', 'announcements', 'jobs', 'analytics', 'audit-logs', 'health', 'settings']) {
      await api().get(`/api/v1/admin/${p}`).set(admin.auth).expect(200);
    }
  });
  it('documents the API', async () => {
    const doc = (await api().get('/openapi.json').expect(200)).body;
    expect(Object.keys(doc.paths).length).toBeGreaterThan(60);
  });
});
