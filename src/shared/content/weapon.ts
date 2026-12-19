/**
 * Weapon definitions. Adding a gun = adding one file in content/weapons and
 * listing it in content/weapons/index.ts. The schema validates every field so
 * a broken definition fails tests instead of a match.
 */
import { z } from 'zod';
import type { ModelKit } from './kit';
import type { Vec3 } from '../math';

export interface HookCtx {
  /** Push a player along a direction (m/s). */
  knockback(targetId: number, dir: Vec3, strength: number): void;
  /** Push the shooter. */
  selfKnockback(dir: Vec3, strength: number): void;
}

const schema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1).max(20),
  blurb: z.string().max(40),
  fire: z.object({
    mode: z.enum(['semi', 'auto']),
    rpm: z.number().positive().max(1500),
    pellets: z.number().int().min(1).max(32).default(1),
    spread: z.number().min(0).max(30), // degrees, cone half angle when standing still (first shot)
    moveSpread: z.number().min(0).max(15).default(2), // extra spread at full run speed (degrees)
    sprayBloom: z.number().min(0).max(5).default(0.1), // extra spread per consecutive shot (degrees)
    maxBloom: z.number().min(0).max(15).default(2), // cap on spray bloom (degrees)
    range: z.number().positive().default(200),
  }),
  damage: z.object({
    base: z.number().positive(),
    headMult: z.number().min(1).default(1.5),
    falloff: z.tuple([z.number(), z.number()]).optional(), // full damage until [0], half at [1]
  }),
  ammo: z.object({
    mag: z.number().int().positive(), reserve: z.number().int().min(0),
    reload: z.number().positive(), // seconds for a reload with a round still chambered (per shell for 'shells')
    emptyReload: z.number().positive().optional(), // seconds from empty (has to rack); defaults to reload * 1.25
    // 'mag': swap magazines (faster if a round is still chambered). 'shells': one at a time, fire to interrupt. 'cell': swap a battery.
    style: z.enum(['mag', 'shells', 'cell']).default('mag'),
  }),
  handling: z.object({
    moveSpeedMult: z.number().min(0.3).max(1.3).default(1),
    zoomFov: z.number().min(10).max(90).nullable().default(null), // scoped weapons: absolute FOV while aiming
    adsZoom: z.number().min(1).max(3).default(1.25), // other weapons: FOV divisor while aiming
    adsSpread: z.number().min(0).max(1).default(0.35), // spread multiplier while aiming
    airSpread: z.number().min(1).max(5).default(1.8), // spread multiplier while airborne
    recoil: z.number().min(0).max(20).default(1), // aim kick up per shot (degrees); bullets follow it
    recoilYaw: z.number().min(0).max(10).default(0.3), // sideways sway of the spray pattern (degrees)
    recoilClimb: z.number().int().min(1).max(40).default(8), // shots of strong vertical climb before the pattern levels out
    recover: z.number().min(1).max(200).default(14), // how fast aim returns after you stop firing (degrees/second)
    kick: z.number().min(0).max(4).default(1), // viewmodel and screen punch scale (cosmetic)
    equip: z.number().min(0).max(2).default(0.35), // seconds to raise the weapon
  }),
  spawn: z.object({ weight: z.number().min(0), rarity: z.enum(['common', 'power']) }),
  tracer: z.number().int().default(0xfff0a0),
  /** Gunshot recipe for the client synth (see client/audio.ts). */
  sfx: z.object({
    volume: z.number().min(0).max(2).default(1),
    thump: z.number().min(30).max(400), // body frequency in Hz (lower = heavier)
    crack: z.number().min(500).max(12000), // brightness of the blast noise in Hz
    decay: z.number().min(0.03).max(1.5), // length of the blast in seconds
    tail: z.number().min(0).max(1).default(0.4), // amount of echo
    mech: z.number().min(0).max(1).default(0.3), // mechanical click layer
    zap: z.number().min(0).max(1).default(0), // sci-fi laser layer
    // recorded shots: public/sfx/guns/<id>-1.mp3 .. <id>-N.mp3 (N = samples). 0 = fully synthesized.
    samples: z.number().int().min(0).max(16).default(0),
    sampleGain: z.number().min(0).max(4).default(1),
  }),
  view: z.object({
    pos: z.tuple([z.number(), z.number(), z.number()]), // hip position of the viewmodel
    ads: z.tuple([z.number(), z.number(), z.number()]), // aimed position (sights on the crosshair)
    tip: z.number(), twoHanded: z.boolean(), support: z.number().default(0.2),
  }),
});

export type WeaponDef = z.output<typeof schema> & {
  model: (k: ModelKit) => void;
  hooks?: { onHit?: (ctx: HookCtx, shooterId: number, targetId: number, dir: Vec3) => void; onFire?: (ctx: HookCtx, dir: Vec3) => void };
};

export function defineWeapon(def: z.input<typeof schema> & Pick<WeaponDef, 'model' | 'hooks'>): WeaponDef {
  const { model, hooks, ...rest } = def;
  return { ...schema.parse(rest), model, hooks };
}
