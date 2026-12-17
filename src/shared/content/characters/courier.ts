import { defineCharacter } from '../character';

/**
 * Courier: the starter character. Blocky runner with a visor and a backpack.
 * Pivots: legs pivot at the hip (y 0.85), arms at the shoulder (y 1.42), head at the neck (y 1.5).
 * Units are meters, feet at y 0, facing -Z.
 */
const PALE = { color: 0xd9d4c4 };
const DARK = { color: 0x1c1f25 };

export default defineCharacter({
  id: 'courier',
  name: 'Courier',
  colors: [0xd4382a, 0x2f6fd0, 0xe9b21e, 0xe07a1c, 0x35b06a, 0x9a4fd0, 0xe85aa0, 0xe8e2d0],
  build(k) {
    for (const leg of ['legL', 'legR'] as const) {
      k.box(leg, 0.2, 0.85, 0.22, DARK, 0, -0.425, 0);
      k.box(leg, 0.24, 0.1, 0.3, PALE, 0, -0.8, -0.04);
    }
    k.box('torso', 0.56, 0.62, 0.3, k.body, 0, 0.31, 0);
    k.box('torso', 0.6, 0.12, 0.34, DARK, 0, 0.05, 0);
    k.box('torso', 0.3, 0.36, 0.14, PALE, 0, 0.35, 0.2); // backpack
    k.box('head', 0.34, 0.32, 0.34, DARK, 0, 0.16, 0);
    k.box('head', 0.3, 0.07, 0.02, { glow: 0xffe9a0 }, 0, 0.18, -0.18); // visor
    for (const arm of ['armL', 'armR'] as const) k.box(arm, 0.16, 0.6, 0.18, k.body, 0, -0.3, 0);
  },
  hats: {
    none() {},
    pyramid(k) { k.cone('head', 0.34, 0.34, 4, k.body, 0, 0.49, 0, Math.PI / 4); },
    antenna(k) { k.box('head', 0.03, 0.5, 0.03, PALE, 0.1, 0.55, 0.05); k.box('head', 0.08, 0.08, 0.08, { glow: 0xff4a3a }, 0.1, 0.82, 0.05); },
    bucket(k) { k.box('head', 0.42, 0.2, 0.42, PALE, 0, 0.4, 0); k.box('head', 0.54, 0.04, 0.54, PALE, 0, 0.32, 0); },
    horns(k) { k.box('head', 0.07, 0.3, 0.07, PALE, -0.17, 0.44, 0, [0, 0, 0.4]); k.box('head', 0.07, 0.3, 0.07, PALE, 0.17, 0.44, 0, [0, 0, -0.4]); },
  },
});
