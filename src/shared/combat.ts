/** Weapon timing and hit math shared by client prediction and the server. */
import type { Held, Input } from './types';
import type { WeaponDef } from './content/weapon';
import { dirFromAngles, type Vec3 } from './math';
import { rayBox } from './world';
import { MOVE } from './content/movement';

export const newHeld = (w: WeaponDef): Held => ({ id: w.id, mag: w.ammo.mag, reserve: w.ammo.reserve, cooldown: 0, reloadT: 0, fireHeld: false });

/** Advance weapon timers; returns true if a shot fires this tick. */
export function stepWeapon(h: Held, inp: Input, def: WeaponDef, dt: number): { fired: boolean; reloaded: boolean } {
  let fired = false, reloaded = false;
  h.cooldown = Math.max(0, h.cooldown - dt);
  if (h.reloadT > 0) {
    h.reloadT -= dt;
    if (h.reloadT <= 0) {
      const take = Math.min(def.ammo.mag - h.mag, h.reserve);
      h.mag += take; h.reserve -= take; h.reloadT = 0; reloaded = true;
    }
  } else if ((inp.reload && h.mag < def.ammo.mag && h.reserve > 0) || (h.mag === 0 && h.reserve > 0 && h.cooldown <= 0)) {
    h.reloadT = def.ammo.reload;
  }
  const trigger = inp.fire && (def.fire.mode === 'auto' || !h.fireHeld);
  if (trigger && h.cooldown <= 0 && h.reloadT <= 0 && h.mag > 0) {
    h.mag--; h.cooldown = 60 / def.fire.rpm; fired = true;
  }
  h.fireHeld = inp.fire;
  return { fired, reloaded };
}

/** Directions of each pellet for a shot, with deterministic spread. */
export function shotDirs(def: WeaponDef, yaw: number, pitch: number, r: () => number, mult = 1): Vec3[] {
  const out: Vec3[] = [];
  const spread = (def.fire.spread * mult * Math.PI) / 180;
  for (let i = 0; i < def.fire.pellets; i++) {
    const a = r() * Math.PI * 2, m = Math.sqrt(r()) * spread;
    out.push(dirFromAngles(yaw + Math.cos(a) * m, pitch + Math.sin(a) * m));
  }
  return out;
}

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

/** Spread multiplier for the current stance. */
export function spreadMult(def: WeaponDef, inp: Input, onGround: boolean) {
  return (inp.alt ? def.handling.adsSpread : 1) * (onGround ? 1 : def.handling.airSpread);
}
