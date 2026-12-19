import { defineWeapon } from '../weapon';
import { triggerGuard } from '../kit';

/** Scattercan: double-barrel close-range blaster with knockback. */
export default defineWeapon({
  id: 'scattercan',
  name: 'Scattercan',
  blurb: 'CLOSE RANGE  2 SHELLS',
  fire: { mode: 'semi', rpm: 100, pellets: 9, spread: 5.5, moveSpread: 0.8, sprayBloom: 0 },
  damage: { base: 16, headMult: 1.25, falloff: [6, 18] },
  ammo: { mag: 2, reserve: 10, reload: 0.55, style: 'shells' },
  handling: { moveSpeedMult: 0.97, recoil: 4.5, recoilYaw: 1, recoilClimb: 2, recover: 16, kick: 2, adsSpread: 0.6, adsZoom: 1.15, equip: 0.45 },
  spawn: { weight: 1, rarity: 'common' },
  sfx: { volume: 1.25, thump: 62, crack: 2300, decay: 0.42, tail: 0.6, mech: 0.35, samples: 4, sampleGain: 1.4 },
  view: { pos: [0.15, -0.17, -0.42], ads: [0, -0.082, -0.3], tip: 0.53, twoHanded: true },
  hooks: {
    onHit(ctx, _shooter, target, dir) { ctx.knockback(target, dir, 1.2); },
    onFire(ctx, dir) { ctx.selfKnockback({ x: -dir.x, y: -dir.y, z: -dir.z }, 2.5); },
  },
  model(k) {
    for (const x of [-0.019, 0.019]) {
      k.cylinder(0.0175, 0.0175, 0.44, 'steel', 0.3, 0.052, { x });
      k.cylinder(0.0205, 0.0205, 0.018, 'dark', 0.515, 0.052, { x });
      k.cylinder(0.011, 0.011, 0.002, { color: 0x08090a }, 0.5255, 0.052, { x });
    }
    k.box(0.009, 0.007, 0.44, 'dark', 0.3, 0.071);
    k.box(0.006, 0.01, 0.006, 'brass', 0.512, 0.078);
    k.profile([[-0.065, 0.078], [0.09, 0.078], [0.092, 0.03], [0.04, 0.008], [-0.02, 0.002], ['q', -0.06, 0.004, -0.075, 0.035]], 0.058, 'dark');
    k.profile([[0.1, 0.036], [0.3, 0.04], ['q', 0.31, 0.022, 0.285, 0.008], [0.13, 0.0], ['q', 0.1, 0.004, 0.1, 0.02]], 0.064, 'wood', { part: 'slide' }); // pump
    k.profile([[-0.06, 0.074], [-0.15, 0.064], [-0.37, 0.04], [-0.375, -0.07], [-0.34, -0.075], ['q', -0.24, -0.025, -0.17, -0.012], ['q', -0.12, -0.005, -0.1, -0.03], [-0.07, -0.035], ['q', -0.035, -0.01, -0.03, 0.03]], 0.046, 'wood', { bevel: 0.008 });
    k.box(0.05, 0.118, 0.012, 'dark', -0.378, -0.014);
    k.box(0.066, 0.05, 0.03, 'accent', 0.2, 0.05);
    for (const x of [-0.014, 0.014]) k.profile([[-0.05, 0.078], [-0.07, 0.1], [-0.06, 0.106], [-0.035, 0.08]], 0.01, 'steel', { x, bevel: 0.002 });
    k.box(0.01, 0.006, 0.05, 'steel', -0.02, 0.083, { rotY: 0.25 });
    triggerGuard(k, -0.03, 0.004, 0.075, 0.045);
    for (const f of [0.005, 0.025]) k.box(0.005, 0.026, 0.007, 'steel', f, -0.012, { rotX: -0.35 });
  },
});
