import { createSecondaryEmitter, type IntlShot } from './weapons'
import { ensure } from '../simulation/numeric'

export interface HitTarget {
  x: number
  z: number
  hw: number
  hd: number
  hp: number
}
export type SweepObserver = (
  target: HitTarget,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  hit: boolean
) => void
/** Optional native geometry backend for locally recorded sweeps. The normal
 * campaign stays fully deterministic and does not load any external data. */
export type SweepQuery = (
  target: HitTarget,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number
) => boolean | undefined

export function intersects(
  t: HitTarget,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number
) {
  const a = t.x - x,
    b = t.z - z,
    w = t.hw + radius,
    h = t.hd + radius
  if (Math.abs(a) > Math.abs(dx) + w || Math.abs(b) > Math.abs(dz) + h) return false
  let near = 0,
    far = 1
  if (dx) {
    const mid = a / dx,
      r = w / Math.abs(dx)
    near = Math.max(near, mid - r)
    far = Math.min(far, mid + r)
  }
  if (dz) {
    const mid = b / dz,
      r = h / Math.abs(dz)
    near = Math.max(near, mid - r)
    far = Math.min(far, mid + r)
  }
  return near <= far
}

interface Shell<T> {
  shot: IntlShot
  x: number
  z: number
  start: number
  angle: number
  speed: number
  life: number
  child: boolean
  scale: number
  except?: T
  past?: Set<T>
  pierce: number
  bounce: number
  depth?: number
  triggers?: number
  canBlast?: boolean
  first?: T
  ended?: boolean
}

