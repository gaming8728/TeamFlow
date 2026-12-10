import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'pwa-icon.svg'],
      manifest: {
        name: 'TeamFlow',
        short_name: 'TeamFlow',
        description: '讓每一份努力，都被看見。為學生打造的小組協作平台。',
        theme_color: '#005C55',
        background_color: '#F7FAFA',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-icon.svg',
            sizes: '192x192 512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname === '/api/public/activity-summary' || url.pathname === '/api/sync/status' || url.pathname === '/api/profile/moru-link'
              || /^\/api\/(?:schools|school-classes)(?:\/|$)/.test(url.pathname)
              || /^\/api\/(?:direct-messages|notifications)(?:\/|$)/.test(url.pathname)
              || /^\/api\/tasks\/[^/]+\/comments$/.test(url.pathname)
              || /^\/api\/projects\/[^/]+\/(?:conversation-grades|moru-grades)$/.test(url.pathname),
            handler: 'NetworkOnly'
          },
          {
            urlPattern: /^\/api\/.*$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 5,
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:5173',
        changeOrigin: true
      }
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 5174,
    allowedHosts: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
