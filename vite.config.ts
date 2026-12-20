import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Verze aplikace (zkrácený commit z Vercelu) – zobrazuje se v patičce, aby šlo poznat, zda mobil běží na nejnovější verzi
  define: {
    __APP_VERSION__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || 'dev').slice(0, 7))
  },
  server: {
    watch: {
      usePolling: true,
      interval: 1000,
    },
    proxy: {
      // otevírací doba Krajské knihovny Vysočiny
      '/api-knihovna': {
        target: 'https://www.kkvysociny.cz',
        changeOrigin: true,
        rewrite: () => '/oteviraci-doba'
      },
      '/api-suplovani': {
        target: 'https://ghb.bakalari.cz',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api-suplovani/, '/next/zmeny.aspx')
      },
      // veřejný rozvrh tříd (seznam tříd a /Permanent/Class/ID)
      '/api-rozvrh': {
        target: 'https://ghb.bakalari.cz',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api-rozvrh/, '/Timetable/Public')
      },
      '/api-lucice': {
        target: 'https://www.zsmslucice.cz',
        changeOrigin: true,
        rewrite: () => '/zakladni-skola/rozvrh-hodin/'
      }
    }
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'pwa-icon.svg'],
      manifest: {
        name: 'TaskFlow - Správce projektů a úkolů',
        short_name: 'TaskFlow',
        description: 'Týmový manažer projektů, Kanban a vánočních dárků',
        theme_color: '#2563eb',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,txt}'],
        // Příjem push oznámení (public/push-sw.js)
        importScripts: ['push-sw.js'],
        // Serverové funkce Vercelu (/api/...) nesmí obsloužit SPA fallback service workeru
        navigateFallbackDenylist: [/^\/api\//]
      }
    })
  ],
})
