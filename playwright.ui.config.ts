import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', testMatch: ['ui-consistency.spec.ts', 'admin-views.spec.ts'], fullyParallel: false,
  workers: 1, retries: 0, reporter: 'list', timeout: 120000,
  use: { baseURL: 'http://127.0.0.1:4180', headless: Boolean(process.env.CI), trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }, { name: 'mobile', use: { ...devices['Pixel 5'] } }],
  // Enable existing artist routes only in this isolated, fully mocked browser suite.
  webServer: { command: 'node client/node_modules/vite/bin/vite.js client --config client/vite.config.ts --configLoader runner --host 127.0.0.1 --port 4180 --strictPort', env: { VITE_ARTIST_ROLE_ENABLED: 'true' }, url: 'http://127.0.0.1:4180', reuseExistingServer: !process.env.CI, timeout: 60000 },
});
