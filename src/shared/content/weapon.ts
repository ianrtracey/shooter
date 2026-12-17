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
    spread: z.number().min(0).max(30), // degrees, cone half angle
    range: z.number().positive().default(200),
  }),
  damage: z.object({
    base: z.number().positive(),
    headMult: z.number().min(1).default(1.5),
    falloff: z.tuple([z.number(), z.number()]).optional(), // full damage until [0], half at [1]
  }),
  ammo: z.object({ mag: z.number().int().positive(), reserve: z.number().int().min(0), reload: z.number().positive() }),
  handling: z.object({
    moveSpeedMult: z.number().min(0.3).max(1.3).default(1),
    zoomFov: z.number().min(10).max(90).nullable().default(null),
    recoil: z.number().min(0).max(20).default(1), // visual kick in degrees
  }),
  spawn: z.object({ weight: z.number().min(0), rarity: z.enum(['common', 'power']) }),
  tracer: z.number().int().default(0xfff0a0),
  sfx: z.object({ fire: z.array(z.number()).length(7) }), // see client/audio.ts for the meaning of the numbers
  view: z.object({ pos: z.tuple([z.number(), z.number(), z.number()]), tip: z.number(), twoHanded: z.boolean(), support: z.number().default(0.2) }),
});

export type WeaponDef = z.output<typeof schema> & {
  model: (k: ModelKit) => void;
  hooks?: { onHit?: (ctx: HookCtx, shooterId: number, targetId: number, dir: Vec3) => void; onFire?: (ctx: HookCtx, dir: Vec3) => void };
};

export function defineWeapon(def: z.input<typeof schema> & Pick<WeaponDef, 'model' | 'hooks'>): WeaponDef {
  const { model, hooks, ...rest } = def;
  return { ...schema.parse(rest), model, hooks };
}
