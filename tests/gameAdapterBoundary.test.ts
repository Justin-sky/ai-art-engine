import { it, expect, describe } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createPackRegistry, projectPacks } from '../src/shared/gameAssets/adapters/projects'
import { parseProject, createAnalysis } from '../src/shared/gameAssets/analysis/project'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { runAnalysis } from '../src/shared/gameAssets/analysis/experiment'

describe('trusted project adapters', () => {
  it('prevents a game dependency leaking into the shared kernels or workbench', () => {
    const shared = 'src/shared/gameAssets'
    const directories = ['analysis', 'simulation', 'economy', 'build', 'draft', 'levels'].map(
      (name) => join(shared, name)
    )
    directories.push('src/renderer/src/components/dive/machinations/analysis')
    const violations: string[] = []
    for (const dir of directories) {
      for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!file.isFile() || !/[.](ts|vue|js|json)$/.test(file.name)) continue
        const path = join(file.parentPath, file.name)
        if (relative(dir, path).split(/[\\/]/).includes('adapters')) continue
        const source = readFileSync(path, 'utf8')
        // New projects may provide manifests or trusted adapter implementations.
        // Generic callers can only import the declared adapter entry points.
        for (const [, entry] of source.matchAll(
          /(?:from\s*|import\s*\(\s*)['"][^'"]*\/adapters\/([^'"]+)['"]/g
        )) {
          if (
            ![
              'campaign',
              'projects',
              'play',
              'presets/models',
              'titles.json',
              'draft',
              'levels'
            ].includes(entry!)
          )
            violations.push(path + ' → ' + entry)
        }
        if (
          /clientdev_2021|flight_main_gun|flightEconomy|stage_config|\bINTL\b|\bintl\b|IntlCampaign|IntlBattleField|寻道大千|\bxddq\b/.test(
            source
          )
        )
          violations.push(path)
      }
    }
    expect(violations).toEqual([])
  })
  it('can register another extension without changing validation or analysis', () => {
    const log: number[] = []
    const pack = { key: 'delivery' as const, validate: (v: { stops: number }) => log.push(v.stops) }
    const registry = createPackRegistry(pack)
    const p = createAnalysis(recognizeGame('sample', 'en', '', ['racing']), 'en')
    const next = { ...p, delivery: { stops: 5 } }
    registry.validate(next)
    expect(log).toEqual([5])
    expect(registry.enabled(next, 'delivery')).toBe(true)
    expect(registry.preview(next)).not.toHaveProperty('delivery')
    expect(next.delivery.stops).toBe(5)
    expect(runAnalysis(next).measures).toEqual(runAnalysis(p).measures)
    expect(() => createPackRegistry(pack, pack)).toThrow()
    for (const key of [
      ...Object.keys(p),
      'constructor',
      '__proto__',
      'modelFiles',
      'opponentBindings',
      'worldKind'
    ]) {
      expect(() => createPackRegistry({ ...pack, key })).toThrow()
    }
  })
  it('validates registered snapshot payloads and strips them only on generic worker copies', () => {
    const p = createAnalysis(recognizeGame('sample', 'en', '', ['card']), 'en')
    expect(() => parseProject(JSON.stringify({ ...p, intl: { schema: 'unknown' } }))).toThrow(
      'INTL'
    )
    const q = projectPacks.preview({ ...p, inventory: undefined, datasets: [] })
    expect(q).not.toHaveProperty('datasets')
    expect(q).not.toHaveProperty('inventory')
    expect(q.build).toBe(p.build)
  })
})
