import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  plugins: [
    {
      name: 'development-csp',
      apply: 'serve',
      transformIndexHtml: (html) =>
        html.replace(
          /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/gi,
          '',
        ),
    },
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'SoundReader',
        short_name: 'SoundReader',
        description: 'Книги, цитаты и музыка для чтения — на вашем устройстве.',
        id: './',
        start_url: './',
        scope: './',
        categories: ['books', 'education'],
        file_handlers: [
          {
            action: './',
            accept: {
              'application/epub+zip': ['.epub'],
              'application/x-fictionbook+xml': ['.fb2'],
              'text/plain': ['.txt'],
              'application/octet-stream': ['.mobi', '.azw3', '.cbz', '.zip'],
            },
          },
        ],
        share_target: {
          action: './share-book',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'book',
                accept: [
                  '.epub',
                  '.fb2',
                  '.txt',
                  '.mobi',
                  '.azw3',
                  '.cbz',
                  '.zip',
                  'application/epub+zip',
                  'text/plain',
                  'application/octet-stream',
                ],
              },
            ],
          },
        },
        lang: 'ru',
        theme_color: '#334d68',
        background_color: '#f4f6f9',
        display: 'standalone',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        importScripts: ['share-handler.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/vendor/**/tests/**'],
        maximumFileSizeToCacheInBytes: 4000000,
      },
    }),
  ],
  server: { fs: { allow: ['..'] } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
