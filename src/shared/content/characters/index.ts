/** Character registry. One starter character for now; add more files here. */
import type { CharacterDef } from '../character';
import courier from './courier';

export const CHARACTERS: CharacterDef[] = [courier];
export const CHARACTER_BY_ID: Record<string, CharacterDef> = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));
