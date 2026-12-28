
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { db, pool } from './client.js';

try {
  await db.execute(
    sql`ALTER TYPE token_purpose ADD VALUE IF NOT EXISTS 'LOGIN_OTP'`
  );

  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL('../../drizzle', import.meta.url)
    ),
  });

  console.log('Migrations applied.');
} finally {
  await pool.end();
}
