
const API_BASE_URL = '/api/v1';

type ApiOptions = {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
};

// The backend also sets a persistent, HttpOnly session cookie. Keep bearer tokens
// in memory/session storage only; cookie auth restores sessions after browser restarts.
let authToken = sessionStorage.getItem('vivid_token');

export function setAuthToken(token: string | null) {
  authToken = token;

  if (token) {
    sessionStorage.setItem('vivid_token', token);
  } else {
    sessionStorage.removeItem('vivid_token');
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: ApiOptions = {}
): Promise<T> {
  const url = new URL(
    `${API_BASE_URL}${path}`,
    window.location.origin
  );

  Object.entries(options.query || {}).forEach(([key, value]) => {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url.toString(), {
    method: options.method || 'GET',
    credentials: 'include',
    headers: {
      ...(options.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {}),
    },
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });

  const result = await response.json().catch(() => null);

  if (!response.ok || result?.success === false) {
    throw new ApiError(
      result?.error?.message || 'Something went wrong. Please try again.',
      response.status,
      result?.error?.code
    );
  }

  return result?.data ?? result;
}

export const api = {
  get: <T>(path: string, query?: ApiOptions['query']) =>
    request<T>(path, { query }),

  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body }),

  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body }),

  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body }),

  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'DELETE', body }),
};
