import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { assets, preferences, themes, themeUsage, themeVersions } from '../../db/schema.js';
import { badRequest, notFound } from '../../common/errors.js';
import { randomToken } from '../../common/crypto.js';
import { config } from '../../config.js';
import { MIN_EXTENSION_VERSION, SCHEMA_VERSION, tokensSchema, type Tokens } from './tokens.js';

export const assetUrl = (id: string) => `${config.API_URL}/api/v1/assets/${id}`;

export async function assertOwnAsset(tokens: Tokens, userId: string) {
  const id = tokens.background.imageAssetId;
  if (!id) return;
  const [a] = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, id), eq(assets.userId, userId)));
  if (!a) throw badRequest('Background image does not exist in your uploads');
}

/** Owners, presets and approved public themes. Unlisted themes are reached only by share link. */
export const readable = (userId?: string) => or(
  eq(themes.isPreset, true),
  and(eq(themes.visibility, 'public'), eq(themes.reviewStatus, 'approved')),
  userId ? eq(themes.ownerId, userId) : sql`false`)!;

export async function getTheme(id: string, userId?: string) {
  const [t] = await db.select().from(themes).where(and(eq(themes.id, id), readable(userId)));
  if (!t) throw notFound('Theme');
  return t;
}

/** A theme row plus the validated tokens of one version. */
export async function withTokens(t: typeof themes.$inferSelect, version = t.currentVersion) {
  const [v] = await db.select().from(themeVersions).where(and(eq(themeVersions.themeId, t.id), eq(themeVersions.version, version)));
  if (!v) throw notFound('Theme version');
  const tokens = v.tokens as Tokens;
  return {
    id: t.id, slug: t.slug, name: t.name, description: t.description, category: t.category, tags: t.tags,
    isPreset: t.isPreset, visibility: t.visibility, reviewStatus: t.reviewStatus, version: v.version,
    schemaVersion: v.schemaVersion, minExtensionVersion: v.minExtensionVersion, updatedAt: t.updatedAt,
    backgroundImageUrl: tokens.background.imageAssetId ? assetUrl(tokens.background.imageAssetId) : null,
    tokens,
  };
}

export async function createTheme(userId: string, v: { name: string; description: string; category: string; tags: string[]; tokens: Tokens }) {
  await assertOwnAsset(v.tokens, userId);
  if ((await db.$count(themes, eq(themes.ownerId, userId))) >= 100) throw badRequest('Custom theme limit reached');
  const { tokens, ...meta } = v;
  const slug = `${v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'theme'}-${randomToken(5).toLowerCase()}`;
  return db.transaction(async (tx) => {
    const [t] = await tx.insert(themes).values({ ...meta, slug, ownerId: userId }).returning();
    await tx.insert(themeVersions).values({ themeId: t!.id, version: 1, schemaVersion: SCHEMA_VERSION, minExtensionVersion: MIN_EXTENSION_VERSION, tokens });
    return t!;
  });
}

export async function addVersion(t: typeof themes.$inferSelect, userId: string, raw: unknown) {
  const tokens = tokensSchema.parse(raw);
  await assertOwnAsset(tokens, userId);
  return db.transaction(async (tx) => {
    const [u] = await tx.update(themes).set({
      currentVersion: sql`${themes.currentVersion} + 1`, updatedAt: new Date(),
      // An edited public theme goes back to review so unreviewed content is never published.
      ...(t.visibility === 'public' ? { reviewStatus: 'pending' as const } : {}),
    }).where(eq(themes.id, t.id)).returning();
    await tx.insert(themeVersions).values({ themeId: t.id, version: u!.currentVersion, schemaVersion: SCHEMA_VERSION, minExtensionVersion: MIN_EXTENSION_VERSION, tokens });
    return u!;
  });
}

export async function applyTheme(userId: string, themeId: string, platform?: string) {
  await getTheme(themeId, userId);
  const [p] = await db.select().from(preferences).where(eq(preferences.userId, userId));
  const [used] = await db.select().from(themeUsage).where(and(eq(themeUsage.userId, userId), eq(themeUsage.themeId, themeId)));
  await db.update(preferences).set({
    ...(platform ? { platformThemes: { ...p!.platformThemes, [platform]: themeId } } : { activeThemeId: themeId }),
    updatedAt: new Date(),
  }).where(eq(preferences.userId, userId));
  await db.insert(themeUsage).values({ userId, themeId }).onConflictDoUpdate({ target: [themeUsage.userId, themeUsage.themeId], set: { usedAt: new Date() } });
  // Popularity counts distinct users, so re-applying cannot inflate it.
  if (!used) await db.update(themes).set({ applyCount: sql`${themes.applyCount} + 1`, updatedAt: sql`${themes.updatedAt}` }).where(eq(themes.id, themeId));
}

/** The themes currently selected by a user, skipping any that are no longer readable. */
export async function activeThemes(userId: string) {
  const [p] = await db.select().from(preferences).where(eq(preferences.userId, userId));
  const ids = [p!.activeThemeId, ...Object.values(p!.platformThemes)].filter((x): x is string => !!x);
  const rows = ids.length ? await db.select().from(themes).where(and(inArray(themes.id, ids), readable(userId))) : [];
  const resolved = new Map(await Promise.all(rows.map(async (t) => [t.id, await withTokens(t)] as const)));
  return {
    global: (p!.activeThemeId && resolved.get(p!.activeThemeId)) || null,
    perPlatform: Object.fromEntries(Object.entries(p!.platformThemes).flatMap(([k, id]) => (resolved.has(id) ? [[k, resolved.get(id)!]] : []))),
  };
}
