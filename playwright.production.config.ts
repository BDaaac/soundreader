import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results/production',
  testMatch: '*.offline.ts',
  use: { baseURL: 'http://127.0.0.1:4183', browserName: 'chromium' },
  webServer: {
    command: 'npm run preview -- --port 4183 --strictPort',
    url: 'http://127.0.0.1:4183',
    reuseExistingServer: false,
  },
  timeout: 60000,
});
