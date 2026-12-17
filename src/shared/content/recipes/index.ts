/** Recipe registry. New map styles are new recipe files. */
import type { RecipeDef } from '../recipe';
import courtyard from './courtyard';
import towers from './towers';
import pit from './pit';

export const RECIPES: RecipeDef[] = [courtyard, towers, pit];
export const RECIPE_BY_ID: Record<string, RecipeDef> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
