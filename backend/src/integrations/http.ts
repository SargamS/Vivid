const lastCall = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET JSON with per-host spacing, timeout, and backoff on 429/5xx. */
export async function getJson<T>(url: string, opts: { minGapMs?: number; headers?: Record<string, string>; retries?: number } = {}): Promise<T> {
  const { host } = new URL(url);
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const slot = Math.max(Date.now(), (lastCall.get(host) ?? 0) + (opts.minGapMs ?? 1000));
    lastCall.set(host, slot);
    await sleep(slot - Date.now());
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'VIVID/1.0', accept: 'application/json', ...opts.headers },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return (await res.json()) as T;
      // Never put the URL query (which may carry credentials or handles) in errors.
      const err = new Error(`${host} responded ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw Object.assign(err, { permanent: true });
      throw err;
    } catch (e: any) {
      if (e.permanent || attempt >= retries) throw e;
      await sleep(2 ** attempt * 2000);
    }
  }
}


/** POST JSON with the same per-host spacing, timeout, and retry policy as getJson. */
export async function postJson<T>(
  url: string,
  body: unknown,
  opts: { minGapMs?: number; headers?: Record<string, string>; retries?: number } = {},
): Promise<T> {
  const { host } = new URL(url);
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const slot = Math.max(Date.now(), (lastCall.get(host) ?? 0) + (opts.minGapMs ?? 1000));
    lastCall.set(host, slot);
    await sleep(slot - Date.now());
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'user-agent': 'VIVID/1.0 (public problem catalogue sync)', accept: 'application/json', 'content-type': 'application/json', ...opts.headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return (await res.json()) as T;
      const err = new Error(`${host} responded ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw Object.assign(err, { permanent: true });
      throw err;
    } catch (e: any) {
      if (e.permanent || attempt >= retries) throw e;
      await sleep(2 ** attempt * 2000);
    }
  }
}


/** GET text/HTML with the same timeout, host spacing, and retry policy as JSON requests. */
export async function getText(url: string, opts: { minGapMs?: number; headers?: Record<string, string>; retries?: number } = {}): Promise<string> {
  const { host } = new URL(url);
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const slot = Math.max(Date.now(), (lastCall.get(host) ?? 0) + (opts.minGapMs ?? 1000));
    lastCall.set(host, slot);
    await sleep(slot - Date.now());
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; VIVID/1.0; +https://vivid-seven-lemon.vercel.app)', accept: 'text/html,application/json;q=0.9,*/*;q=0.8', ...opts.headers },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return await res.text();
      const err = new Error(`${host} responded ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw Object.assign(err, { permanent: true });
      throw err;
    } catch (e: any) {
      if (e.permanent || attempt >= retries) throw e;
      await sleep(2 ** attempt * 2000);
    }
  }
}
