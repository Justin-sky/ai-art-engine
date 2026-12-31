import {
  validateDronePlan,
  type DroneAction,
  type DronePlan
} from '../../src/shared/gameAssets/intl/droneEffects'

type Row = Record<string, unknown>
type Values = Record<string, number>
function params(row: Row) {
  const values: Row = Object.create(null)
  for (let i = 1; i <= 5; i++) {
    const key = row['cmdParamKey' + i]
    if (typeof key === 'string' && key) values[key] = row['cmdParamVal' + i]
  }
  return values
}
function ids(v: unknown) {
  return v == null ? [] : String(v).split(',').map(Number)
}
function rows(v: unknown): Row[] {
  return Array.isArray(v) ? v : []
}
function coeff(v: unknown, key: number) {
  const m = /^\[(\d+)\]=(\d+(?:\.\d+)?)$/.exec(String(v))
  if (!m || Number(m[1]) !== key) throw new Error('Unexpected INTL drone attribute ' + v)
  return Number(m[2])
}
function scope(p: Row): DroneAction['scope'] {
  if (p.buffDomain === 100) return 'fleet'
  if ((p.buffDomain ?? p.attrDomain) === 1001002) {
    if (p.droneId === -1) return 'self'
    if (p.droneType === 1) return 'striker'
    if (p.droneType == null && p.droneId == null) return 'all'
  }
  throw new Error('Unknown INTL drone selector')
}
function read(id: number, lookup: Map<number, Row>) {
  const b = lookup.get(id)
  const c = rows(b?.behavs)
  if (
    !b ||
    c.length !== 1 ||
    b.trigConds ||
    b.trigDelay ||
    b.buffs ||
    b.attrs ||
    b.activeProbExp ||
    b.endConds ||
    b.trigCd ||
    (b.type !== 'CommonBehav' && b.type !== 'EotBehav') ||
    (b.type === 'CommonBehav' && (b.eotInterval || b.cooldown)) ||
    (b.type === 'EotBehav' && (b.eotInterval !== 1 || b.cooldown !== 1))
  )
    throw new Error('Unknown INTL drone buff #' + id)
  return { b, cmd: c[0]!.cmdType, p: params(c[0]!) }
}

