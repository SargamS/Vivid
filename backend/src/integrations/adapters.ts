import { config } from '../config.js';
import { getJson, postJson } from './http.js';

export interface ContestRecord { platform: string; externalId: string; name: string; url: string; startsAt: Date; endsAt: Date }
export interface ProblemRecord { platform: string; externalId: string; title: string; url: string; difficulty: string | null; rating: number | null; tags: string[] }
export interface SolveRecord { externalId: string; solved: boolean; at: Date }

export interface DailyProblemRecord { day: string; problem: ProblemRecord }

export interface Adapter {
  name: string;
  platforms: string[];
  official: boolean;
  configured(): boolean;
  contests?(platform: string): Promise<ContestRecord[]>;
  problems?(platform?: string): Promise<ProblemRecord[]>;
  /** Returns the platform's actual official daily problem, when one exists. */
  dailyProblem?(): Promise<DailyProblemRecord>;
  submissions?(handle: string): Promise<SolveRecord[]>;
}

const difficultyOf = (rating: number | null) => (rating === null ? null : rating < 1200 ? 'Easy' : rating < 1900 ? 'Medium' : 'Hard');

// ---- Codeforces: official public API (at most 1 request per 2 seconds) ----
const cf = async <T>(method: string): Promise<T> => {
  const r = await getJson<{ status: string; result: T; comment?: string }>(`https://codeforces.com/api/${method}`, { minGapMs: 2100 });
  if (r.status !== 'OK') throw new Error(`Codeforces: ${r.comment ?? 'request failed'}`);
  return r.result;
};
type CfProblem = { contestId?: number; index: string; name: string; rating?: number; tags: string[] };

export const codeforces: Adapter = {
  name: 'codeforces', platforms: ['codeforces'], official: true,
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
  async submissions(handle) {
    const r = await cf<Array<{ creationTimeSeconds: number; verdict?: string; problem: CfProblem }>>(
      `user.status?handle=${encodeURIComponent(handle)}&from=1&count=1000`);
    return r.filter((s) => s.problem.contestId).map((s) => ({
      externalId: `${s.problem.contestId}${s.problem.index}`, solved: s.verdict === 'OK', at: new Date(s.creationTimeSeconds * 1000),
    }));
  },
};

// ---- CLIST: keyed aggregator API (10 requests per minute) ----
const CLIST_HOSTS: Record<string, string> = {
  leetcode: 'leetcode.com', codechef: 'codechef.com', atcoder: 'atcoder.jp',
  geeksforgeeks: 'geeksforgeeks.org', hackerrank: 'hackerrank.com',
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
  name: 'leetcode-public-graphql', platforms: ['leetcode'], official: false,
  configured: () => true,
  async dailyProblem() {
    const query = `query questionOfToday {
      activeDailyCodingChallengeQuestion {
        date
        link
        question { questionFrontendId title titleSlug difficulty topicTags { name } }
      }
    }`;
    const payload = await postJson<{
      data?: { activeDailyCodingChallengeQuestion?: {
        date?: string; link?: string;
        question?: { questionFrontendId?: string; title?: string; titleSlug?: string; difficulty?: string; topicTags?: Array<{ name?: string }> };
      } };
      errors?: Array<{ message?: string }>;
    }>('https://leetcode.com/graphql/', { query, operationName: 'questionOfToday' }, {
      minGapMs: 1500, headers: { referer: 'https://leetcode.com/problemset/' },
    });
    if (payload.errors?.length) throw new Error(`LeetCode daily question: ${payload.errors[0]?.message ?? 'query failed'}`);
    const daily = payload.data?.activeDailyCodingChallengeQuestion;
    const q = daily?.question;
    if (!daily?.date || !q?.titleSlug || !q.title || !q.difficulty) {
      throw new Error('LeetCode returned an incomplete official daily question');
    }
    const slug = q.titleSlug.trim();
    return {
      day: daily.date,
      problem: {
        platform: 'leetcode', externalId: slug, title: q.title.trim(),
        url: `https://leetcode.com/problems/${encodeURIComponent(slug)}/`,
        difficulty: q.difficulty, rating: null,
        tags: (q.topicTags ?? []).map((t) => String(t.name ?? '').trim()).filter(Boolean),
      },
    };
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
  name: 'codechef-public-catalogue', platforms: ['codechef'], official: false,
  configured: () => true,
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
          : /^hard$/i.test(rawDifficulty) ? 'Hard' : (rawDifficulty || null);
      const rawRating = r.rating ?? r.difficultyRating;
      const rating = typeof rawRating === 'number' && Number.isFinite(rawRating) ? Math.round(rawRating) : null;
      const tagValue = r.tags ?? r.topics ?? r.tagList;
      const tags = Array.isArray(tagValue) ? tagValue.map((t) => typeof t === 'string' ? t : String((t as any)?.name ?? '')).filter(Boolean) : [];
      records.push({ platform: 'codechef', externalId, title, url, difficulty, rating, tags });
    }
    if (!records.length) throw new Error('CodeChef response contained no recognisable problems; upstream format may have changed');
    return records;
  },
};

