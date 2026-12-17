/**
 * Collision world: a list of solid axis-aligned boxes. Maps are built from
 * boxes, so this is all the physics the game needs for now and it runs the
 * same on client and server.
 */
import type { Vec3 } from './math';

export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

export class World {
  constructor(public boxes: Box[]) {}

  /** True if the AABB centered on (x, z) with the given half width, from y to y+h, hits a solid. */
  overlaps(x: number, y: number, z: number, hw: number, h: number): Box | null {
    const ax0 = x - hw, ax1 = x + hw, ay1 = y + h, az0 = z - hw, az1 = z + hw;
    for (const b of this.boxes) {
      if (ax1 > b.x0 && ax0 < b.x1 && ay1 > b.y0 && y < b.y1 && az1 > b.z0 && az0 < b.z1) return b;
    }
    return null;
  }

  /** Ray against all boxes. Returns distance to the first hit or Infinity. */
  raycast(o: Vec3, d: Vec3, maxDist: number): number {
    let best = maxDist;
    for (const b of this.boxes) {
      const t = rayBox(o, d, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }
}

/** Slab test. Returns entry distance, or -1 on miss. Origin inside counts as 0. */
export function rayBox(o: Vec3, d: Vec3, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let tmin = -Infinity, tmax = Infinity;
  const axes: [number, number, number, number][] = [[o.x, d.x, x0, x1], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]];
  for (const [oo, dd, lo, hi] of axes) {
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return -1; continue; }
    let t1 = (lo - oo) / dd, t2 = (hi - oo) / dd;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  return Math.max(0, tmin);
}
