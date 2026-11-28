import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', testMatch: ['commerce-policy.spec.ts', 'storefront.spec.ts'], fullyParallel: false,
  workers: 1, retries: 0, reporter: 'list', timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:4179', headless: Boolean(process.env.CI), trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }, { name: 'mobile', use: { ...devices['Pixel 5'] } }],
  webServer: { command: 'node client/node_modules/vite/bin/vite.js client --config client/vite.config.ts --configLoader runner --host 127.0.0.1 --port 4179 --strictPort', url: 'http://127.0.0.1:4179', reuseExistingServer: !process.env.CI, timeout: 60000 },
});
