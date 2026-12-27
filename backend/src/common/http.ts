import { Router, type Request, type Response, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import { config, corsOrigins } from '../config.js';
import { sha256 } from './crypto.js';
import { AppError, forbidden, unauthorized } from './errors.js';

export type Role = 'USER' | 'ADMIN' | 'SUPER_ADMIN';
export interface Auth {
  userId: string; role: Role; email: string; verified: boolean;
  sessionId: string; kind: 'web' | 'extension'; deviceId: string | null;
}
/** web = website session only; any = website or extension; extension = extension only. */
type Access = 'public' | 'optional' | 'web' | 'any' | 'extension' | 'admin' | 'super';

export const COOKIE = 'vivid_session';

async function authenticate(req: Request): Promise<Auth | null> {
  const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  const cookie = req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const token = bearer ?? cookie;
  if (!token) return null;
  const [row] = await db.select({ s: sessions, u: users }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())));
  if (!row || row.u.status !== 'ACTIVE') return null;
  // CSRF: cookie-authenticated writes must come from an allowed origin.
  if (!bearer && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if (!origin || !corsOrigins.includes(origin)) throw forbidden('Origin not allowed');
  }
  if (Date.now() - row.s.lastSeenAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, row.s.id));
  }
  return {
    userId: row.u.id, role: row.u.role, email: row.u.email, verified: !!row.u.emailVerifiedAt,
    sessionId: row.s.id, kind: row.s.kind, deviceId: row.s.deviceId,
  };
}

function authorize(access: Access, auth: Auth | null) {
  if (access === 'public' || access === 'optional') return;
  if (!auth) throw unauthorized();
  if (access === 'any') return;
  if (access === 'extension') { if (auth.kind !== 'extension') throw forbidden('Extension token required'); return; }
  if (auth.kind !== 'web') throw forbidden('Not available to the extension');
  if (access === 'admin' && auth.role === 'USER') throw forbidden('Admin role required');
  if (access === 'super' && auth.role !== 'SUPER_ADMIN') throw forbidden('Super admin role required');
}

interface Spec<P extends z.ZodType, Q extends z.ZodType, B extends z.ZodType> {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  summary: string;
  access?: Access;
  params?: P; query?: Q; body?: B;
  status?: number;
  limit?: { max: number; minutes: number };
  before?: RequestHandler[];
  handler: (ctx: {
    params: z.output<P>; query: z.output<Q>; body: z.output<B>;
    auth: Auth; req: Request; res: Response;
  }) => Promise<unknown>;
}

export const registry: Array<Spec<any, any, any> & { tag: string }> = [];

export class Paged { constructor(public items: unknown[], public meta: Record<string, unknown>) {} }
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const paged = (items: unknown[], q: { page: number; limit: number }, total: number) =>
  new Paged(items, { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) });
export const uuidParam = z.object({ id: z.uuid() });

export function createRouter(tag: string) {
  const router = Router();
  function route<P extends z.ZodType, Q extends z.ZodType, B extends z.ZodType>(spec: Spec<P, Q, B>) {
    registry.push({ ...spec, tag });
    const stack: RequestHandler[] = [];
    if (spec.limit && config.NODE_ENV !== 'test') {
      stack.push(rateLimit({
        windowMs: spec.limit.minutes * 60_000, limit: spec.limit.max, standardHeaders: 'draft-8', legacyHeaders: false,
        message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
      }));
    }
    const guard: RequestHandler = async (req, res, next) => {
      const access = spec.access ?? 'public';
      const auth = access === 'public' ? null : await authenticate(req);
      authorize(access, auth);
      res.locals.auth = auth;
      next();
    };
    stack.push(guard, ...(spec.before ?? []));
    router[spec.method](spec.path, ...stack, async (req, res) => {
      const out = await spec.handler({
        params: spec.params ? spec.params.parse(req.params) : (req.params as any),
        query: spec.query ? spec.query.parse(req.query) : (req.query as any),
        body: spec.body ? spec.body.parse(req.body ?? {}) : (undefined as any),
        auth: res.locals.auth, req, res,
      });
      if (res.headersSent) return;
      if (out instanceof Paged) res.json({ success: true, data: out.items, meta: out.meta });
      else res.status(spec.status ?? 200).json({ success: true, data: out ?? null });
    });
  }
  return { router, route };
}

export function errorHandler(err: any, _req: Request, res: Response, next: (e?: unknown) => void) {
  if (res.headersSent) return next(err);
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof z.ZodError) {
    e = new AppError(400, 'VALIDATION_ERROR', 'Request validation failed',
      err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  } else if (err?.cause?.code === '23505' || err?.code === '23505') e = new AppError(409, 'CONFLICT', 'Already exists');
  else if (err?.cause?.code === '23503' || err?.code === '23503') e = new AppError(400, 'BAD_REQUEST', 'Referenced record does not exist');
  else if (err?.name === 'MulterError') e = new AppError(400, 'UPLOAD_ERROR', err.message);
  else if (err?.status >= 400 && err.status < 500) e = new AppError(err.status, 'BAD_REQUEST', 'Malformed request');
  else {
    res.locals.log?.error({ err }, 'unhandled');
    e = new AppError(500, 'INTERNAL', 'Something went wrong');
  }
  res.status(e.status).json({ success: false, error: { code: e.code, message: e.message, details: e.details } });
}
