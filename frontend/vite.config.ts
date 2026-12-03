import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      filename: 'sw.js',
      manifestFilename: 'manifest.webmanifest',
      includeAssets: ['icons/leappulse-icon.svg', 'icons/leappulse-icon-180.png'],
      manifest: {
        name: 'LeapPulse · 零脉',
        short_name: 'LeapPulse',
        description: 'Premium Automotive Digital Cockpit for Leapmotor',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#F6F7F9',
        theme_color: '#F6F7F9',
        icons: [
          {
            src: './icons/leappulse-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: './icons/leappulse-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: './icons/leappulse-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/static\//, /^\/trips\/.*\/route\./],
        runtimeCaching: [
          {
            urlPattern: /\/api\/v2\/(stream|control|auth|setup|demo)\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/api\/v2\/(bootstrap|cockpit)/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'lp-api-snapshot',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 86400,
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../web/static_v2'),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('echarts') || id.includes('zrender')) return 'charts-vendor';
          if (id.includes('leaflet')) return 'map-vendor';
          if (
            id.includes('@radix-ui') ||
            id.includes('vaul') ||
            id.includes('sonner') ||
            id.includes('lucide-react')
          ) {
            return 'ui-vendor';
          }
          if (id.includes('i18next')) return 'i18n-vendor';
          if (id.includes('@tanstack') || id.includes('zustand')) return 'state-vendor';
          if (
            id.includes('/react/') ||
            id.includes('\\react\\') ||
            id.includes('react-dom') ||
            id.includes('react-router') ||
            id.includes('scheduler')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/static': 'http://127.0.0.1:4000',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
  },
});
