// 14-Dec-26  ShweWYH
// Production server (AWS test server): the built pages (dist) + the same /api as the dev server.
// Run: npm run build, then node server.js. Settings come from .env in this folder (PORT, ANTHROPIC_API_KEY ...).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi } from './server/checkInvoice.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(HERE, 'dist')

const env = { ...process.env }
try {
  for (const line of fs.readFileSync(path.join(HERE, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
} catch { /* no .env: the AI check says it is not set up */ }
if (env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY

const PORT = Number(env.PORT) || 5190
const api = createApi(env)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.map': 'application/json' }

const notFound = (res) => { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end('{"error":"Not found"}') }

http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    req.url = req.url.slice(4) || '/'                       // like the dev server: the API sees the path after /api
    return api(req, res, () => notFound(res))
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res)
  const file = path.join(DIST, pathname === '/' ? 'index.html' : pathname)
  if (!file.startsWith(DIST + path.sep)) return notFound(res)
  fs.stat(file, (err, st) => {
    const target = !err && st.isFile() ? file : path.join(DIST, 'index.html')   // HashRouter: every page is index.html
    res.setHeader('Content-Type', TYPES[path.extname(target)] || 'application/octet-stream')
    if (target.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    fs.createReadStream(target).on('error', () => notFound(res)).pipe(res)
  })
}).listen(PORT, '0.0.0.0', () => console.log(`Direct Payment demo on port ${PORT}`))
