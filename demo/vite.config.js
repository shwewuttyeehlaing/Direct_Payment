import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createApi } from './server/checkInvoice.mjs'

// Direct Payment DEMO: front end with fake data + a small API for attachments and the AI check.
// /api/* runs here in Node (dev server), so the Claude key in .env
// (ANTHROPIC_API_KEY, no VITE_ prefix) is never bundled into the browser code.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [
      react(),
      {
        name: 'dp-ai-invoice-check',
        configureServer(server) {
          server.middlewares.use('/api', createApi(env))
        },
      },
    ],
    base: './',
    server: { port: 5190, strictPort: true },
  }
})
