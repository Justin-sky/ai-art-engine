import type { RootCommand } from '../../src/shared/gameAssets/intl/rootEffects'

type Row = Record<string, unknown>
const commands = (r?: Row): Row[] => (Array.isArray(r?.behavs) ? r.behavs : [])

// Reject extra keys and repeated keys. The elecUp row skips parameter 3.
function params(row: Row | undefined, cmd: number, expected: string[]) {
  if (!row || row.cmdType !== cmd) return
  const out: Row = Object.create(null)
  for (let i = 1; i <= 5; ++i) {
    const key = row['cmdParamKey' + i]
    const value = row['cmdParamVal' + i]
    if (key == null && value == null) continue
    if (typeof key !== 'string' || !expected.includes(key) || Object.hasOwn(out, key)) return
    out[key] = value
  }
  return Object.keys(out).length === expected.length ? out : undefined
}

// BattleCommandArgsGenerator.ToBattleCommandArgs ends with return null.
// Only classify the reviewed layouts. Any new command stays pending.
export function compileRootCommand(
  root: Row,
  child: Row | undefined,
  sibling: Row | undefined
): RootCommand | undefined {
  const direct = commands(root),
    nested = commands(child)
  if (
    sibling &&
    child &&
    !direct.length &&
    !nested.length &&
    commands(sibling).length === 1 &&
    !sibling.buffs &&
    !sibling.attrs &&
    sibling.activeProb === 1 &&
    !sibling.trigConds &&
    Number(sibling.id) === 99996 &&
    child.attrs
  ) {
    const dispel = params(commands(sibling)[0], 50, [
      'attrDomain',
      'disperse_group',
      'disperse_effect'
    ])
    if (
      dispel?.attrDomain === 99900 &&
      dispel.disperse_group === '[90712]' &&
      dispel.disperse_effect === '[1,3,1]'
    )
      return { kind: 'ignored', cmd: 50, group: 90712 }
    return
  }
  if (!child && !root.buffs && !root.attrs && direct.length === 1) {
    if (root.trigType === 2 && !root.trigConds) {
      const hp = params(direct[0], 52, ['hpMaxP'])
      if (hp) return { kind: 'ignored', cmd: 52, ratio: Number(hp.hpMaxP) }
    }
    if (root.trigType === 18 && root.trigConds === 'EnemyInBurnStatus>0') {
      const burn = params(direct[0], 53, ['dpsRatio'])
      if (burn) return { kind: 'ignored', cmd: 53, ratio: Number(burn.dpsRatio) }
    }
    return
  }
  if (!child || sibling || nested.length !== 1 || root.attrs || child.stackRule !== 0) return
  if (root.trigType === 18 && !direct.length && child.rfDuration === 1) {
    for (const attr of ['cureUp', 'elecUp', 'dmgInc'] as const) {
      const p = params(nested[0], 1, ['attrDomain', 'camp', attr])
      if (p?.camp === 1 && p.attrDomain === (attr === 'elecUp' ? 9999900 : 99900))
        return { kind: 'enemy', attr, amount: Number(p[attr]) }
    }
    return
  }
  const p = params(nested[0], 1, ['attrDomain', 'droneType', 'dTypeDmgInc'])
  if (p?.attrDomain !== 1001002 || p.droneType !== 3) return
  const b = /^\[6\]=(\d+(?:\.\d+)?)$/.exec(String(p.dTypeDmgInc))
  if (!b) return
  const bonus = Number(b[1])
  if (root.trigType === 19 && !direct.length && child.activeProbExp) return { kind: 'burn', bonus }
  if (root.trigType === 2 && !root.trigConds && direct.length === 1 && !child.activeProbExp) {
    const t = params(direct[0], 48, ['attrDomain', 'droneType', 'transCrit', 'transCritDam'])
    if (t?.attrDomain === 1099900 && t.droneType === 3)
      return { kind: 'transfer', bonus, rate: Number(t.transCrit), damage: Number(t.transCritDam) }
  }
  return
}
