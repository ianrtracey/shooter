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

describe('gunplay', async () => {
  const { newHeld, stepWeapon, shotSpread } = await import('../src/shared/combat');
  const { WEAPON_BY_ID } = await import('../src/shared/content/weapons');
  const rattler = WEAPON_BY_ID['rattler'];

  it('spraying climbs, then aim recovers once you let go', () => {
    const h = newHeld(rattler);
    const fire = { ...emptyInput(), fire: true };
    let shots = 0;
    for (let i = 0; i < 60 && h.mag > 0; i++) if (stepWeapon(h, fire, rattler, DT).fired) shots++;
    expect(shots).toBeGreaterThan(8);
    expect(h.rp).toBeGreaterThan(0.05); // several degrees of climb
    for (let i = 0; i < 90; i++) stepWeapon(h, emptyInput(), rattler, DT);
    expect(Math.abs(h.rp) + Math.abs(h.ry)).toBeLessThan(0.002);
    expect(h.shots).toBe(0);
  });

  it('the spray pattern is the same every time', () => {
    const a = newHeld(rattler), b = newHeld(rattler), fire = { ...emptyInput(), fire: true };
    for (let i = 0; i < 40; i++) { stepWeapon(a, fire, rattler, DT); stepWeapon(b, fire, rattler, DT); }
    expect(a.rp).toBe(b.rp); expect(a.ry).toBe(b.ry);
  });

  it('first shot standing still is accurate; running is not', () => {
    const still = { vx: 0, vz: 0, onGround: true, crouched: false };
    const running = { vx: MOVE.runSpeed, vz: 0, onGround: true, crouched: false };
    expect(shotSpread(rattler, emptyInput(), still, 0)).toBeLessThan(0.3);
    expect(shotSpread(rattler, emptyInput(), running, 0)).toBeGreaterThan(2.5);
  });

  it('empty reloads take longer than tactical ones', () => {
    const tac = newHeld(rattler); tac.mag = 5;
    stepWeapon(tac, { ...emptyInput(), reload: true }, rattler, DT);
    const dry = newHeld(rattler); dry.mag = 0;
    stepWeapon(dry, emptyInput(), rattler, DT);
    expect(dry.reloadMax).toBeGreaterThan(tac.reloadMax);
    expect(dry.reloadEmpty).toBe(true);
  });

  it('shotgun loads shell by shell and firing interrupts it', () => {
    const can = WEAPON_BY_ID['scattercan'];
    const h = newHeld(can); h.mag = 0;
    let t = 0;
    while (h.mag < 1 && t++ < 200) stepWeapon(h, emptyInput(), can, DT);
    expect(h.mag).toBe(1);
    expect(h.reloadT).toBeGreaterThan(0); // still loading the second shell
    const r = stepWeapon(h, { ...emptyInput(), fire: true }, can, DT);
    expect(h.reloadT).toBe(0);
    expect(r.fired).toBe(true);
  });
});
