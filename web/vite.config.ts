import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Prepare every library at the start, so opening a page for the first time never fails or reloads.
  optimizeDeps: { entries: ['index.html', 'src/**/*.tsx', 'src/mocks/browser.ts'] },
  server: {
    port: 5173,
    strictPort: true,
    // Local only, do not commit: passes backend calls through this server until localhost is in CORS_ORIGINS.
    proxy: {
      '/backend': {
        target: 'https://metalitos.onrender.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/backend/, ''),
      },
    },
  },
})
