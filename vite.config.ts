import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Riftbound Vault',
        short_name: 'Rift Vault',
        description: 'Collection, scan, prix et decks Riftbound',
        lang: 'fr',
        theme_color: '#14121f',
        background_color: '#14121f',
        display: 'standalone',
        start_url: './',
        icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        globIgnores: ['wikiclick/**'],
        // WikiClick est un jeu autonome servi à /wikiclick/ : l'app Riftbound ne doit pas l'intercepter.
        navigateFallbackDenylist: [/\/wikiclick\//],
        runtimeCaching: [
          { urlPattern: /\/data\/.*\.(json|bin)$/, handler: 'StaleWhileRevalidate', options: { cacheName: 'rb-data' } },
          {
            urlPattern: /^https:\/\/cmsassets\.rgpub\.io\//,
            handler: 'CacheFirst',
            options: { cacheName: 'rb-images', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 90 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
})
