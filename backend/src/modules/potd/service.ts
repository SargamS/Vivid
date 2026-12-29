import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { potd, problems } from '../../db/schema.js';
import { capabilities, PLATFORMS } from '../../integrations/adapters.js';

/**
 * No supported platform publishes a POTD through a permitted API, so VIVID chooses its own
 * daily problem from real catalogues and labels it "vivid_pick". Official POTDs are admin-entered.
 */
export async function pickDaily(now = new Date()) {
  const picked: string[] = [];
  const day = now.toISOString().slice(0, 10);
  for (const { slug } of PLATFORMS) {
    if (capabilities(slug).vividPick.source === null) continue;
    const [existing] = await db.select().from(potd).where(and(eq(potd.platform, slug), eq(potd.day, day)));
    if (existing) continue;
    // Keep the original numeric band exactly for Codeforces and AtCoder.
    // Other platforms use their own published Easy/Medium difficulty labels.
    const eligibility = slug === 'codeforces' || slug === 'atcoder'
      ? and(gte(problems.rating, 800), lte(problems.rating, 1600))
      : inArray(problems.difficulty, ['Easy', 'Medium']);
    const [p] = await db.select({ id: problems.id }).from(problems).where(and(
      eq(problems.platform, slug), isNull(problems.ownerId), eligibility,
      sql`NOT EXISTS (SELECT 1 FROM ${potd} WHERE ${potd.problemId} = ${problems.id})`,
    )).orderBy(sql`md5(${problems.externalId} || ${day})`).limit(1);
    if (!p) continue;
    await db.insert(potd).values({ platform: slug, day, kind: 'vivid_pick', problemId: p.id }).onConflictDoNothing();
    picked.push(slug);
  }
  return { day, picked };
}
