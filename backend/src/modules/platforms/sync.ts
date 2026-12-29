import { and, eq, gt, isNull, notInArray, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { activityDays, contests, platformAccounts, platforms, preferences, problems, progress } from '../../db/schema.js';
import { adapters, type Adapter, type ContestRecord, type ProblemRecord, type SolveRecord } from '../../integrations/adapters.js';
import { badRequest } from '../../common/errors.js';
import { DateTime } from 'luxon';

const chunks = <T>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
const excluded = (col: string) => sql.raw(`excluded.${col}`);

export async function upsertContests(records: ContestRecord[], source: string) {
  const unique = [...new Map(records.filter((r) => !Number.isNaN(+r.startsAt) && r.endsAt > r.startsAt)
    .map((r) => [`${r.platform}:${r.externalId}`, r])).values()];
  for (const c of chunks(unique)) {
    await db.insert(contests).values(c.map((r) => ({ ...r, source }))).onConflictDoUpdate({
      target: [contests.platform, contests.externalId],
      set: { name: excluded('name'), url: excluded('url'), startsAt: excluded('starts_at'), endsAt: excluded('ends_at'), cancelled: false, fetchedAt: new Date() },
    });
  }
  return unique.length;
}

export async function upsertProblems(records: ProblemRecord[], source: string) {
  const unique = [...new Map(records.map((r) => [`${r.platform}:${r.externalId}`, r])).values()];
  for (const c of chunks(unique)) {
    await db.insert(problems).values(c.map((r) => ({ ...r, source }))).onConflictDoUpdate({
      target: [problems.platform, problems.externalId],
      set: { title: excluded('title'), url: excluded('url'), rating: excluded('rating'), difficulty: excluded('difficulty'), tags: excluded('tags') },
    });
  }
  return unique.length;
}

async function record(platform: string, error: string | null) {
  await db.update(platforms).set({ lastError: error, ...(error ? {} : { lastSyncAt: new Date() }) }).where(eq(platforms.slug, platform));
}

/** One platform failing never blocks the others; all failures are reported together. */
async function forEachSource(kind: 'contests' | 'problems', run: (a: Adapter, platform: string) => Promise<number>) {
  const enabled = new Set((await db.select().from(platforms).where(eq(platforms.enabled, true))).map((p) => p.slug));
  const report: Record<string, string> = {};
  const failures: string[] = [];
  for (const a of adapters.filter((x) => x[kind] && x.configured())) {
    for (const p of a.platforms.filter((x) => enabled.has(x))) {
      try {
        report[p] = `${await run(a, p)} ${kind}`;
        await record(p, null);
      } catch (e: any) {
        failures.push(`${p}: ${e.message}`);
        await record(p, `${kind}: ${String(e.message).slice(0, 300)}`);
      }
    }
  }
  if (failures.length) throw new Error(failures.join('; '));
  return report;
}

export const syncContests = () => forEachSource('contests', async (a, platform) => {
  const list = await a.contests!(platform);
  const n = await upsertContests(list, a.name);
  // A future contest that vanished from the source was cancelled or moved.
  if (n) {
    await db.update(contests).set({ cancelled: true }).where(and(
      eq(contests.platform, platform), eq(contests.source, a.name), gt(contests.startsAt, new Date()),
      notInArray(contests.externalId, list.map((c) => c.externalId))));
  }
  return n;
});

export const syncProblems = () => forEachSource('problems', async (a, platform) => {
  const records = await a.problems!(platform);
  // Never allow a faulty adapter to write records under another platform.
  const scoped = records.filter((r) => r.platform === platform);
  if (!scoped.length) throw new Error(`${a.name} returned no valid ${platform} problems`);
  return upsertProblems(scoped, a.name);
});

export async function applySolves(userId: string, platform: string, solves: SolveRecord[]) {
  const best = new Map<string, SolveRecord>();
  for (const s of solves) {
    const cur = best.get(s.externalId);
    if (!cur || (s.solved && (!cur.solved || s.at < cur.at))) best.set(s.externalId, s);
  }
  if (!best.size) return 0;
  const [pref] = await db.select({ tz: preferences.timezone }).from(preferences).where(eq(preferences.userId, userId));
  const known = await db.select({ id: problems.id, externalId: problems.externalId }).from(problems)
    .where(and(eq(problems.platform, platform), isNull(problems.ownerId)));
  const ids = new Map(known.map((k) => [k.externalId, k.id]));
  const matched = [...best.values()].filter((s) => ids.has(s.externalId));
  for (const c of chunks(matched)) {
    await db.insert(progress).values(c.map((s) => ({
      userId, problemId: ids.get(s.externalId)!, status: (s.solved ? 'SOLVED' : 'ATTEMPTED') as 'SOLVED' | 'ATTEMPTED',
      solvedAt: s.solved ? s.at : null,
    }))).onConflictDoUpdate({
      target: [progress.userId, progress.problemId],
      // Never downgrade a solved problem.
      set: {
        status: sql`CASE WHEN ${progress.status} = 'SOLVED' THEN ${progress.status} ELSE excluded.status END`,
        solvedAt: sql`COALESCE(${progress.solvedAt}, excluded.solved_at)`,
      },
    });
    const days = [...new Set(c.filter((s) => s.solved).map((s) => DateTime.fromJSDate(s.at, { zone: pref!.tz }).toISODate()!))];
    if (days.length) await db.insert(activityDays).values(days.map((day) => ({ userId, day }))).onConflictDoNothing();
  }
  return matched.length;
}

export async function syncAccount(userId: string, platform: string) {
  const [acc] = await db.select().from(platformAccounts).where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
  const a = adapters.find((x) => x.platforms.includes(platform) && x.submissions && x.configured());
  if (!acc || !a) throw badRequest('No linked account or no sync source for this platform');
  const n = await applySolves(userId, platform, await a.submissions!(acc.handle));
  await db.update(platformAccounts).set({ lastSyncAt: new Date() }).where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
  return { matched: n };
}
