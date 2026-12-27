import { DateTime, IANAZone } from 'luxon';
import rrule from 'rrule';
import { z } from 'zod';
import { badRequest } from './errors.js';

export const timezone = z.string().refine((v) => IANAZone.isValidZone(v), 'Unknown IANA timezone');
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');

const { RRule } = rrule;

const ALLOWED_FREQ = new Set<number>([RRule.DAILY, RRule.WEEKLY, RRule.MONTHLY, RRule.YEARLY]);
const ALLOWED_KEYS = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST', 'BYSETPOS']);

export function validateRRule(input: string): string {
  const rule = input.replace(/^RRULE:/i, '').toUpperCase();
  const keys = rule.split(';').map((p) => p.split('=')[0]!);
  if (rule.length > 200 || keys.some((k) => !ALLOWED_KEYS.has(k))) throw badRequest('Unsupported recurrence rule');
  let opts;
  try { opts = RRule.parseString(rule); } catch { throw badRequest('Invalid recurrence rule'); }
  if (opts.freq === undefined || !ALLOWED_FREQ.has(opts.freq)) throw badRequest('Recurrence must be daily or less frequent');
  if (opts.interval !== undefined && opts.interval !== null && (opts.interval < 1 || opts.interval > 1000)) throw badRequest('Invalid interval');
  return rule;
}

// rrule is evaluated on "floating" wall-clock time, then mapped back to the zone,
// so a 09:00 reminder stays at 09:00 across daylight-saving changes.
const toFloating = (d: Date, zone: string) => {
  const l = DateTime.fromJSDate(d, { zone });
  return new Date(Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute, l.second));
};
const fromFloating = (d: Date, zone: string) => DateTime.fromObject({
  year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
  hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(),
}, { zone }).toJSDate();

const build = (start: Date, rule: string, zone: string) =>
  new RRule({ ...RRule.parseString(rule), dtstart: toFloating(start, zone) });

/** Start times falling inside [from, to]. */
export function occurrences(start: Date, rule: string | null, zone: string, from: Date, to: Date, limit = 400): Date[] {
  if (!rule) return start >= from && start <= to ? [start] : [];
  return build(start, rule, zone)
    .between(toFloating(from, zone), toFloating(to, zone), true, (_d, n) => n < limit)
    .map((d) => fromFloating(d, zone));
}
export function nextOccurrence(start: Date, rule: string | null, zone: string, after: Date): Date | null {
  if (!rule) return start > after ? start : null;
  const n = build(start, rule, zone).after(toFloating(after, zone), false);
  return n ? fromFloating(n, zone) : null;
}

/** If `now` is inside the user's quiet hours, the instant they end; otherwise `now`. */
export function afterQuietHours(now: Date, zone: string, start: string | null, end: string | null): Date {
  if (!start || !end || start === end) return now;
  const local = DateTime.fromJSDate(now, { zone });
  const hm = local.toFormat('HH:mm');
  const inside = start < end ? hm >= start && hm < end : hm >= start || hm < end;
  if (!inside) return now;
  const [hour, minute] = end.split(':').map(Number) as [number, number];
  let until = local.set({ hour, minute, second: 0, millisecond: 0 });
  if (until <= local) until = until.plus({ days: 1 });
  return until.toJSDate();
}
