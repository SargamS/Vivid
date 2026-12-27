import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { app } from '../src/app.js';
import { db } from '../src/db/client.js';
import { seed } from '../src/db/seed.js';
import { outbox } from '../src/common/mail.js';
import { users } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

export async function resetDatabase() {
  // Destructive: refuse to run anywhere but a database whose name marks it as a test one.
  const name = (await db.execute<{ n: string }>(sql`select current_database() as n`)).rows[0]!.n;
  if (!name.endsWith('_test')) throw new Error(`Refusing to wipe database "${name}"`);
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`DROP SCHEMA public CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await seed();
}

export const api = () => request(app);
export const tokenFrom = (to: string) => outbox.filter((m) => m.to === to).at(-1)!.text.match(/token=([\w-]+)/)![1]!;

export async function signUp(email: string, role?: 'ADMIN' | 'SUPER_ADMIN') {
  const password = 'correct-horse-battery';
  await api().post('/api/v1/auth/register').send({ email, password, displayName: email.split('@')[0], timezone: 'Asia/Kolkata' }).expect(202);
  await api().post('/api/v1/auth/verify-email').send({ token: tokenFrom(email) }).expect(200);
  if (role) await db.update(users).set({ role }).where(eq(users.email, email));
  const r = await api().post('/api/v1/auth/login').send({ email, password }).expect(200);
  const auth = { Authorization: `Bearer ${r.body.data.token}` };
  return { id: r.body.data.user.id as string, email, password, auth, cookie: r.headers['set-cookie'] as unknown as string[] };
}
