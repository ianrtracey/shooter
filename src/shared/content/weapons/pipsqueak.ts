import { defineWeapon } from '../weapon';
import { triggerGuard } from '../kit';

/** Pipsqueak: reliable semi-auto sidearm. */
export default defineWeapon({
  id: 'pipsqueak',
  name: 'Pipsqueak',
  blurb: 'SIDEARM  9 ROUNDS',
  fire: { mode: 'semi', rpm: 360, spread: 0.25, moveSpread: 1.4, sprayBloom: 0.45, maxBloom: 2.5 },
  damage: { base: 34, headMult: 2.5, falloff: [20, 60] },
  ammo: { mag: 9, reserve: 27, reload: 1.1, emptyReload: 1.4 },
  handling: { moveSpeedMult: 1.05, recoil: 1.4, recoilYaw: 0.35, recoilClimb: 4, recover: 22, kick: 1.1, adsZoom: 1.2, equip: 0.25 },
  spawn: { weight: 1.2, rarity: 'common' },
  sfx: { volume: 0.85, thump: 135, crack: 4000, decay: 0.17, tail: 0.45, mech: 0.5, samples: 5, sampleGain: 1.3 },
  view: { pos: [0.17, -0.15, -0.5], ads: [0, -0.07, -0.44], tip: 0.182, twoHanded: false },
  model(k) {
    k.profile([[-0.04, 0.02], [0.155, 0.02], [0.155, -0.002], [0.05, -0.008], [0.03, -0.012], [0.0, -0.118], ['q', -0.02, -0.13, -0.052, -0.124], [-0.046, -0.03], ['q', -0.05, 0.0, -0.07, 0.012], [-0.066, 0.02]], 0.03, 'dark');
    k.profile([[-0.055, 0.022], [0.162, 0.022], [0.162, 0.048], ['q', 0.16, 0.06, 0.146, 0.06], [-0.045, 0.062], ['q', -0.056, 0.06, -0.055, 0.045]], 0.034, 'steel', { part: 'slide' });
    k.profile([[0.014, -0.036], [-0.006, -0.108], [-0.042, -0.108], [-0.036, -0.036]], 0.038, 'brass', { bevel: 0.004, part: 'mag' });
    k.cylinder(0.0085, 0.0085, 0.03, 'dark', 0.166, 0.042);
    k.box(0.006, 0.008, 0.01, 'dark', 0.148, 0.065, { part: 'slide' });
    k.box(0.02, 0.008, 0.01, 'dark', -0.04, 0.066, { part: 'slide' });
    for (let i = 0; i < 5; i++) k.box(0.036, 0.026, 0.004, 'dark', -0.045 + i * 0.009, 0.042, { part: 'slide' });
    triggerGuard(k, 0.042, -0.008, 0.05, 0.042);
    k.box(0.006, 0.028, 0.008, 'steel', 0.066, -0.024, { rotX: -0.3 });
    k.profile([[-0.058, 0.05], [-0.072, 0.062], [-0.068, 0.07], [-0.052, 0.06]], 0.01, 'steel', { bevel: 0.002 });
  },
});
