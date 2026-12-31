import type { IntlShot } from './weapons'

/** Extra commands on guard and intelligence roots. A recognized null dispatch is
 * distinct from an unknown command, and does not suppress valid siblings. */
export type RootCommand =
  | { kind: 'enemy'; attr: 'cureUp' | 'dmgInc' | 'elecUp'; amount: number }
  | { kind: 'burn'; bonus: number }
  | { kind: 'transfer'; bonus: number; rate: number; damage: number }
  | { kind: 'ignored'; cmd: 50; group: 90712 }
  | { kind: 'ignored'; cmd: 52 | 53; ratio: number }

type Values = Record<string, number>
type Rule = {
  id: number
  trigger: string
  drone?: number
  max: number
  duration: number
  first?: string
  chance?: string
  sibling?: number
  command?: RootCommand
  pending: boolean
  disabled?: boolean
}
const ratio = (v: number) => Number.isFinite(v) && v > 0 && v <= 10
export function validRootCommand(b: Rule) {
  const c = b.command
  if (c === undefined) return true
  if (!c || b.pending || b.disabled) return false
  switch (c.kind) {
    case 'enemy':
      return (
        b.trigger === 'guard' &&
        b.duration > 0 &&
        b.max === 1 &&
        ['cureUp', 'dmgInc', 'elecUp'].includes(c.attr) &&
        ratio(-c.amount) &&
        c.amount >= -1
      )
    case 'burn':
      return b.trigger === 'start' && b.drone === 3 && !!b.chance && !b.duration && ratio(c.bonus)
    case 'transfer':
      return (
        b.trigger === 'start' &&
        !b.drone &&
        !b.duration &&
        b.max === 1 &&
        ratio(c.bonus) &&
        ratio(c.rate) &&
        ratio(c.damage)
      )
    case 'ignored':
      if (c.cmd === 50) return b.first === 'crit' && b.sibling === 99996 && c.group === 90712
      return (
        ((c.cmd === 52 && b.trigger === 'start') || (c.cmd === 53 && b.trigger === 'guard')) &&
        ratio(c.ratio)
      )
    default:
      return false
  }
}

const f = Math.fround

/** DamageCalculator.cs 861–895. Capture the source at emission, before another
 * card or timed buff changes the panel. Children inherit the original snapshot. */
export function bindTransfer(
  shot: IntlShot,
  panel: Values,
  transfer?: Extract<RootCommand, { kind: 'transfer' }>,
  source?: () => [number, number]
) {
  if (!transfer || shot.transCrit || shot.slot === 'guard' || shot.slot === 'intelligence') return
  if ((shot.slot === 'droneActive' || shot.slot === 'droneBase') && shot.droneType === 3) {
    const [crit, damage] = source?.() ?? [panel.crit ?? 0, panel.critDmg ?? 2]
    shot.transCrit = [f(crit), f(damage), f(transfer.rate), f(transfer.damage)]
  } else {
    // A zero ratio also suppresses any positive advantage after resistance.
    shot.transCrit = [0, 0, 0, 0]
  }
}

export function transferInputs(shot: IntlShot): Values | undefined {
  const src = shot.transCrit
  if (src)
    return {
      useTransCrit: 1,
      critTransSrc: src[0],
      critDmgTransSrc: src[1],
      critTransRatio: src[2],
      critDmgTransRatio: src[3]
    }
  return undefined
}
