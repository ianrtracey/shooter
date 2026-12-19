/**
 * Model kit: the tiny drawing API that content files use to describe their
 * 3D models without importing three.js. The client implements it; the server
 * never calls model functions.
 *
 * Gun coordinates: f = forward (meters, +f toward the muzzle), u = up, x = right.
 * Profiles are 2D side outlines in (f, u) that get extruded sideways with a bevel.
 */
export type Pt = [number, number] | ['q', number, number, number, number]; // point or quadratic curve to (x,y) via control

export type Material = 'steel' | 'dark' | 'wood' | 'brass' | 'bone' | 'paint' | 'accent' | 'skin' | 'cloth' | 'black';
export type Mat = Material | { glow: number } | { color: number };

/**
 * Moving parts. Tag a shape with `part` and the client can animate it:
 * 'mag' drops out on reload, 'slide' (pistol slide / rifle bolt / pump) cycles back on every shot.
 */
export type Part = 'mag' | 'slide';

export interface ModelKit {
  /** Side profile extruded `thickness` wide, centered on x. Optional hole outline. */
  profile(pts: Pt[], thickness: number, mat: Mat, opts?: { hole?: Pt[]; x?: number; bevel?: number; part?: Part }): void;
  /** Round part along the forward axis, centered at forward position f. */
  cylinder(rFront: number, rBack: number, len: number, mat: Mat, f: number, u: number, opts?: { x?: number; segments?: number; part?: Part }): void;
  /** Box centered at (f, u, x). */
  box(w: number, h: number, d: number, mat: Mat, f: number, u: number, opts?: { x?: number; rotX?: number; rotY?: number; rotZ?: number; part?: Part }): void;
  /** Ring around the forward axis. */
  ring(radius: number, tube: number, mat: Mat, f: number, u: number): void;
}

/** Character kit. Parts are attached to named pivots so the client can animate them. */
export type Pivot = 'root' | 'torso' | 'head' | 'armL' | 'armR' | 'legL' | 'legR';
export interface CharacterKit {
  /** Box centered at (x, y, z) in the pivot's local space. */
  box(pivot: Pivot, w: number, h: number, d: number, mat: Mat, x: number, y: number, z: number, rot?: [number, number, number]): void;
  /** Box with rounded edges (radius r). */
  roundBox(pivot: Pivot, w: number, h: number, d: number, r: number, mat: Mat, x: number, y: number, z: number, rot?: [number, number, number]): void;
  /** Vertical capsule (pill) of radius r and total length len, centered at (x, y, z). rot tilts it. */
  capsule(pivot: Pivot, r: number, len: number, mat: Mat, x: number, y: number, z: number, rot?: [number, number, number]): void;
  /** Sphere, optionally squashed per axis. */
  sphere(pivot: Pivot, r: number, mat: Mat, x: number, y: number, z: number, scale?: [number, number, number]): void;
  /** Vertical cylinder (radius top, radius bottom, height), centered at (x, y, z). */
  cylinder(pivot: Pivot, rTop: number, rBottom: number, h: number, mat: Mat, x: number, y: number, z: number, rot?: [number, number, number], sides?: number): void;
  cone(pivot: Pivot, r: number, h: number, sides: number, mat: Mat, x: number, y: number, z: number, rotY?: number): void;
  /** Player's chosen color. */
  readonly body: Mat;
}

/** Shared gun part: a rounded trigger guard. */
export function triggerGuard(k: ModelKit, f0: number, u0: number, w: number, h: number) {
  k.profile(
    [[f0, u0], [f0 + w, u0], ['q', f0 + w + 0.012, u0 - h * 0.6, f0 + w - 0.012, u0 - h], [f0 + 0.01, u0 - h], ['q', f0 - 0.006, u0 - h * 0.5, f0, u0]],
    0.012, 'dark',
    { hole: [[f0 + 0.006, u0 - 0.006], [f0 + w - 0.004, u0 - 0.006], [f0 + w - 0.012, u0 - h + 0.007], [f0 + 0.012, u0 - h + 0.007]], bevel: 0.002 },
  );
}
