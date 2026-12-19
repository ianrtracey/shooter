/** Weapon timing and hit math shared by client prediction and the server. */
import type { Held, Input } from './types';
import type { WeaponDef } from './content/weapon';
import { dirFromAngles, type Vec3 } from './math';
import { rayBox } from './world';
import { MOVE } from './content/movement';

export const newHeld = (w: WeaponDef): Held => ({ id: w.id, mag: w.ammo.mag, reserve: w.ammo.reserve, cooldown: 0, reloadT: 0, fireHeld: false, rp: 0, ry: 0, shots: 0, since: 9, reloadMax: 0, reloadEmpty: false });

const DEG = Math.PI / 180;

/** Small deterministic hash in [-1, 1) for pattern jitter. */
function jitter(seed: number, n: number) {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
const seedOf = (id: string) => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return h >>> 0; };

/**
 * The spray pattern: a learnable shape like in CS. The first shots climb
 * straight up, then the pattern levels out and sways side to side. A little
 * deterministic jitter keeps it from feeling robotic. Returns degrees.
 */
export function recoilKick(def: WeaponDef, n: number): { up: number; side: number } {
  const h = def.handling, seed = seedOf(def.id);
  const c = h.recoilClimb;
  const up = h.recoil * (n < c ? 1 - 0.35 * (n / c) : 0.18) * (1 + 0.12 * jitter(seed, n * 2));
  const dir = (seed & 1) ? 1 : -1; // each gun drifts to its own side first
  const swayIn = Math.min(1, Math.max(0, (n - 2) / 4));
  const side = h.recoilYaw * (swayIn * Math.sin((n - 2) * 0.5) * dir * 1.4 + 0.35 * jitter(seed, n * 2 + 1));
  return { up, side };
}

/** Delay after a shot before aim starts recovering. */
const recoverDelay = (def: WeaponDef) => Math.min(0.25, 60 / def.fire.rpm + 0.03);

export interface ShotInfo { fired: boolean; reloaded: boolean; reloadStarted: boolean; rp: number; ry: number; shots: number }

/** Advance weapon timers and recoil; reports the aim offset the shot (if any) leaves with. */
export function stepWeapon(h: Held, inp: Input, def: WeaponDef, dt: number): ShotInfo {
  let fired = false, reloaded = false;
  h.cooldown = Math.max(0, h.cooldown - dt);
  h.since = Math.min(9, (h.since ?? 9) + dt);
  h.rp ??= 0; h.ry ??= 0; h.shots ??= 0;
  if (h.since > recoverDelay(def)) {
    // aim settles back to where you were pointing; spray count resets
    const step = def.handling.recover * DEG * dt;
    const mag = Math.hypot(h.rp, h.ry);
    if (mag > 0) {
      const k = Math.max(0, mag - step - mag * dt * 6) / mag;
      h.rp *= k; h.ry *= k;
    }
    h.shots = Math.max(0, h.shots - dt * 7);
  }
  const a = def.ammo;
  const cap = a.mag;
  let reloadStarted = false;
  if (h.reloadT > 0) {
    // shotguns: pulling the trigger stops loading shells (if there is one to fire)
    if (a.style === 'shells' && inp.fire && !h.fireHeld && h.mag > 0) { h.reloadT = 0; h.reloadMax = 0; }
    else {
      h.reloadT -= dt;
      if (h.reloadT <= 0) {
        if (a.style === 'shells') {
          if (h.reserve > 0 && h.mag < a.mag) { h.mag++; h.reserve--; }
          reloaded = true;
          if (h.mag < a.mag && h.reserve > 0) { h.reloadT = a.reload; h.reloadMax = a.reload; } else { h.reloadT = 0; h.reloadMax = 0; }
        } else {
          const take = Math.min(cap - h.mag, h.reserve);
          h.mag += take; h.reserve -= take; h.reloadT = 0; h.reloadMax = 0; reloaded = true;
        }
      }
    }
  } else if ((inp.reload && h.mag < cap && h.reserve > 0) || (h.mag === 0 && h.reserve > 0 && h.cooldown <= 0)) {
    h.reloadEmpty = h.mag === 0;
    h.reloadT = a.style === 'shells' ? a.reload + (h.reloadEmpty ? 0.25 : 0.1) : h.reloadEmpty ? (a.emptyReload ?? a.reload * 1.25) : a.reload;
    h.reloadMax = h.reloadT;
    reloadStarted = true;
  }
  const rp = h.rp, ry = h.ry, shots = h.shots;
  const trigger = inp.fire && (def.fire.mode === 'auto' || !h.fireHeld);
  if (trigger && h.cooldown <= 0 && h.reloadT <= 0 && h.mag > 0) {
    h.mag--; h.cooldown = 60 / def.fire.rpm; fired = true;
    const k = recoilKick(def, Math.floor(h.shots));
    const aimed = inp.alt ? 0.8 : 1;
    h.rp = Math.min(25 * DEG, h.rp + k.up * DEG * aimed);
    h.ry += k.side * DEG * aimed;
    h.shots += 1; h.since = 0;
  }
  h.fireHeld = inp.fire;
  return { fired, reloaded, reloadStarted, rp, ry, shots };
}

