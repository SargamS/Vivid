import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { potd, problems } from '../../db/schema.js';
import { adapters, capabilities, PLATFORMS } from '../../integrations/adapters.js';
import { upsertProblems } from '../platforms/sync.js';

/**
 * Official daily feeds take precedence. A platform without an official feed
 * gets a deterministic VIVID pick from its own public catalogue.
 * If an official feed exists but fails, we do NOT disguise a random pick as
 * the platform's daily problem.
 */
export async function pickDaily(now = new Date()) {
  const picked: string[] = [];
  const official: string[] = [];
  const skipped: Record<string, string> = {};
  const day = now.toISOString().slice(0, 10);

  for (const { slug } of PLATFORMS) {
    const dailyAdapter = adapters.find((a) => a.platforms.includes(slug) && a.dailyProblem && a.configured());
    if (dailyAdapter?.dailyProblem) {
      try {
        const daily = await dailyAdapter.dailyProblem();
        // Never assign a problem from another date to today's slot.
        if (daily.day !== day) {
          skipped[slug] = `Official feed returned ${daily.day}; expected ${day}`;
          continue;
        }
        if (daily.problem.platform !== slug || !daily.problem.externalId || !daily.problem.title || !daily.problem.url) {
          throw new Error('Official daily feed returned an invalid problem record');
        }
        await upsertProblems([daily.problem], dailyAdapter.name);
        const [problem] = await db.select({ id: problems.id }).from(problems).where(and(
          eq(problems.platform, slug), eq(problems.externalId, daily.problem.externalId), isNull(problems.ownerId),
        )).limit(1);
        if (!problem) throw new Error('Could not find the imported official daily problem');
        await db.insert(potd).values({ platform: slug, day, kind: 'official', problemId: problem.id })
          .onConflictDoUpdate({ target: [potd.platform, potd.day], set: { kind: 'official', problemId: problem.id } });
        official.push(slug);
        continue;
      } catch (e: any) {
        skipped[slug] = `Official POTD fetch failed: ${String(e.message).slice(0, 220)}`;
        continue;
      }
    }

    if (capabilities(slug).vividPick.source === null) continue;
    const [existing] = await db.select().from(potd).where(and(eq(potd.platform, slug), eq(potd.day, day)));
    if (existing) continue;

    // Preserve the original numeric eligibility band for Codeforces and AtCoder.
    // Other catalogues use their own published Easy/Medium labels, never invented ratings.
    const eligibility = slug === 'codeforces' || slug === 'atcoder'
      ? and(gte(problems.rating, 800), lte(problems.rating, 1600))
      : inArray(problems.difficulty, ['Easy', 'Medium']);
    const [problem] = await db.select({ id: problems.id }).from(problems).where(and(
      eq(problems.platform, slug), isNull(problems.ownerId), eligibility,
      sql`NOT EXISTS (SELECT 1 FROM ${potd} WHERE ${potd.problemId} = ${problems.id})`,
    )).orderBy(sql`md5(${problems.externalId} || ${day})`).limit(1);
    if (!problem) {
      skipped[slug] = 'No eligible catalogue problem is available';
      continue;
    }
    await db.insert(potd).values({ platform: slug, day, kind: 'vivid_pick', problemId: problem.id }).onConflictDoNothing();
    picked.push(slug);
  }
  return { day, official, picked, skipped };
}
