import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { db } from '../../db/client.js';
import { extensionDevices, platforms, preferences, releases, sessions, syncLogs, themeFavorites, themes } from '../../db/schema.js';
import { createRouter, uuidParam } from '../../common/http.js';
import { badRequest, notFound } from '../../common/errors.js';
import { sha256 } from '../../common/crypto.js';
import { afterQuietHours } from '../../common/time.js';
import { consumeToken, createSession, issueToken } from '../auth/service.js';
import { activeThemes, withTokens } from '../themes/service.js';
import { compareVersions, describeRelease, latestRelease, publishedReleases, semver } from './releases.js';

const { router, route } = createRouter('Extension');
export const extensionRouter = router;
const version = z.string().regex(semver, 'Use x.y.z');
const channel = z.enum(['stable', 'beta']).default('stable');

// ---- Public download flow (the website's Themes tab) ----
route({
  method: 'get', path: '/extension/install-info', summary: 'Everything the Themes tab needs for its install button',
  handler: async () => {
    const r = await latestRelease();
    if (!r) return { available: false, release: null, steps: [], message: 'No extension release has been published yet.' };
    const release = describeRelease(r);
    return {
      available: true, release,
      steps: release.installMethod === 'chrome_web_store'
        ? ['Open the Chrome Web Store listing.', 'Choose "Add to Chrome" and confirm.', 'In VIVID, create a pairing code and enter it in the extension.']
        : ['Download the zip and check its SHA-256 matches the value shown.', 'Unzip it into a folder you will keep.',
          'Open chrome://extensions and turn on Developer mode.', 'Choose "Load unpacked" and select the folder.',
          'In VIVID, create a pairing code and enter it in the extension.'],
      note: release.installMethod === 'manual_unpacked'
        ? 'Manual installs are meant for testing and do not update automatically. Chrome does not allow websites to install extensions.' : undefined,
    };
  },
});
route({
  method: 'get', path: '/extension/releases', summary: 'Published releases and notes', query: z.object({ channel }),
  handler: async ({ query }) => (await publishedReleases(query.channel)).map(describeRelease),
});
route({
  method: 'get', path: '/extension/releases/latest', summary: 'Latest release', query: z.object({ channel }),
  handler: async ({ query }) => {
    const r = await latestRelease(query.channel);
    if (!r) throw notFound('Release');
    return describeRelease(r);
  },
});
const findRelease = async (v: string) => {
  const [r] = await db.select().from(releases).where(and(eq(releases.version, v), eq(releases.published, true)));
  if (!r) throw notFound('Release');
  return r;
};
route({
  method: 'get', path: '/extension/releases/:version', summary: 'One release', params: z.object({ version }),
  handler: async ({ params }) => { const { file: _f, published: _p, createdAt: _c, ...r } = await findRelease(params.version); return describeRelease(r); },
});
route({
  method: 'get', path: '/extension/releases/:version/download', summary: 'Download the zip, or redirect to the Web Store',
  params: z.object({ version }), limit: { max: 30, minutes: 15 },
  handler: async ({ params, res }) => {
    const r = await findRelease(params.version);
    if (!r.file) {
      if (!r.webStoreUrl) throw notFound('Download');
      res.redirect(302, r.webStoreUrl);
      return;
    }
    res.set({ 'X-Checksum-Sha256': r.sha256!, 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="vivid-extension-${r.version}.zip"` }).send(r.file);
  },
});
route({
  method: 'get', path: '/extension/version-check', summary: 'Is this version current and compatible?',
  query: z.object({ version, channel }),
  handler: async ({ query }) => {
    const r = await latestRelease(query.channel);
    const supported = await db.select({ slug: platforms.slug, min: platforms.minExtensionVersion }).from(platforms).where(eq(platforms.enabled, true));
    return {
      latest: r?.version ?? null,
      updateAvailable: !!r && compareVersions(r.version, query.version) > 0,
      release: r ? describeRelease(r) : null,
      incompatiblePlatforms: supported.filter((p) => compareVersions(query.version, p.min) < 0).map((p) => p.slug),
    };
  },
});

// ---- Pairing and devices ----
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
route({
  method: 'post', path: '/extension/pairing-code', summary: 'Create a one-time code (5 minutes) to sign the extension in', access: 'web',
  limit: { max: 10, minutes: 15 },
  handler: async ({ auth }) => {
    const code = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    await issueToken(auth.userId, 'EXTENSION_PAIR', 5, code);
    return { code, expiresInSeconds: 300 };
  },
});
route({
  method: 'post', path: '/extension/pair', summary: 'Exchange a pairing code for a device token', limit: { max: 10, minutes: 15 }, status: 201,
  body: z.object({ code: z.string().max(20).transform((s) => s.replace(/[\s-]/g, '').toUpperCase()), installId: z.string().min(8).max(100), name: z.string().min(1).max(80), extensionVersion: version, browser: z.string().max(80).optional() }),
  handler: async ({ body }) => {
    const userId = await consumeToken(body.code, 'EXTENSION_PAIR');
    if (!userId) throw badRequest('Invalid or expired pairing code');
    const { code: _c, ...device } = body;
    const [d] = await db.insert(extensionDevices).values({ ...device, userId })
      .onConflictDoUpdate({ target: [extensionDevices.userId, extensionDevices.installId], set: { ...device, revokedAt: null } }).returning();
    await db.delete(sessions).where(eq(sessions.deviceId, d!.id));
    const s = await createSession(userId, { kind: 'extension', deviceId: d!.id });
    return { token: s.token, expiresAt: s.expiresAt, deviceId: d!.id };
  },
});
route({
  method: 'get', path: '/extension/devices', summary: 'My devices', access: 'web',
  handler: async ({ auth }) => db.select().from(extensionDevices).where(and(eq(extensionDevices.userId, auth.userId), isNull(extensionDevices.revokedAt))).orderBy(desc(extensionDevices.createdAt)),
});
route({
  method: 'delete', path: '/extension/devices/:id', summary: 'Revoke a device and its token', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => {
    const [d] = await db.update(extensionDevices).set({ revokedAt: new Date() }).where(and(eq(extensionDevices.id, params.id), eq(extensionDevices.userId, auth.userId))).returning();
    if (!d) throw notFound('Device');
    await db.delete(sessions).where(eq(sessions.deviceId, d.id));
    return null;
  },
});

// ---- Synchronisation ----
route({
  method: 'get', path: '/extension/sync', summary: 'Themes, preferences and platform registry. Send If-None-Match to get 304 when unchanged', access: 'extension',
  query: z.object({ version }),
  handler: async ({ auth, query, req, res }) => {
    const [p] = await db.select().from(preferences).where(eq(preferences.userId, auth.userId));
    const mine = await db.select().from(themes).where(eq(themes.ownerId, auth.userId)).orderBy(themes.id);
    const favorites = await db.select({ id: themeFavorites.themeId }).from(themeFavorites).where(eq(themeFavorites.userId, auth.userId));
    const registry = await db.select({ slug: platforms.slug, hosts: platforms.hosts, themingSupported: platforms.themingSupported, minExtensionVersion: platforms.minExtensionVersion })
      .from(platforms).where(eq(platforms.enabled, true)).orderBy(platforms.slug);
    const latest = await latestRelease();
    const payload = {
      themes: await activeThemes(auth.userId),
      customThemes: await Promise.all(mine.map((t) => withTokens(t))),
      favoriteThemeIds: favorites.map((f) => f.id).sort(),
      preferences: { timezone: p!.timezone, quietStart: p!.quietStart, quietEnd: p!.quietEnd, connectedNotifications: p!.connectedNotifications },
      platforms: registry.map((r) => ({ ...r, compatible: compareVersions(query.version, r.minExtensionVersion) >= 0 })),
      latestVersion: latest?.version ?? null,
    };
    const revision = sha256(JSON.stringify(payload));
    const etag = `"${revision}"`;
    const changed = req.headers['if-none-match'] !== etag;
    await db.update(extensionDevices).set({ lastSyncAt: new Date(), extensionVersion: query.version }).where(eq(extensionDevices.id, auth.deviceId!));
    await db.insert(syncLogs).values({ deviceId: auth.deviceId!, extensionVersion: query.version, changed });
    res.set({ ETag: etag, 'Cache-Control': 'private, no-cache' });
    if (!changed) { res.status(304).end(); return; }
    // quietNow changes with the clock, so it stays outside the revision.
    return { revision, quietNow: afterQuietHours(new Date(), p!.timezone, p!.quietStart, p!.quietEnd) > new Date(), ...payload };
  },
});
