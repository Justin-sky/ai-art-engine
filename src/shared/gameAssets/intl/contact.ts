import type { Hull } from './progression'

// Relative linear motion of a spherical projectile and the projection of the
// fighter's trigger pair. Both colliders are extruded across the battle plane.
function roundedBox(
  x: number,
  z: number,
  dx: number,
  dz: number,
  width: number,
  length: number,
  r: number
) {
  const dist = (t: number) => {
    const a = Math.max(0, Math.abs(x + t * dx) - width),
      b = Math.max(0, Math.abs(z + t * dz) - length)
    return a * a + b * b
  }
  const rr = r * r
  if (dist(0) <= rr || dist(1) <= rr) return true
  const sq = dx * dx + dz * dz
  if (sq === 0) return false
  for (const side of [-1, 1]) {
    const edge = side * width,
      end = side * length
    if (dx) {
      const t = (edge - x) / dx
      if (t > 0 && t < 1 && dist(t) <= rr) return true
    }
    if (dz) {
      const t = (end - z) / dz
      if (t > 0 && t < 1 && dist(t) <= rr) return true
    }
    for (const y of [length, -length]) {
      const t = ((edge - x) * dx + (y - z) * dz) / sq
      if (t > 0 && t < 1 && dist(t) <= rr) return true
    }
  }
  return false
}
export function touches(body: Hull, x: number, z: number, dx: number, dz: number, r: number) {
  const [radius, half, center, width, length, offset] = body
  return (
    roundedBox(x, z - center, dx, dz, 0, half, r + radius) ||
    roundedBox(x, z - offset, dx, dz, width, length, r)
  )
}
