import { and, eq, inArray, isNull, lt, or, lte, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { authTokens, extensionDevices, jobRuns, jobState, notifications, platformAccounts, platforms, sessions, syncLogs, users } from '../../db/schema.js';
import { log } from '../../common/log.js';
import { capabilities } from '../../integrations/adapters.js';
import { syncAccount, syncContests, syncProblems } from '../platforms/sync.js';
import { pickDaily } from '../potd/service.js';
import { notify, processDeliveries } from '../notifications/engine.js';
import { contestAlerts, dispatchAnnouncements, fireReminders, potdAlerts } from '../notifications/producers.js';
import { compareVersions, latestRelease } from '../extension/releases.js';

async function syncAccounts() {
  const due = (await db.select().from(platformAccounts)
    .where(or(isNull(platformAccounts.lastSyncAt), lt(platformAccounts.lastSyncAt, new Date(Date.now() - 2 * 3600_000))))
    .orderBy(sql`${platformAccounts.lastSyncAt} ASC NULLS FIRST`).limit(100))
    .filter((account) => capabilities(account.platform).profileSync.status === 'automatic' || capabilities(account.platform).solvedSync.status === 'automatic').slice(0, 20);
  let ok = 0, failed = 0;
  for (const a of due) {
    try { await syncAccount(a.userId, a.platform); ok++; } catch (e: any) {
      failed++;
      log.warn({ platform: a.platform, err: e.message }, 'account sync failed');
      // Keep lastSyncAt unchanged on failure so the account remains due and retries soon.
    }
  }
  return { ok, failed };
}

async function releaseCheck() {
  const latest = await latestRelease();
  if (!latest) return { notified: 0 };
  const devices = await db.select().from(extensionDevices).where(isNull(extensionDevices.revokedAt));
  let notified = 0;
  for (const d of devices.filter((x) => compareVersions(latest.version, x.extensionVersion) > 0)) {
    if (await notify({ userId: d.userId, type: 'extension', title: `VIVID extension ${latest.version} is available`, body: latest.notes.slice(0, 300), groupKey: 'extension', dedupeKey: `release:${latest.version}` })) notified++;
  }
  return { notified };
}

async function healthCheck() {
  const stale = (await db.select().from(platforms).where(eq(platforms.enabled, true))).filter((p) => {
    if (capabilities(p.slug).contests.status !== 'automatic') return false;
    return !!p.lastError || !p.lastSyncAt || Date.now() - p.lastSyncAt.getTime() > 6 * 3600_000;
  });
  if (stale.length) {
    const admins = await db.select({ id: users.id }).from(users).where(inArray(users.role, ['ADMIN', 'SUPER_ADMIN']));
    const day = new Date().toISOString().slice(0, 10);
    for (const a of admins) {
      await notify({ userId: a.id, type: 'announcement', title: 'Integration needs attention', body: stale.map((s) => `${s.name}: ${s.lastError ?? 'data is stale'}`).join('\n'), groupKey: 'health', dedupeKey: `health:${day}:${stale.map((s) => s.slug).join(',')}` });
    }
  }
  return { unhealthy: stale.map((s) => s.slug) };
}

async function cleanup() {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.delete(authTokens).where(lt(authTokens.expiresAt, new Date()));
  await db.delete(jobRuns).where(lt(jobRuns.startedAt, ago(14)));
  await db.delete(syncLogs).where(lt(syncLogs.createdAt, ago(30)));
  await db.delete(notifications).where(lt(notifications.createdAt, ago(90)));
  return {};
}

export const JOBS: Record<string, { everyMinutes: number; run: () => Promise<unknown> }> = {
  'sync-contests': { everyMinutes: 60, run: syncContests },
  'sync-problems': { everyMinutes: 1440, run: syncProblems },
  'sync-accounts': { everyMinutes: 30, run: syncAccounts },
  'potd-pick': { everyMinutes: 30, run: () => pickDaily() },
  'contest-alerts': { everyMinutes: 1, run: () => contestAlerts() },
  'potd-alerts': { everyMinutes: 5, run: () => potdAlerts() },
  reminders: { everyMinutes: 1, run: () => fireReminders() },
  announcements: { everyMinutes: 1, run: () => dispatchAnnouncements() },
  deliveries: { everyMinutes: 1, run: () => processDeliveries() },
  'release-check': { everyMinutes: 360, run: releaseCheck },
  'health-check': { everyMinutes: 60, run: healthCheck },
  cleanup: { everyMinutes: 1440, run: cleanup },
};

/** Due times and locks live in the database, so restarts and multiple instances are safe. */
export async function runJob(name: string, force = false) {
  const job = JOBS[name]!;
  const now = new Date();
  await db.insert(jobState).values({ name, nextRunAt: now }).onConflictDoNothing();
  const [lock] = await db.update(jobState).set({ lockedUntil: new Date(now.getTime() + 15 * 60_000), lastStartedAt: now })
    .where(and(eq(jobState.name, name), or(isNull(jobState.lockedUntil), lt(jobState.lockedUntil, now)), force ? undefined : lte(jobState.nextRunAt, now)))
    .returning();
  if (!lock) return { ran: false as const };
  let ok = true, detail: string;
  try {
    detail = JSON.stringify(await job.run() ?? {});
  } catch (e: any) {
    ok = false;
    detail = String(e.message);
    log.error({ job: name, err: detail }, 'job failed');
  }
  const failures = ok ? 0 : lock.failures + 1;
  const delay = ok ? job.everyMinutes : Math.min(job.everyMinutes, 2 ** Math.min(failures, 10));
  await db.update(jobState).set({ lockedUntil: null, failures, nextRunAt: new Date(now.getTime() + delay * 60_000), ...(ok ? { lastSuccessAt: now } : {}) }).where(eq(jobState.name, name));
  await db.insert(jobRuns).values({ name, ok, detail: detail.slice(0, 1000), startedAt: now });
  return { ran: true as const, ok, detail };
}

let ticking = false;
export async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    // Short jobs first so a slow sync never delays reminders already due.
    for (const [name] of Object.entries(JOBS).sort((a, b) => a[1].everyMinutes - b[1].everyMinutes)) await runJob(name);
  } finally { ticking = false; }
}
