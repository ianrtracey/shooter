/**
 * Characters are purely cosmetic: every character shares the same hitbox and
 * stats. A character file describes its body with the CharacterKit, plus a set
 * of hats (cosmetic slots).
 */
import type { CharacterKit } from './kit';

export interface CharacterDef {
  id: string;
  name: string;
  colors: number[]; // player color choices
  hats: Record<string, (k: CharacterKit) => void>;
  build: (k: CharacterKit) => void;
}
export const defineCharacter = (d: CharacterDef) => d;
