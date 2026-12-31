import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import JSZip from 'jszip'
import { analyzeGameCli } from '../scripts/lib/gameAnalysisCli'
import { parseProject } from '../src/shared/gameAssets/analysis/project'

let root = '',
  repo = '',
  out = ''
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'analysis cli-')))
  repo = join(root, 'Phigros')
  out = join(root, 'analysis result.analysis.json')
  mkdirSync(repo)
})
afterEach(() => rmSync(root, { force: true, recursive: true }))
async function cli(...args: string[]) {
  const result = await analyzeGameCli(args)
  if (typeof result === 'string') throw new Error('unexpected help')
  return result
}

describe('analyze:game command', () => {
  it('bundles and runs without opening any source directory or emitting a project by default', () => {
    const result = spawnSync(
      process.execPath,
      ['scripts/analyze-game.mjs', '--title', 'Hearthstone', '--lang', 'en'],
      { encoding: 'utf8', timeout: 15000 }
    )
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      profile: { genres: ['card'] },
      simulation: { world: { kind: 'cards' } },
      output: null
    })
  })
  it('reuses the editor parser, reports gaps, and writes a re-openable project with links', async () => {
    writeFileSync(
      join(repo, 'tuning.json'),
      JSON.stringify({ hitRate: '95%', reaction: 22, secret: 123 })
    )
    writeFileSync(join(repo, 'readme.md'), 'ignored')
    writeFileSync(join(repo, 'bad.json'), '{')
    writeFileSync(join(repo, 'script.js'), 'throw new Error("not executable"); const attack=45')
    mkdirSync(join(repo, 'node_modules'))
    writeFileSync(join(repo, 'node_modules', 'asset.json'), '{"hp":600}')
    const result = await cli('--repo', repo, '--out', out)
    expect(result.profile.genres).toEqual(['rhythm'])
    expect(result.inventory).toMatchObject({
      partial: true,
      counts: { read: 2, error: 1, unsupported: 1 },
      skippedDirectories: 1,
      candidates: 1
    })
    const p = parseProject(readFileSync(out, 'utf8'))
    expect(p.numerical.inputs.find((x) => x.id === 'accuracy')?.value).toBe(95)
    expect(p.inventory?.facts.some((f) => f.value === 123 || f.value === 600)).toBe(false)
    expect(Object.keys(p.links).sort()).toEqual(['input.accuracy', 'input.reaction'])
    expect(result.simulation.economy.balances.every((b) => !b.difference)).toBe(true)
    await expect(cli('--title', 'changed', '--out', out)).rejects.toThrow(/overwrite/)
    expect(parseProject(readFileSync(out, 'utf8')).profile.title).toBe('Phigros')
  })
  it('reads ZIP contents in memory, excludes archive links, and respects manual corrections', async () => {
    const zip = new JSZip()
    zip.file('track.json', '{"handling":88}')
    zip.file('alias.json', '{"speed":10}', { unixPermissions: 0o120777 })
    const path = join(root, 'track.zip')
    writeFileSync(path, await zip.generateAsync({ platform: 'UNIX', type: 'nodebuffer' }))
    const r = await cli('--repo', path, '--genre', 'racing,sports', '--lang', 'en')
    expect(r.profile.source).toBe('manual')
    expect(r.inventory?.counts.excluded).toBe(1)
    expect(r.linkedParameters).toEqual(['input.handling'])
    expect(existsSync(join(root, 'track.json'))).toBe(false)
  })
  it('rejects invalid options and any attempt to write into a scanned directory', async () => {
    await expect(cli('--lang', 'en')).rejects.toThrow(/--title/)
    await expect(cli('--title', 'ok', '--genre', 'invalid')).rejects.toThrow(/--genre/)
    await expect(cli('--title', 'ok', '--lang', 'zz')).rejects.toThrow(/--lang/)
    const target = join(repo, 'new.json')
    await expect(cli('--repo', repo, '--out', target)).rejects.toThrow(/outside/)
    expect(existsSync(target)).toBe(false)
  })
  it('does not follow file hard links', async (ctx) => {
    const original = join(root, 'stats.json')
    writeFileSync(original, '{"reaction":100}')
    try {
      linkSync(original, join(repo, 'link.json'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip()
      throw error
    }
    const r = await cli('--repo', repo)
    expect(r.inventory?.counts.excluded).toBe(1)
    expect(r.inventory?.facts).toBe(0)
  })
  it('does not enter linked directories or accept linked inputs and output parents', async (ctx) => {
    const outside = join(root, 'outside')
    const alias = join(repo, 'linked')
    mkdirSync(outside)
    writeFileSync(join(outside, 'stats.json'), '{"speed":88}')
    try {
      symlinkSync(outside, alias, process.platform === 'win32' ? 'junction' : 'dir')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip()
      throw error
    }
    const r = await cli('--repo', repo)
    expect(r.inventory?.facts).toBe(0)
    await expect(cli('--repo', alias)).rejects.toThrow(/Linked paths/)
    await expect(cli('--title', 'demo', '--out', join(alias, 'new.json'))).rejects.toThrow(
      /Linked paths/
    )
    expect(existsSync(join(outside, 'new.json'))).toBe(false)
  })
})
