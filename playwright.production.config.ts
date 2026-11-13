import { defineConfig } from '@playwright/test';
const port = Number(process.env.PW_PROD_PORT ?? 4183);
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results/production',
  testMatch: '*.offline.ts',
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: 'chromium' },
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
  timeout: 60000,
});
