import { defineCharacter } from '../character';

/**
 * Courier: the starter character. A sprinter in a cropped team jacket, cargo
 * trousers and a round helmet with a glowing visor strip, carrying a delivery pack.
 * Pivots: legs pivot at the hip (y 0.85), arms at the shoulder (y 1.42), head at the neck (y 1.5).
 * Units are meters, feet at y 0, facing -Z.
 */
const PALE = { color: 0xd9d4c4 };
const DARK = { color: 0x23262c };
const CHAR = { color: 0x14161a };
const SOLE = { color: 0xeeeae0 };
const VISOR = { glow: 0xffd98a };

export default defineCharacter({
  id: 'courier',
  name: 'Courier',
  colors: [0xd4382a, 0x2f6fd0, 0xe9b21e, 0xe07a1c, 0x35b06a, 0x9a4fd0, 0xe85aa0, 0xe8e2d0],
  build(k) {
    for (const [leg, s] of [['legL', -1], ['legR', 1]] as const) {
      k.capsule(leg, 0.1, 0.5, DARK, 0, -0.2, 0); // thigh
      k.roundBox(leg, 0.17, 0.12, 0.19, 0.04, DARK, s * 0.03, -0.3, 0.0); // cargo pocket
      k.capsule(leg, 0.083, 0.46, DARK, 0, -0.58, 0.01); // shin
      k.capsule(leg, 0.088, 0.14, PALE, 0, -0.7, 0.0); // sock cuff
      k.roundBox(leg, 0.15, 0.1, 0.3, 0.045, CHAR, 0, -0.79, -0.05); // shoe
      k.roundBox(leg, 0.16, 0.04, 0.31, 0.018, SOLE, 0, -0.835, -0.05); // sole
    }
    // hips, belt
    k.roundBox('torso', 0.38, 0.2, 0.24, 0.07, DARK, 0, 0.04, 0);
    k.roundBox('torso', 0.4, 0.05, 0.26, 0.02, CHAR, 0, 0.13, 0);
    // jacket: chest, waist band and collar
    k.roundBox('torso', 0.48, 0.44, 0.27, 0.1, k.body, 0, 0.37, 0);
    k.roundBox('torso', 0.44, 0.07, 0.25, 0.03, PALE, 0, 0.17, 0);
    k.capsule('torso', 0.09, 0.3, k.body, 0, 0.6, 0.01, [0, 0, Math.PI / 2]);
    k.box('torso', 0.02, 0.36, 0.01, CHAR, 0, 0.38, -0.137); // zip
    k.roundBox('torso', 0.12, 0.05, 0.02, 0.01, PALE, 0.13, 0.46, -0.135); // chest patch
    // delivery pack with straps
    k.roundBox('torso', 0.36, 0.42, 0.17, 0.06, PALE, 0, 0.39, 0.21);
    k.roundBox('torso', 0.3, 0.12, 0.06, 0.03, CHAR, 0, 0.27, 0.3);
    k.roundBox('torso', 0.38, 0.04, 0.19, 0.015, k.body, 0, 0.53, 0.21);
    for (const s of [-1, 1]) k.box('torso', 0.045, 0.42, 0.02, CHAR, s * 0.12, 0.4, -0.14);
    // neck and helmet
    k.capsule('head', 0.06, 0.16, PALE, 0, 0.02, 0);
    k.sphere('head', 0.165, CHAR, 0, 0.19, 0.01, [1, 1.02, 1.08]);
    k.sphere('head', 0.168, k.body, 0, 0.215, 0.03, [1, 0.92, 1.06]); // shell
    k.roundBox('head', 0.29, 0.075, 0.1, 0.035, CHAR, 0, 0.19, -0.115); // visor frame
    k.roundBox('head', 0.25, 0.04, 0.06, 0.018, VISOR, 0, 0.19, -0.16); // visor strip
    for (const s of [-1, 1]) k.cylinder('head', 0.06, 0.06, 0.04, DARK, s * 0.165, 0.17, 0.02, [0, 0, Math.PI / 2], 16); // ear pods
    // arms: shoulder, sleeve, forearm, glove
    for (const [arm, s] of [['armL', -1], ['armR', 1]] as const) {
      k.sphere(arm, 0.095, k.body, 0, -0.02, 0);
      k.capsule(arm, 0.075, 0.34, k.body, 0, -0.17, 0);
      k.capsule(arm, 0.066, 0.3, DARK, 0, -0.43, 0);
      k.capsule(arm, 0.07, 0.07, PALE, 0, -0.33, 0); // cuff
      k.roundBox(arm, 0.1, 0.13, 0.11, 0.045, CHAR, s * 0.005, -0.61, -0.01); // glove
    }
  },
  hats: {
    none() {},
    pyramid(k) { k.cone('head', 0.22, 0.26, 4, k.body, 0, 0.47, 0.03, Math.PI / 4); k.sphere('head', 0.025, PALE, 0, 0.6, 0.03); },
    antenna(k) { k.cylinder('head', 0.012, 0.016, 0.42, PALE, 0.1, 0.55, 0.06); k.sphere('head', 0.045, { glow: 0xff4a3a }, 0.1, 0.77, 0.06); },
    bucket(k) { k.cylinder('head', 0.2, 0.22, 0.16, PALE, 0, 0.42, 0.03, undefined, 24); k.cylinder('head', 0.32, 0.32, 0.025, PALE, 0, 0.34, 0.03, undefined, 28); k.cylinder('head', 0.222, 0.222, 0.035, k.body, 0, 0.375, 0.03, undefined, 24); },
    horns(k) { for (const s of [-1, 1]) { k.capsule('head', 0.035, 0.22, PALE, s * 0.15, 0.42, 0.02, [0, 0, -s * 0.45]); k.sphere('head', 0.034, PALE, s * 0.2, 0.52, 0.02); } },
  },
});
