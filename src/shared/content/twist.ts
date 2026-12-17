import type { SimParams } from '../types';

/** A twist is a per-map modifier. It changes simulation parameters (and can grow hooks later). */
export interface TwistDef {
  id: string;
  name: string;
  weight: number;
  apply: (p: SimParams) => void;
}
export const defineTwist = (t: TwistDef) => t;
