import { defineConfig } from '@playwright/test';

const baseURL = `http://127.0.0.1:${process.env.TEST_PORT || 4188}`;

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.spec.js',
  timeout: 60_000,
  expect: { timeout: 30_000 },
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node tests/browser/server.mjs',
    url: baseURL + '/api/v1/health',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 }
  }
});
