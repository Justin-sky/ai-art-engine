import { asValue, unpackTable, type DataBlock } from '../analysis/datasets'
import type { AnalysisProject } from '../analysis/project'
import type { Level, LevelEvent, LevelGroup, LevelSet } from '../levels/types'

type Row = Record<string, number>

/** Read only the named config blocks. Design sheets with the same names have different columns. */
async function rows(block: DataBlock | undefined, visit: (row: Row) => void) {
  if (!block) return
  const { fields, rows } = await unpackTable(block)
  for (const [, , cells] of rows) {
    const row: Row = Object.create(null)
    for (let i = 0; i < cells.length; i += 2)
      row[fields[cells[i] as number]!] = asValue(cells[i + 1]!)
    if (!Number.isSafeInteger(row.id)) throw new Error('Invalid ID · ' + block.source)
    visit(row)
  }
}

/** The packed field order is shared by all rows, and can differ from array order. */
function indices(row: Row, pattern: RegExp) {
  const result: number[] = []
  for (const key in row) {
    const match = pattern.exec(key)
    if (match) result.push(Number(match[1]))
  }
  return result.sort((a, b) => a - b)
}

function item(type?: number, count?: number) {
  return 'item ' + (type ?? '?') + ' × ' + (count ?? '?')
}

function attachPart(level: Level, part: Row, contacts?: number) {
  const wave = level.events?.at(-1)
  const group = wave?.groups?.[0]
  if (
    level.power == null ||
    wave?.id !== String(part.waveId) ||
    wave.level !== part.level ||
    group?.id !== String(part.groupId) ||
    group.batches[0]?.id !== String(part.batchId) ||
    ![
      'waveId',
      'level',
      'groupId',
      'batchId',
      'propertyId',
      'enemyHp',
      'enemyAtk',
      'enemyDef',
      'enemyElementType'
    ].every((k) => Number.isFinite(part[k]))
  )
    return
  level.hp = part.enemyHp
  level.attack = part.enemyAtk
  level.defense = part.enemyDef
  level.trial = {
    kind: 'part',
    property: part.propertyId!,
    element: part.enemyElementType!,
    contacts
  }
  if (contacts != null) level.source += ' · flightBench'
}

