import { defineConfig } from '@playwright/test';
const port = Number(process.env.PW_PORT ?? 5183);
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results/development',
  workers: 2,
  fullyParallel: false,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
  timeout: 60000,
});
