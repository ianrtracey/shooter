/** Twist registry. Each twist is a tiny rule change that makes a map play differently. */
import { defineTwist, type TwistDef } from '../twist';

export const NO_TWIST = defineTwist({ id: 'none', name: 'NONE', weight: 3, apply() {} });

export const TWISTS: TwistDef[] = [
  NO_TWIST,
  defineTwist({ id: 'low-gravity', name: 'LOW GRAVITY', weight: 1, apply(p) { p.gravityMult = 0.4; } }),
  defineTwist({ id: 'ice', name: 'ICE FLOORS', weight: 1, apply(p) { p.frictionMult = 0.12; } }),
];
export const TWIST_BY_ID: Record<string, TwistDef> = Object.fromEntries(TWISTS.map((t) => [t.id, t]));