export async function intlLevels(p: AnalysisProject): Promise<LevelSet | undefined> {
  const pickBi = (zh: string, en: string) => (p.lang === 'zh' ? zh : en)
  const block = (name: string) => p.datasets?.find((d) => d.layer === 'config' && d.name === name)
  const table = (id: string) => p.numerical.tables.find((t) => t.id === id)?.rows ?? []
  const byStage = (id: string) => new Map(table(id).map((r) => [r.stageId, r]))
  const stageBlock = block('stage_config')
  const waveBlock = block('stage_wave_config')
  const campaign = byStage('flightCampaign')
  if (
    !campaign.size &&
    (!stageBlock ||
      !waveBlock ||
      ![stageBlock, waveBlock].every((d) => /(?:^|[\\/])INTL[\\/]/i.test(d.source)))
  )
    return
  const thresholds = byStage('flightThresholds')
  const bench = byStage('flightBench')
  const chapter = pickBi('战役', 'Campaign')
  const levels: Level[] = []
  const notes: string[] = []
  if (campaign.size)
    notes.push(
      pickBi(
        '末波属性取首组首批的代表部位。预计击破发数取自导入时的主炮快照，不能推算整关胜率。', // cjk-ok
        'Final wave stats describe one part of the first batch in the first group. Contact estimates use the imported weapon snapshot and cannot predict stage win rates.'
      )
    )
  const result: LevelSet = {
    schema: 'levels@1',
    name: p.profile.title,
    source: stageBlock?.source ?? 'flightCampaign',
    evidence: 'configured',
    levels,
    notes
  }
  if (!stageBlock) {
    notes.unshift(
      pickBi(
        '仅有末波代表部位，缺少完整波次配置。', // cjk-ok
        'Only representative final waves are available.'
      )
    )
    for (const [id, part] of campaign) {
      const level: Level = {
        id: String(id),
        chapter,
        source: 'flightCampaign [' + id + ']',
        power: part.recommendCombatPower,
        threshold: thresholds.get(id)?.threshold,
        events: [
          {
            id: String(part.waveId),
            name: pickBi('末波', 'Final wave'),
            level: part.level,
            groups: [{ id: String(part.groupId), batches: [{ id: String(part.batchId) }] }],
            source: 'flightCampaign [' + id + ']'
          }
        ]
      }
      attachPart(level, part, bench.get(id)?.contacts)
      levels.push(level)
    }
    return result
  }

  const factories = new Map<number, Row>()
  await rows(block('batch_factory'), (r) => factories.set(r.id!, r))
  const groups = new Map<number, LevelGroup['batches']>()
  const gaps = new Map<number, string[]>()
  await rows(block('batch_group_config'), (r) => {
    const missing: string[] = []
    const batches = indices(r, /^batchIDs\[(\d+)\]$/).map((i) => {
      const id = r['batchIDs[' + i + ']']!
      const factory = factories.get(id)
      if (!factory) missing.push('batch_factory [' + id + ']')
      return {
        id: String(id),
        time: r['batchTime[' + i + ']'],
        count: factory?.unitCount,
        interval: factory?.interval
      }
    })
    if (!batches.length) missing.push('batchIDs [' + r.id + ']')
    if (missing.length) gaps.set(r.id!, missing)
    groups.set(r.id!, batches)
  })

  const rewards = new Map<string, string[]>()
  const rewardBlock = block('stage_rewards')
  await rows(rewardBlock, (r) => {
    const key = r.stageId + '/' + r.waveId
    const list = rewards.get(key) ?? []
    for (const i of indices(r, /^rewards\[(\d+)\]\.itemType$/)) {
      const prefix = 'rewards[' + i + '].'
      list.push(item(r[prefix + 'itemType'], r[prefix + 'itemCount']))
    }
    rewards.set(key, list)
  })
  const waves = new Map<number, LevelEvent>()
  const waveGaps = new Map<number, string[]>()
  await rows(waveBlock, (r) => {
    const missing: string[] = []
    const triggers = indices(r, /^batchTrigger\[(\d+)\]\.groupID$/).map((i) => {
      const prefix = 'batchTrigger[' + i + '].'
      const group = r[prefix + 'groupID']!
      const weight = r[prefix + 'weightGroup']
      const batches = groups.get(group)
      if (!batches) missing.push('batch_group_config [' + group + ']')
      else if (gaps.has(group)) missing.push(...gaps.get(group)!)
      return {
        id: String(group),
        time: r[prefix + 'time'],
        weightGroup: weight == null ? undefined : String(weight),
        batches: batches ?? []
      }
    })
    if (missing.length) waveGaps.set(r.id!, missing)
    const drops = indices(r, /^waveDropIds\[(\d+)\]$/).map((i) =>
      String(r['waveDropIds[' + i + ']'])
    )
    waves.set(r.id!, {
      id: String(r.id),
      kind: r.waveType == null ? undefined : 'waveType ' + r.waveType,
      name: r.duration ? pickBi('时长 ', 'Duration ') + r.duration : undefined,
      level: r.unitsLevel,
      groups: triggers,
      drops,
      source: waveBlock!.source + ' [' + r.id + ']'
    })
  })

  const used = new Set<number>()
  let references = 0
  await rows(stageBlock, (r) => {
    const id = r.id!
    const isCampaign = id >= 10001 && id <= 10999
    const mode = 'stageServerType ' + (r.stageServerType ?? '?')
    const warnings = new Set<string>()
    const ids = indices(r, /^waveId\[(\d+)\]$/).map((i) => r['waveId[' + i + ']']!)
    const events = ids.map((waveId): LevelEvent => {
      used.add(waveId)
      references++
      const event = waves.get(waveId)
      const missing = pickBi('未匹配 ', 'Missing ')
      if (!event) warnings.add(missing + 'stage_wave_config [' + waveId + ']')
      for (const gap of waveGaps.get(waveId) ?? []) warnings.add(missing + gap)
      const payout = rewards.get(id + '/' + waveId)
      const base = event ?? { id: String(waveId) }
      return payout
        ? {
            ...base,
            rewards: payout,
            source:
              (event?.source ?? String(waveId)) + ' · stage_rewards [' + id + '/' + waveId + ']'
          }
        : base
    })
    for (const k of ['waveCount_v134', 'waveCount_v141']) {
      if (r[k] != null && r[k] !== ids.length)
        warnings.add(k + ' = ' + r[k] + ' · waveId × ' + ids.length)
    }
    const threshold = r['powerImpactThreshold[0]'] ?? thresholds.get(id)?.threshold
    const level: Level = {
      id: String(id),
      chapter: isCampaign ? chapter : mode,
      kind: mode,
      source: stageBlock.source + ' [' + id + ']',
      requires: r.prevID ? [String(r.prevID)] : [],
      unlock: r.unlockPlayerLevel,
      power: r.recommendCombatPower,
      threshold: threshold != null && threshold > 0 ? threshold : undefined,
      cost:
        r['runConsume.itemCount'] == null
          ? undefined
          : item(r['runConsume.itemType'], r['runConsume.itemCount']),
      waveCount: r.waveCount,
      events
    }
    const part = campaign.get(id)
    if (part) {
      level.source += ' → flightCampaign [' + id + ']'
      if (!waveGaps.has(ids.at(-1)!)) attachPart(level, part, bench.get(id)?.contacts)
    }
    if ((part || (isCampaign && campaign.size)) && !level.trial)
      warnings.add(
        pickBi('末波代表部位未匹配', 'Missing or mismatched final-wave part') +
          ' · flightCampaign [' +
          id +
          ']'
      )
    if (warnings.size) level.warnings = [...warnings]
    levels.push(level)
  })
  notes.unshift(
    pickBi(
      '仅展开普通 batchTrigger 候选组。权重组按原配置保留，不能相加为实际刷怪量。', // cjk-ok
      'Only regular batchTrigger candidates are expanded. Counts across weight groups are not additive.'
    ),
    pickBi(
      `${references} 次波次引用，${used.size} 个不同波次，${references - used.size} 次复用。`, // cjk-ok
      `${references} wave references, ${used.size} distinct IDs, ${references - used.size} repeated references.`
    ),
    ...[waveBlock, block('batch_group_config'), block('batch_factory'), rewardBlock].flatMap((d) =>
      d ? [d.source] : []
    )
  )
  return result
}
