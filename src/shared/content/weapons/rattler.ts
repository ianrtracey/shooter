import { defineWeapon } from '../weapon';
import { triggerGuard } from '../kit';

/** Rattler: compact automatic carbine. Easy to use, rewards tracking. */
export default defineWeapon({
  id: 'rattler',
  name: 'Rattler',
  blurb: 'AUTO CARBINE  24 ROUNDS',
  fire: { mode: 'auto', rpm: 640, spread: 0.2, moveSpread: 3.2, sprayBloom: 0.09, maxBloom: 1.6 },
  damage: { base: 25, headMult: 2, falloff: [18, 50] },
  ammo: { mag: 24, reserve: 72, reload: 1.85, emptyReload: 2.35 },
  handling: { moveSpeedMult: 1, recoil: 0.7, recoilYaw: 0.5, recoilClimb: 9, recover: 18, adsSpread: 0.3, adsZoom: 1.3, equip: 0.4 },
  spawn: { weight: 1.1, rarity: 'common' },
  sfx: { volume: 0.8, thump: 105, crack: 3400, decay: 0.15, tail: 0.45, mech: 0.3, samples: 4, sampleGain: 1.2 },
  view: { pos: [0.15, -0.165, -0.42], ads: [0, -0.104, -0.3], tip: 0.44, twoHanded: true, support: 0.2 },
  model(k) {
    // receiver
    k.profile([[-0.11, 0.075], [0.16, 0.075], [0.17, 0.06], [0.17, 0.02], [0.03, 0.0], [-0.11, 0.0]], 0.048, 'dark');
    // top rail and sights
    k.box(0.024, 0.012, 0.26, 'steel', 0.03, 0.082);
    for (let i = 0; i < 9; i++) k.box(0.03, 0.006, 0.008, 'dark', -0.08 + i * 0.026, 0.09);
    k.profile([[0.13, 0.088], [0.15, 0.088], [0.148, 0.108], [0.136, 0.108]], 0.012, 'dark', { bevel: 0.002 }); // front sight
    k.profile([[-0.09, 0.088], [-0.05, 0.088], [-0.055, 0.106], [-0.085, 0.106]], 0.03, 'dark', { bevel: 0.002, hole: [[-0.078, 0.094], [-0.062, 0.094], [-0.064, 0.1], [-0.076, 0.1]] });
    // handguard and barrel
    k.profile([[0.17, 0.07], [0.33, 0.066], [0.34, 0.05], [0.33, 0.012], [0.17, 0.012]], 0.054, 'accent', { bevel: 0.006 });
    for (let i = 0; i < 4; i++) k.box(0.056, 0.014, 0.018, 'dark', 0.2 + i * 0.035, 0.04);
    k.cylinder(0.012, 0.012, 0.12, 'steel', 0.39, 0.042);
    k.cylinder(0.018, 0.016, 0.05, 'dark', 0.44, 0.042, { segments: 8 });
    // magazine (curved)
    k.profile([[0.06, 0.0], [0.1, 0.0], ['q', 0.11, -0.07, 0.13, -0.13], [0.09, -0.14], ['q', 0.07, -0.08, 0.06, 0.0]], 0.036, 'steel', { bevel: 0.004, part: 'mag' });
    // grip and stock
    k.profile([[-0.03, 0.002], [0.01, 0.002], [-0.01, -0.1], ['q', -0.03, -0.112, -0.058, -0.104]], 0.036, 'dark');
    triggerGuard(k, 0.01, 0.0, 0.05, 0.038);
    k.box(0.006, 0.024, 0.008, 'steel', 0.032, -0.018, { rotX: -0.3 });
    k.box(0.022, 0.012, 0.012, 'steel', 0.02, 0.05, { x: 0.03, part: 'slide' }); // charging handle
    k.cylinder(0.012, 0.012, 0.16, 'steel', -0.18, 0.05);
    k.profile([[-0.24, 0.07], [-0.33, 0.07], [-0.34, -0.04], [-0.31, -0.045], [-0.24, 0.02]], 0.04, 'dark', { hole: [[-0.26, 0.05], [-0.31, 0.05], [-0.315, -0.02], [-0.27, 0.0]] });
    k.box(0.044, 0.12, 0.014, 'black', -0.34, 0.012);
  },
});
