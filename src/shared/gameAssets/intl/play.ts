import type { PlayAdapter } from '../adapters/play'
import { mapBuildInputs, validateBindings } from '../build/kernel'
import type { LevelTrial } from '../levels/trials'
import type { Level } from '../levels/types'
import { ensure, NumericalKernel, type Values } from '../simulation/numeric'
import { intlLevels } from './levels'
import { intlDraftSource } from './draftSource'
import type { DraftComparison } from '../draft/analysis'

export interface IntlEncounter {
  kind: 'part'
  property: number
  element: number
  contacts?: number
}
export interface IntlTrialStats {
  expectedDamage?: number
  contacts?: number
}
export interface IntlDraftStats {
  part?: DraftComparison
}

const model = 'flight_main_gun'
const processId = 'flight'
const economyId = 'flightEconomy'
const firstStage = (level: Level, economy: string) =>
  economy === economyId &&
  level.id === '10001' &&
  level.trial?.kind === 'part' &&
  level.trial.property === 210101

function partTarget(level: Level): Values {
  const { trial } = level
  ensure(trial?.kind === 'part', 'Incomplete flight target')
  const { hp, attack, defense, power } = level
  ensure(
    hp != null && attack != null && defense != null && power != null,
    'Incomplete target · ' + level.id
  )
  return {
    enemyHp: hp,
    enemyAtk: attack,
    enemyDef: defense,
    enemyElementType: trial.element,
    recommendCombatPower: power,
    powerImpactThreshold: level.threshold ?? 0,
    opponentHp: 0
  }
}

type Trial = NonNullable<PlayAdapter['trial']>
const run: Trial['run'] = (p, level, own, { sampleProcess, economyTrial }) => {
  const { build, numerical, seed } = p
  const { trial, id: levelId } = level
  const zh = p.lang === 'zh'
  ensure(trial?.kind === 'part' && numerical.id === model, 'Missing flight model')
  const kernel = new NumericalKernel(numerical)
  const process = kernel.processes.get(processId)
  ensure(process, 'Missing flight process')
  if (build) validateBindings(build, numerical)
  const target = partTarget(level)
  const ownInputs = build && own ? mapBuildInputs(build, own) : {}
  const values = kernel.evaluate({ ...ownInputs, ...target, stagePassed: 0 })
  const expectedDamage = values.expectedDamage!
  ensure(
    Number.isFinite(expectedDamage) && Number.isFinite(values.targetHp),
    'Missing flight outputs'
  )
  const sample = sampleProcess(
    kernel,
    values,
    process.id,
    seed,
    (state) => state.hpA! > 0 && state.hpB! > 0
  )
  const report: LevelTrial = {
    kind: 'part',
    levelId,
    seed,
    ...sample,
    draws: 0,
    losses: sample.games - sample.wins,
    loadout: own?.name ?? numerical.title,
    opponent: (zh ? '末波部位 ' : 'Final wave part ') + trial.property, // cjk-ok
    process: process.id,
    expectedDamage,
    contacts: expectedDamage > 0 ? Math.ceil(values.targetHp! / expectedDamage) : undefined,
    notes: [
      zh
        ? '首通条件下仅模拟主炮击破末波单个部位，不能推断整关通关率。预计发数按常态期望伤害计算，未计变形和生存限制。' // cjk-ok
        : 'First-clear conditions, main gun versus one final-wave part. This is not a level clear rate. Estimated contacts ignore transformation and survival.'
    ]
  }
  // The imported economy contains explicit drops and costs for the first stage only.
  if (firstStage(level, p.economy.id)) {
    const inputs = numerical.inputs.map((v) =>
      Object.hasOwn(target, v.id) ? { ...v, value: target[v.id]! } : v
    )
    economyTrial({ ...p, build, numerical: { ...numerical, inputs } }, report)
    if (report.economy)
      report.notes.push(
        zh
          ? '首关经济模型把部位击破作为通关代理，按首关奖励结算。' // cjk-ok
          : 'The first-stage economy uses part destruction as a proxy for granting stage rewards.'
      )
  }
  return report
}

export const intlPlay: PlayAdapter = {
  id: 'intl',
  rules: { allowZero: true, defaultSlots: { main: 5, sub: 5 }, unlockSlot: 'sub', seedMask: 0x555 },
  levels: intlLevels,
  draft: intlDraftSource,
  draftTarget(p, level) {
    ensure(p.numerical.id === model, 'Incomplete flight target')
    return {
      process: processId,
      inputs: Object.fromEntries(
        ['atk', 'atkP', 'hpP', 'crit', 'critDmg', 'dmgRed'].map((id) => [id, id])
      ),
      overrides: { ...partTarget(level), stagePassed: 0 }
    }
  },
  draftResult: (part) => ({ part }),
  excludeDuelEconomy: (economy) => economy === economyId,
  trial: {
    kind: 'part',
    valid: (t) =>
      t.kind === 'part' &&
      Number.isFinite(t.property) &&
      Number.isFinite(t.element) &&
      (t.contacts === undefined || Number.isFinite(t.contacts)),
    model,
    process: processId,
    available: (level) =>
      level.trial?.kind === 'part' &&
      [level.hp, level.attack, level.defense, level.power].every(Number.isFinite),
    excludesEconomy: (level, economy) => economy === economyId && !firstStage(level, economy),
    run
  }
}
