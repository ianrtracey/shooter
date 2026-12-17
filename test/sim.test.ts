import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/shared/mapgen';
import { World } from '../src/shared/world';
import { stepBody } from '../src/shared/movement';
import { defaultParams, emptyInput, newBody, DT } from '../src/shared/types';
import { WEAPONS } from '../src/shared/content/weapons';
import { MOVE } from '../src/shared/content/movement';

describe('map generator', () => {
  it('produces a valid, deterministic map for every seed 1..999', () => {
    const recipes = new Set<string>(), moods = new Set<string>(), twists = new Set<string>();
    for (let s = 1; s <= 999; s++) {
      const m = generateMap(s);
      expect(m.valid, `seed ${s}`).toBe(true);
      expect(m.spawns.length).toBeGreaterThanOrEqual(8);
      expect(m.weapons.some((w) => w.weapon === 'arc-lance')).toBe(true);
      recipes.add(m.recipe); moods.add(m.mood); twists.add(m.twist);
    }
    expect(JSON.stringify(generateMap(42))).toBe(JSON.stringify(generateMap(42)));
    expect(recipes.size).toBe(3); expect(moods.size).toBe(2); expect(twists.size).toBe(3);
  });

  it('spawns are not inside solids', () => {
    for (let s = 1; s <= 200; s++) {
      const m = generateMap(s);
      const w = new World(m.boxes.filter((b) => b.solid !== false));
      for (const sp of m.spawns) expect(w.overlaps(sp.x, sp.y + 0.02, sp.z, MOVE.halfWidth, MOVE.standHeight), `seed ${s}`).toBeNull();
    }
  });
});

describe('movement', () => {
  const floor = new World([{ x0: -50, y0: -1, z0: -50, x1: 50, y1: 0, z1: 50 }]);
  const run = (b = newBody(0, 0, 0), ticks = 60, inp = {}) => { for (let i = 0; i < ticks; i++) stepBody(b, { ...emptyInput(i), mz: 1, ...inp }, floor, defaultParams(), DT); return b; };

  it('runs at run speed and sprints faster', () => {
    const b = run();
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(MOVE.runSpeed, 1);
    expect(b.z).toBeLessThan(-3); // yaw 0 faces -Z
    const s = run(newBody(), 60, { sprint: true });
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MOVE.sprintSpeed, 1);
  });

  it('jumps to about the tuned height', () => {
    const b = run(newBody(), 5, { mz: 0 });
    let maxY = 0;
    for (let i = 0; i < 90; i++) { stepBody(b, { ...emptyInput(100 + i), jump: i < 3 }, floor, defaultParams(), DT); maxY = Math.max(maxY, b.y); }
    expect(maxY).toBeGreaterThan(MOVE.jumpHeight * 0.9);
    expect(maxY).toBeLessThan(MOVE.jumpHeight * 1.1);
    expect(b.onGround).toBe(true);
  });

  it('slides with a speed boost when crouching at speed', () => {
    const b = run(newBody(), 60, { sprint: true });
    const before = Math.hypot(b.vx, b.vz);
    stepBody(b, { ...emptyInput(999), mz: 1, sprint: true, crouch: true }, floor, defaultParams(), DT);
    expect(b.slideT).toBeGreaterThan(0);
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(before + 2);
  });

  it('is deterministic', () => {
    const a = run(newBody(), 120, { mx: 0.5, sprint: true }), c = run(newBody(), 120, { mx: 0.5, sprint: true });
    expect(a).toEqual(c);
  });
});

describe('content', () => {
  it('weapons have unique ids and build models without errors', () => {
    expect(new Set(WEAPONS.map((w) => w.id)).size).toBe(WEAPONS.length);
    const noop = { profile() {}, cylinder() {}, box() {}, ring() {} };
    for (const w of WEAPONS) expect(() => w.model(noop)).not.toThrow();
  });
});