// Only literal, known command/selector/field combinations from the INTL
// drone table. Preserve the original root and child IDs in the project.
function actions(id: number, source: Row, p: Row, lookup: Map<number, Row>): DroneAction[] {
  const root = read(id, lookup)
  const base = (b: Row, kind: DroneAction['kind'], value = 0, extra = 0): DroneAction => ({
    id,
    ...(Number(b.id) !== id ? { child: Number(b.id) } : {}),
    group: Number(b.stackGroup),
    max: Number(b.maxStack),
    rule: Number(b.stackRule),
    scope: scope(p),
    kind,
    value,
    extra,
    duration: Number(b.duration ?? 0),
    interval: Number(b.eotInterval ?? 0),
    chance: Number(b.activeProb)
  })
  const { b, cmd, p: q } = root
  const fail = (): never => {
    throw new Error('Unknown INTL drone command #' + id)
  }
  if (b.activeConds || b.activeProb !== 1) return fail()
  // 9111–9118 are AddCommonAttr, not AddBuff. The buffIds parameter
  // is not an attribute, and the referenced PvP modifier is not applied.
  if (source.cmdType === 1 && q.pvpDmgInc != null && (p.buffDomain ?? p.attrDomain) === 1001002)
    return [{ ...base(b, 'wrongAddBuffCommand', Number(q.pvpDmgInc)), scope: 'self' }]
  if (source.cmdType !== 15) return fail()
  if (cmd === 15 && b.trigType === 3 && q.buffDomain === 200 && q.camp === 1) {
    const children = ids(q.buffIds)
    if (!children.length) return fail()
    return children.map((n) => {
      const child = read(n, lookup)
      const a = child.b,
        k = child.p
      if (!a.rfDuration || a.trigType || Number(a.duration) <= 0) return fail()
      if (child.cmd === 40 && k.dType === 6 && a.type === 'EotBehav') {
        if (a.activeConds && a.activeConds !== 'InDmgRefStatus==1') return fail()
        return base(a, a.activeConds ? 'unboundReflection' : 'burn', Number(k.dmgRatio))
      }
      if (child.cmd === 14 && !a.activeConds && a.activeProb === 1 && k.attrDomain === 99900) {
        const m = /^\[([68])\]=\{stack=1,val=(\d+(?:\.\d+)?)\}$/.exec(String(k.dTypeDmgIncStatus))
        if (m) return base(a, m[1] === '8' ? 'shock' : 'flammable', Number(m[2]))
      }
      return fail()
    })
  }
  if (b.trigType) return fail()
  if (cmd === 50 && q.disperse_group != null) return [base(b, 'missingDispelCommand')]
  if (cmd !== 1 && cmd !== 4) return fail()
  if (q.attrDomain === 99900 && p.buffDomain === 100) {
    if (q.dTypeDmgRef != null)
      return [base(b, 'reflection', coeff(q.dTypeDmgRef, 128), coeff(q.dTypeDmgRefProb, 128))]
    if (q.dtypedmgrefinc != null)
      return [base(b, 'unknownReflectionKey', coeff(q.dtypedmgrefinc, 128))]
    if (b.duration) return fail()
    if (q.hpMAXP != null) return [base(b, 'hp', Number(q.hpMAXP))]
    if (q.physicDef != null) return [base(b, 'defense', Number(q.physicDef), Number(q.energyDef))]
    if (q.elemDmgRed != null) {
      const physical = String(q.elemDmgRed).startsWith('[1]')
      return [base(b, physical ? 'physicRed' : 'energyRed', coeff(q.elemDmgRed, physical ? 1 : 2))]
    }
  }
  if (q.attrDomain === 1001002 && p.buffDomain === 1001002 && !b.duration) {
    if (q.dTypeDmgInc != null && q.droneId == null)
      return [{ ...base(b, 'burnBonus', coeff(q.dTypeDmgInc, 6)), scope: 'all' }]
    if (q.droneId !== -1) return fail()
    if (q.dTypeDmgInc != null) return [base(b, 'electric', coeff(q.dTypeDmgInc, 1))]
    if (q.dTypeCrit != null)
      return [base(b, 'critical', coeff(q.dTypeCrit, 1), coeff(q.dTypeCritDamage, 1))]
    if (q.idStatusStkDmgInc != null) return [base(b, 'stackBonus', coeff(q.idStatusStkDmgInc, 6))]
    if (q.inIdStatusDmgInc != null) return [base(b, 'burningBonus', coeff(q.inIdStatusDmgInc, 6))]
    if (q.firingIntRate != null)
      return [base(b, 'haste', Number(q.firingIntRate), Number(q.emitterIntRate))]
    if (q.crit != null && b.type === 'EotBehav') return [base(b, 'rampCrit', Number(q.crit))]
  }
  return fail()
}

export function compileDroneCommands(r: Row, lookup: Map<number, Row>) {
  const effects: number[] = [],
    attr: Values = {}
  const plan: DronePlan = { tag: Number(r.dTypeTag), actions: [] }
  let pending = false
  for (const command of rows(r.behavs)) {
    const p = params(command)
    if (p.buffIds != null) {
      const refs = ids(p.buffIds)
      effects.push(...refs)
      // Imported legacy fixtures can contain references only. Keep them
      // visible as pending, rather than classifying them as executable.
      if (r.dTypeTag != null)
        for (const ref of refs) plan.actions.push(...actions(ref, command, p, lookup))
    } else if (
      command.cmdType === 1 &&
      p.attrDomain === 1001002 &&
      p.droneId === -1 &&
      ['crit', 'atk', 'physicAtk', 'energyAtk'].includes(String(command.cmdParamKey3))
    ) {
      attr[String(command.cmdParamKey3)] = Number(command.cmdParamVal3)
    } else pending = true
  }
  if (r.dTypeTag == null) return { effects, attr, pending }
  validateDronePlan(plan, effects)
  return { effects, attr, pending, dronePlan: plan }
}