/** Spread cone (degrees) for a shot: accurate standing still, worse moving, in the air and while spraying. */
export function shotSpread(def: WeaponDef, inp: Input, body: { vx: number; vz: number; onGround: boolean; crouched: boolean }, shots: number) {
  const f = def.fire, hnd = def.handling;
  const speed = Math.hypot(body.vx, body.vz);
  const move = Math.min(1.4, Math.max(0, speed - 1.2) / (MOVE.runSpeed - 1.2));
  let s = f.spread * (body.onGround && body.crouched ? 0.75 : 1) + f.moveSpread * move + Math.min(f.maxBloom, f.sprayBloom * shots);
  if (inp.alt) s *= hnd.adsSpread;
  if (!body.onGround) s = s * hnd.airSpread + f.moveSpread * 0.5;
  return s;
}

/** Directions of each pellet for a shot, with deterministic spread (spread in degrees). */
export function shotDirs(def: WeaponDef, yaw: number, pitch: number, r: () => number, spreadDeg: number): Vec3[] {
  const out: Vec3[] = [];
  const spread = spreadDeg * DEG;
  const p0 = Math.max(-1.55, Math.min(1.55, pitch));
  for (let i = 0; i < def.fire.pellets; i++) {
    const a = r() * Math.PI * 2, m = (def.fire.pellets > 1 ? Math.sqrt(r()) : r()) * spread; // single bullets cluster toward the center
    out.push(dirFromAngles(yaw + Math.cos(a) * m, p0 + Math.sin(a) * m));
  }
  return out;
}

/** Seed for a shot's spread. Uses values both sides know so the client predicts the exact same pellets. */
export const shotSeed = (playerId: number, seq: number) => (playerId * 7919 + seq * 977) >>> 0;

export function falloff(def: WeaponDef, dist: number) {
  const f = def.damage.falloff;
  if (!f) return 1;
  if (dist <= f[0]) return 1;
  if (dist >= f[1]) return 0.5;
  return 1 - 0.5 * ((dist - f[0]) / (f[1] - f[0]));
}

/** Ray vs a player hitbox. Returns distance and whether it was the head, or null. */
export function rayPlayer(o: Vec3, d: Vec3, px: number, py: number, pz: number, height: number): { t: number; head: boolean } | null {
  const hw = MOVE.halfWidth + 0.05;
  const headBottom = py + height - 0.32;
  const th = rayBox(o, d, px - 0.2, headBottom, pz - 0.2, px + 0.2, py + height + 0.05, pz + 0.2);
  const tb = rayBox(o, d, px - hw, py, pz - hw, px + hw, headBottom, pz + hw);
  if (th < 0 && tb < 0) return null;
  if (th >= 0 && (tb < 0 || th <= tb)) return { t: th, head: true };
  return { t: tb, head: false };
}

/** Movement parameters while holding a weapon (weapon weight and aiming slow you down). */
export function moveParams(base: import('./types').SimParams, def: WeaponDef | null, inp: Input): import('./types').SimParams {
  let mult = def ? def.handling.moveSpeedMult : 1;
  if (def && inp.alt) mult *= MOVE.adsSpeedMult;
  return mult === 1 ? base : { ...base, speedMult: base.speedMult * mult };
}
