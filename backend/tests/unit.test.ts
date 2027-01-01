import { describe, expect, it } from 'vitest';
import { PRESETS, CATEGORIES, contrast } from '../src/modules/themes/presets.js';
import { tokensSchema } from '../src/modules/themes/tokens.js';
import { afterQuietHours, nextOccurrence, occurrences, validateRRule } from '../src/common/time.js';
import { compareVersions } from '../src/modules/extension/releases.js';
import { extractGfgSubmissionRecords, fixUrl, hostAllowed } from '../src/integrations/adapters.js';
import { parseIcs } from '../src/modules/calendar/routes.js';
import { sniffImage } from '../src/modules/themes/routes.js';

describe('theme presets', () => {
  it('has 60 unique, schema-valid presets across 10 categories', () => {
    expect(PRESETS).toHaveLength(60);
    expect(CATEGORIES).toHaveLength(10);
    expect(new Set(PRESETS.map((p) => p.slug)).size).toBe(60);
    expect(new Set(PRESETS.map((p) => JSON.stringify(p.tokens.colors))).size).toBe(60);
    for (const p of PRESETS) expect(() => tokensSchema.parse(p.tokens), p.slug).not.toThrow();
  });
  it('keeps text and code readable in every preset', () => {
    for (const { slug, tokens: t } of PRESETS) {
      expect(contrast(t.colors.text, t.colors.background), slug).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.panels.foreground, t.panels.background), slug).toBeGreaterThanOrEqual(4.5);
      for (const [k, c] of Object.entries(t.syntax)) expect(contrast(c, t.editor.background), `${slug} ${k}`).toBeGreaterThanOrEqual(3);
      expect(contrast(t.buttons.foreground, t.buttons.background), slug).toBeGreaterThanOrEqual(3);
    }
  });
  it('rejects CSS injection and unknown keys', () => {
    const t = structuredClone(PRESETS[0]!.tokens) as any;
    t.colors.background = 'url(javascript:alert(1))';
    expect(tokensSchema.safeParse(t).success).toBe(false);
    expect(tokensSchema.safeParse({ ...PRESETS[0]!.tokens, script: 'x' }).success).toBe(false);
  });
});

describe('time', () => {
  it('keeps local wall-clock time across a DST change', () => {
    const start = new Date('2027-03-13T14:00:00Z'); // 09:00 in New York
    const [a, b] = occurrences(start, 'FREQ=DAILY', 'America/New_York', start, new Date('2027-03-14T23:00:00Z'));
    expect(a!.toISOString()).toBe('2027-03-13T14:00:00.000Z');
    expect(b!.toISOString()).toBe('2027-03-14T13:00:00.000Z');
    expect(nextOccurrence(start, null, 'UTC', new Date('2028-01-01'))).toBeNull();
  });
  it('rejects overly frequent recurrence', () => {
    expect(() => validateRRule('FREQ=SECONDLY')).toThrow();
    expect(() => validateRRule('FREQ=DAILY;BYHOUR=1,2,3')).toThrow();
    expect(validateRRule('RRULE:FREQ=WEEKLY;BYDAY=MO')).toBe('FREQ=WEEKLY;BYDAY=MO');
  });
  it('defers to the end of overnight quiet hours', () => {
    const r = afterQuietHours(new Date('2027-01-01T18:00:00Z'), 'Asia/Kolkata', '23:00', '07:00'); // 23:30 IST
    expect(r.toISOString()).toBe('2027-01-02T01:30:00.000Z');
    const noon = new Date('2027-01-01T06:30:00Z');
    expect(afterQuietHours(noon, 'Asia/Kolkata', '23:00', '07:00')).toEqual(noon);
  });
});

describe('helpers', () => {
  it('compares versions numerically', () => expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0));
  it('checks hosts strictly', () => {
    expect(hostAllowed('https://www.codechef.com/x', ['codechef.com'])).toBe(true);
    expect(hostAllowed('https://codechef.com.evil.example/x', ['codechef.com'])).toBe(false);
    expect(hostAllowed('http://codechef.com/x', ['codechef.com'])).toBe(false);
  });
  it('repairs CLIST CodeChef links', () => expect(fixUrl('https://www.codechef.comSTART1')).toBe('https://www.codechef.com/START1'));
  it('extracts GFG solved problems from difficulty-grouped result payloads', () => {
    const rows = extractGfgSubmissionRecords({
      status: 'success', result: {
        School: [{ pname: 'School task', slug: 'school-task', user_subtime: 1798830000 }],
        Basic: [{ pname: 'Basic task', slug: 'basic-task', user_subtime: 1798830100 }],
        Easy: [{ pname: 'Easy task', slug: 'easy-task', user_subtime: 1798830200 }],
        Medium: [{ pname: 'Medium task', slug: 'medium-task', user_subtime: 1798830300 }],
        Hard: [{ pname: 'Hard task', slug: 'hard-task', user_subtime: 1798830400 }],
      },
    });
    expect(rows.map((row) => row.externalId).sort()).toEqual(['basic-task', 'easy-task', 'hard-task', 'medium-task', 'school-task']);
    expect(rows.every((row) => row.solved && row.at instanceof Date)).toBe(true);
  });
  it('does not treat GFG aggregate stats as individual submissions', () => {
    expect(extractGfgSubmissionRecords({ status: 'success', result: { totalSolved: 25, solvedStats: { easy: 10, medium: 10, hard: 5 } } })).toEqual([]);
  });
  it('refuses SVG uploads', () => expect(sniffImage(Buffer.from('<svg onload="x"/>'))).toBeNull());
  it('parses ICS times in their own timezone', () => {
    const [e] = parseIcs('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;TZID=Asia/Kolkata:20270110T093000\r\nSUMMARY:Practice\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 'UTC');
    expect(e!.startsAt.toISOString()).toBe('2027-01-10T04:00:00.000Z');
  });
});

describe('web push library', () => {
  it('builds an encrypted request with real VAPID keys (no network)', async () => {
    const { generateVAPIDKeys, generateRequestDetails } = await import('web-push');
    const { createECDH, randomBytes } = await import('node:crypto');
    const k = generateVAPIDKeys();
    const client = createECDH('prime256v1'); client.generateKeys();
    const req = await generateRequestDetails(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: client.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } },
      '{"title":"hi"}', { vapidDetails: { subject: 'mailto:a@example.test', ...k } });
    expect(req.headers.Authorization).toMatch(/^vapid /);
    expect(req.body).toBeTruthy();
  });
});
