import { defineRecipe, grid } from '../recipe';

/** Courtyard: mirrored plaza with raised terraces around the edge and a colonnade. */
export default defineRecipe({
  id: 'courtyard', name: 'COURTYARD', weight: 1, size: 8,
  build(r, n) {
    const half = grid(n, () => r());
    const v = (i: number, j: number) => half[Math.min(i, n - 1 - i)][j];
    const h = grid(n, (i, j) => {
      const edge = Math.min(i, j, n - 1 - i, n - 1 - j);
      const x = v(i, j);
      if (edge === 0) return x < 0.5 ? 2 : x < 0.8 ? 1 : 3;
      if (edge === 1) return x < 0.6 ? 0 : 1;
      return x < 0.8 ? 0 : 1;
    });
    const pillar = grid(n, (i, j) => {
      const edge = Math.min(i, j, n - 1 - i, n - 1 - j);
      return edge >= 1 && edge < 3 && v(i, j) > 0.86 ? 5 : 0;
    });
    return { h, pillar, clutter: 0.5, colonnade: true };
  },
});
