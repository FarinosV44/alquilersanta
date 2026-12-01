import { defineConfig, devices } from '@playwright/test';

const chrome = process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH, args: ['--no-sandbox'] } } : {};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000', trace: 'retain-on-failure', ...chrome },
  projects: [
    { name: 'movil-iphone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' }, grepInvert: /@android|@desktop/ },
    { name: 'movil-android', use: { ...devices['Pixel 7'] }, grep: /@android/ },
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 } }, grep: /@desktop/ },
  ],
});
