import { and, asc, desc, eq, ilike, or, sql, arrayContains } from 'drizzle-orm';
import { z } from 'zod';
import multer from 'multer';
import { db } from '../../db/client.js';
import { assets, preferences, themeCategories, themeFavorites, themes, themeUsage, themeVersions } from '../../db/schema.js';
import { createRouter, pageQuery, paged, uuidParam } from '../../common/http.js';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import { randomToken } from '../../common/crypto.js';
import { config } from '../../config.js';
import { like } from '../contests/routes.js';
import { FONTS, MONO_FONTS, SCHEMA_VERSION, tokensSchema, type Tokens } from './tokens.js';
import { activeThemes, addVersion, applyTheme, assetUrl, createTheme, getTheme, readable, withTokens } from './service.js';

const { router, route } = createRouter('Themes & Theme Studio');
export const themesRouter = router;

const summary = {
  id: themes.id, slug: themes.slug, name: themes.name, description: themes.description, category: themes.category,
  tags: themes.tags, isPreset: themes.isPreset, visibility: themes.visibility, reviewStatus: themes.reviewStatus,
  version: themes.currentVersion, popularity: themes.applyCount,
};
const own = async (id: string, userId: string) => {
  const [t] = await db.select().from(themes).where(and(eq(themes.id, id), eq(themes.ownerId, userId)));
  if (!t) throw notFound('Theme');
  return t;
};

route({
  method: 'get', path: '/themes/categories', summary: 'Theme categories',
  handler: async () => db.select().from(themeCategories).orderBy(asc(themeCategories.position)),
});

route({
  method: 'get', path: '/themes', summary: 'Search and filter themes', access: 'optional',
  query: pageQuery.extend({
    q: z.string().max(100).optional(), category: z.string().max(60).optional(), tag: z.string().max(30).optional(),
    mine: z.enum(['true']).optional(), sort: z.enum(['name', 'popular', 'new']).default('name'),
  }),
  handler: async ({ query, auth }) => {
    if (query.mine && !auth) throw badRequest('Sign in to list your themes');
    const cond = and(
      query.mine ? eq(themes.ownerId, auth.userId) : readable(auth?.userId),
      query.category ? eq(themes.category, query.category) : undefined,
      query.tag ? arrayContains(themes.tags, [query.tag]) : undefined,
      query.q ? or(ilike(themes.name, like(query.q)), ilike(themes.description, like(query.q))) : undefined);
    const order = query.sort === 'popular' ? desc(themes.applyCount) : query.sort === 'new' ? desc(themes.createdAt) : asc(themes.name);
    const rows = await db.select({ ...summary, swatch: sql<Tokens['colors']>`${themeVersions.tokens} -> 'colors'` }).from(themes)
      .innerJoin(themeVersions, and(eq(themeVersions.themeId, themes.id), eq(themeVersions.version, themes.currentVersion)))
      .where(cond).orderBy(order, asc(themes.name), asc(themes.id)).limit(query.limit).offset((query.page - 1) * query.limit);
    return paged(rows, query, await db.$count(themes, cond));
  },
});

route({
  method: 'get', path: '/themes/popular', summary: 'Most used themes',
  handler: async () => db.select(summary).from(themes).where(readable()).orderBy(desc(themes.applyCount), asc(themes.name)).limit(12),
});
route({
  method: 'get', path: '/themes/recent', summary: 'My recently used themes', access: 'any',
  handler: async ({ auth }) => db.select({ ...summary, usedAt: themeUsage.usedAt }).from(themeUsage)
    .innerJoin(themes, eq(themes.id, themeUsage.themeId)).where(and(eq(themeUsage.userId, auth.userId), readable(auth.userId)))
    .orderBy(desc(themeUsage.usedAt)).limit(12),
});
route({
  method: 'get', path: '/themes/favorites', summary: 'My favourite themes', access: 'any',
  handler: async ({ auth }) => db.select(summary).from(themeFavorites).innerJoin(themes, eq(themes.id, themeFavorites.themeId))
    .where(and(eq(themeFavorites.userId, auth.userId), readable(auth.userId))).orderBy(desc(themeFavorites.createdAt)),
});
route({
  method: 'put', path: '/themes/:id/favorite', summary: 'Add to favourites', access: 'any', params: uuidParam,
  handler: async ({ auth, params }) => {
    await getTheme(params.id, auth.userId);
    await db.insert(themeFavorites).values({ userId: auth.userId, themeId: params.id }).onConflictDoNothing();
    return null;
  },
});
route({
  method: 'delete', path: '/themes/:id/favorite', summary: 'Remove from favourites', access: 'any', params: uuidParam,
  handler: async ({ auth, params }) => {
    await db.delete(themeFavorites).where(and(eq(themeFavorites.userId, auth.userId), eq(themeFavorites.themeId, params.id)));
    return null;
  },
});

