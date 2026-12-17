import { defineRecipe, grid } from '../recipe';

/** Pit: terraced rings stepping down into a sunken center. */
export default defineRecipe({
  id: 'pit', name: 'THE PIT', weight: 1, size: 8,
  build(r, n) {
    const c = (n - 1) / 2;
    const h = grid(n, (i, j) => {
      const ring = Math.round(Math.max(Math.abs(i - c), Math.abs(j - c)) - 0.5);
      const x = r();
      return ring >= 3 ? 3 : ring === 2 ? (x < 0.6 ? 2 : 3) : ring === 1 ? (x < 0.7 ? 1 : 2) : 0;
    });
    const pillar = grid(n, (i, j) => {
      const ring = Math.round(Math.max(Math.abs(i - c), Math.abs(j - c)) - 0.5);
      return ring === 2 && r() > 0.85 ? 6 : 0;
    });
    return { h, pillar, clutter: 0.4 };
  },
});
