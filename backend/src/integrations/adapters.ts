import { config } from '../config.js';
import { getJson, getText, postJson } from './http.js';

export interface ContestRecord { platform: string; externalId: string; name: string; url: string; startsAt: Date; endsAt: Date }
export interface ProblemRecord { platform: string; externalId: string; title: string; url: string; difficulty: string | null; rating: number | null; tags: string[] }
export interface SolveRecord { externalId: string; solved: boolean; at?: Date | null; contestExternalId?: string }
export interface ProfileRecord {
  handle: string; displayName?: string | null; avatarUrl?: string | null; profileUrl: string;
  rating?: number | null; maxRating?: number | null; rank?: string | null; globalRank?: number | null;
  totalSolved?: number | null; solvedByDifficulty?: Record<string, number>; contestsParticipated?: number | null;
  badges?: string[]; reputation?: number | null; contributionPoints?: number | null;
  activityCalendar?: Record<string, number>; source: string; coverage: 'full' | 'partial';
}

export interface Adapter {
  name: string;
  platforms: string[];
  official: boolean;
  coverage?: 'full' | 'recent';
  configured(): boolean;
  contests?(platform: string): Promise<ContestRecord[]>;
  problems?(platform?: string): Promise<ProblemRecord[]>;
  officialPotd?(): Promise<ProblemRecord | null>;
  submissions?(handle: string): Promise<SolveRecord[]>;
  profile?(handle: string): Promise<ProfileRecord>;
}

const difficultyOf = (rating: number | null) => (rating === null ? null : rating < 1200 ? 'Easy' : rating < 1900 ? 'Medium' : 'Hard');
const asObject = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const asNumber = (...values: unknown[]): number | null => { for (const value of values) { const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(/[,\s]/g, '')) : NaN; if (Number.isFinite(n)) return n; } return null; };
const asString = (...values: unknown[]): string | null => { for (const value of values) if (typeof value === 'string' && value.trim()) return value.trim(); return null; };
function findDeep(value: unknown, keys: string[], depth = 0): unknown {
  if (depth > 7 || !value || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) { for (const item of value) { const found = findDeep(item, keys, depth + 1); if (found !== undefined) return found; } return undefined; }
  const obj = value as Record<string, unknown>;
  for (const key of keys) if (obj[key] !== undefined && obj[key] !== null) return obj[key];
  for (const child of Object.values(obj)) { const found = findDeep(child, keys, depth + 1); if (found !== undefined) return found; }
  return undefined;
}
const safeAvatar = (value: unknown) => typeof value === 'string' && /^https:\/\//i.test(value) ? value : null;

// ---- Codeforces: official public API (at most 1 request per 2 seconds) ----
const cf = async <T>(method: string): Promise<T> => {
  const r = await getJson<{ status: string; result: T; comment?: string }>(`https://codeforces.com/api/${method}`, { minGapMs: 2100 });
  if (r.status !== 'OK') throw new Error(`Codeforces: ${r.comment ?? 'request failed'}`);
  return r.result;
};
type CfProblem = { contestId?: number; index: string; name: string; rating?: number; tags: string[] };

export const codeforces: Adapter = {
  name: 'codeforces', platforms: ['codeforces'], official: true, coverage: 'recent',
  configured: () => true,
  async contests() {
    const all = await cf<Array<{ id: number; name: string; phase: string; durationSeconds: number; startTimeSeconds?: number }>>('contest.list?gym=false');
    const cutoff = Date.now() / 1000 - 30 * 86_400;
    return all.filter((c) => c.startTimeSeconds && c.startTimeSeconds > cutoff).map((c) => ({
      platform: 'codeforces', externalId: String(c.id), name: c.name, url: `https://codeforces.com/contest/${c.id}`,
      startsAt: new Date(c.startTimeSeconds! * 1000), endsAt: new Date((c.startTimeSeconds! + c.durationSeconds) * 1000),
    }));
  },
  async problems() {
    const r = await cf<{ problems: CfProblem[] }>('problemset.problems');
    return r.problems.filter((p) => p.contestId).map((p) => ({
      platform: 'codeforces', externalId: `${p.contestId}${p.index}`, title: p.name,
      url: `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`,
      rating: p.rating ?? null, difficulty: difficultyOf(p.rating ?? null), tags: p.tags,
    }));
  },
  async profile(handle) {
    const users = await cf<Array<{ handle: string; firstName?: string; lastName?: string; titlePhoto?: string; avatar?: string; rating?: number; maxRating?: number; rank?: string; maxRank?: string; contribution?: number }>>(`user.info?handles=${encodeURIComponent(handle)}`);
    const u = users[0];
    if (!u) throw new Error('Codeforces handle was not found');
    const history = await cf<Array<unknown>>(`user.rating?handle=${encodeURIComponent(handle)}`);
    return { handle: u.handle, displayName: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.handle, avatarUrl: safeAvatar(u.titlePhoto) ?? safeAvatar(u.avatar), profileUrl: `https://codeforces.com/profile/${encodeURIComponent(handle)}`, rating: u.rating ?? null, maxRating: u.maxRating ?? null, rank: u.rank ?? null, contestsParticipated: history.length, contributionPoints: u.contribution ?? null, source: 'Codeforces official API', coverage: 'full' as const };
  },
  async submissions(handle) {
    const r = await cf<Array<{ creationTimeSeconds: number; verdict?: string; problem: CfProblem }>>(
      `user.status?handle=${encodeURIComponent(handle)}&from=1&count=1000`);
    return r.filter((s) => s.problem.contestId).map((s) => ({
      externalId: `${s.problem.contestId}${s.problem.index}`, solved: s.verdict === 'OK', at: new Date(s.creationTimeSeconds * 1000),
      contestExternalId: String(s.problem.contestId),
    }));
  },
};

