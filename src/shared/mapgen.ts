/**
 * Map generator: seed -> recipe grid -> boxes -> spawns and weapons -> validation.
 * Client and server both run this, so a round start only sends the seed.
 */
import { rng, pickWeighted, pick } from './math';
import type { Box } from './world';
import { RECIPES } from './content/recipes';
import { MOODS } from './content/moods';
import { TWISTS } from './content/twists';
import { WEAPONS } from './content/weapons';
import type { RecipeGrid } from './content/recipe';

export type SurfaceMat = 'floor' | 'wall' | 'wall2' | 'metal' | 'accent1' | 'accent2' | 'crate';
export interface MapBox extends Box { mat: SurfaceMat; solid?: boolean }
export interface Spawn { x: number; y: number; z: number; yaw: number }
export interface WeaponSpot { x: number; y: number; z: number; weapon: string }

export interface GameMap {
  seed: number;
  name: string;
  recipe: string;
  mood: string;
  twist: string;
  size: number; // meters per side
  boxes: MapBox[];
  spawns: Spawn[];
  weapons: WeaponSpot[];
  valid: boolean;
}

export const CELL = 4;
const LEVEL = 1;
const WALL_H = 9;

const ADJ = ['PUMP', 'SALT', 'GLASS', 'IRON', 'MOTH', 'CINDER', 'TIDE', 'ECHO', 'LANTERN', 'QUARRY', 'SIGNAL', 'COPPER', 'PALE', 'HOLLOW', 'NORTH', 'VAULT'];
const NOUN = ['HALL', 'YARD', 'STEPS', 'WORKS', 'GARDEN', 'DOCK', 'CISTERN', 'TERRACE', 'ANNEX', 'PLAZA', 'GALLERY', 'BASIN', 'DEPOT', 'COURT'];

/** Map for a given seed. If a seed fails validation we deterministically try nearby variants. */
export function generateMap(seed: number): GameMap {
  let m = build(seed, seed);
  for (let k = 1; !m.valid && k < 12; k++) m = build(seed, seed * 7919 + k);
  return m;
}

