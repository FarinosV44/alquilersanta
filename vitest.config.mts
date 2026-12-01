import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/pnc_test',
      APP_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
      PAYMENTS_MODE: 'simulated',
      STRIPE_WEBHOOK_SECRET: 'whsec_test_secret_for_vitest',
      LIVE_PAYMENTS_ENABLED: 'false',
      EMAIL_TRANSPORT: 'log',
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: './storage-test',
      APP_URL: 'http://localhost:3000',
    },
  },
});