// ---- AtCoder Problems: community-run API, not affiliated with AtCoder ----
const AC = 'https://kenkoooo.com/atcoder';
export const atcoderProblems: Adapter = {
  name: 'atcoder-problems', platforms: ['atcoder'], official: false,
  configured: () => config.ENABLE_ATCODER_PROBLEMS,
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
    const r = await getJson<Array<{ problem_id: string; result: string; epoch_second: number }>>(
      `${AC}/atcoder-api/v3/user/submissions?user=${encodeURIComponent(handle)}&from_second=0`, { minGapMs: 1500 });
    return r.map((s) => ({ externalId: s.problem_id, solved: s.result === 'AC', at: new Date(s.epoch_second * 1000) }));
  },
};

export const adapters: Adapter[] = [codeforces, clist, atcoderProblems, leetcode, codechef];

export const PLATFORMS = [
  { slug: 'codeforces', name: 'Codeforces', url: 'https://codeforces.com', hosts: ['codeforces.com'] },
  { slug: 'leetcode', name: 'LeetCode', url: 'https://leetcode.com', hosts: ['leetcode.com'] },
  { slug: 'codechef', name: 'CodeChef', url: 'https://www.codechef.com', hosts: ['codechef.com'] },
  { slug: 'atcoder', name: 'AtCoder', url: 'https://atcoder.jp', hosts: ['atcoder.jp'] },
  { slug: 'geeksforgeeks', name: 'GeeksforGeeks', url: 'https://www.geeksforgeeks.org', hosts: ['geeksforgeeks.org'] },
  { slug: 'hackerrank', name: 'HackerRank', url: 'https://www.hackerrank.com', hosts: ['hackerrank.com'] },
];

export const hostAllowed = (url: string, hosts: string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch { return false; }
};

/** What actually works for a platform with the current configuration. */
export function capabilities(platform: string) {
  const find = (fn: 'contests' | 'problems' | 'submissions') => {
    const a = adapters.find((x) => x.platforms.includes(platform) && x[fn]);
    if (!a) return { status: 'manual_only' as const, source: null };
    return { status: a.configured() ? 'automatic' as const : 'needs_configuration' as const, source: a.name, official: a.official };
  };
  return {
    contests: find('contests'), problemCatalogue: find('problems'), solvedSync: find('submissions'),
    officialPotd: (() => {
      const a = adapters.find((x) => x.platforms.includes(platform) && x.dailyProblem);
      return a ? { status: a.configured() ? 'automatic' as const : 'needs_configuration' as const, source: a.name, official: true }
        : { status: 'manual_only' as const, source: null };
    })(),
    vividPick: find('problems'),
  };
}
