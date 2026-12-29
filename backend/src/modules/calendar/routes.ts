import { and, asc, between, eq, gte, isNotNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { DateTime } from 'luxon';
import multer from 'multer';
import ICAL from 'ical.js';
import { db } from '../../db/client.js';
import { authTokens, contests, events, potd, preferences, reminders, users } from '../../db/schema.js';
import { createRouter, uuidParam } from '../../common/http.js';
import { badRequest, notFound } from '../../common/errors.js';
import { occurrences, timezone, validateRRule } from '../../common/time.js';
import { config } from '../../config.js';
import { randomToken, sha256 } from '../../common/crypto.js';
import { issueToken } from '../auth/service.js';
import { potdRows } from '../potd/routes.js';
import { fireTime } from '../notifications/producers.js';

const { router, route } = createRouter('Calendar & Reminders');
export const calendarRouter = router;

const getPref = async (userId: string) => (await db.select().from(preferences).where(eq(preferences.userId, userId)))[0]!;

export async function calendarItems(userId: string, from: Date, to: Date) {
  const pref = await getPref(userId);
  const contestRows = await db.select().from(contests).where(and(eq(contests.cancelled, false), between(contests.startsAt, from, to)))
    .orderBy(asc(contests.startsAt)).limit(1000);
  const eventRows = await db.select().from(events).where(and(eq(events.userId, userId), lte(events.startsAt, to),
    or(isNotNull(events.rrule), gte(events.endsAt, from))));
  const reminderRows = await db.select().from(reminders).where(and(eq(reminders.userId, userId), lte(reminders.startsAt, to)));
  const day = (d: Date) => DateTime.fromJSDate(d, { zone: pref.timezone }).toISODate()!;
  const potds = await potdRows(between(potd.day, day(from), day(to)), 400);

  type Item = { type: 'contest' | 'potd' | 'event' | 'reminder'; id: string; title: string; start: Date; end: Date; allDay: boolean; url: string | null; platform?: string; color?: string };
  const items: Item[] = [];
  for (const c of contestRows) {
    if (pref.contestPlatforms.length && !pref.contestPlatforms.includes(c.platform)) continue;
    items.push({ type: 'contest', id: c.id, title: c.name, start: c.startsAt, end: c.endsAt, allDay: false, url: c.url, platform: c.platform });
  }
  for (const p of potds) {
    const start = DateTime.fromISO(p.day, { zone: pref.timezone });
    items.push({ type: 'potd', id: p.id, title: `POTD: ${p.problem.title}`, start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate(), allDay: true, url: p.problem.url, platform: p.platform });
  }
  for (const e of eventRows) {
    const length = e.endsAt.getTime() - e.startsAt.getTime();
    for (const start of occurrences(e.startsAt, e.rrule, e.timezone, new Date(from.getTime() - length), to)) {
      const end = new Date(start.getTime() + length);
      if (end >= from) items.push({ type: 'event', id: e.id, title: e.title, start, end, allDay: e.allDay, url: e.url, color: e.color });
    }
  }
  for (const r of reminderRows) {
    const off = r.offsetMinutes * 60_000;
    for (const occ of occurrences(r.startsAt, r.rrule, r.timezone, new Date(from.getTime() + off), new Date(to.getTime() + off))) {
      const at = new Date(occ.getTime() - off);
      items.push({ type: 'reminder', id: r.id, title: r.title, start: at, end: at, allDay: false, url: null });
    }
  }
  return items.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function rangeFor(view: 'month' | 'week' | 'day', date: string | undefined, zone: string, weekStartsOn: number) {
  const d = date ? DateTime.fromISO(date, { zone }) : DateTime.now().setZone(zone);
  let start = d.startOf(view === 'week' ? 'day' : view);
  if (view === 'week') start = start.minus({ days: (start.weekday - weekStartsOn + 7) % 7 });
  const end = start.plus(view === 'month' ? { months: 1 } : view === 'week' ? { weeks: 1 } : { days: 1 }).minus({ milliseconds: 1 });
  return { from: start.toJSDate(), to: end.toJSDate() };
}

route({
  method: 'get', path: '/calendar', summary: 'Month, week or day view in the user\'s timezone', access: 'any',
  query: z.object({ view: z.enum(['month', 'week', 'day']).default('month'), date: z.iso.date().optional(), type: z.enum(['contest', 'potd', 'event', 'reminder']).optional() }),
  handler: async ({ auth, query }) => {
    const pref = await getPref(auth.userId);
    const { from, to } = rangeFor(query.view, query.date, pref.timezone, pref.weekStartsOn);
    const items = await calendarItems(auth.userId, from, to);
    return { view: query.view, timezone: pref.timezone, from, to, items: query.type ? items.filter((i) => i.type === query.type) : items };
  },
});

const rrule = z.string().max(200).transform(validateRRule).nullable().optional();
const eventBody = z.strictObject({
  title: z.string().trim().min(1).max(200), description: z.string().max(5000).nullable().optional(),
  url: z.url({ protocol: /^https?$/ }).max(500).nullable().optional(),
  startsAt: z.coerce.date(), endsAt: z.coerce.date(), allDay: z.boolean().optional(), timezone: timezone.optional(), rrule,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

route({
  method: 'post', path: '/calendar/events', summary: 'Create a personal event', access: 'any', status: 201, body: eventBody,
  handler: async ({ auth, body }) => {
    if (body.endsAt < body.startsAt) throw badRequest('endsAt must not be before startsAt');
    if ((await db.$count(events, eq(events.userId, auth.userId))) >= 2000) throw badRequest('Event limit reached');
    const tz = body.timezone ?? (await getPref(auth.userId)).timezone;
    return (await db.insert(events).values({ ...body, timezone: tz, userId: auth.userId }).returning())[0];
  },
});

const ownEvent = async (id: string, userId: string) => {
  const [e] = await db.select().from(events).where(and(eq(events.id, id), eq(events.userId, userId)));
  if (!e) throw notFound('Event');
  return e;
};

route({
  method: 'get', path: '/calendar/events/:id', summary: 'Get an event', access: 'any', params: uuidParam,
  handler: async ({ auth, params }) => ownEvent(params.id, auth.userId),
});

route({
  method: 'patch', path: '/calendar/events/:id', summary: 'Update an event (its reminders move with it)', access: 'any', params: uuidParam, body: eventBody.partial(),
  handler: async ({ auth, params, body }) => {
    const old = await ownEvent(params.id, auth.userId);
    const next = { ...old, ...body };
    if (next.endsAt < next.startsAt) throw badRequest('endsAt must not be before startsAt');
    const [e] = await db.update(events).set({ ...body, updatedAt: new Date() }).where(eq(events.id, old.id)).returning();
    for (const r of await db.select().from(reminders).where(eq(reminders.eventId, old.id))) {
      await db.update(reminders).set({
        startsAt: e!.startsAt, rrule: e!.rrule, timezone: e!.timezone,
        nextFireAt: fireTime(e!.startsAt, e!.rrule, e!.timezone, r.offsetMinutes, new Date()),
      }).where(eq(reminders.id, r.id));
    }
    return e;
  },
});

route({
  method: 'delete', path: '/calendar/events/:id', summary: 'Delete an event', access: 'any', params: uuidParam,
  handler: async ({ auth, params }) => {
    await ownEvent(params.id, auth.userId);
    await db.delete(events).where(eq(events.id, params.id));
    return null;
  },
});

route({
  method: 'get', path: '/reminders', summary: 'My reminders', access: 'any',
  handler: async ({ auth }) => db.select().from(reminders).where(eq(reminders.userId, auth.userId)).orderBy(asc(reminders.nextFireAt)).limit(500),
});

route({
  method: 'post', path: '/reminders', summary: 'Create a one-time or recurring reminder, optionally tied to a contest or event', access: 'any', status: 201,
  body: z.strictObject({
    title: z.string().trim().min(1).max(200).optional(), at: z.coerce.date().optional(), rrule, timezone: timezone.optional(),
    contestId: z.uuid().optional(), eventId: z.uuid().optional(), offsetMinutes: z.number().int().min(0).max(43_200).default(0),
  }).refine((v) => [v.at, v.contestId, v.eventId].filter(Boolean).length === 1, 'Provide exactly one of at, contestId or eventId')
    .refine((v) => !v.rrule || !!v.at, 'rrule applies only to reminders created with "at"'),
  handler: async ({ auth, body }) => {
    if ((await db.$count(reminders, eq(reminders.userId, auth.userId))) >= 500) throw badRequest('Reminder limit reached');
    let startsAt = body.at!, title = body.title, rule = body.rrule ?? null;
    let zone = body.timezone ?? (await getPref(auth.userId)).timezone;
    if (body.contestId) {
      const [c] = await db.select().from(contests).where(eq(contests.id, body.contestId));
      if (!c) throw notFound('Contest');
      startsAt = c.startsAt; title ??= c.name;
    }
    if (body.eventId) {
      const e = await ownEvent(body.eventId, auth.userId);
      startsAt = e.startsAt; title ??= e.title; rule = e.rrule; zone = e.timezone;
    }
    if (!title) throw badRequest('title is required');
    const nextFireAt = fireTime(startsAt, rule, zone, body.offsetMinutes, new Date());
    if (!nextFireAt) throw badRequest('That reminder time is already in the past');
    return (await db.insert(reminders).values({
      userId: auth.userId, title, startsAt, timezone: zone, rrule: rule, nextFireAt,
      offsetMinutes: body.offsetMinutes, contestId: body.contestId, eventId: body.eventId,
    }).returning())[0];
  },
});

route({
  method: 'delete', path: '/reminders/:id', summary: 'Delete a reminder', access: 'any', params: uuidParam,
  handler: async ({ auth, params }) => {
    const r = await db.delete(reminders).where(and(eq(reminders.id, params.id), eq(reminders.userId, auth.userId))).returning({ id: reminders.id });
    if (!r.length) throw notFound('Reminder');
    return null;
  },
});

// ---- iCalendar ----
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = ' '; }
    cur += ch;
  }
  return [...out, cur].join('\r\n');
}

/** Recurring events are written as dated instances in UTC, which every client reads correctly. */
async function toIcs(userId: string) {
  const now = DateTime.utc();
  const items = await calendarItems(userId, now.minus({ months: 1 }).toJSDate(), now.plus({ months: 12 }).toJSDate());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VIVID//Calendar//EN', 'CALSCALE:GREGORIAN'];
  for (const i of items) {
    lines.push('BEGIN:VEVENT', `UID:${i.type}-${i.id}-${i.start.getTime()}@vivid`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(i.start)}`, `DTEND:${stamp(i.end)}`, `SUMMARY:${esc(i.title)}`);
    if (i.url) lines.push(`URL:${i.url.replace(/[\r\n]/g, '')}`);
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

route({
  method: 'get', path: '/calendar/export.ics', summary: 'Download my calendar as .ics', access: 'web',
  handler: async ({ auth, res }) => { res.type('text/calendar').attachment('vivid.ics').send(await toIcs(auth.userId)); },
});

route({
  method: 'post', path: '/calendar/feed', summary: 'Create a private subscription URL (works with Google Calendar "From URL"); replaces the old one', access: 'web',
  handler: async ({ auth }) => {
    const token = await issueToken(auth.userId, 'CALENDAR_FEED', 60 * 24 * 365 * 5, randomToken());
    return { url: `${config.API_URL}/api/v1/calendar/feed/${token}` };
  },
});
route({
  method: 'delete', path: '/calendar/feed', summary: 'Revoke the subscription URL', access: 'web',
  handler: async ({ auth }) => { await db.delete(authTokens).where(and(eq(authTokens.userId, auth.userId), eq(authTokens.purpose, 'CALENDAR_FEED'))); return null; },
});
route({
  method: 'get', path: '/calendar/feed/:token', summary: 'Subscription feed (the token is the credential)',
  params: z.object({ token: z.string().max(100) }), limit: { max: 60, minutes: 15 },
  handler: async ({ params, res }) => {
    const [row] = await db.select({ userId: authTokens.userId }).from(authTokens).innerJoin(users, eq(users.id, authTokens.userId))
      .where(and(eq(authTokens.tokenHash, sha256(params.token)), eq(authTokens.purpose, 'CALENDAR_FEED'), eq(users.status, 'ACTIVE'), gte(authTokens.expiresAt, new Date())));
    if (!row) throw notFound('Feed');
    res.type('text/calendar').send(await toIcs(row.userId));
  },
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024, files: 1 } });

export function parseIcs(text: string, fallbackZone: string) {
  const root = new ICAL.Component(ICAL.parse(text));
  const toDate = (prop: any): Date => {
    const t = prop.getFirstValue();
    const tzid = prop.getParameter('tzid');
    const zone = t.zone?.tzid === 'UTC' ? 'UTC' : tzid && DateTime.local().setZone(tzid).isValid ? tzid : fallbackZone;
    return DateTime.fromObject({ year: t.year, month: t.month, day: t.day, hour: t.hour, minute: t.minute, second: t.second }, { zone }).toJSDate();
  };
  return root.getAllSubcomponents('vevent').slice(0, 500).flatMap((v) => {
    const start = v.getFirstProperty('dtstart');
    if (!start) return [];
    const startsAt = toDate(start);
    const allDay = !!(start.getFirstValue() as any).isDate;
    const end = v.getFirstProperty('dtend');
    const endsAt = end ? toDate(end) : new Date(startsAt.getTime() + (allDay ? 86_400_000 : 3_600_000));
    const rule = v.getFirstPropertyValue('rrule');
    let parsed: string | null = null;
    try { parsed = rule ? validateRRule(String(rule)) : null; } catch { return []; } // unsupported recurrence: skip
    const tzid = start.getParameter('tzid') as string | undefined;
    return [{
      title: String(v.getFirstPropertyValue('summary') ?? 'Untitled').slice(0, 200),
      description: String(v.getFirstPropertyValue('description') ?? '').slice(0, 5000) || null,
      startsAt, endsAt: endsAt < startsAt ? startsAt : endsAt, allDay, rrule: parsed,
      timezone: tzid && DateTime.local().setZone(tzid).isValid ? tzid : fallbackZone,
      importUid: String(v.getFirstPropertyValue('uid') ?? sha256(`${startsAt.toISOString()}${v.getFirstPropertyValue('summary')}`)).slice(0, 300),
    }];
  });
}

route({
  method: 'post', path: '/calendar/import', summary: 'Import an .ics file (multipart field "file", max 512 KB)', access: 'web',
  limit: { max: 10, minutes: 15 }, before: [upload.single('file')],
  handler: async ({ auth, req }) => {
    if (!req.file) throw badRequest('Attach an .ics file in the "file" field');
    let parsed;
    try { parsed = parseIcs(req.file.buffer.toString('utf8'), (await getPref(auth.userId)).timezone); } catch { throw badRequest('Not a valid iCalendar file'); }
    if (!parsed.length) return { imported: 0, skipped: 0 };
    if ((await db.$count(events, eq(events.userId, auth.userId))) + parsed.length > 2000) throw badRequest('Event limit reached');
    const r = await db.insert(events).values(parsed.map((e) => ({ ...e, userId: auth.userId }))).onConflictDoNothing().returning({ id: events.id });
    return { imported: r.length, skipped: parsed.length - r.length };
  },
});