route({
  method: 'get', path: '/themes/studio/schema', summary: 'Token JSON Schema and allowed values for the Theme Studio',
  handler: async () => ({ schemaVersion: SCHEMA_VERSION, fonts: FONTS, monoFonts: MONO_FONTS, tokens: z.toJSONSchema(tokensSchema, { unrepresentable: 'any' }) }),
});

route({
  method: 'get', path: '/themes/active', summary: 'My applied global theme and per-platform overrides', access: 'any',
  handler: async ({ auth }) => activeThemes(auth.userId),
});
route({
  method: 'delete', path: '/themes/active', summary: 'Clear the global theme or one platform override', access: 'any',
  query: z.object({ platform: z.string().max(30).optional() }),
  handler: async ({ auth, query }) => {
    const [p] = await db.select().from(preferences).where(eq(preferences.userId, auth.userId));
    const { [query.platform ?? '']: _drop, ...rest } = p!.platformThemes;
    await db.update(preferences).set({ ...(query.platform ? { platformThemes: rest } : { activeThemeId: null }), updatedAt: new Date() }).where(eq(preferences.userId, auth.userId));
    return null;
  },
});

route({
  method: 'get', path: '/themes/shared/:slug', summary: 'Open a share link', params: z.object({ slug: z.string().max(100) }),
  handler: async ({ params }) => {
    const [t] = await db.select().from(themes).where(eq(themes.shareSlug, params.slug));
    if (!t || t.visibility === 'private') throw notFound('Theme');
    return withTokens(t);
  },
});

route({
  method: 'post', path: '/themes/shared/:slug/copy', summary: 'Save a shared theme into my library', access: 'web', status: 201,
  params: z.object({ slug: z.string().max(100) }),
  handler: async ({ auth, params }) => {
    const [t] = await db.select().from(themes).where(eq(themes.shareSlug, params.slug));
    if (!t || t.visibility === 'private' || (t.visibility === 'public' && t.reviewStatus === 'rejected')) throw notFound('Theme');
    const src = await withTokens(t);
    const background = src.tokens.background.type === 'image' ? { ...src.tokens.background, type: 'solid' as const, imageAssetId: undefined } : src.tokens.background;
    return withTokens(await createTheme(auth.userId, { name: src.name, description: src.description, category: src.category, tags: src.tags, tokens: { ...src.tokens, background } }));
  },
});

route({
  method: 'get', path: '/themes/:id', summary: 'Theme with tokens (optionally a past version, owner only)', access: 'optional',
  params: uuidParam, query: z.object({ version: z.coerce.number().int().min(1).optional() }),
  handler: async ({ params, query, auth }) => {
    const t = await getTheme(params.id, auth?.userId);
    if (query.version && !t.isPreset && t.ownerId !== auth?.userId) throw forbidden('Version history is private');
    return withTokens(t, query.version);
  },
});

route({
  method: 'get', path: '/themes/:id/versions', summary: 'Version history', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => {
    await own(params.id, auth.userId);
    return db.select({ version: themeVersions.version, schemaVersion: themeVersions.schemaVersion, createdAt: themeVersions.createdAt })
      .from(themeVersions).where(eq(themeVersions.themeId, params.id)).orderBy(desc(themeVersions.version));
  },
});

