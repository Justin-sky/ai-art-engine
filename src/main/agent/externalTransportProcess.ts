import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import type { AgentInfo, ExternalAgentId } from '../../shared/agents'

const windows = process.platform === 'win32'
const agents = [
  {
    id: 'codex',
    acp: 'codex-acp',
    cli: 'codex',
    install: 'npm install -g @agentclientprotocol/codex-acp'
  },
  {
    id: 'claude',
    acp: 'claude-agent-acp',
    cli: 'claude',
    install: 'npm install -g @agentclientprotocol/claude-agent-acp'
  },
  { id: 'antigravity', acp: 'agy', install: 'https://antigravity.google/docs/cli/acp/' },
  { id: 'opencode', acp: 'opencode', install: 'https://opencode.ai/docs/acp/' }
] as const

// Windows npm launchers are batch files. Resolve known entry points directly, never cmd /c.
const npmEntries: Record<string, string[]> = {
  'codex-acp': [
    '@agentclientprotocol/codex-acp/dist/index.js',
    '@zed-industries/codex-acp/dist/index.js'
  ],
  'claude-agent-acp': [
    '@agentclientprotocol/claude-agent-acp/dist/index.js',
    '@zed-industries/claude-agent-acp/dist/index.js'
  ],
  codex: ['@openai/codex/bin/codex.js'],
  claude: ['@anthropic-ai/claude-code/bin/claude.exe', '@anthropic-ai/claude-code/cli.js'],
  opencode: ['opencode-ai/bin/opencode']
}

function directories(): string[] {
  const paths = (process.env.PATH ?? '').split(delimiter).map((s) => s.replace(/^"|"$/g, ''))
  paths.push(join(homedir(), '.local', 'bin'), join(homedir(), '.opencode', 'bin'))
  if (windows && process.env.APPDATA) paths.push(join(process.env.APPDATA, 'npm'))
  if (!windows) paths.push('/usr/local/bin', '/opt/homebrew/bin', '/usr/bin')
  return [...new Set(paths.filter((p) => isAbsolute(p) && (!windows || /^[a-z]:[\\/]/i.test(p))))]
}

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK)
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

async function findProgram(name: string, dirs: string[]) {
  for (const dir of dirs) {
    const file = join(dir, windows ? name + '.exe' : name)
    if (await executable(file)) return { file, args: [] as string[] }
    if (!windows || !npmEntries[name] || !(await executable(join(dir, name + '.cmd')))) continue
    for (const entry of npmEntries[name]) {
      const target = join(dir, 'node_modules', entry)
      if (!(await executable(target))) continue
      if (target.endsWith('.exe')) return { file: target, args: [] as string[] }
      for (const bin of dirs) {
        const node = join(bin, 'node.exe')
        if (await executable(node)) return { file: node, args: [target] }
      }
    }
  }
  return undefined
}

async function locate(id: ExternalAgentId) {
  const agent = agents.find((a) => a.id === id)
  if (!agent) throw new Error('Unknown external agent')
  const dirs = directories()
  const adapter = await findProgram(agent.acp, dirs)
  if (adapter) return { ...adapter, transport: 'acp' as const }
  if ('cli' in agent) {
    const fallback = await findProgram(agent.cli, dirs)
    if (fallback) return { ...fallback, transport: 'cli' as const }
  }
  return undefined
}

