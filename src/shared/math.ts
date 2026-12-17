/** Small deterministic helpers shared by client and server. */

/** mulberry32: tiny seeded PRNG returning floats in [0, 1). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Shortest-path angle interpolation. */
export function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export interface Vec3 { x: number; y: number; z: number }

/** Forward direction for a yaw/pitch pair. Yaw 0 looks down -Z. */
export function dirFromAngles(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

export function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length) % arr.length];
}

/** Weighted pick from items with a `weight` field. */
export function pickWeighted<T extends { weight: number }>(r: () => number, arr: readonly T[]): T {
  const total = arr.reduce((s, a) => s + a.weight, 0);
  let x = r() * total;
  for (const a of arr) { x -= a.weight; if (x <= 0) return a; }
  return arr[arr.length - 1];
}
