import { ensure } from '../simulation/numeric'
import type { Drop } from './progression'

export type Magnet = {
  x: number
  z: number
  vx: number
  vz: number
  mass: number
  delay: number
  age: number
  forceSq: number
  forward: number
}
const f = Math.fround
const force = f(f(3.4) * f(1.15))
export function magnet(x: number, z: number, vx: number, vz: number, mass: number): Magnet {
  return {
    x: f(x),
    z: f(z),
    vx: f(vx),
    vz: f(vz),
    mass,
    delay: f(0.35),
    age: 0,
    forceSq: f(force * force),
    forward: f(0.4)
  }
}
export function fastCollect(p: Magnet) {
  p.delay = Math.min(p.delay, f(p.age + f(0.1)))
  p.forceSq = f(p.forceSq * f(1.2))
}

// PhysicsItemMovement.Update in the XZ battle plane. Preserve the single-precision
// comparison at the edge of the splash window and the speed cutoff.
export function moveItem(p: Magnet, x: number, z: number, range: number, step: number) {
  const dt = f(step),
    rate = Math.min(1, f(3 * dt))
  const speed = () => f(f(p.vx * p.vx) + f(p.vz * p.vz))
  if (speed() > f(0.01)) {
    p.vx = f(p.vx - f(p.vx * rate))
    p.vz = f(p.vz - f(p.vz * rate))
    p.x = f(p.x + f(p.vx * dt))
    p.z = f(p.z + f(p.vz * dt))
  }
  const waiting = p.age < p.delay && speed() > f(0.01)
  const t = Math.min(1, f(p.age / p.delay))
  const ramp = f(f(f(f(-2 * t) * t) * t) + f(f(3 * t) * t))
  p.z = f(p.z - f(p.forward * f(ramp * dt)))
  p.age = f(p.age + dt)
  if (waiting || range <= 0) return
  const dx = f(f(x) - p.x),
    dz = f(f(z) - p.z)
  const d = f(f(dx * dx) + f(dz * dz)),
    r = f(f(range) * f(range))
  if (d > r || d <= f(0.0001)) return
  const dist = f(Math.sqrt(d))
  const length = Math.min(dist, f(f(f(f(1 - f(d / r)) * p.forceSq) * dt) / p.mass))
  p.x = f(p.x + f(f(dx / dist) * length))
  p.z = f(p.z + f(f(dz / dist) * length))
}

export function pickups(rng: () => number) {
  const live: (Magnet & { drop: Drop })[] = []
  let collected = 0,
    lost = 0,
    spawned = 0
  function drop(
    d: Drop,
    n: number,
    x: number,
    z: number,
    weight: number,
    receive: (d: Drop, n: number) => void
  ) {
    // XP, energy and other direct grants are outside ItemManager's world item pool.
    if (![1, 7, 8, 9, 10, 11, 12, 13, 15, 19].includes(d[2])) {
      receive(d, n)
      return
    }
    ensure(Number.isSafeInteger(n) && n >= 0 && n + live.length <= 8192, 'Pickup limit')
    const spread = d[2] === 1 ? (weight < 10 ? 1 : weight < 30 ? 1.2 : weight < 50 ? 1.5 : 2) : 0.38
    for (let j = 0; j < n; j++) {
      const angle = rng() * 2 * Math.PI,
        speed = 3 * spread * Math.sqrt(1 - (rng() * 2 - 1) ** 2)
      let vx = Math.cos(angle) * speed,
        vz = Math.sin(angle) * speed
      if (Math.abs(x) >= 2.4 && vx * x > 0) vx = -vx
      if (z <= 1 && vz < 0) vz = -vz
      live.push({ ...magnet(x, z, vx, vz, d[2] === 1 ? 1 : d[2] === 7 ? 3 : 2), drop: d })
      spawned++
    }
  }
  function advance(
    x: number,
    z: number,
    range: number,
    dt: number,
    receive: (d: Drop, n: number) => void
  ) {
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i]!
      moveItem(p, x, z, range, dt)
      if ((p.x - x) ** 2 + (p.z - z) ** 2 <= 0.18 ** 2) {
        collected++
        receive(p.drop, 1)
      } else if (p.z < -2 || p.z > 14 || Math.abs(p.x) > 6) lost++
      else continue
      live[i] = live[live.length - 1]!
      live.pop()
    }
  }
  function clean(x: number, z: number, dt: number, receive: (d: Drop, n: number) => void) {
    for (const p of live) fastCollect(p)
    for (let i = 0; i < Math.ceil(5 / dt) && live.length; i++) advance(x, z, 99999, dt, receive)
    lost += live.length
    live.length = 0
  }
  return {
    advance,
    drop,
    clean,
    get size() {
      return live.length
    },
    points: () => live.slice(0, 100).map((p) => [p.x, p.z, p.drop[2]]),
    summary: () => ({ spawned, collected, lost, pending: live.length })
  }
}