// ---- CLIST: keyed aggregator API (10 requests per minute) ----
const CLIST_HOSTS: Record<string, string> = {
  leetcode: 'leetcode.com', codechef: 'codechef.com', atcoder: 'atcoder.jp',
  geeksforgeeks: 'geeksforgeeks.org', hackerrank: 'hackerrank.com',
  topcoder: 'topcoder.com', code360: 'naukri.com/code360',
};
const utc = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
/** CLIST has emitted CodeChef links without the slash after the host. */
export const fixUrl = (u: string) => u.replace(/^(https?:\/\/(?:www\.)?codechef\.com)(?=[A-Za-z0-9])/, '$1/');

export const clist: Adapter = {
  name: 'clist', platforms: Object.keys(CLIST_HOSTS), official: false,
  configured: () => !!(config.CLIST_USERNAME && config.CLIST_API_KEY),
  async contests(platform) {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 19);
    const q = new URLSearchParams({ resource: CLIST_HOSTS[platform]!, start__gt: since, order_by: '-start', limit: '200' });
    const r = await getJson<{ objects: Array<{ id: number; event: string; href: string; start: string; end: string }> }>(
      `https://clist.by/api/v4/contest/?${q}`,
      { minGapMs: 6500, headers: { authorization: `ApiKey ${config.CLIST_USERNAME}:${config.CLIST_API_KEY}` } });
    return r.objects.map((c) => ({ platform, externalId: `clist-${c.id}`, name: c.event, url: fixUrl(c.href), startsAt: utc(c.start), endsAt: utc(c.end) }));
  },
};




