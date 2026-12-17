/**
 * A recipe is a style of arena. Given a seeded random function it returns a
 * coarse height grid; the map generator turns that into boxes, climbing aids,
 * cover, spawns and weapon spots, then validates it.
 */
export interface RecipeGrid {
  /** Walkable height of each cell, in levels (1 level = 1 m). */
  h: number[][];
  /** Cells that are solid pillars (cover, not walkable). Height in levels. */
  pillar: (number | 0)[][];
  /** Extra decoration density 0..1 */
  clutter: number;
  /** Optional freestanding columns on cell corners. */
  colonnade?: boolean;
}

export interface RecipeDef {
  id: string;
  name: string; // shown in the HUD next to the map number
  weight: number;
  size: number; // cells per side
  build: (r: () => number, n: number) => RecipeGrid;
}
export const defineRecipe = (d: RecipeDef) => d;

export const grid = <T>(n: number, f: (i: number, j: number) => T): T[][] =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));
