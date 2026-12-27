import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/vivid_test',
      CORS_ORIGINS: 'http://localhost:3000',
      CRON_SECRET: 'test-cron-secret',
    },
  },
});