// ---- Topcoder: CLIST-indexed public SRM/archive problem catalogue ----
// Topcoder SRM problems use class/method signatures rather than standard
// input/output. VIVID links to the original statement; it does not claim these
// can be run in VIVID's standard-I/O editor.
export const topcoderArchive: Adapter = {
  name: 'clist-topcoder-problem-archive', platforms: ['topcoder'], official: false,
  configured: () => !!(config.CLIST_USERNAME && config.CLIST_API_KEY),
  async problems() {
    const q = new URLSearchParams({ resource__regex: 'topcoder\\.com$', limit: '100', order_by: '-rating' });
    const payload = await getJson<{ objects?: Array<{ id?: number; name?: string; url?: string; rating?: number | null }> }>(
      `https://clist.by/api/v4/problem/?${q}`,
      { minGapMs: 6500, headers: { authorization: `ApiKey ${config.CLIST_USERNAME}:${config.CLIST_API_KEY}` } });
    if (!Array.isArray(payload.objects)) throw new Error('CLIST Topcoder problem response had an unexpected format');
    const rows: ProblemRecord[] = [];
    for (const p of payload.objects) {
      const title = String(p.name ?? '').trim();
      const url = String(p.url ?? '').trim();
      const id = String(p.id ?? '').trim();
      if (!title || !id || !/^https:\/\/(?:[a-z0-9-]+\.)*topcoder\.com\//i.test(url)) continue;
      const parsed = p.rating === null || p.rating === undefined ? NaN : Number(p.rating);
      const rating = Number.isFinite(parsed) ? Math.round(parsed) : null;
      rows.push({ platform: 'topcoder', externalId: id, title, url, rating, difficulty: difficultyOf(rating), tags: [] });
    }
    if (!rows.length) throw new Error('CLIST returned no usable Topcoder archive problems');
    return rows;
  },
};

export const topcoderProfile: Adapter = {
  name: 'topcoder-public-member-api', platforms: ['topcoder'], official: false, configured: () => true,
  async profile(handle) {
    const payload = await getJson<unknown>(`https://api.topcoder.com/v6/members/${encodeURIComponent(handle)}`, { minGapMs: 2000 });
    const root = Array.isArray(payload) ? asObject(payload[0]) : asObject(payload);
    const rawMember = root.member ?? root.result ?? root.data ?? root.content ?? root;
    const member = Array.isArray(rawMember) ? asObject(rawMember[0]) : asObject(rawMember);
    const ratingBlock = asObject(member.stats ?? member.rating ?? member);
    const resolved = asString(member.handle, member.username, member.userName);
    if (!resolved) throw new Error('Topcoder public member API did not resolve this handle');
    return { handle: resolved, displayName: asString(member.firstName, member.name) ?? resolved, avatarUrl: safeAvatar(member.photoURL ?? member.avatar), profileUrl: `https://www.topcoder.com/members/${encodeURIComponent(handle)}`, rating: asNumber(ratingBlock.rating, ratingBlock.currentRating, member.rating), maxRating: asNumber(ratingBlock.maxRating, member.maxRating), rank: asString(ratingBlock.rank, member.rank), globalRank: asNumber(ratingBlock.rank, member.rank), contestsParticipated: asNumber(ratingBlock.contests, member.contestsParticipated), totalSolved: null, source: 'Topcoder public Member API', coverage: 'partial' as const };
  },
};

// ---- LeetCode: public, undocumented GraphQL problem catalogue ----
// This endpoint is not a supported public API. Keep requests anonymous, small,
// rate-limited, and fail closed if LeetCode changes its response shape.
const LEETCODE_QUERY = `query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
  problemsetQuestionList: questionList(categorySlug: $categorySlug, limit: $limit, skip: $skip, filters: $filters) {
    total: totalNum
    questions: data { questionFrontendId title titleSlug difficulty isPaidOnly topicTags { name } }
  }
}`;

type LeetCodeQuestion = {
  questionFrontendId?: string;
  title?: string;
  titleSlug?: string;
  difficulty?: string;
  isPaidOnly?: boolean;
  topicTags?: Array<{ name?: string }>;
};

export const leetcode: Adapter = {
  name: 'leetcode-public-graphql', platforms: ['leetcode'], official: false, coverage: 'recent',
  configured: () => true,
  async officialPotd() {
    const payload = await postJson<{ data?: { activeDailyCodingChallengeQuestion?: { date?: string; link?: string; question?: { questionFrontendId?: string; title?: string; titleSlug?: string; difficulty?: string; topicTags?: Array<{ name?: string }> } } }; errors?: Array<{ message?: string }> }>(
      'https://leetcode.com/graphql/',
      { query: 'query questionOfToday { activeDailyCodingChallengeQuestion { date link question { questionFrontendId title titleSlug difficulty topicTags { name } } } }' },
      { minGapMs: 1500, headers: { referer: 'https://leetcode.com/problemset/' } },
    );
    if (payload.errors?.length) throw new Error(`LeetCode daily question: ${payload.errors[0]?.message ?? 'query failed'}`);
    const daily = payload.data?.activeDailyCodingChallengeQuestion;
    const q = daily?.question;
    if (!q?.titleSlug || !q.title || !q.questionFrontendId) throw new Error('LeetCode daily-question response was incomplete');
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(q.difficulty)) ? String(q.difficulty) : null;
    return { platform: 'leetcode', externalId: q.titleSlug, title: q.title, url: daily?.link?.startsWith('https://leetcode.com/') ? daily.link : `https://leetcode.com/problems/${encodeURIComponent(q.titleSlug)}/`, difficulty, rating: null, tags: (q.topicTags ?? []).map((t) => String(t.name ?? '').trim()).filter(Boolean) };
  },
  async profile(handle) {
    const payload = await postJson<{ data?: { matchedUser?: { username?: string; profile?: { realName?: string; userAvatar?: string; ranking?: number; reputation?: number }; submitStats?: { acSubmissionNum?: Array<{ difficulty?: string; count?: number }> }; userContestRanking?: { rating?: number; globalRanking?: number; attendedContestsCount?: number; topPercentage?: number } | null } }; errors?: Array<{ message?: string }> }>(
      'https://leetcode.com/graphql/',
      { query: 'query vividProfile($username: String!) { matchedUser(username: $username) { username profile { realName userAvatar ranking reputation } submitStats { acSubmissionNum { difficulty count } } userContestRanking { rating globalRanking attendedContestsCount topPercentage } } }', variables: { username: handle } },
      { minGapMs: 1500, headers: { referer: `https://leetcode.com/u/${encodeURIComponent(handle)}/` } },
    );
    if (payload.errors?.length) throw new Error(`LeetCode profile: ${payload.errors[0]?.message ?? 'query failed'}`);
    const u = payload.data?.matchedUser; if (!u) throw new Error('LeetCode username was not found or its profile is private');
    const counts = u.submitStats?.acSubmissionNum ?? [];
    const byDifficulty = Object.fromEntries(counts.map((x) => [String(x.difficulty ?? 'All'), Number(x.count ?? 0)]));
    const total = counts.find((x) => x.difficulty === 'All')?.count ?? counts.reduce((n, x) => n + Number(x.count ?? 0), 0);
    return { handle: u.username ?? handle, displayName: u.profile?.realName || handle, avatarUrl: safeAvatar(u.profile?.userAvatar), profileUrl: `https://leetcode.com/u/${encodeURIComponent(handle)}/`, rating: u.userContestRanking?.rating ?? null, globalRank: u.userContestRanking?.globalRanking ?? null, totalSolved: Number(total), solvedByDifficulty: byDifficulty, contestsParticipated: u.userContestRanking?.attendedContestsCount ?? null, reputation: u.profile?.reputation ?? null, source: 'LeetCode public GraphQL endpoint (undocumented)', coverage: 'partial' as const };
  },
  async submissions(handle) {
    // LeetCode exposes this anonymous profile query, but it is undocumented and
    // returns only the latest 20 accepted submissions. We deliberately label
    // this as partial coverage rather than treating it as complete history.
    const payload = await postJson<{ data?: { recentAcSubmissionList?: Array<{ titleSlug?: string; timestamp?: string }> }; errors?: Array<{ message?: string }> }>(
      'https://leetcode.com/graphql/',
      { query: 'query recentAccepted($username: String!, $limit: Int!) { recentAcSubmissionList(username: $username, limit: $limit) { titleSlug timestamp } }', variables: { username: handle, limit: 20 } },
      { minGapMs: 1500, headers: { referer: `https://leetcode.com/u/${encodeURIComponent(handle)}/` } },
    );
    if (payload.errors?.length) throw new Error(`LeetCode submissions: ${payload.errors[0]?.message ?? 'query failed'}`);
    const rows = payload.data?.recentAcSubmissionList;
    if (!Array.isArray(rows)) throw new Error('LeetCode profile returned no public accepted-submission history');
    return rows.filter((row) => !!row.titleSlug).map((row) => ({
      externalId: String(row.titleSlug), solved: true,
      at: new Date(Number(row.timestamp ?? 0) * 1000),
    })).filter((row) => Number.isFinite(row.at.getTime()));
  },
  async problems() {
    const out: ProblemRecord[] = [];
    const limit = 100;
    let skip = 0;
    let total = Number.POSITIVE_INFINITY;
    // A hard cap protects the service if the upstream total is malformed.
    while (skip < total && skip < 20_000) {
      const payload = await postJson<{
        data?: { problemsetQuestionList?: { total?: number; questions?: LeetCodeQuestion[] } };
        errors?: Array<{ message?: string }>;
      }>('https://leetcode.com/graphql/', {
        query: LEETCODE_QUERY,
        variables: { categorySlug: '', skip, limit, filters: {} },
        operationName: 'problemsetQuestionList',
      }, { minGapMs: 1500, headers: { referer: 'https://leetcode.com/problemset/' } });
      if (payload.errors?.length) throw new Error(`LeetCode GraphQL: ${payload.errors[0]?.message ?? 'query failed'}`);
      const page = payload.data?.problemsetQuestionList;
      if (!page || !Array.isArray(page.questions)) throw new Error('LeetCode returned an unexpected problem-list response');
      if (typeof page.total === 'number' && Number.isFinite(page.total)) total = page.total;
      if (!page.questions.length) break;
      for (const q of page.questions) {
        const id = String(q.questionFrontendId ?? '').trim();
        const slug = String(q.titleSlug ?? '').trim();
        const title = String(q.title ?? '').trim();
        const difficulty = String(q.difficulty ?? '').trim();
        if (!id || !slug || !title || !['Easy', 'Medium', 'Hard'].includes(difficulty) || q.isPaidOnly) continue;
        out.push({
          platform: 'leetcode', externalId: slug, title,
          url: `https://leetcode.com/problems/${encodeURIComponent(slug)}/`,
          difficulty, rating: null,
          tags: (q.topicTags ?? []).map((t) => String(t.name ?? '').trim()).filter(Boolean),
        });
      }
      skip += page.questions.length;
      if (page.questions.length < limit) break;
    }
    if (skip >= 20_000 && skip < total) throw new Error('LeetCode catalogue exceeded the safe 20,000-problem sync limit');
    if (!out.length) throw new Error('LeetCode returned no usable public problems');
    return out;
  },
};

