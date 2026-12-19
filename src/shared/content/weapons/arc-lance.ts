import { defineWeapon } from '../weapon';
import { triggerGuard } from '../kit';

/** Arc Lance: the power weapon. One shot, one kill, scoped. */
const CYAN = { glow: 0x35f0e0 };
export default defineWeapon({
  id: 'arc-lance',
  name: 'Arc Lance',
  blurb: 'POWER WEAPON  ONE HIT',
  fire: { mode: 'semi', rpm: 45, spread: 0.1, moveSpread: 3, sprayBloom: 0 },
  damage: { base: 150, headMult: 1 },
  ammo: { mag: 1, reserve: 4, reload: 1.7, style: 'cell' },
  handling: { moveSpeedMult: 0.92, zoomFov: 32, recoil: 3.5, recoilYaw: 0.4, recoilClimb: 1, recover: 10, kick: 1.8, adsSpread: 0.15, airSpread: 1, equip: 0.55 },
  spawn: { weight: 1, rarity: 'power' },
  tracer: 0x35f0e0,
  sfx: { volume: 1, thump: 85, crack: 7000, decay: 0.55, tail: 0.75, mech: 0.15, zap: 0.6, samples: 3, sampleGain: 1.2 },
  view: { pos: [0.15, -0.17, -0.42], ads: [0, -0.128, -0.26], tip: 0.84, twoHanded: true },
  hooks: {
    onHit(ctx, _s, target, dir) { ctx.knockback(target, dir, 6); },
  },
  model(k) {
    k.cylinder(0.013, 0.013, 0.58, 'steel', 0.44, 0.05);
    k.cylinder(0.024, 0.024, 0.2, 'dark', 0.23, 0.05, { segments: 8 });
    for (let i = 0; i < 5; i++) k.ring(0.023, 0.006, CYAN, 0.38 + i * 0.07, 0.05);
    k.cylinder(0.026, 0.014, 0.06, 'dark', 0.75, 0.05);
    for (const a of [0, 2.09, 4.19]) k.box(0.006, 0.006, 0.07, 'brass', 0.8, 0.05 + Math.cos(a) * 0.024, { x: Math.sin(a) * 0.024 });
    k.profile([[-0.11, 0.088], [0.1, 0.088], [0.145, 0.072], [0.145, 0.028], [0.08, 0.008], [-0.04, 0.0], ['q', -0.1, 0.0, -0.11, 0.03]], 0.054, 'bone');
    k.profile([[-0.09, 0.07], [0.09, 0.07], [0.09, 0.05], [-0.09, 0.05]], 0.058, 'accent', { bevel: 0.002 });
    k.cylinder(0.022, 0.022, 0.075, CYAN, 0.08, -0.03, { x: 0, part: 'mag' }); // vertical cell drawn as a short barrel segment
    k.profile([[-0.035, 0.002], [0.005, 0.002], [-0.012, -0.11], ['q', -0.03, -0.122, -0.062, -0.112]], 0.034, 'dark');
    k.profile([[-0.1, 0.084], [-0.39, 0.074], ['q', -0.41, 0.02, -0.4, -0.045], [-0.365, -0.05], [-0.1, 0.02]], 0.034, 'dark', { hole: [[-0.15, 0.062], [-0.35, 0.056], [-0.36, -0.012], [-0.15, 0.036]] });
    k.cylinder(0.021, 0.021, 0.2, 'dark', 0.0, 0.128);
    k.cylinder(0.025, 0.021, 0.03, 'dark', 0.11, 0.128);
    k.cylinder(0.019, 0.019, 0.002, { glow: 0xff5a3a }, 0.126, 0.128);
    k.box(0.014, 0.024, 0.02, 'dark', 0.06, 0.1);
    k.box(0.014, 0.024, 0.02, 'dark', -0.06, 0.1);
    triggerGuard(k, -0.005, 0.004, 0.06, 0.04);
  },
});
