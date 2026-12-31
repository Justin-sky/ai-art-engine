import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { validateChannels } from '../bots/index.mjs'

export const agentIds = ['codex', 'claude', 'antigravity', 'opencode']
export const tokenHash = (token) => createHash('sha256').update(token).digest('hex')

export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function requireInput(condition, message = 'Invalid request') {
  if (!condition) throw new RequestError(400, message)
}

export function fields(value, keys) {
  requireInput(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.includes(k))
  )
}

export function validName(name) {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(name)
}
export const validProject = (name) =>
  typeof name === 'string' && /^[\w.-]{1,128}$/.test(name) && !/^\.+$/.test(name)

const positive = (n) => Number.isFinite(n) && n > 0
const integer = (n) => Number.isSafeInteger(n) && n > 0
const names = (list, test = validName) =>
  Array.isArray(list) && list.length > 0 && list.every(test) && new Set(list).size === list.length
const defaults = {
  seconds: -1,
  maxQueued: 3,
  maxTokens: -1,
  dailyTokens: -1,
  dailyJobs: -1,
  maxUsd: -1,
  dailyUsd: -1
}

// All mount sources are fixed descendants of an administrator-owned directory. Check
// every component on each launch. In particular never follow a replaced project root.
export function mounts(root, user, project) {
  requireInput(validName(user) && validProject(project))
  function checked(...parts) {
    let dir = root
    for (const part of parts) {
      dir = join(dir, part)
      const stat = lstatSync(dir)
      if (!stat.isDirectory() || stat.isSymbolicLink() || /[,"\r\n]/.test(dir)) {
        throw new Error('Unsafe worker mount')
      }
    }
    return dir
  }
  return {
    home: checked('data', user, 'home'),
    workspace: checked('data', user, 'projects', project)
  }
}

export function loadConfig(path) {
  const filename = resolve(path)
  const stat = lstatSync(filename)
  if (!stat.isFile() || (process.platform !== 'win32' && stat.mode & 0o077)) {
    throw new Error('Use a private regular configuration file (chmod 600)')
  }
  const root = realpathSync.native(dirname(filename))
  const config = JSON.parse(readFileSync(filename, 'utf8'))
  fields(config, [
    'users',
    'agents',
    'port',
    'origin',
    'image',
    'network',
    'concurrency',
    'prices',
    'limits'
  ])
  const {
    port = 8787,
    origin,
    image = 'ai-art-agent:local',
    network = 'agent-egress',
    concurrency = 2,
    prices = {},
    agents,
    users
  } = config
  requireInput(integer(port) && port <= 65535 && integer(concurrency) && concurrency <= 128)
  requireInput(typeof image === 'string' && /^[\w][\w./:@-]{0,255}$/.test(image))
  requireInput(validName(network) && network !== 'host')
  if (origin !== undefined) {
    const url = new URL(origin)
    requireInput(
      url.protocol === 'https:' && url.origin === origin,
      'Expected an HTTPS origin without path'
    )
  }
  requireInput(
    Array.isArray(agents) &&
      agents.length &&
      new Set(agents.map((a) => a.id)).size === agents.length
  )
  for (const entry of agents) {
    fields(entry, ['id', 'available', 'transport', 'version', 'detail'])
    requireInput(
      agentIds.includes(entry.id) &&
        typeof entry.available === 'boolean' &&
        [undefined, 'cli', 'acp'].includes(entry.transport) &&
        [entry.version, entry.detail].every((v) => v === undefined || typeof v === 'string')
    )
  }
  fields(prices, agentIds)
  for (const price of Object.values(prices)) {
    fields(price, ['inputUsdPerMillion', 'outputUsdPerMillion'])
    requireInput(positive(price.inputUsdPerMillion) && positive(price.outputUsdPerMillion))
  }
  requireInput(
    Array.isArray(users) && users.length && new Set(users.map((u) => u.id)).size === users.length
  )
  const tokens = new Set()
  const allowedLimits = [...Object.keys(defaults), 'maxUsd', 'dailyUsd']
  fields(config.limits ?? {}, allowedLimits)
  for (const user of users) {
    fields(user, ['id', 'tokenHash', 'projects', 'agents', 'limits', 'allowEdits', 'bots'])
    requireInput(
      validName(user.id) &&
        names(user.projects, validProject) &&
        typeof user.tokenHash === 'string' &&
        /^[a-f0-9]{64}$/.test(user.tokenHash) &&
        !tokens.has(user.tokenHash),
      'Every user needs a unique name, token hash and project list'
    )
    tokens.add(user.tokenHash)
    if (user.bots === undefined) user.bots = []
    try {
      validateChannels(user.bots)
    } catch {
      throw new Error('Invalid bot configuration for ' + user.id)
    }
    if (user.allowEdits !== undefined) requireInput(typeof user.allowEdits === 'boolean')
    user.agents ??= agents.map((a) => a.id)
    requireInput(names(user.agents) && user.agents.every((id) => agents.some((a) => a.id === id)))
    fields(user.limits ?? {}, allowedLimits)
    user.limits = { ...defaults, ...config.limits, ...user.limits }
    for (const [name, amount] of Object.entries(user.limits)) {
      requireInput(amount === -1 || (name.endsWith('Usd') ? positive(amount) : integer(amount)))
    }
    requireInput(user.limits.maxQueued > 0 && user.limits.maxQueued <= 100)
    if (user.limits.maxUsd > 0 || user.limits.dailyUsd > 0) {
      requireInput(
        user.agents.every((id) => prices[id]),
        'USD limits require prices for every enabled agent'
      )
    }
    for (const project of user.projects) mounts(root, user.id, project)
  }
  return { root, port, origin, image, network, concurrency, prices, agents, users }
}

function relativeCheckPath(path) {
  return (
    typeof path === 'string' &&
    path.length <= 500 &&
    !/[:\0]/.test(path) &&
    path.split(/[\\/]/).every((part) => part.trim() && part !== '.' && part !== '..')
  )
}

export function budgetValues(value) {
  requireInput(
    [value.minutes, value.maxTokens].every((n) => n === -1 || integer(n)) &&
      (value.maxUsd === undefined || value.maxUsd === -1 || positive(value.maxUsd))
  )
  return {
    minutes: value.minutes,
    maxTokens: value.maxTokens,
    ...(value.maxUsd !== undefined ? { maxUsd: value.maxUsd } : {})
  }
}

function validateRsi(rsi) {
  fields(rsi, [
    'criteria',
    'maxRounds',
    'maxStalls',
    'reviewBatchChars',
    'minutes',
    'maxTokens',
    'maxUsd',
    'inputUsdPerMillion',
    'outputUsdPerMillion',
    'allowEdits',
    'learn',
    'evolve',
    'checks'
  ])
  budgetValues(rsi)
  requireInput(
    typeof rsi.criteria === 'string' &&
      rsi.criteria.length <= 2000 &&
      [rsi.maxRounds, rsi.maxStalls].every((n) => n === -1 || integer(n)) &&
      (rsi.reviewBatchChars === undefined ||
        (integer(rsi.reviewBatchChars) && rsi.reviewBatchChars >= 1024)) &&
      [rsi.allowEdits, rsi.learn, rsi.evolve].every((v) => typeof v === 'boolean')
  )
  for (const price of [rsi.inputUsdPerMillion, rsi.outputUsdPerMillion]) {
    requireInput(positive(price) || (price === undefined && !(rsi.maxUsd > 0)))
  }
  if (rsi.checks === undefined) return
  requireInput(Array.isArray(rsi.checks) && rsi.checks.length <= 20)
  for (const check of rsi.checks) {
    fields(check, ['kind', 'path', 'value'])
    requireInput(
      relativeCheckPath(check.path) &&
        ['includes', 'excludes', 'json', 'javascript'].includes(check.kind)
    )
    if (check.value !== undefined || ['includes', 'excludes'].includes(check.kind)) {
      requireInput(
        typeof check.value === 'string' && check.value.length > 0 && check.value.length <= 2000
      )
    }
  }
}

export function validateJob(config, user, input) {
  fields(input, ['project', 'task', 'agents', 'rsi'])
  const { project, task, agents, rsi } = input
  if (!user.projects.includes(project)) throw new RequestError(403, 'Project unavailable')
  requireInput(
    typeof task === 'string' && task.trim() && task.length <= 32000 && !task.includes('\0'),
    'Invalid task'
  )
  fields(agents, ['mode', 'members', 'allowEdits'])
  const { mode, members } = agents
  requireInput(
    ['single', 'multi', 'multi-rsi'].includes(mode) &&
      Array.isArray(members) &&
      (mode === 'single' ? members.length === 1 : members.length >= 2 && members.length <= 4)
  )
  const seen = new Set()
  for (const member of members) {
    fields(member, ['id', 'model'])
    requireInput(!seen.has(member.id), 'Each agent may appear once')
    seen.add(member.id)
    if (
      !user.agents.includes(member.id) ||
      !config.agents.some((a) => a.id === member.id && a.available)
    ) {
      throw new RequestError(403, 'Agent unavailable')
    }
    requireInput(
      member.model === undefined ||
        (typeof member.model === 'string' &&
          /^\w[\w./:@+-]{0,159}$/.test(member.model) &&
          !/^[a-z]:\//i.test(member.model) &&
          !member.model.split('/').includes('..'))
    )
  }
  if (mode === 'multi-rsi') {
    requireInput(agents.allowEdits === undefined || agents.allowEdits === false)
    validateRsi(rsi)
  } else {
    requireInput(
      rsi === undefined &&
        (agents.allowEdits === undefined || typeof agents.allowEdits === 'boolean')
    )
  }
  const writable = (rsi?.allowEdits ?? agents.allowEdits) === true
  if (writable && !user.allowEdits) throw new RequestError(403, 'Project edits disabled')
  return writable
}
