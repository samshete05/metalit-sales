import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Prepare every library at the start, so opening a page for the first time never fails or reloads.
  optimizeDeps: { entries: ['index.html', 'src/**/*.tsx', 'src/mocks/browser.ts'] },
  server: { port: 5173, strictPort: true },
})