// ---- CodeChef: community-reported public catalogue endpoint ----
// Response formats have changed over time; accept only recognisable records.
function findProblemArray(value: unknown, depth = 0): any[] | null {
  if (depth > 4 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) return value;
  const obj = value as Record<string, unknown>;
  for (const key of ['problems', 'data', 'items', 'result', 'content']) {
    const found = findProblemArray(obj[key], depth + 1);
    if (found) return found;
  }
  return null;
}

export const codechef: Adapter = {
  name: 'codechef-public-catalogue', platforms: ['codechef'], official: false, coverage: 'recent',
  configured: () => true,
  async profile(handle) {
    const payload = asObject(await getJson<unknown>(`https://codechef-stats.tashif.codes/${encodeURIComponent(handle)}/profile`, { minGapMs: 2500 }));
    const nested = asObject(payload.data ?? payload.profile ?? payload);
    const rating = asNumber(nested.rating, nested.currentRating, nested.current_rating);
    const totalSolved = asNumber(nested.totalProblemsSolved, nested.total_problems_solved, nested.problemsSolved, nested.problems_solved);
    if (rating === null && totalSolved === null && !asString(nested.handle, nested.username)) throw new Error('CodeChef public profile response did not contain usable profile fields');
    return { handle, displayName: asString(nested.name, nested.fullName, nested.username) ?? handle, profileUrl: `https://www.codechef.com/users/${encodeURIComponent(handle)}`, rating, maxRating: asNumber(nested.highestRating, nested.highest_rating, nested.maxRating), rank: asString(nested.globalRank, nested.global_rank, nested.stars), globalRank: asNumber(nested.globalRank, nested.global_rank), totalSolved, contestsParticipated: asNumber(nested.contestsParticipated, nested.contests_participated), source: 'Community CodeChef profile API', coverage: 'partial' as const };
  },
  async problems() {
    const payload = await getJson<unknown>('https://www.codechef.com/api/list/problems', { minGapMs: 2500 });
    const rows = findProblemArray(payload);
    if (!rows) throw new Error('CodeChef catalogue response did not contain a problem list');
    const records: ProblemRecord[] = [];
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const externalId = String(r.problemCode ?? r.problem_code ?? r.code ?? r.id ?? '').trim();
      const title = String(r.title ?? r.name ?? r.problemName ?? '').trim();
      if (!externalId || !title) continue;
      const rawUrl = String(r.url ?? r.link ?? r.problemUrl ?? '').trim();
      const safeUrl = /^https?:\/\/(?:www\.)?codechef\.com\//i.test(rawUrl);
      const url = safeUrl ? rawUrl : `https://www.codechef.com/problems/${encodeURIComponent(externalId)}`;
      const rawDifficulty = String(r.difficulty ?? r.difficultyLevel ?? '').trim();
      const difficulty: string | null = /^school$|^easy$/i.test(rawDifficulty) ? 'Easy'
        : /^(medium|moderate)$/i.test(rawDifficulty) ? 'Medium'
          : /^hard$/i.test(rawDifficulty) ? 'Hard' : null;
      const rawRating = r.rating ?? r.difficultyRating;
      const parsedRating = rawRating === null || rawRating === undefined || rawRating === '' ? NaN : Number(rawRating);
      const rating = Number.isFinite(parsedRating) ? Math.round(parsedRating) : null;
      const tagValue = r.tags ?? r.topics ?? r.tagList;
      const tags = Array.isArray(tagValue) ? tagValue.map((t) => typeof t === 'string' ? t : String((t as any)?.name ?? '')).filter(Boolean) : [];
      records.push({ platform: 'codechef', externalId, title, url, difficulty, rating, tags });
    }
    if (!records.length) throw new Error('CodeChef response contained no recognisable problems; upstream format may have changed');
    return records;
  },
};

