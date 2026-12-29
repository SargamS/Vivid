import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { potd, problems } from '../../db/schema.js';
import { adapters, capabilities, PLATFORMS } from '../../integrations/adapters.js';

/**
 * Prefer a platform's official daily feed when an adapter is available.
 * Platforms without an official feed receive a deterministic VIVID catalogue pick.
 */
export async function pickDaily(now = new Date()) {
  const picked: string[] = [];
  const official: string[] = [];
  const failures: string[] = [];
  const day = now.toISOString().slice(0, 10);

  for (const { slug } of PLATFORMS) {
    // CodeChef has no verified, currently active official platform-wide POTD feed.
    // Never publish a catalogue problem there as if it were an official daily challenge.
    if (slug === 'codechef') {
      await db.delete(potd).where(and(eq(potd.platform, slug), eq(potd.day, day), eq(potd.kind, 'vivid_pick')));
      continue;
    }

    const officialAdapter = adapters.find((a) => a.platforms.includes(slug) && a.officialPotd && a.configured());

    // Official feeds always take precedence, even if a vivid_pick already exists.
    if (officialAdapter?.officialPotd) {
      try {
        const record = await officialAdapter.officialPotd();
        if (!record || record.platform !== slug || !record.externalId || !record.title || !record.url.startsWith('https://')) {
          throw new Error(`${slug} official POTD returned invalid problem data`);
        }
        const [problem] = await db.insert(problems).values({ ...record, source: officialAdapter.name })
          .onConflictDoUpdate({
            target: [problems.platform, problems.externalId],
            set: { title: record.title, url: record.url, difficulty: record.difficulty, rating: record.rating, tags: record.tags, source: officialAdapter.name },
          }).returning({ id: problems.id });
        if (!problem) throw new Error(`${slug} official POTD could not be stored`);
        await db.insert(potd).values({ platform: slug, day, kind: 'official', problemId: problem.id })
          .onConflictDoUpdate({ target: [potd.platform, potd.day], set: { kind: 'official', problemId: problem.id } });
        official.push(slug);
        continue;
      } catch (e: any) {
        failures.push(`${slug} official POTD: ${String(e?.message ?? e).slice(0, 200)}`);
        // Remove only a VIVID fallback for this date; never retain a misleading label.
        await db.delete(potd).where(and(eq(potd.platform, slug), eq(potd.day, day), eq(potd.kind, 'vivid_pick')));
        continue;
      }
    }

    if (capabilities(slug).vividPick.source === null) continue;
    const [existing] = await db.select().from(potd).where(and(eq(potd.platform, slug), eq(potd.day, day)));
    if (existing) continue;

    // Preserve native rating bands for Codeforces and AtCoder. Other platforms
    // use published difficulty labels; HackerRank has no reliable difficulty data.
    const eligibility = slug === 'codeforces' || slug === 'atcoder'
      ? and(gte(problems.rating, 800), lte(problems.rating, 1600))
      : slug === 'hackerrank'
        ? sql`(${problems.difficulty} IS NULL OR ${problems.difficulty} IN ('Easy', 'Medium'))`
        : slug === 'codechef'
          ? sql`(${problems.difficulty} IN ('Easy', 'Medium') OR (${problems.rating} >= 800 AND ${problems.rating} <= 1600))`
          : inArray(problems.difficulty, ['Easy', 'Medium']);
    const [p] = await db.select({ id: problems.id }).from(problems).where(and(
      eq(problems.platform, slug), isNull(problems.ownerId), eligibility,
      sql`NOT EXISTS (SELECT 1 FROM ${potd} WHERE ${potd.problemId} = ${problems.id})`,
    )).orderBy(sql`md5(${problems.externalId} || ${day})`).limit(1);
    if (!p) continue;
    await db.insert(potd).values({ platform: slug, day, kind: 'vivid_pick', problemId: p.id }).onConflictDoNothing();
    picked.push(slug);
  }
  return { day, picked, official, failures };
}
