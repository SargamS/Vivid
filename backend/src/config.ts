import { z } from 'zod';

const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const opt = z.string().optional().transform((v) => v || undefined);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  APP_URL: z.url().default('http://localhost:3000'),
  API_URL: z.url().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  EXTENSION_IDS: z.string().default(''),
  TRUST_PROXY: z.coerce.number().default(0),
  CRON_SECRET: opt,
  ENABLE_SCHEDULER: bool,
  SMTP_URL: opt,
  BREVO_API_KEY: opt,
  MAIL_FROM: z.string().default('VIVID <no-reply@localhost>'),
  GOOGLE_CLIENT_ID: opt,
  VAPID_PUBLIC_KEY: opt,
  VAPID_PRIVATE_KEY: opt,
  VAPID_SUBJECT: z.string().default('mailto:admin@localhost'),
  CLIST_USERNAME: opt,
  CLIST_API_KEY: opt,
  ENABLE_ATCODER_PROBLEMS: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  SUPERADMIN_EMAIL: opt,
  SUPERADMIN_PASSWORD: opt,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
}
export const config = parsed.data;
export const corsOrigins = [
  ...config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  ...config.EXTENSION_IDS.split(',').map((s) => s.trim()).filter(Boolean).map((i) => `chrome-extension://${i}`),
];
export const isProd = config.NODE_ENV === 'production';
