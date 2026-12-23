import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { createBashProgress } from '../src/main/agent/piBashProgress'

describe('Bash command progress', () => {
  it('reports only exact unexpanded statements received, handling split records and duplicates', () => {
    const seen: string[] = []
    const script = 'set -e; echo "$TOKEN;tail" && echo skip || git status | head'
    const progress = createBashProgress(script, (source) => seen.push(source))!
    expect(progress.command.endsWith(script)).toBe(true)
    expect(seen).toEqual([])
    progress.onData('set -e\0echo "leaked;tail"\0tail\0echo "$TO')
    progress.onData('KEN;tail"\0echo "$TOKEN;tail"\0git st')
    progress.onData('atus\0head\0')
    expect(seen).toEqual(['set -e', 'echo "$TOKEN;tail"', 'git status', 'head'])
  })

  it('discards an oversized record through its terminator even across chunks', () => {
    const seen: string[] = []
    const progress = createBashProgress('git status; git diff', (source) => seen.push(source))!
    progress.onData('x'.repeat(32_768))
    progress.onData('git status\0git diff\0')
    expect(seen).toEqual(['git diff'])
  })

  it.each([
    'echo "one; two && three"',
    'cat <<EOF\none; two\nEOF',
    'set -ex; make',
    'set -e -x; make',
    'trap cleanup EXIT; make',
    'echo data >&3; echo end',
    'exec 3>log; make',
    'echo start; sleep 99 >/dev/null 2>&1 &',
    'while true; do echo hi; done',
    'echo hello; ' + 'x'.repeat(16_384)
  ])('leaves a single command or an unsupported script untouched (case %#)', (script) => {
    expect(createBashProgress(script, () => {})).toBeUndefined()
  })

  it.runIf(process.platform !== 'win32')(
    'preserves shell results, skips short circuits and never expands arguments into progress',
    () => {
      const seen: string[] = []
      const script =
        'set -eu; false && echo skipped || echo "$?"; echo "$TOKEN"; false; echo unreachable'
      const progress = createBashProgress(script, (source) => seen.push(source))!
      const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', progress.command], {
        env: { TOKEN: 'secret-value' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe', 'pipe']
      })
      expect(result.status).toBe(1)
      expect(result.stdout).toBe('1\nsecret-value\n')
      expect(result.stderr).toBe('')
      expect(result.output[3]).not.toContain('secret-value')
      progress.onData(result.output[3])
      expect(seen).toEqual(['set -eu', 'false', 'echo "$?"', 'echo "$TOKEN"', 'false'])
    }
  )
})
