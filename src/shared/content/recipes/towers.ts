import { defineRecipe, grid } from '../recipe';

/** Towers: a field of blocks at many heights with tall pillars to hide behind. Rotationally symmetric. */
export default defineRecipe({
  id: 'towers', name: 'TOWER FIELD', weight: 1, size: 8,
  build(r, n) {
    const raw = grid(n, () => r());
    const v = (i: number, j: number) => (i + j < n - 1 || (i + j === n - 1 && i < j) ? raw[i][j] : raw[n - 1 - i][n - 1 - j]);
    const h = grid(n, (i, j) => { const x = v(i, j); return x < 0.4 ? 0 : x < 0.6 ? 1 : x < 0.8 ? 2 : x < 0.92 ? 3 : 4; });
    const pillar = grid(n, (i, j) => (raw[(i * 3 + j) % n][(j * 5 + i) % n] > 0.86 ? 7 : 0));
    return { h, pillar, clutter: 0.35 };
  },
});
