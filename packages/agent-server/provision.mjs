import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig, tokenHash, validName, validProject } from './config.mjs'

// Host-side provisioning only. No user-supplied path or token is accepted over HTTP.
export function provision(filename, action, id, projects = []) {
  if (
    !validName(id) ||
    !['create', 'rotate', 'grant'].includes(action) ||
    (action === 'rotate'
      ? projects.length !== 0
      : !projects.length || !projects.every(validProject))
  ) {
    throw new Error(
      'Usage: node provision.mjs /private/server.json create|grant|rotate USER [PROJECT ...]'
    )
  }
  const path = resolve(filename)
  const root = dirname(path)
  mkdirSync(root, { mode: 0o700, recursive: true })
  const config = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {
        image: 'ai-art-agent:local',
        network: 'agent-egress',
        port: 8787,
        agents: ['codex', 'claude'].map((id) => ({ id, available: true, transport: 'acp' })),
        users: []
      }
  let user = config.users.find((u) => u.id === id)
  if (action === 'create') {
    if (user || existsSync(join(root, 'data', id)))
      throw new Error('Account or data directory already exists')
    user = { id, projects: [], allowEdits: false }
    config.users.push(user)
  } else if (!user) throw new Error('Unknown account')
  const token = action === 'grant' ? undefined : randomBytes(32).toString('base64url')
  if (token) user.tokenHash = tokenHash(token)
  user.projects = [...new Set([...user.projects, ...projects])]
  const data = join(root, 'data', id)
  mkdirSync(join(data, 'home'), { mode: 0o700, recursive: true })
  for (const project of projects)
    mkdirSync(join(data, 'projects', project), { mode: 0o700, recursive: true })
  const temp = path + '.' + randomBytes(8).toString('hex') + '.tmp'
  writeFileSync(temp, JSON.stringify(config, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  loadConfig(temp)
  renameSync(temp, path)
  return token
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , filename, action, id, ...projects] = process.argv
  const token = provision(filename, action, id, projects)
  if (token) console.log('One-time display of personal token for ' + id + '\n' + token)
  console.log('Restart the server to load changes.')
}
