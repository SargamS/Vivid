import { and, eq, gt, isNull, like, notInArray, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { activityDays, contestParticipation, contests, platformAccounts, platforms, preferences, problems, progress } from '../../db/schema.js';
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
    if (!cur || (s.solved && (!cur.solved || (!!s.at && (!cur.at || s.at < cur.at))))) best.set(s.externalId, s);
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
      solvedAt: s.solved ? s.at ?? null : null,
    }))).onConflictDoUpdate({
      target: [progress.userId, progress.problemId],
      // Never downgrade a solved problem.
      set: {
        status: sql`CASE WHEN ${progress.status} = 'SOLVED' THEN ${progress.status} ELSE excluded.status END`,
        solvedAt: sql`COALESCE(${progress.solvedAt}, excluded.solved_at)`,
      },
    });
    const days = pref ? [...new Set(c.filter((s) => s.solved && s.at).map((s) => DateTime.fromJSDate(s.at!, { zone: pref.tz }).toISODate()!))] : [];
    if (days.length) await db.insert(activityDays).values(days.map((day) => ({ userId, day }))).onConflictDoNothing();
  }
  return matched.length;
}

export async function syncAccount(userId: string, platform: string) {
  const [acc] = await db.select().from(platformAccounts).where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
  if (!acc) throw badRequest('No linked account for this platform');

  // Profile and submission sources are resolved independently. This matters when
  // a platform has separate public services for profile statistics and activity.
  const profileAdapter = adapters.find((x) => x.platforms.includes(platform) && x.profile && x.configured());
  const submissionAdapter = adapters.find((x) => x.platforms.includes(platform) && x.submissions && x.configured());
  if (!profileAdapter && !submissionAdapter) throw badRequest('No public profile or activity sync source is available for this platform');

  let profileSynced = false;
  let profileError: string | null = null;
  if (profileAdapter?.profile) {
    try {
      const profile = await profileAdapter.profile(acc.handle);
      await db.update(platformAccounts).set({ profileData: profile as unknown as Record<string, unknown>, profileSyncAt: new Date(), profileSyncError: null })
        .where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
      profileSynced = true;
    } catch (error) {
      profileError = String((error as Error)?.message ?? error).slice(0, 300);
      await db.update(platformAccounts).set({ profileSyncError: profileError })
        .where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
    }
  }

  let matched = 0;
  let contestsMatched = 0;
  let submissionError: string | null = null;
  let activityAvailable = false;
  if (submissionAdapter?.submissions) {
    try {
      const submissions = await submissionAdapter.submissions(acc.handle);
      activityAvailable = true;
      matched = await applySolves(userId, platform, submissions);
      const activity = new Map<string, Date[]>();
      for (const item of submissions) if (item.contestExternalId && item.at) {
        const list = activity.get(item.contestExternalId) ?? [];
        list.push(item.at);
        activity.set(item.contestExternalId, list);
      }
      for (const [externalId, dates] of activity) {
        const [contest] = await db.select({ id: contests.id }).from(contests)
          .where(and(eq(contests.platform, platform), eq(contests.externalId, externalId)));
        const [matchedByUrl] = contest ? [contest] : await db.select({ id: contests.id }).from(contests)
          .where(and(eq(contests.platform, platform), like(contests.url, `%/contests/${externalId}%`))).limit(1);
        const resolvedContest = contest ?? matchedByUrl;
        if (!resolvedContest) continue;
        const firstActivityAt = new Date(Math.min(...dates.map(Number)));
        const lastActivityAt = new Date(Math.max(...dates.map(Number)));
        await db.insert(contestParticipation).values({ userId, contestId: resolvedContest.id, platform, externalId, firstActivityAt, lastActivityAt })
          .onConflictDoUpdate({ target: [contestParticipation.userId, contestParticipation.contestId], set: { firstActivityAt, lastActivityAt, updatedAt: new Date() } });
        contestsMatched++;
      }
    } catch (error) {
      submissionError = String((error as Error)?.message ?? error).slice(0, 300);
    }
  }

  if (!profileSynced && !activityAvailable) {
    const message = [profileError, submissionError].filter(Boolean).join('; ') || 'No public profile or activity data was returned';
    await db.update(platformAccounts).set({ lastSyncError: message.slice(0, 300) })
      .where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
    throw new Error(message);
  }

  const syncedAt = new Date();
  await db.update(platformAccounts).set({ lastSyncAt: syncedAt, lastSyncError: submissionError })
    .where(and(eq(platformAccounts.userId, userId), eq(platformAccounts.platform, platform)));
  return {
    platform, profileSynced, profileSource: profileAdapter?.name ?? null, profileError,
    activityAvailable,
    activityStatus: submissionAdapter ? (activityAvailable ? 'available' : 'failed') : 'not_exposed',
    activitySource: submissionAdapter?.name ?? null, submissionError,
    matched, contestsMatched, syncedAt,
  };
}