route({
  method: 'get', path: '/themes/:id/preview.svg', summary: 'Rendered preview image', access: 'optional', params: uuidParam,
  handler: async ({ params, auth, res }) => {
    const { tokens: t } = await withTokens(await getTheme(params.id, auth?.userId));
    // Every interpolated value is a validated hex colour or number.
    const line = (y: number, x: number, w: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="8" rx="3" fill="${c}"/>`;
    res.type('image/svg+xml').set('Content-Security-Policy', "default-src 'none'").send(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">` +
      `<rect width="320" height="200" fill="${t.colors.background}"/>` +
      `<rect x="12" y="12" width="90" height="176" rx="${t.borders.radius}" fill="${t.panels.background}" stroke="${t.borders.color}"/>` +
      line(28, 24, 60, t.colors.text) + line(46, 24, 44, t.colors.textMuted) + line(62, 24, 52, t.colors.textMuted) +
      `<rect x="24" y="156" width="66" height="20" rx="${Math.min(t.buttons.radius, 10)}" fill="${t.buttons.background}"/>` +
      `<rect x="112" y="12" width="196" height="176" rx="${t.borders.radius}" fill="${t.editor.background}" stroke="${t.borders.color}"/>` +
      line(30, 126, 40, t.syntax.keyword) + line(30, 172, 60, t.syntax.function) + line(50, 140, 90, t.syntax.string) +
      line(70, 140, 36, t.syntax.type) + line(70, 182, 30, t.syntax.number) + line(90, 140, 110, t.syntax.comment) +
      line(110, 126, 50, t.syntax.variable) + line(110, 182, 14, t.syntax.operator) + `</svg>`);
  },
});

route({
  method: 'post', path: '/themes/:id/apply', summary: 'Apply globally, or to one platform', access: 'any', params: uuidParam,
  body: z.object({ platform: z.enum(['leetcode', 'codeforces', 'codechef', 'atcoder', 'geeksforgeeks', 'hackerrank']).optional() }),
  handler: async ({ auth, params, body }) => { await applyTheme(auth.userId, params.id, body.platform); return activeThemes(auth.userId); },
});

const meta = z.strictObject({
  name: z.string().trim().min(1).max(60), description: z.string().max(500).default(''),
  category: z.string().max(60), tags: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
});

route({
  method: 'post', path: '/themes', summary: 'Create a custom theme', access: 'web', status: 201,
  body: meta.extend({ tokens: tokensSchema }),
  handler: async ({ auth, body }) => withTokens(await createTheme(auth.userId, body)),
});

route({
  method: 'post', path: '/themes/:id/duplicate', summary: 'Copy any readable theme into an editable one', access: 'web', status: 201,
  params: uuidParam, body: z.object({ name: z.string().trim().min(1).max(60).optional() }),
  handler: async ({ auth, params, body }) => {
    const src = await withTokens(await getTheme(params.id, auth.userId));
    let tokens = src.tokens;
    // Another user's uploaded image is not copied with the theme.
    if (tokens.background.imageAssetId) {
      const [a] = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, tokens.background.imageAssetId), eq(assets.userId, auth.userId)));
      if (!a) tokens = { ...tokens, background: { ...tokens.background, type: 'solid', imageAssetId: undefined } };
    }
    return withTokens(await createTheme(auth.userId, { name: body.name ?? `${src.name} (copy)`.slice(0, 60), description: src.description, category: src.category, tags: src.tags, tokens }));
  },
});

route({
  method: 'patch', path: '/themes/:id', summary: 'Edit details or tokens (new tokens create a new version)', access: 'web', params: uuidParam,
  body: z.strictObject({ name: z.string().trim().min(1).max(60), description: z.string().max(500), category: z.string().max(60), tags: z.array(z.string().max(30)).max(8), tokens: tokensSchema }).partial(),
  handler: async ({ auth, params, body }) => {
    let t = await own(params.id, auth.userId);
    const { tokens, ...rest } = body;
    if (Object.keys(rest).length) {
      [t] = await db.update(themes).set({ ...rest, updatedAt: new Date(), ...(t.visibility === 'public' ? { reviewStatus: 'pending' as const } : {}) })
        .where(eq(themes.id, t.id)).returning() as [typeof t];
    }
    if (tokens) t = await addVersion(t, auth.userId, tokens);
    return withTokens(t);
  },
});

route({
  method: 'post', path: '/themes/:id/versions/:version/restore', summary: 'Restore an old version as the newest', access: 'web',
  params: z.object({ id: z.uuid(), version: z.coerce.number().int().min(1) }),
  handler: async ({ auth, params }) => {
    const t = await own(params.id, auth.userId);
    const old = await withTokens(t, params.version);
    return withTokens(await addVersion(t, auth.userId, old.tokens));
  },
});

