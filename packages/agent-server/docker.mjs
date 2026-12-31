import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mounts } from './config.mjs'

export const workspace = '/workspace'
export const home = '/home/agent'
const exec = promisify(execFile)
const containerName = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid job ID')
  return 'ai-art-worker-' + id
}

// Only the service selects the image, network, entrypoint and mount sources. Task
// data, approval replies and secrets never appear in Docker command arguments.
export function dockerArgs({ config, owner, project, writable, start }) {
  const host = mounts(config.root, owner, project)
  const bind = (src, dst) => 'type=bind,bind-recursive=disabled,src=' + src + ',dst=' + dst
  const uid = process.getuid?.() || 1000
  const gid = process.getgid?.() || 1000
  return [
    'run',
    '--rm',
    '--interactive',
    '--init',
    '--pull=never',
    '--name',
    containerName(start.id),
    '--network',
    config.network,
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user',
    uid + ':' + gid,
    '--memory=2g',
    '--memory-swap=2g',
    '--cpus=2',
    '--pids-limit=256',
    '--log-driver=none',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=256m',
    '--mount',
    bind(host.home, home),
    '--mount',
    bind(host.workspace, workspace) + (writable ? '' : ',readonly'),
    '--env',
    'HOME=' + home,
    '--workdir',
    workspace,
    '--entrypoint',
    'node',
    config.image,
    '/opt/agent/worker.cjs'
  ]
}

export async function removeContainer(id) {
  try {
    await exec('docker', ['rm', '-f', containerName(id)], { timeout: 10000, windowsHide: true })
  } catch (error) {
    if (!/No such container/i.test(error.stderr ?? ''))
      throw new Error('Could not remove interrupted worker')
  }
}

async function* messages(stdout) {
  stdout.setEncoding('utf8')
  let buffer = ''
  const max = 1024 * 1024
  for await (const chunk of stdout) {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\n')) >= 0) {
      if (end > max) throw new Error('Oversized worker message')
      const line = buffer.slice(0, end).trim()
      buffer = buffer.slice(end + 1)
      if (line) yield JSON.parse(line)
    }
    if (buffer.length > max) throw new Error('Oversized worker message')
  }
  if (buffer.trim()) yield JSON.parse(buffer)
}

export async function runDocker(context) {
  const { signal, start, receive } = context
  signal.throwIfAborted()
  const child = spawn('docker', dockerArgs(context), {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  })
  const exited = new Promise((resolve) => {
    child.once('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
  })
  child.stdin.on('error', () => {}) // EPIPE if the container exits while a reply is pending.
  function send(frame) {
    if (child.stdin.writable) child.stdin.write(JSON.stringify(frame) + '\n')
  }
  let timer
  const stop = () => {
    send({ type: 'cancel' })
    // A CLI may ignore cancellation. Never rely on terminating the local Docker
    // client alone to terminate the container on the daemon.
    timer = setTimeout(() => child.kill('SIGKILL'), 2500)
  }
  signal.addEventListener('abort', stop, { once: true })
  let finished = false
  try {
    send(start)
    context.attachInput?.(send)
    let terminal
    for await (const frame of messages(child.stdout)) {
      if (signal.aborted) continue
      if (terminal) throw new Error('Unexpected output after worker result')
      if (frame?.type === 'result' || frame?.type === 'error') {
        terminal = frame
        child.stdin.end()
      } else if (frame?.type === 'approval') {
        // The worker may hit its own deadline or exit while the owner is offline.
        // Keep consuming stdout so its final message can supersede the prompt.
        void receive(frame)
          .then((answer) => {
            if (answer && !terminal && !signal.aborted) send(answer)
          })
          .catch(() => child.kill('SIGKILL'))
      } else {
        await receive(frame)
      }
    }
    const success = await exited
    signal.throwIfAborted()
    if (!terminal || (!success && terminal.type !== 'error')) throw new Error('Worker terminated')
    finished = true
    return terminal
  } finally {
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
    if (!finished) {
      child.kill('SIGKILL')
      await exited
      await removeContainer(start.id)
    }
  }
}
