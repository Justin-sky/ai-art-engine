#!/usr/bin/env node
// Called after the process has exited. A ready file alone cannot rule out a crash on exit.
import { readFileSync } from 'node:fs'

const [file, exitCode, expectedPid] = process.argv.slice(2)
try {
  if (exitCode !== '0') throw new Error('Unexpected exit code ' + exitCode)
  const ready = JSON.parse(readFileSync(file, 'utf8'))
  if (ready?.stage !== 'window-ready-to-show' && ready?.stage !== 'renderer-loaded') {
    throw new Error('Window did not reach a supported ready stage')
  }
  if (ready.runtimeStarted !== true) throw new Error('Main runtime was not started')
  if (!Number.isSafeInteger(ready.pid) || ready.pid <= 0) throw new Error('Invalid process id')
  // On Linux xvfb-run and AppImage wrap the binary, so the launcher PID differs.
  if (expectedPid !== undefined && String(ready.pid) !== expectedPid) {
    throw new Error('Ready file belongs to a different process')
  }
  if (typeof ready.at !== 'string' || new Date(ready.at).toISOString() !== ready.at) {
    throw new Error('Invalid ready timestamp')
  }
  console.log('[smoke] runtime and clean shutdown verified', ready.stage, ready.pid, ready.at)
} catch (error) {
  console.error('[smoke] validation failed', error.message)
  process.exitCode = 1
}