function build(seed: number, variant: number): GameMap {
  const r = rng(variant * 2654435761);
  const recipe = pickWeighted(r, RECIPES);
  const mood = pickWeighted(r, MOODS);
  const twist = pickWeighted(r, TWISTS);
  const name = `${pick(r, ADJ)} ${pick(r, NOUN)}`;
  const n = recipe.size;
  const g = recipe.build(r, n);
  smooth(g, n);
  const half = (n * CELL) / 2;
  const cx = (i: number) => -half + (i + 0.5) * CELL;
  const boxes: MapBox[] = [];
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: SurfaceMat, solid = true) =>
    boxes.push({ x0, y0, z0, x1, y1, z1, mat, solid });

  // ground slab and cells
  add(-half - 1, -2, -half - 1, half + 1, 0, half + 1, 'floor');
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x0 = -half + i * CELL, z0 = -half + j * CELL;
    const top = g.h[i][j] * LEVEL;
    if (top > 0) add(x0, 0, z0, x0 + CELL, top, z0 + CELL, g.h[i][j] >= 3 ? 'wall2' : 'wall');
    if (g.pillar[i][j]) {
      const w = r() < 0.5 ? 1.6 : 2.4, ph = g.pillar[i][j] * LEVEL;
      const px = cx(i) + (r() - 0.5) * (CELL - w) * 0.6, pz = cx(j) + (r() - 0.5) * (CELL - w) * 0.6;
      add(px - w / 2, top, pz - w / 2, px + w / 2, top + ph, pz + w / 2, r() < 0.2 ? 'accent1' : 'wall2');
    }
  }

  // climbing aids: a crate in the lower cell where neighbors differ by exactly 2 levels
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      if (g.h[a][b] - g.h[i][j] !== 2) continue;
      const along = (r() - 0.5) * 1.6;
      const ex = cx(i) + di * (CELL / 2 - 0.7) + (dj ? along : 0);
      const ez = cx(j) + dj * (CELL / 2 - 0.7) + (di ? along : 0);
      const y = g.h[i][j] * LEVEL;
      add(ex - 0.65, y, ez - 0.65, ex + 0.65, y + LEVEL, ez + 0.65, 'crate');
    }
  }

  // colonnade columns on interior cell corners
  if (g.colonnade) for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) {
    if ((i + j) % 2 || r() > 0.35) continue;
    const x = -half + i * CELL, z = -half + j * CELL;
    const base = Math.max(g.h[i - 1][j - 1], g.h[i][j - 1], g.h[i - 1][j], g.h[i][j]) * LEVEL;
    add(x - 0.35, base, z - 0.35, x + 0.35, base + 4.5, z + 0.35, 'wall2');
    add(x - 0.55, base + 4.5, z - 0.55, x + 0.55, base + 4.9, z + 0.55, 'accent2');
  }

  // perimeter walls with an accent band
  const t = 1;
  add(-half - t, 0, -half - t, half + t, WALL_H, -half, 'wall');
  add(-half - t, 0, half, half + t, WALL_H, half + t, 'wall');
  add(-half - t, 0, -half, -half, WALL_H, half, 'wall');
  add(half, 0, -half, half + t, WALL_H, half, 'wall');
  add(-half - t - 0.1, WALL_H - 1.6, -half - t - 0.1, half + t + 0.1, WALL_H - 1.1, -half + 0.1, 'accent1', false);
  add(-half - t - 0.1, WALL_H - 1.6, half - 0.1, half + t + 0.1, WALL_H - 1.1, half + t + 0.1, 'accent1', false);

  // spawns: farthest-point sampling over walkable cells
  const walk: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!g.pillar[i][j]) walk.push([i, j]);
  const spawnCells: [number, number][] = [];
  if (walk.length) spawnCells.push(walk[Math.floor(r() * walk.length)]);
  while (spawnCells.length < 8 && spawnCells.length < walk.length) {
    let best = walk[0], bd = -1;
    for (const c of walk) {
      const d = Math.min(...spawnCells.map((s) => Math.hypot(s[0] - c[0], s[1] - c[1])));
      if (d > bd) { bd = d; best = c; }
    }
    spawnCells.push(best);
  }
  const spawns = spawnCells.map(([i, j]) => ({ x: cx(i), y: g.h[i][j] * LEVEL + 0.01, z: cx(j), yaw: Math.atan2(cx(i), cx(j)) }));

  // weapons: one power weapon at the most central high cell, commons elsewhere
  const weapons: WeaponSpot[] = [];
  const free = walk.filter((c) => !spawnCells.some((s) => s[0] === c[0] && s[1] === c[1]));
  const center = (n - 1) / 2;
  const power = WEAPONS.filter((w) => w.spawn.rarity === 'power');
  const common = WEAPONS.filter((w) => w.spawn.rarity === 'common');
  if (free.length && power.length) {
    const pc = [...free].sort((a, b) => Math.hypot(a[0] - center, a[1] - center) - g.h[a[0]][a[1]] * 0.6 - (Math.hypot(b[0] - center, b[1] - center) - g.h[b[0]][b[1]] * 0.6))[0];
    weapons.push({ x: cx(pc[0]), y: g.h[pc[0]][pc[1]] * LEVEL, z: cx(pc[1]), weapon: pickWeighted(r, power.map((w) => ({ ...w, weight: w.spawn.weight }))).id });
    free.splice(free.indexOf(pc), 1);
  }
  for (let k = 0; k < 6 && free.length; k++) {
    const idx = Math.floor(r() * free.length);
    const [i, j] = free.splice(idx, 1)[0];
    weapons.push({ x: cx(i) + (r() - 0.5), y: g.h[i][j] * LEVEL, z: cx(j) + (r() - 0.5), weapon: pickWeighted(r, common.map((w) => ({ ...w, weight: w.spawn.weight }))).id });
  }

  // low cover clutter on floor cells
  for (const [i, j] of free) {
    if (r() > g.clutter * 0.6) continue;
    const w = 0.8 + r() * 1.4, d = 0.6 + r() * 0.6, hh = 0.9 + r() * 0.5;
    const x = cx(i) + (r() - 0.5) * 1.5, z = cx(j) + (r() - 0.5) * 1.5, y = g.h[i][j] * LEVEL;
    if (r() < 0.5) add(x - w / 2, y, z - d / 2, x + w / 2, y + hh, z + d / 2, r() < 0.3 ? 'accent2' : 'metal');
    else add(x - d / 2, y, z - w / 2, x + d / 2, y + hh, z + w / 2, 'metal');
  }

  const valid = validate(g, n) && spawns.length >= 8 && weapons.length >= 3;
  return { seed, name, recipe: recipe.id, mood: mood.id, twist: twist.id, size: n * CELL, boxes, spawns, weapons, valid };
}

/** Keep neighboring walkable cells within 2 levels so every edge is climbable. */
function smooth(g: RecipeGrid, n: number) {
  for (let pass = 0; pass < 6; pass++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    for (const [a, b] of [[i + 1, j], [i, j + 1]]) {
      if (a >= n || b >= n) continue;
      const d = g.h[a][b] - g.h[i][j];
      if (d > 2) g.h[a][b] = g.h[i][j] + 2;
      if (d < -2) g.h[i][j] = g.h[a][b] + 2;
    }
  }
}

/** Every walkable cell must be reachable from every other (pillars block). */
function validate(g: RecipeGrid, n: number): boolean {
  const walk = (i: number, j: number) => !g.pillar[i][j];
  let start: [number, number] | null = null, total = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (walk(i, j)) { total++; start ??= [i, j]; }
  if (!start || total < n * n * 0.6) return false;
  const seen = new Set<number>([start[0] * n + start[1]]);
  const q = [start];
  while (q.length) {
    const [i, j] = q.pop()!;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= n || b >= n || !walk(a, b) || seen.has(a * n + b)) continue;
      if (Math.abs(g.h[a][b] - g.h[i][j]) > 2) continue;
      seen.add(a * n + b); q.push([a, b]);
    }
  }
  return seen.size === total;
}
