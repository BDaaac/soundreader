import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'SoundReader',
        short_name: 'SoundReader',
        lang: 'ru',
        theme_color: '#334d68',
        background_color: '#f4f6f9',
        display: 'standalone',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        globIgnores: ['**/vendor/**/tests/**'],
        maximumFileSizeToCacheInBytes: 4000000,
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
