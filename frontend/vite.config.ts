import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    manifest: false,
    includeAssets: ['icon.svg'],
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      navigateFallback: '/index.html',
      navigateFallbackDenylist: [new RegExp('^/api/')],
      maximumFileSizeToCacheInBytes: 3000000,
    },
  })],
  preview: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY || 'http://backend:8000', changeOrigin: true },
      '/media': { target: process.env.VITE_API_PROXY || 'http://backend:8000', changeOrigin: true },
    },
  },
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY || 'http://backend:8000', changeOrigin: true },
      '/media': { target: process.env.VITE_API_PROXY || 'http://backend:8000', changeOrigin: true },
    },
  },
})
