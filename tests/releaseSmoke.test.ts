import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const temp = mkdtempSync(join(tmpdir(), 'release smoke-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

const marker = {
  stage: 'renderer-loaded',
  pid: 1234,
  runtimeStarted: true,
  at: new Date().toISOString()
}
function launchResult(payload: string | null, code = '0', pid: string | null = '1234') {
  const path = join(temp, payload === null ? 'missing.json' : 'ready.json')
  if (payload !== null) writeFileSync(path, payload)
  const result = spawnSync(
    process.execPath,
    ['scripts/check-smoke-ready.mjs', path, code, ...(pid === null ? [] : [pid])],
    { encoding: 'utf8' }
  )
  if (result.error) throw result.error
  return result.status
}

describe('packaged application readiness', () => {
  it('accepts clean launches and the Linux wrapper with a different PID', () => {
    expect(launchResult(JSON.stringify(marker))).toBe(0)
    expect(
      launchResult(JSON.stringify({ ...marker, stage: 'window-ready-to-show' }), '0', null)
    ).toBe(0)
  })

  it('fails when the app crashes after writing its marker or a different instance wrote it', () => {
    expect(launchResult(JSON.stringify(marker), '139')).toBe(1)
    expect(launchResult(JSON.stringify(marker), '0', '9999')).toBe(1)
  })

  it.each([
    null,
    '{"stage":',
    JSON.stringify({ ...marker, runtimeStarted: false }),
    JSON.stringify({ ...marker, pid: -12 }),
    JSON.stringify({ ...marker, stage: 'startup' }),
    JSON.stringify({ ...marker, at: 'invalid' })
  ])('rejects missing, truncated or invalid markers (%#)', (value) => {
    expect(launchResult(value, '0', null)).toBe(1)
  })
})

describe('release workflow coverage', () => {
  const workflow = readFileSync('.github/workflows/release.yml', 'utf8')
  it('launches all four macOS artifacts and checks every operating system after exit', () => {
    for (const arch of ['x64', 'arm64']) {
      for (const ext of ['zip', 'dmg']) {
        expect(workflow).toContain(`run_${ext}_smoke "$prefix-${arch}.${ext}"`)
      }
    }
    expect(workflow).toContain('node scripts/check-smoke-ready.mjs $ready $app.ExitCode $app.Id')
    expect(workflow).toContain('node scripts/check-smoke-ready.mjs "$READY" "$RC" "$PID"')
    expect(workflow).toContain('node scripts/check-smoke-ready.mjs "$ready" "$rc"')
    expect(workflow).not.toContain('Stop-Process')
  })
  it('verifies the renderer in a display session and checks the shipped assets before upload', () => {
    expect(workflow).toContain('npm run stress:game-studio -- --repeat 2')
    expect(workflow).toContain('xvfb-run -a npm run test:game-studio')
    expect(workflow).toMatch(/else\s+npm run test:game-studio\s+fi/)
    expect(workflow).toMatch(
      /node scripts\/check-studio-package\.mjs dist --probe-workers[\s\S]*actions\/upload-artifact/
    )
  })
})