// In particular, don't hand worker credentials, runtime injection flags or app secrets to a child.
function environment(id: ExternalAgentId, locked: boolean, maxTokens?: number): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NO_COLOR: '1' }
  const credentials = {
    codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL'],
    claude: [
      'CLAUDE_CONFIG_DIR',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_BASE_URL',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_OAUTH_TOKEN'
    ],
    antigravity: [
      'GOOGLE_APPLICATION_CREDENTIALS',
      'GOOGLE_CLOUD_PROJECT',
      'GOOGLE_CLOUD_LOCATION'
    ],
    opencode: ['OPENCODE_HOME']
  }
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TZ',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_DATA_HOME',
    'XDG_STATE_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'SYSTEMROOT',
    'WINDIR',
    'COMSPEC',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'PROGRAMFILES',
    'PROGRAMDATA',
    'USERNAME',
    'PATHEXT',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'no_proxy',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
    ...credentials[id]
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  if (id === 'codex') env.INITIAL_AGENT_MODE = 'read-only'
  if (id === 'opencode')
    env.OPENCODE_PERMISSION = JSON.stringify(
      locked ? { '*': 'deny' } : { '*': 'deny', read: 'ask', glob: 'ask', grep: 'ask' }
    )
  if (id === 'claude' && maxTokens && Number.isSafeInteger(maxTokens) && maxTokens > 0)
    env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(maxTokens)
  return env
}

export function terminate(child: ChildProcessWithoutNullStreams): void {
  const pid = child.pid
  if (!pid || child.exitCode !== null || child.signalCode !== null) return
  if (windows && process.env.SystemRoot) {
    const killer = spawn(
      join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
      ['/PID', String(pid), '/T', '/F'],
      {
        windowsHide: true,
        stdio: 'ignore'
      }
    )
    killer.on('error', () => child.kill())
    killer.unref()
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      child.kill()
    }
  }
}

export async function hasAgent(id: ExternalAgentId): Promise<boolean> {
  return !!(await locate(id))
}

export async function detectAgents(): Promise<AgentInfo[]> {
  return Promise.all(
    agents.map(async ({ id, install }): Promise<AgentInfo> => {
      const found = await locate(id)
      if (!found) return { id, available: false, detail: install }
      const { file, args, transport } = found
      // Some adapters only support ACP over stdin and don't implement --version.
      return new Promise((resolve) => {
        const child = spawn(file, [...args, '--version'], {
          windowsHide: true,
          detached: !windows,
          env: environment(id, true)
        })
        const timer = setTimeout(() => {
          resolve({ id, available: true, transport })
          terminate(child)
        }, 4000)
        let data = ''
        child.stdin.on('error', () => {}).end()
        child.stderr.resume()
        child.stdout.setEncoding('utf8').on('data', (chunk) => {
          if (data.length < 256) data += String(chunk).slice(0, 256)
        })
        child.on('error', () => {
          clearTimeout(timer)
          resolve({ id, available: false, detail: install })
        })
        child.on('close', (code) => {
          clearTimeout(timer)
          const version =
            code === 0 ? data.match(/\b[vV]?(\d+\.\d+(?:\.\d+)?(?:-[\w.-]+)?)\b/)?.[1] : undefined
          resolve({ id, available: true, transport, version })
        })
      })
    })
  )
}

export async function launch(input: {
  id: ExternalAgentId
  cwd: string
  locked: boolean
  signal: AbortSignal
  model?: string
  maxTokens?: number
}) {
  const { id, cwd, locked, model, signal, maxTokens } = input
  const found = await locate(id)
  if (!found) throw new Error(id + ' is not installed. See docs/AGENT_CLIENTS.md')
  signal.throwIfAborted()
  const { file, args, transport } = found
  if (transport === 'acp') {
    if (id === 'antigravity' || id === 'opencode') args.push('acp')
  } else if (id === 'codex') {
    args.push(
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ignore-user-config',
      '--no-subagents',
      '-c',
      'web_search="disabled"'
    )
    if (locked) args.push('--disable', 'shell_tool')
    if (model) args.push('--model', model)
    args.push('-')
  } else {
    args.push(
      '--print',
      '--verbose',
      '--output-format',
      'stream-json',
      '--include-partial-messages',
      '--no-session-persistence',
      '--safe-mode',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--permission-mode',
      'dontAsk',
      '--tools',
      locked ? '' : 'Read,Glob,Grep'
    )
    if (model) args.push('--model', model)
  }
  const child = spawn(file, args, {
    cwd,
    windowsHide: true,
    detached: !windows,
    shell: false,
    env: environment(id, locked, maxTokens)
  })
  return { child, transport }
}