route({
  method: 'put', path: '/themes/:id/visibility', summary: 'private, unlisted (share link) or public (needs review)', access: 'web', params: uuidParam,
  body: z.object({ visibility: z.enum(['private', 'unlisted', 'public']) }),
  handler: async ({ auth, params, body }) => {
    const t = await own(params.id, auth.userId);
    if (body.visibility === 'public' && !auth.verified) throw forbidden('Verify your email first');
    const shareSlug = body.visibility === 'private' ? null : t.shareSlug ?? randomToken(12);
    const [u] = await db.update(themes).set({ visibility: body.visibility, shareSlug, reviewStatus: body.visibility === 'public' ? 'pending' : 'none' })
      .where(eq(themes.id, t.id)).returning();
    return { visibility: u!.visibility, reviewStatus: u!.reviewStatus, shareUrl: shareSlug ? `${config.APP_URL}/themes/shared/${shareSlug}` : null };
  },
});

route({
  method: 'delete', path: '/themes/:id', summary: 'Delete my theme', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => { await own(params.id, auth.userId); await db.delete(themes).where(eq(themes.id, params.id)); return null; },
});

route({
  method: 'get', path: '/themes/:id/export', summary: 'Export as a portable JSON file', access: 'web', params: uuidParam,
  handler: async ({ auth, params, res }) => {
    const t = await withTokens(await getTheme(params.id, auth.userId));
    // Uploaded images belong to the account, so exports fall back to a solid background.
    const background = t.tokens.background.type === 'image' ? { ...t.tokens.background, type: 'solid', imageAssetId: undefined } : t.tokens.background;
    res.attachment(`${t.slug}.vivid-theme.json`).send(JSON.stringify({
      format: 'vivid-theme', schemaVersion: t.schemaVersion, name: t.name, description: t.description,
      category: t.category, tags: t.tags, tokens: { ...t.tokens, background },
    }, null, 2));
  },
});

route({
  method: 'post', path: '/themes/import', summary: 'Import a vivid-theme JSON document', access: 'web', status: 201,
  body: meta.extend({ format: z.literal('vivid-theme'), schemaVersion: z.literal(SCHEMA_VERSION), tokens: tokensSchema }),
  handler: async ({ auth, body }) => {
    const { format: _f, schemaVersion: _s, ...theme } = body;
    return withTokens(await createTheme(auth.userId, theme));
  },
});

// ---- Background images ----
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
/** The type comes from the file's own bytes; SVG is refused because it can carry script. */
export function sniffImage(b: Buffer) {
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

route({
  method: 'post', path: '/assets', summary: 'Upload a PNG, JPEG or WebP (multipart field "file", max 2 MB, 10 per user)', access: 'web', status: 201,
  limit: { max: 20, minutes: 15 }, before: [upload.single('file')],
  handler: async ({ auth, req }) => {
    const mime = req.file && sniffImage(req.file.buffer);
    if (!mime) throw badRequest('Upload a PNG, JPEG or WebP image in the "file" field');
    if ((await db.$count(assets, eq(assets.userId, auth.userId))) >= 10) throw badRequest('Upload limit reached; delete an image first');
    const [a] = await db.insert(assets).values({ userId: auth.userId, mime, size: req.file!.size, data: req.file!.buffer }).returning({ id: assets.id });
    return { id: a!.id, url: assetUrl(a!.id) };
  },
});
route({
  method: 'get', path: '/assets', summary: 'My uploads', access: 'web',
  handler: async ({ auth }) => (await db.select({ id: assets.id, mime: assets.mime, size: assets.size }).from(assets).where(eq(assets.userId, auth.userId))).map((a) => ({ ...a, url: assetUrl(a.id) })),
});
route({
  method: 'get', path: '/assets/:id', summary: 'Fetch an image (the unguessable id is the capability)', params: uuidParam,
  handler: async ({ params, res }) => {
    const [a] = await db.select().from(assets).where(eq(assets.id, params.id));
    if (!a) throw notFound('Asset');
    res.set({ 'Content-Type': a.mime, 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(a.data);
  },
});
route({
  method: 'delete', path: '/assets/:id', summary: 'Delete an upload', access: 'web', params: uuidParam,
  handler: async ({ auth, params }) => {
    const used = await db.execute(sql`SELECT 1 FROM ${themeVersions} WHERE ${themeVersions.tokens} #>> '{background,imageAssetId}' = ${params.id} LIMIT 1`);
    const [mine] = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, params.id), eq(assets.userId, auth.userId)));
    if (mine && used.rows.length) throw conflict('A theme version still uses this image');
    const r = await db.delete(assets).where(and(eq(assets.id, params.id), eq(assets.userId, auth.userId))).returning({ id: assets.id });
    if (!r.length) throw notFound('Asset');
    return null;
  },
});
