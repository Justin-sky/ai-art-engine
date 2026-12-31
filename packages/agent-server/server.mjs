import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createBotHub } from '../bots/index.mjs'
import { fields, loadConfig, RequestError, requireInput, tokenHash } from './config.mjs'
import { Jobs } from './jobs.mjs'

const pages = new Map(
  [
    ['/', ['text/html', 'index.html']],
    ['/app.js', ['text/javascript', 'app.js']],
    ['/style.css', ['text/css', 'style.css']]
  ].map(([path, [type, file]]) => [
    path,
    [type, readFileSync(new URL('./web/' + file, import.meta.url))]
  ])
)

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Expected JSON')
  }
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 128 * 1024) throw new RequestError(413, 'Request too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new RequestError(400, 'Invalid JSON')
  }
}

function authenticate(req, jobs) {
  const token = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(req.headers.authorization ?? '')?.[1]
  if (token) {
    const hash = Buffer.from(tokenHash(token), 'hex')
    for (const account of jobs.accounts.values()) {
      if (timingSafeEqual(hash, Buffer.from(account.user.tokenHash, 'hex'))) return account
    }
  }
  throw new RequestError(401, 'Authentication required')
}

const lastTest = new WeakMap()

async function api(req, url, config, jobs, bots) {
  const account = authenticate(req, jobs)
  const { user } = account
  if (req.method === 'GET' && url.pathname === '/api/catalog') {
    return {
      projects: user.projects,
      agents: config.agents.filter((a) => user.agents.includes(a.id)),
      allowEdits: !!user.allowEdits,
      bots: user.bots.map(({ id, name, platform, enabled }) => ({ id, name, platform, enabled }))
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/bots/test') {
    const input = await body(req)
    fields(input, ['id'])
    const channel = user.bots.find((item) => item.id === input.id)
    if (!channel) throw new RequestError(404, 'Bot channel not found')
    const now = Date.now()
    if (now - lastTest.get(channel) < 5000) throw new RequestError(429, 'Try again in 5 seconds')
    lastTest.set(channel, now)
    try {
      await bots.test(channel)
    } catch {
      throw new RequestError(502, 'Bot test failed')
    }
    return { ok: true }
  }
  if (url.pathname === '/api/jobs') {
    if (req.method === 'GET') return jobs.list(account)
    if (req.method === 'POST') return jobs.submit(account, await body(req))
  }
  const match = /^\/api\/jobs\/([a-f0-9-]{36})(?:\/(approval|cancel|resume|steer))?$/.exec(
    url.pathname
  )
  if (match) {
    const [, id, action] = match
    if (!action && req.method === 'GET') {
      const after = url.searchParams.get('after') ?? '0'
      requireInput(/^\d{1,15}$/.test(after))
      return jobs.get(account, id, Number(after))
    }
    if (action && req.method === 'POST') {
      const data = await body(req)
      if (action === 'approval') jobs.approve(account, id, data)
      if (action === 'steer') return jobs.steer(account, id, data)
      if (action === 'resume') return jobs.resume(account, id, data)
      if (action === 'cancel') {
        fields(data, [])
        jobs.cancel(account, id)
      }
      return { ok: true }
    }
  }
  throw new RequestError(404, 'Not found')
}

export async function createAgentServer(filename, { runner, cleanup, fetch } = {}) {
  const config = loadConfig(filename)
  const bots = createBotHub({ fetch })
  const jobs = new Jobs(config, runner, bots)
  let ready = false
  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"
      )
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      try {
        if (!ready) throw new RequestError(503, 'Service starting')
        const local = 'http://127.0.0.1:' + server.address().port
        const origins = [local, local.replace('127.0.0.1', 'localhost')]
        if (config.origin) origins.push(config.origin)
        const origin = origins.find((item) => new URL(item).host === req.headers.host)
        if (
          !origin ||
          (req.headers.origin && req.headers.origin !== origin) ||
          (req.headers['sec-fetch-site'] === 'cross-site' && req.method !== 'GET')
        ) {
          throw new RequestError(403, 'Origin rejected')
        }
        const url = new URL(req.url, origin)
        if (url.origin !== origin) throw new RequestError(403, 'Origin rejected')
        const page = pages.get(url.pathname)
        if (req.method === 'GET' && page) {
          res.setHeader('Content-Type', page[0] + '; charset=utf-8')
          res.end(page[1])
          return
        }
        const result = await api(req, url, config, jobs, bots)
        res.end(JSON.stringify(result))
      } catch (error) {
        const known = error instanceof RequestError
        res.statusCode = known ? error.status : 500
        if (res.statusCode === 401) res.setHeader('WWW-Authenticate', 'Bearer')
        res.end(JSON.stringify({ error: known ? error.message : 'Server error' }))
      }
    }
  )
  return {
    async listen(port = config.port) {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', resolve)
      })
      // A second process that fails to acquire the port must not clean up live workers.
      try {
        await jobs.recover(cleanup)
        ready = true
      } catch (error) {
        server.close()
        throw error
      }
      return 'http://127.0.0.1:' + server.address().port
    },
    async close() {
      ready = false
      const closed = new Promise((resolve) => server.close(resolve))
      server.closeAllConnections()
      await jobs.close()
      await bots.close()
      await closed
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Usage: node server.mjs /private/server.json')
  const app = await createAgentServer(process.argv[2])
  console.log('Agent console listening on ' + (await app.listen()))
  const shutdown = () =>
    void app.close().catch(() => {
      process.exitCode = 1
    })
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
