import { compileIntlAccount } from './intlAccount'
import { compileIntlGround } from './intlGround'
import { readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { createFlightBuild } from './flightBuild'
import { BuildKernel, mapBuildInputs } from '../../src/shared/gameAssets/build/kernel'
import { createFlightNumbers, type FlightTables } from './flightNumerical'
import { createFlightEconomy } from './flightEconomy'
import { flightCampaign } from './flightCampaign'
import { flightAudit } from './flightAudit'
import { compileIntlWeapons } from './intlWeapons'
import { compileIntlWaves } from './intlWaves'
import { compileIntlProgression } from './intlProgression'
import { defaults } from '../../src/shared/gameAssets/intl/model'
import { prepareCampaign } from '../../src/shared/gameAssets/intl/battle'
import { analyzeBuild } from '../../src/shared/gameAssets/build/analyze'
import { defaultWorld } from '../../src/shared/gameAssets/analysis/world'
import { parseProject, type AnalysisProject } from '../../src/shared/gameAssets/analysis/project'
import { runAnalysis, tuneAnalysis } from '../../src/shared/gameAssets/analysis/experiment'
import { unpackTable, type DataBlock } from '../../src/shared/gameAssets/analysis/datasets'
import { ensure } from '../../src/shared/gameAssets/simulation/numeric'
import type { NumericTable } from '../../src/shared/gameAssets/simulation/types'

function tables(read: FlightTables) {
  const t: NumericTable[] = []
  for (const [name, title, keys] of [
    [
      'user_level_config',
      '玩家等级与体力',
      'level requiredExp talentSkillPoint offlinestars Rewarddiamond playerEnergy playerEnergyLimit'
    ],
    ['stage_config', '关卡推荐战力与波次', 'id unlockPlayerLevel waveCount recommendCombatPower'],
    ['stage_wave_config', '波次等级与时长', 'id unitsLevel waveType duration'],
    ['stage_level_config', '局内成长', 'id expMax hpMAX atk def petAtkP'],
    ['item_drop_def', '掉落数量与权重', 'id dropWeight itemId countMin countMax'],
    ['item_drop_group', '掉落组概率', 'id dropProb'],
    ['equip_attr_levels', '装备与玩家等级限制', 'group levelValue stage requiredPlayerLevel'],
    ['entity_property_levels', '实体等级面板', 'id levelValue hpMAX atk def']
  ] as const) {
    const source = 'Res/Config/INTL/' + name + '.txt'
    const columns = keys.split(' ').map((id) => ({ id, name: id }))
    const rows = read(name)
      .filter((row) =>
        columns.every(
          (c) => row[c.id] != null && row[c.id] !== '' && Number.isFinite(Number(row[c.id]))
        )
      )
      .map((row) => Object.fromEntries(columns.map((c) => [c.id, Number(row[c.id])])))
    if (rows.length && rows.length <= 50000)
      t.push({
        id: name,
        name: title,
        source: source + ' · ' + rows.length + ' / ' + read(name).length,
        evidence: 'configured',
        columns,
        rows
      })
  }
  return t
}

async function main() {
  const root = realpathSync(process.argv[2]!)
  const output = realpathSync(process.argv[3]!)
  const sub = relative(root, output)
  ensure(sub && (sub.startsWith('..') || isAbsolute(sub)), 'Separate output required')
  const datasets = JSON.parse(
    readFileSync(join(output, 'INTL.datasets.json'), 'utf8')
  ) as DataBlock[]
  const seen = new Set<string>()
  const counts = { config: 0, design: 0 }
  for (const block of datasets) {
    ensure(
      block.source.startsWith(
        block.layer === 'config' ? 'Res/Config/INTL/' : 'Assets/ExcelConfig/INTL/'
      ) && !block.source.includes('..'),
      'Unexpected region'
    )
    if (!seen.has(block.source)) {
      const path = join(root, block.source)
      ensure(realpathSync(path) === path, 'Linked source')
      ensure(
        createHash('sha256').update(readFileSync(path)).digest('hex') === block.sha,
        'Configuration changed · ' + block.source
      )
      seen.add(block.source)
    }
    await unpackTable(block)
    counts[block.layer] += block.total
  }
  const cache = new Map<string, ReturnType<FlightTables>>()
  const read: FlightTables = (key) => {
    const path = 'Res/Config/INTL/' + key + '.txt'
    ensure(seen.has(path) && key !== 'function_unlock', 'Unexpected configuration · ' + key)
    if (!cache.has(key))
      cache.set(
        key,
        JSON.parse(readFileSync(join(root, path), 'utf8').replace(/^\uFEFF/, '')).array
      )
    return cache.get(key)!
  }
  const weapons = compileIntlWeapons(root, read)
  const build = createFlightBuild(read, weapons),
    numerical = createFlightNumbers(read),
    economy = createFlightEconomy(read)
  const campaign = flightCampaign(read, mapBuildInputs(build, new BuildKernel(build).resolve()))
  numerical.tables.push(...campaign, ...tables(read))
  numerical.formulas.push({
    id: 'estimatedContacts',
    name: '常态预计发数',
    formula: 'if(expectedDamage>0,ceil(targetHp/max(0.00000001,expectedDamage)),-1)',
    evidence: 'assumed',
    source: '以部位生命除以常态每发期望伤害。负值表示无有效伤害。'
  })
  const world = defaultWorld('battle', 'turn', 'zh')
  world.ticks = 320
  world.walls = []
  world.skills = []
  for (const [i, u] of world.units.entries())
    Object.assign(u, {
      name: i ? '坦克 Boss · 部位 210101' : '机体主炮',
      period: i ? 15 : 1,
      range: 115,
      projectileSpeed: i ? 16 : 28,
      armor: 0,
      speed: 0,
      skills: [],
      accuracy: i ? 70 : 100
    })
  const notes = [
    '进入「逐波战役」模拟完整波次。此总览保留独立标尺，成功率只表示首关末波坦克 Boss 的 210101 部位击破率。',
    '客户端配置与策划工作簿分层展示，同一机制可能有多份定义。默认战斗和经济采用客户端明文配置。工作簿中有缓存的数值公式单列，未执行表格计算。',
    '配置 function_unlock.txt 首个完整 JSON 后有拼接残片，保留前 47 条记录。缺失的部位属性采用客户端 StageConfigLoader 默认值 999 / 1 / 0，详情见战役。',
    '场景用双方常态平均命中伤害、射速与接触概率做简化回放。数值过程独立判定暴击和变形，经济循环用部位击破代理通关。',
    ...[numerical.notes, build.notes, economy.notes].flatMap((v) => v?.split('\n') ?? [])
  ]
  const project: AnalysisProject = {
    schema: 'analysis@1',
    intl: {
      schema: 'intl@1',
      campaign: compileIntlWaves(root, read),
      account: compileIntlAccount(root, read),
      ground: compileIntlGround(root, read),
      weapons,
      rules: compileIntlProgression(root, read),
      settings: defaults
    },
    lang: 'zh',
    profile: {
      title: 'clientdev_2021 · INTL',
      genres: ['shooter', 'action'],
      source: 'manual',
      mechanics: ['主炮伤害', '套装与收集羁绊', '波次成长', '逐波掉落', '装备升级'],
      reason: 'Unity 飞行射击 · INTL 明文配置及代码核对'
    },
    numerical,
    build,
    economy,
    world,
    worldKind: 'battle',
    seed: 2026,
    links: {},
    datasets,
    sweep: {
      table: 'flightCampaign',
      key: 'stageId',
      inputs: [
        'enemyHp',
        'enemyAtk',
        'enemyDef',
        'enemyElementType',
        'recommendCombatPower',
        'powerImpactThreshold'
      ],
      outputs: [
        'estimatedContacts',
        'expectedDamage',
        'targetHp',
        'receivedDamage',
        'recommendCombatPower',
        'powerDmgRatio'
      ],
      description:
        '随当前构筑重算。常态预计发数按部位生命除以每发期望伤害向上取整，不含变形、其他发射口和生存限制。10099 代表部位采用客户端缺省属性。'
    },
    scope: notes,
    bindings: { health: 'combinedHp', damage: 'averageHitDamage', accuracy: 'hitChance' },
    opponentBindings: {
      health: 'targetHp',
      damage: 'enemyAverageHitDamage',
      accuracy: 'enemyContactChance'
    }
  }
  const raw = JSON.stringify(project)
  const p = parseProject(raw)
  const first = runAnalysis(p)
  const { search, matrix, findings } = analyzeBuild(build, { numerical })
  const baseline = first.measures['rate.flight']!
  const tuning = tuneAnalysis(p, {
    key: 'input.retaliationContact',
    metric: 'rate.flight',
    goal: 70,
    min: 0.45,
    max: 0.95,
    steps: 11,
    integer: false,
    samples: 128
  })
  const audit = flightAudit(read, weapons)
  const trial = prepareCampaign(p)()
  const summary = {
    region: 'INTL',
    trial,
    scope: notes,
    sources: seen.size,
    counts,
    sourceTables: [...cache.keys()],
    models: {
      inputs: numerical.inputs.length,
      formulas: numerical.formulas.length,
      tables: numerical.tables.map((t) => [t.id, t.rows.length, t.source]),
      components: build.components.length,
      synergies: build.synergies.length,
      archetypes: build.archetypes?.length,
      loadouts: build.loadouts.length,
      rules: economy.rules.length
    },
    seed: p.seed,
    baseline,
    measurements: first.measures,
    frame: first.frame,
    processes: first.processes,
    economy: first.economy,
    world: first.world.metrics,
    search,
    matrix,
    findings,
    tuning,
    audit
  }
  const save = (name: string, text: string) =>
    writeFileSync(join(output, name), text, { flag: 'wx' })
  save('clientdev_2021.INTL.analysis.json', raw)
  save('INTL.results.json', JSON.stringify(summary, null, 2))
  save('INTL.numerical.json', JSON.stringify(numerical))
  save('INTL.build.json', JSON.stringify(build, null, 2))
  save('INTL.economy.json', JSON.stringify(economy, null, 2))
  console.log(
    JSON.stringify({
      bytes: Buffer.byteLength(raw),
      sources: summary.sources,
      counts,
      models: summary.models,
      checks: search?.checked,
      matrix: matrix.length,
      world: first.world.metrics,
      processes: first.processes,
      baseline: tuning.baseline,
      best: tuning.best
    })
  )
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
