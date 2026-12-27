import { z } from 'zod';
import { registry } from './http.js';

const json = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' }) as any;

export function openapiDocument(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of registry) {
    const path = `/api/v1${r.path}`.replace(/:(\w+)/g, '{$1}');
    const parameters: unknown[] = [];
    const names = [...r.path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
    for (const name of names) parameters.push({ name, in: 'path', required: true, schema: { type: 'string' } });
    if (r.query) {
      const q = json(r.query);
      for (const [name, schema] of Object.entries(q.properties ?? {})) {
        parameters.push({ name, in: 'query', required: q.required?.includes(name) ?? false, schema });
      }
    }
    const access = r.access ?? 'public';
    (paths[path] ??= {})[r.method] = {
      tags: [r.tag], summary: r.summary, description: `Access: ${access}`,
      security: ['public', 'optional'].includes(access) ? [] : [{ bearer: [] }, { cookie: [] }],
      parameters,
      ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: json(r.body) } } } } : {}),
      responses: {
        [r.status ?? 200]: { description: '{ success: true, data }' },
        default: { description: '{ success: false, error: { code, message, details? } }' },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: { title: 'VIVID API', version: '1.0.0' },
    servers: [{ url: serverUrl }],
    components: { securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer' },
      cookie: { type: 'apiKey', in: 'cookie', name: 'vivid_session' },
    } },
    paths,
  };
}
