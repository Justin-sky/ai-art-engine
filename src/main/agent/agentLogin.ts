import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  accountAgentIds,
  type AccountAgentId,
  type AgentLoginResult
} from '../../shared/agentAccountStatus'
import { invalidateAgentAccountStatus } from './agentAccountStatus'
import { invalidateAgentModels } from './agentModelCatalog'
import { prepareAccountLogin } from './externalTransportProcess'
import { resolveWindowsPowerShell } from './piWindowsShell'

// Open an interactive console for the vendor CLI. A detached GUI process with
// ignored stdio has no usable stdin for the account picker or a one-time code.
// Keep all paths out of PowerShell source, including npm paths with spaces.
const windowsLauncher = `
$ErrorActionPreference = 'Stop'
$options = @{
  FilePath = $env:AIAE_LOGIN_FILE
  WorkingDirectory = $PWD.Path
  WindowStyle = 'Normal'
  PassThru = $true
}
if ($env:AIAE_LOGIN_ARGS) { $options.ArgumentList = $env:AIAE_LOGIN_ARGS }
$client = Start-Process @options
$client.WaitForExit()
exit $client.ExitCode
`

// Script arguments arrive as data. Terminal runs a shell, so quote each
// argument separately with AppleScript's POSIX escaping.
const macLauncher = `
on run argv
  set lineText to "cd " & quoted form of (item 1 of argv) & " &&"
  repeat with argText in (rest of argv)
    set lineText to lineText & " " & quoted form of (contents of argText)
  end repeat
  tell application "Terminal"
    set loginTab to do script lineText
    activate
    delay 0.5
    try
      repeat while busy of loginTab
        delay 0.5
      end repeat
    end try
  end tell
end run
`

type Client = NonNullable<Awaited<ReturnType<typeof prepareAccountLogin>>>

function terminal(client: Client, cwd: string) {
  const { file, args, env } = client
  if (process.platform === 'win32') {
    if ([file, ...args].some((s) => /["\r\n]/.test(s))) return
    return {
      file: resolveWindowsPowerShell(),
      args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windowsLauncher],
      env: {
        ...env,
        AIAE_LOGIN_FILE: file,
        AIAE_LOGIN_ARGS: args.map((s) => '"' + s + '"').join(' ')
      },
      waits: true
    }
  }
  if (process.platform === 'darwin')
    return {
      file: '/usr/bin/osascript',
      args: ['-e', macLauncher, '--', cwd, file, ...args],
      env,
      waits: true
    }
  const terminals = [
    { file: '/usr/bin/gnome-terminal', args: ['--wait', '--'], waits: true },
    { file: '/usr/bin/konsole', args: ['--nofork', '-e'], waits: true },
    { file: '/usr/bin/xterm', args: ['-e'], waits: true },
    { file: '/usr/bin/x-terminal-emulator', args: ['-e'], waits: false }
  ]
  const app = terminals.find((candidate) => existsSync(candidate.file))
  if (!app) return
  return { ...app, args: [...app.args, file, ...args], env }
}

function invalidate(id: AccountAgentId) {
  invalidateAgentAccountStatus(id)
  if (id !== 'gemini') invalidateAgentModels(id)
}

async function openLogin(id: AccountAgentId): Promise<AgentLoginResult> {
  const client = await prepareAccountLogin(id)
  if (!client) return 'unavailable'
  // Do not load a project's .env, extensions or CLI configuration for login.
  const cwd = await mkdtemp(join(tmpdir(), 'aiart-login-'))
  try {
    const launch = terminal(client, cwd)
    if (!launch) return 'failed'
    invalidate(id)
    return await new Promise<AgentLoginResult>((resolve) => {
      const proc = spawn(launch.file, launch.args, {
        cwd,
        env: launch.env,
        shell: false,
        windowsHide: true,
        stdio: 'ignore'
      })
      proc.once('error', () => resolve('failed'))
      proc.once('close', (code) =>
        resolve(code !== 0 ? 'failed' : launch.waits ? 'closed' : 'opened')
      )
      proc.unref()
    })
  } finally {
    invalidate(id)
    // Only remove an empty directory. A user may have kept the CLI open.
    await rmdir(cwd).catch(() => {})
  }
}

const signIns = new Map<AccountAgentId, Promise<AgentLoginResult>>()

/** Only expose lifecycle states. Never pipe CLI output, URLs or codes back into the app. */
export function loginAgent(id: AccountAgentId): Promise<AgentLoginResult> {
  if (!accountAgentIds.includes(id)) return Promise.resolve('unavailable')
  const pending = signIns.get(id)
  if (pending) return pending
  const task = openLogin(id)
    .catch(() => 'failed' as const)
    .finally(() => signIns.delete(id))
  signIns.set(id, task)
  return task
}
