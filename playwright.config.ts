import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4199',
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run test:e2e:reset && cross-env NODE_ENV=test DATABASE_URL=file:.data/playwright.db SEED_DEMO=true SESSION_SECRET=playwright-session-secret-with-more-than-32-characters APP_URL=http://127.0.0.1:4199 npm run dev -- --host 127.0.0.1 --port 4199 --strictPort',
    url: 'http://127.0.0.1:4199/health/ready',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