// ---- GeeksforGeeks: official daily problem endpoint ----
// This endpoint is date-bound and can return 452 when no problem is scheduled.
// In that case we fail closed rather than relabel a random problem as official.
function findGfgProblem(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 7 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) { const found = findGfgProblem(item, depth + 1); if (found) return found; }
    return null;
  }
  const obj = value as Record<string, unknown>;
  const title = obj.problem_name ?? obj.title ?? obj.name ?? obj.problemName;
  const url = obj.problem_url ?? obj.url ?? obj.link ?? obj.problemUrl;
  const slug = obj.slug ?? obj.problem_slug ?? obj.problemSlug;
  if (typeof title === 'string' && title.trim() && (typeof url === 'string' || typeof slug === 'string')) return obj;
  for (const child of Object.values(obj)) { const found = findGfgProblem(child, depth + 1); if (found) return found; }
  return null;
}

async function fetchGfgPotd(): Promise<ProblemRecord> {
  const payload = await getJson<unknown>('https://practiceapi.geeksforgeeks.org/api/vr/problems-of-day/problem/today/', { minGapMs: 2500, headers: { referer: 'https://www.geeksforgeeks.org/problem-of-the-day/', origin: 'https://www.geeksforgeeks.org' } });
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const dailyDate = String(root.date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dailyDate)) throw new Error('GeeksforGeeks POTD response did not contain a valid daily date');
  const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (dailyDate !== todayIst) throw new Error(`GeeksforGeeks POTD date mismatch: expected ${todayIst}, received ${dailyDate}`);
  const row = findGfgProblem(payload);
  if (!row) throw new Error('GeeksforGeeks POTD response did not contain a recognisable problem');
  const title = String(row.problem_name ?? row.title ?? row.name ?? row.problemName ?? '').trim();
  const rawUrl = String(row.problem_url ?? row.url ?? row.link ?? row.problemUrl ?? '').trim();
  const slug = String(row.slug ?? row.problem_slug ?? row.problemSlug ?? '').trim();
  const id = String(row.problem_id ?? row.id ?? row.problemId ?? slug).trim();
  const url = rawUrl.startsWith('https://www.geeksforgeeks.org/') ? rawUrl
    : rawUrl.startsWith('/') ? `https://www.geeksforgeeks.org${rawUrl}`
      : slug ? `https://www.geeksforgeeks.org/problems/${encodeURIComponent(slug)}/` : '';
  if (!title || !id || !url) throw new Error('GeeksforGeeks POTD fields were incomplete');
  const rawDifficulty = String(row.difficulty ?? '').trim().toLowerCase();
  const difficulty = rawDifficulty === 'basic' || rawDifficulty === 'easy' ? 'Easy'
    : rawDifficulty === 'medium' ? 'Medium' : rawDifficulty === 'hard' ? 'Hard' : null;
  if (!/^https:\/\/www\.geeksforgeeks\.org\/problems\//i.test(url)) throw new Error('GeeksforGeeks POTD returned an unexpected problem URL');
  const canonicalSlug = slug || url.match(/\/problems\/([^/?#]+)/)?.[1] || id;
  return { platform: 'geeksforgeeks', externalId: canonicalSlug, title, url, difficulty, rating: null, tags: Array.isArray(row.tags) ? row.tags.map(String) : [] };
}

/**
 * GFG's practice API has returned several nested shapes over time. Current
 * responses place solved questions under `result` and group them by difficulty
 * (school/basic/easy/medium/hard), each with a `questions` array. Older variants
 * use `data`, `submissions`, or `solvedProblems`. Walk the JSON tree and only
 * accept objects that actually identify a problem by slug or canonical URL.
 */
export function parseGfgSubmissions(payload: unknown): SolveRecord[] {
  const root = asObject(payload);
  const status = asString(root.status)?.toLowerCase();
  if (status === 'failed' || status === 'error') {
    throw new Error(asString(root.message, root.error) ?? 'GeeksforGeeks rejected the submissions request');
  }

  const bySlug = new Map<string, SolveRecord>();
  const visited = new Set<object>();
  let recognisedContainer = false;

  const walk = (value: unknown, depth = 0): void => {
    if (depth > 12 || !value || typeof value !== 'object') return;
    if (visited.has(value as object)) return;
    visited.add(value as object);

    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }

    const row = value as Record<string, unknown>;
    const slug = asString(row.slug, row.problem_slug, row.problemSlug, row.problem_name_slug);
    const rawUrl = asString(row.questionUrl, row.problemUrl, row.url, row.link, row.problem_url);
    const urlSlug = rawUrl?.match(/\/problems\/([^/?#]+)/i)?.[1];
    const externalId = slug ?? urlSlug;
    if (externalId) {
      const stamp = asNumber(row.user_subtime, row.submittedAt, row.timestamp, row.createdAt);
      const at = stamp === null ? null : new Date(stamp < 1_000_000_000_000 ? stamp * 1000 : stamp);
      const key = externalId.toLowerCase();
      const validAt = at && Number.isFinite(at.getTime()) ? at : null;
      const previous = bySlug.get(key);
      if (!previous || (validAt && (!previous.at || validAt < previous.at))) {
        bySlug.set(key, { externalId, solved: true, at: validAt });
      }
    }

    for (const [key, child] of Object.entries(row)) {
      if (['questions', 'submissions', 'solvedProblems', 'problems'].includes(key) && Array.isArray(child)) recognisedContainer = true;
      walk(child, depth + 1);
    }
  };

  // The current upstream response uses `result`; include the full envelope so
  // the parser remains compatible with older wrappers and nested difficulty buckets.
  walk(payload);
  if (!bySlug.size && !recognisedContainer) {
    throw new Error('GeeksforGeeks submissions response had no recognised result/questions structure');
  }
  return [...bySlug.values()];
}

export const geeksforgeeks: Adapter = {
  name: 'geeksforgeeks-official-potd', platforms: ['geeksforgeeks'], official: true,
  configured: () => true,
  async profile(handle) {
    // Canonical profile and stats routes; the bare /{username} route is legacy.
    const [profilePayload, statsPayload] = await Promise.all([
      getJson<unknown>(`https://gfg-stats.tashif.codes/${encodeURIComponent(handle)}/profile`, { minGapMs: 2500 }),
      getJson<unknown>(`https://gfg-stats.tashif.codes/${encodeURIComponent(handle)}/stats`, { minGapMs: 2500 }),
    ]);
    const profile = asObject(asObject(profilePayload).data ?? asObject(profilePayload).profile ?? profilePayload);
    const stats = asObject(asObject(statsPayload).data ?? asObject(statsPayload).stats ?? statsPayload);
    const totalSolved = asNumber(stats.totalProblemsSolved, stats.totalSolved, stats.total_problems_solved, profile.totalProblemsSolved);
    const difficulty = asObject(stats.solvedStats ?? stats.problemsByDifficulty ?? stats.solvedByDifficulty);
    if (totalSolved === null && !asString(profile.userName, profile.username, profile.fullName)) throw new Error('GeeksforGeeks public profile API returned no usable statistics');
    return { handle, displayName: asString(profile.fullName, profile.name, profile.userName) ?? handle, avatarUrl: safeAvatar(profile.profilePicture ?? profile.avatar), profileUrl: `https://www.geeksforgeeks.org/user/${encodeURIComponent(handle)}/`, totalSolved, solvedByDifficulty: difficulty as Record<string, number>, rank: asString(stats.instituteRank, profile.instituteRank, profile.rank), contributionPoints: asNumber(stats.codingScore, stats.score, profile.codingScore), contestsParticipated: asNumber(stats.contestsParticipated, stats.contestCount), badges: Array.isArray(profile.badges) ? profile.badges.map(String) : [], source: 'GeeksforGeeks public profile + stats API', coverage: 'partial' as const };
  },
  async submissions(handle) {
    // Current public practice API returns `result` grouped by difficulty, with
    // each group's `questions` containing { slug, pname, user_subtime } records.
    const payload = await postJson<unknown>('https://practiceapi.geeksforgeeks.org/api/v1/user/problems/submissions/',
      { handle, requestType: '', year: '', month: '' },
      { minGapMs: 2500, headers: {
        origin: 'https://www.geeksforgeeks.org',
        referer: 'https://www.geeksforgeeks.org/',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      } });
    return parseGfgSubmissions(payload);
  },
  async officialPotd() { return fetchGfgPotd(); },
  // Keep today's official problem in the shared catalogue as well.
  async problems() { return [await fetchGfgPotd()]; },
};

// ---- HackerRank: community-maintained public challenge catalogue ----
// The catalogue contains titles/slugs but no trustworthy difficulty labels.
// Unknown difficulty remains null; VIVID may still select from this catalogue.
export const hackerrank: Adapter = {
  name: 'hackerrank-community-catalogue', platforms: ['hackerrank'], official: false, coverage: 'recent',
  configured: () => true,
  async profile(handle) {
    const payload = asObject(await getJson<unknown>(`https://hackerrank-stats.tashif.codes/${encodeURIComponent(handle)}`, { minGapMs: 2500 }));
    const nested = asObject(payload.data ?? payload.profile ?? payload);
    const totalSolved = asNumber(nested.totalSolved, nested.total_solved, nested.solved, nested.solvedChallenges);
    if (payload.status === 'error' || (totalSolved === null && !asString(nested.username, nested.name, nested.handle))) throw new Error('HackerRank public profile could not be resolved');
    return { handle, displayName: asString(nested.name, nested.fullName, nested.username) ?? handle, avatarUrl: safeAvatar(nested.avatar ?? nested.profilePicture), profileUrl: `https://www.hackerrank.com/${encodeURIComponent(handle)}`, rating: asNumber(nested.rating, nested.score), globalRank: asNumber(nested.ranking, nested.rank), totalSolved, contestsParticipated: asNumber(nested.contestsParticipated, nested.contests, nested.contestCount), reputation: asNumber(nested.reputation), contributionPoints: asNumber(nested.contributionPoints), source: 'Community HackerRank Stats API', coverage: 'partial' as const };
  },
  async submissions(handle) {
    const payload = asObject(await getJson<unknown>(`https://hackerrank-stats.tashif.codes/${encodeURIComponent(handle)}/profile`, { minGapMs: 2500 }));
    const rows = findProblemArray(findDeep(payload, ['recentSubmissions', 'submissions']) ?? payload);
    if (!rows) throw new Error('HackerRank profile does not expose a parseable recent-submissions list');
    return rows.flatMap((raw) => {
      const r = asObject(raw); const slug = asString(r.slug, r.challengeSlug, r.challenge_slug, r.slugName);
      const status = String(r.status ?? r.result ?? r.verdict ?? '').toLowerCase();
      if (!slug || !/(accepted|success|passed|solved)/.test(status)) return [];
      const stamp = asNumber(r.timestamp, r.createdAt, r.submittedAt) ?? Date.now();
      const at = new Date(stamp < 1_000_000_000_000 ? stamp * 1000 : stamp);
      return [{ externalId: slug, solved: true, at: Number.isFinite(at.getTime()) ? at : new Date() }];
    });
  },
  async problems() {
    const payload = await getJson<{ tracks?: Array<{ title?: string; name?: string; chapters?: Array<{ title?: string; name?: string; challenges?: Array<{ title?: string; name?: string }> }> }> }>(
      'https://raw.githubusercontent.com/yznpku/HackerRank/master/challenges.json', { minGapMs: 3000 });
    if (!Array.isArray(payload.tracks)) throw new Error('HackerRank challenge catalogue has an unexpected format');
    const out: ProblemRecord[] = [];
    for (const track of payload.tracks) for (const chapter of track.chapters ?? []) for (const challenge of chapter.challenges ?? []) {
      const title = String(challenge.title ?? '').trim();
      const slug = String(challenge.name ?? '').trim();
      if (!title || !slug || !/^[a-z0-9-]+$/i.test(slug)) continue;
      out.push({ platform: 'hackerrank', externalId: slug, title, url: `https://www.hackerrank.com/challenges/${encodeURIComponent(slug)}/problem`, difficulty: null, rating: null, tags: [String(track.title ?? track.name ?? '').trim(), String(chapter.title ?? chapter.name ?? '').trim()].filter(Boolean) });
    }
    if (!out.length) throw new Error('HackerRank catalogue contained no usable challenges');
    return out;
  },
};

// ---- AtCoder Problems: community-run API, not affiliated with AtCoder ----
const AC = 'https://kenkoooo.com/atcoder';
export const atcoderProblems: Adapter = {
  name: 'atcoder-problems', platforms: ['atcoder'], official: false,
  configured: () => config.ENABLE_ATCODER_PROBLEMS,
  async profile(handle) {
    const history = await getJson<Array<{ IsRated?: boolean; Place?: number; OldRating?: number; NewRating?: number; EndTime?: string; ContestScreenName?: string }>>(`https://atcoder.jp/users/${encodeURIComponent(handle)}/history/json`, { minGapMs: 1500 });
    if (!Array.isArray(history)) throw new Error('AtCoder profile history response was invalid');
    const rated = history.filter((x) => x.IsRated && Number.isFinite(Number(x.NewRating)));
    const ratings = rated.map((x) => Number(x.NewRating));
    return { handle, displayName: handle, profileUrl: `https://atcoder.jp/users/${encodeURIComponent(handle)}`, rating: ratings.at(-1) ?? null, maxRating: ratings.length ? Math.max(...ratings) : null, rank: null, contestsParticipated: history.length, totalSolved: null, source: 'AtCoder public rating-history endpoint + AtCoder Problems API', coverage: 'partial' as const };
  },
  async problems() {
    const list = await getJson<Array<{ id: string; contest_id: string; title: string }>>(`${AC}/resources/problems.json`, { minGapMs: 1500 });
    const models = await getJson<Record<string, { difficulty?: number }>>(`${AC}/resources/problem-models.json`, { minGapMs: 1500 });
    return list.map((p) => {
      const d = models[p.id]?.difficulty;
      const rating = d === undefined ? null : Math.max(0, Math.round(d));
      return { platform: 'atcoder', externalId: p.id, title: p.title, url: `https://atcoder.jp/contests/${p.contest_id}/tasks/${p.id}`, rating, difficulty: difficultyOf(rating), tags: [] };
    });
  },
  async submissions(handle) {
    const all: Array<{ problem_id: string; result: string; epoch_second: number }> = [];
    let from = 0;
    for (let page = 0; page < 100; page++) {
      const rows = await getJson<Array<{ problem_id: string; result: string; epoch_second: number }>>(
        `${AC}/atcoder-api/v3/user/submissions?user=${encodeURIComponent(handle)}&from_second=${from}`, { minGapMs: 1500 });
      if (!Array.isArray(rows)) throw new Error('AtCoder submissions response was invalid');
      all.push(...rows);
      if (rows.length < 500) break;
      const maxTime = Math.max(...rows.map((x) => Number(x.epoch_second) || 0));
      if (maxTime < from || maxTime === 0) break;
      from = maxTime + 1;
      if (page === 99) throw new Error('AtCoder submission history exceeded the safe 50,000-record sync limit');
    }
    return all.map((s) => ({ externalId: s.problem_id, solved: s.result === 'AC', at: new Date(s.epoch_second * 1000), contestExternalId: s.problem_id.match(/^([a-z]+\d+)_/i)?.[1] }));
  },
};

// ---- Code360: public profile page extraction. No private/session API is used. ----
export const code360Profile: Adapter = {
  name: 'code360-public-profile-page', platforms: ['code360'], official: false, coverage: 'recent',
  configured: () => true,
  async profile(handle) {
    const url = `https://www.naukri.com/code360/profile/${encodeURIComponent(handle)}`;
    const html = await getText(url, { minGapMs: 2500, headers: { referer: 'https://www.naukri.com/code360/' } });
    const jsonLd = [...html.matchAll(/<script[^>]+type=[\"']application\/ld\+json[\"'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => { try { return JSON.parse(m[1]); } catch { return null; } }).filter(Boolean);
    const next = html.match(/<script[^>]+id=[\"']__NEXT_DATA__[\"'][^>]*>([\s\S]*?)<\/script>/i);
    let state: unknown = jsonLd; if (next) { try { state = [state, JSON.parse(next[1])]; } catch { /* use JSON-LD only */ } }
    const totalSolved = asNumber(findDeep(state, ['totalSolved', 'totalProblemsSolved', 'problemsSolved', 'solvedCount']));
    const rating = asNumber(findDeep(state, ['rating', 'codingScore', 'currentRating']));
    const displayName = asString(findDeep(state, ['name', 'fullName', 'displayName', 'userName'])) ?? handle;
    const avatarUrl = safeAvatar(findDeep(state, ['avatar', 'avatarUrl', 'profilePicture', 'image']));
    if (totalSolved === null && rating === null && state === jsonLd && !jsonLd.length) throw new Error('Code360 profile page did not expose public structured profile data');
    return { handle, displayName, avatarUrl, profileUrl: url, rating, maxRating: asNumber(findDeep(state, ['maxRating', 'highestRating'])), rank: asString(findDeep(state, ['rank', 'globalRank'])), globalRank: asNumber(findDeep(state, ['globalRank', 'rank'])), totalSolved, contestsParticipated: asNumber(findDeep(state, ['contestsParticipated', 'contestCount'])), source: 'Code360 public profile page', coverage: 'partial' as const };
  },
};

export const adapters: Adapter[] = [codeforces, clist, topcoderArchive, topcoderProfile, atcoderProblems, leetcode, codechef, geeksforgeeks, hackerrank, code360Profile];

export const PLATFORMS = [
  { slug: 'codeforces', name: 'Codeforces', url: 'https://codeforces.com', hosts: ['codeforces.com'] },
  { slug: 'leetcode', name: 'LeetCode', url: 'https://leetcode.com', hosts: ['leetcode.com'] },
  { slug: 'codechef', name: 'CodeChef', url: 'https://www.codechef.com', hosts: ['codechef.com'] },
  { slug: 'atcoder', name: 'AtCoder', url: 'https://atcoder.jp', hosts: ['atcoder.jp'] },
  { slug: 'geeksforgeeks', name: 'GeeksforGeeks', url: 'https://www.geeksforgeeks.org', hosts: ['geeksforgeeks.org'] },
  { slug: 'hackerrank', name: 'HackerRank', url: 'https://www.hackerrank.com', hosts: ['hackerrank.com'] },
  { slug: 'topcoder', name: 'Topcoder', url: 'https://www.topcoder.com', hosts: ['topcoder.com'] },
  { slug: 'code360', name: 'Coding Ninjas / Code360', url: 'https://www.naukri.com/code360', hosts: ['naukri.com', 'codingninjas.com'] },
];

export const hostAllowed = (url: string, hosts: string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch { return false; }
};

/** What actually works for a platform with the current configuration. */
export function capabilities(platform: string) {
  const find = (fn: 'contests' | 'problems' | 'submissions' | 'profile') => {
    const a = adapters.find((x) => x.platforms.includes(platform) && x[fn]);
    if (!a) return { status: 'manual_only' as const, source: null };
    return { status: a.configured() ? 'automatic' as const : 'needs_configuration' as const, source: a.name, official: a.official, coverage: a.coverage ?? 'partial' as const };
  };
  return {
    contests: find('contests'), problemCatalogue: find('problems'), profileSync: find('profile'), solvedSync: find('submissions'),
    contestParticipation: ['codeforces', 'atcoder'].includes(platform) ? find('submissions') : { status: 'manual_only' as const, source: null },
    officialPotd: (() => { const a = adapters.find((x) => x.platforms.includes(platform) && x.officialPotd); return a ? { status: a.configured() ? 'automatic' as const : 'needs_configuration' as const, source: a.name } : { status: 'manual_only' as const, source: null }; })(),
    vividPick: find('problems'),
  };
}
