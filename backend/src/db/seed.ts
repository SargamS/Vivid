import { pathToFileURL } from 'node:url';
import { db, pool } from './client.js';
import { platforms, themeCategories, themes, themeVersions, users } from './schema.js';
import { PLATFORMS } from '../integrations/adapters.js';
import { CATEGORIES, PRESETS } from '../modules/themes/presets.js';
import { MIN_EXTENSION_VERSION, SCHEMA_VERSION, tokensSchema } from '../modules/themes/tokens.js';
import { byEmail, createUser } from '../modules/auth/service.js';
import { hashPassword } from '../common/crypto.js';
import { config } from '../config.js';

/** Safe to run repeatedly. Seeds reference data only, never contests or problems. */
export async function seed() {
  await db.insert(platforms).values(PLATFORMS).onConflictDoNothing();
  await db.insert(themeCategories).values(CATEGORIES.map((c, i) => ({ slug: c.slug, name: c.name, position: i }))).onConflictDoNothing();
  for (const { tokens, ...p } of PRESETS) {
    const [t] = await db.insert(themes).values({ ...p, isPreset: true, visibility: 'public', reviewStatus: 'approved' }).onConflictDoNothing().returning();
    if (t) {
      await db.insert(themeVersions).values({ themeId: t.id, version: 1, schemaVersion: SCHEMA_VERSION, minExtensionVersion: MIN_EXTENSION_VERSION, tokens: tokensSchema.parse(tokens) });
    }
  }
  const { SUPERADMIN_EMAIL: email, SUPERADMIN_PASSWORD: password } = config;
  if (email && password) {
    if (password.length < 12) throw new Error('SUPERADMIN_PASSWORD must be at least 12 characters');
    const existing = await byEmail(email);
    if (!existing) await createUser({ email, displayName: 'Super Admin', passwordHash: await hashPassword(password), verified: true, role: 'SUPER_ADMIN' });
    else if (existing.role !== 'SUPER_ADMIN') {
      // Never silently promote an account that someone else may have registered.
      console.warn('SUPERADMIN_EMAIL already belongs to a non-admin account; not changed.');
    }
  }
  return { presets: PRESETS.length, platforms: PLATFORMS.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log('Seeded', await seed());
  await pool.end();
}