const rad = Math.PI / 180
export function projectiles<T extends HitTarget>(
  rand: () => number,
  coverage: number,
  targets: T[],
  strike: (t: T, shot: IntlShot, scale: number, last?: boolean) => void,
  work: (n?: number) => void,
  options?: { cull?: boolean; trace?: SweepObserver; query?: SweepQuery }
) {
  function contact(target: T, x: number, z: number, dx: number, dz: number, radius: number) {
    const result =
      options?.query?.(target, x, z, dx, dz, radius) ?? intersects(target, x, z, dx, dz, radius)
    options?.trace?.(target, x, z, dx, dz, radius, result)
    return result
  }
  const list: Shell<T>[] = []
  const groups: {
    parent: Shell<T>
    target?: T
    group: ReturnType<typeof createSecondaryEmitter>
    x: number
    z: number
  }[] = []
  function blast(p: Shell<T>, clock: number, event: number, contact?: T) {
    const s = p.shot
    if (s.secondary) {
      const c = s.secondary.config
      if (!s.blast || !(c.events & event) || (p.triggers ?? 0) >= (c.limit ?? 1)) return
      // DamageCalculator assigns attrCanBlast once to the bullet, including
      // piercing hits and a later life-end callback on that same bullet.
      p.canBlast ??= s.blast >= 1 || rand() < s.blast
      if (!p.canBlast) return
      ensure((p.depth ?? 0) < 8 && groups.length < 4096, 'Secondary emitter limit')
      p.triggers = (p.triggers ?? 0) + 1
      groups.push({
        parent: p,
        target: contact,
        group: createSecondaryEmitter(s, clock, rand),
        x: p.x,
        z: p.z
      })
      return
    }
    if (event === 32 || (event === 4 && contact)) return
    if (
      p.child ||
      !s.blast ||
      !s.blastCount ||
      !s.blastScale ||
      (!contact && !s.blastOnEnd) ||
      rand() >= s.blast
    )
      return
    const q = s.blastQueue
    work(s.blastCount)
    for (let k = 0; k < s.blastCount; k++) {
      const shift = (k % 2 === 0 ? -k / 2 : Math.ceil(k / 2)) - (s.blastCount % 2 === 0 ? 0.5 : 0)
      list.push({
        shot: s,
        x: p.x,
        z: p.z,
        angle: ((q?.angle ?? 0) + shift * (q?.spread ?? 360 / s.blastCount)) * rad,
        speed: q?.speed ?? s.speed,
        start: clock + s.blastDelay,
        child: true,
        scale: s.blastScale,
        life: q?.life || 5,
        except: s.ignoreCreatorHit ? contact : undefined,
        pierce: s.blastPierce,
        bounce: 0
      })
    }
  }
  function fire(s: IntlShot, x: number, z: number, depth = 0, except?: T) {
    const offset = depth ? 0 : s.slot === 'droneLeft' ? -0.56 : s.slot === 'droneRight' ? 0.56 : 0
    // DOT ticks have already been expanded by the emitter. Trace them once.
    const shell: Shell<T> = {
      shot: s,
      x: Math.fround((s.origin?.x ?? x) + offset + Math.cos(s.angle * rad) * (s.offset ?? 0)),
      z: Math.fround((s.origin?.z ?? z) + Math.sin(s.angle * rad) * (s.offset ?? 0)),
      angle: s.angle * rad,
      start: s.at,
      child: false,
      scale: 1,
      speed: s.speed,
      life: s.lifetime || 6,
      pierce: s.pierce,
      bounce: s.bounce,
      depth,
      except
    }
    list.push(shell)
    if (s.secondary && !s.tick) blast(shell, s.at, 32)
  }
  function move(t: number, dt: number) {
    work(groups.length)
    for (let j = groups.length - 1; j >= 0; j--) {
      const { group, parent, target, x, z } = groups[j]!
      const c = parent.shot.secondary!.config
      const ended =
        (c.remove === 2 && parent.ended) ||
        (c.remove === 1 && (c.follow === 2 ? parent.ended : target && target.hp <= 0))
      if (!ended) {
        const pt = c.follow === 2 ? parent : c.follow === 1 ? target : undefined
        const except = c.ignore || (c.follow === 1 && c.ignoreTarget) ? target : undefined
        group.advance(t + dt, (s) => {
          work()
          ensure(list.length < 12000, 'Player projectile limit')
          s.byCards ||= parent.shot.byCards
          s.critBonus += parent.shot.critBonus
          s.droneTypeUp = parent.shot.droneTypeUp
          s.droneType = parent.shot.droneType
          s.dronePlan = parent.shot.dronePlan
          s.droneCrit = parent.shot.droneCrit
          s.burnDmgInc = parent.shot.burnDmgInc
          s.transCrit = parent.shot.transCrit
          fire(s, pt?.x ?? x, pt?.z ?? z, (parent.depth ?? 0) + 1, except)
        })
      }
      if (ended || !group.active) {
        groups[j] = groups[groups.length - 1]!
        groups.pop()
      }
    }
    ensure(list.length < 12000, 'Player projectile limit')
    work(list.length)
    for (let j = list.length - 1; j >= 0; j--) {
      const p = list[j]!
      if (p.start >= t + dt) continue
      const age = Math.max(0, t - p.start),
        s = p.shot
      const delta = Math.max(0, Math.min(t + dt, p.start + p.life) - Math.max(t, p.start))
      if (s.blade) {
        const { spec, owner, angle } = s.blade
        const a = (angle + (age + delta) * spec.speed) * rad
        const sn = Math.sin(a),
          cs = Math.cos(a)
        p.x = owner.x + spec.center.x * cs + spec.center.z * sn
        p.z = owner.z - spec.center.x * sn + spec.center.z * cs
        const dx = spec.span * sn,
          dz = spec.span * cs
        // The robot blade prefab is persistent. Only a fresh trigger entry
        // damages the target. A contact does not consume or renew the blade.
        const touching = new Set<T>()
        for (const target of targets) {
          if (target.hp <= 0 || !contact(target, p.x - dx, p.z - dz, 2 * dx, 2 * dz, spec.radius))
            continue
          touching.add(target)
          if (!p.past?.has(target) && rand() < coverage) strike(target, s, 1)
        }
        p.past = touching
        if (age + delta >= p.life - 1e-7) {
          list[j] = list[list.length - 1]!
          list.pop()
        }
        continue
      }
      const q = p.child ? s.blastQueue : undefined
      const motion = p.child ? undefined : s.motion
      const startAngle = p.angle
      const area = !p.child && !p.speed && !s.acceleration && !!s.radius && !motion?.targeted
      const beam =
        !area &&
        ((!p.speed && !(p.child ? q?.acceleration : s.acceleration)) || (!p.child && s.dot))
      let range = 12
      if ((p.child ? q?.homing : s.homing) && targets.length && age < 10) {
        const a = targets.find((a) => a.hp > 0 && a !== p.except && !p.past?.has(a))
        if (a) {
          const heading = Math.atan2(p.x - a.x, a.z - p.z)
          if (motion?.targeted) range = Math.hypot(p.x - a.x, a.z - p.z)
          const turn = (s.homingTurn ?? 0) * rad * delta
          const diff = heading - p.angle
          p.angle = turn
            ? p.angle + Math.max(-turn, Math.min(turn, Math.atan2(Math.sin(diff), Math.cos(diff))))
            : heading
        }
      } else if (motion?.waveSpeed && motion.waveRange) {
        const wave = (motion.waveRange / 2) * Math.sin((age * 60 * motion.waveSpeed) / 100)
        p.angle = (s.angle + (motion.angularSpeed ?? 0) * (age + delta) + wave) * rad
      } else if (motion?.angularSpeed) p.angle += motion.angularSpeed * delta * rad
      const accel = (p.child ? q?.acceleration : s.acceleration) ?? 0
      // BattleBulletBase.InternalUpdateMove accelerates before translation.
      const f = Math.fround
      p.speed = f(f(p.speed) + f(f(accel) * f(delta)))
      if (motion?.maxSpeed !== undefined) p.speed = Math.min(p.speed, motion.maxSpeed)
      // BattleBulletBase applies the new rotation together with the new
      // position, so translation still uses the preceding forward vector.
      const travelAngle =
        motion?.angularSpeed || motion?.waveSpeed || s.homingTurn ? startAngle : p.angle
      const d = beam ? range : f(p.speed * f(delta))
      const dx = f(-Math.sin(travelAngle) * d),
        dz = f(Math.cos(travelAngle) * d)
      const ring = area && !!s.ringRadius
      const radius = ring
        ? f(s.ringRadius! * f(Math.min(1, (age + delta) / p.life)))
        : beam
          ? 0.19
          : ((p.child ? undefined : s.radius) ?? 0.055)
      let ended = false
      for (const a of targets) {
        if (
          a.hp <= 0 ||
          a === p.except ||
          p.past?.has(a) ||
          // Sphere-to-box, not a square expansion at diagonal corners.
          (ring &&
            Math.hypot(
              Math.max(0, Math.abs(a.x - p.x) - a.hw),
              Math.max(0, Math.abs(a.z - p.z) - a.hd)
            ) > radius) ||
          !contact(a, p.x, p.z, dx, dz, radius)
        )
          continue
        if (rand() >= coverage) {
          ;(p.past ??= new Set()).add(a)
          continue
        }
        const n = s.equalTo ?? 1
        if (n > 1) work(n)
        // CollisionHandler dispatches onBulletHitEntity once per contact,
        // with the final DamageArgs after the compressed volley.
        for (let k = 0; k < n && a.hp > 0; k++) strike(a, s, p.scale, k === n - 1)
        p.first ??= a
        if (s.secondary) blast(p, t + dt, 2, a)
        if (ring) {
          ;(p.past ??= new Set()).add(a)
          continue
        }
        if (area && s.dot) continue
        if (p.pierce > 0 || p.bounce > 0) {
          ;(p.past ??= new Set()).add(a)
          if (p.pierce > 0) {
            p.pierce--
            continue
          }
          p.bounce--
          const next = targets.find((b) => b.hp > 0 && !p.past?.has(b))
          if (next) {
            p.angle = Math.atan2(p.x - next.x, next.z - p.z)
            break
          }
        }
        if (!s.secondary) blast(p, t + delta, 2, a)
        else blast(p, t + dt, 4, p.first)
        ended = true
        break
      }
      p.x = f(p.x + dx)
      p.z = f(p.z + dz)
      if (!ended && s.wallBounceDuration > age && Math.abs(p.x) > 3.3) {
        p.x = Math.sign(p.x) * (6.6 - Math.abs(p.x))
        p.angle = -p.angle
      }
      if (
        !ended &&
        (beam ||
          (area && s.dot) ||
          age + delta >= p.life - 1e-7 ||
          (options?.cull !== false && (Math.abs(p.x) > 6 || p.z > 13 || p.z < -2)))
      ) {
        if (beam || age + delta >= p.life - 1e-7) blast(p, t + dt, 4, p.first)
        ended = true
      }
      if (ended) {
        p.ended = true
        list[j] = list[list.length - 1]!
        list.pop()
      }
    }
  }
  return {
    fire,
    move,
    points: (at: number, all = false) =>
      list
        .filter((p) => p.start <= at)
        .slice(0, all ? list.length : 96)
        .map((p) => [p.x, p.z])
  }
}
