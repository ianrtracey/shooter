/** three.js implementations of the content model kits (guns and characters). */
import * as THREE from 'three';
import type { CharacterKit, Mat, ModelKit, Part, Pivot, Pt } from '../../shared/content/kit';
import type { WeaponDef } from '../../shared/content/weapon';
import type { CharacterDef } from '../../shared/content/character';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { makeTextureSet, type TexKind } from './textures';

let gunMats: Record<string, THREE.Material> | null = null;
function gunMaterials() {
  if (gunMats) return gunMats;
  const m = (kind: TexKind, c: string, seed: number, roughness: number, metalness: number, bump = 0.4) => {
    const set = makeTextureSet(kind, c, seed, 1);
    for (const t of [set.map, set.normalMap, set.roughnessMap]) t.repeat.set(3, 3);
    return new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, normalScale: new THREE.Vector2(bump * 0.5, bump * 0.5), roughness, metalness });
  };
  gunMats = {
    steel: m('gunmetal', '#5a6068', 11, 0.42, 0.85), dark: m('gunmetal', '#2a2d33', 12, 0.62, 0.6), wood: m('wood', '#7c4a26', 13, 0.7, 0, 1),
    brass: m('gunmetal', '#c49a3c', 14, 0.38, 0.9), bone: m('paint', '#d6d0bd', 15, 0.62, 0.05), paint: m('paint', '#8a8f96', 17, 0.58, 0.25),
    accent: m('paint', '#cf5a1e', 16, 0.55, 0.1), skin: new THREE.MeshStandardMaterial({ color: 0x1c1f25, roughness: 0.8 }),
    cloth: m('paint', '#d9d4c4', 18, 0.95, 0), black: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55, metalness: 0.2 }),
  };
  return gunMats;
}

/** Rim light shared by all character materials (set per map mood): keeps players readable against any background. */
export const rimColor = { value: new THREE.Color(0x334466) };
const rimCache = new Map<THREE.Material, THREE.Material>();
/** A copy of a standard material with a fresnel rim added to its emissive. */
export function withRim<T extends THREE.Material>(base: T): T {
  if (!(base instanceof THREE.MeshStandardMaterial)) return base;
  let out = rimCache.get(base) as T | undefined;
  if (out) return out;
  const m = addRim((base as THREE.MeshStandardMaterial).clone());
  rimCache.set(base, m);
  return m as unknown as T;
}
function addRim(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = rimColor;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += rimColor * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.5);');
  };
  m.customProgramCacheKey = () => 'rim';
  return m;
}

const matCache = new Map<string, THREE.Material>();
export function resolveMat(m: Mat): THREE.Material {
  if (typeof m === 'string') return gunMaterials()[m];
  const key = JSON.stringify(m);
  let out = matCache.get(key);
  if (!out) {
    out = 'glow' in m ? new THREE.MeshBasicMaterial({ color: new THREE.Color(m.glow).multiplyScalar(4) }) : new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.75 });
    matCache.set(key, out);
  }
  return out;
}

function tracePath(p: THREE.Path, pts: Pt[]) {
  pts.forEach((q, i) => {
    if (q[0] === 'q') p.quadraticCurveTo(q[1], q[2], q[3], q[4]);
    else if (i === 0) p.moveTo(q[0], q[1] as number);
    else p.lineTo(q[0], q[1] as number);
  });
}

/** Build a gun model. Forward is -Z, so it points where the holder faces. */
export function buildGun(def: WeaponDef): THREE.Group {
  const g = new THREE.Group();
  // moving parts get their own groups so the viewmodel can animate them (mag on reload, slide / bolt on fire)
  const parts: Partial<Record<Part, THREE.Group>> = {};
  const parent = (part?: Part) => { if (!part) return g; if (!parts[part]) { parts[part] = new THREE.Group(); parts[part]!.name = part; g.add(parts[part]!); } return parts[part]!; };
  const add = (geo: THREE.BufferGeometry, mat: Mat, x: number, u: number, f: number, part?: Part) => {
    const mesh = new THREE.Mesh(geo, resolveMat(mat));
    mesh.position.set(x, u, -f);
    parent(part).add(mesh);
    return mesh;
  };
  const kit: ModelKit = {
    profile(pts, t, mat, o = {}) {
      const sh = new THREE.Shape(); tracePath(sh, pts); sh.closePath();
      if (o.hole) { const h = new THREE.Path(); tracePath(h, o.hole); h.closePath(); sh.holes.push(h); }
      const bevel = o.bevel ?? 0.005, d = Math.max(0.001, t - 2 * bevel);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
      geo.translate(0, 0, -d / 2); geo.rotateY(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, resolveMat(mat)); mesh.position.x = o.x ?? 0; parent(o.part).add(mesh);
    },
    cylinder(rf, rb, len, mat, f, u, o = {}) {
      const geo = new THREE.CylinderGeometry(rf, rb, len, o.segments ?? 12); geo.rotateX(-Math.PI / 2);
      add(geo, mat, o.x ?? 0, u, f, o.part);
    },
    box(w, h, d, mat, f, u, o = {}) {
      const m = add(new THREE.BoxGeometry(w, h, d), mat, o.x ?? 0, u, f, o.part);
      m.rotation.set(o.rotX ?? 0, o.rotY ?? 0, o.rotZ ?? 0);
    },
    ring(radius, tube, mat, f, u) { add(new THREE.TorusGeometry(radius, tube, 6, 12), mat, 0, u, f); },
  };
  def.model(kit);
  g.userData.tip = def.view.tip;
  g.userData.parts = parts;
  return g;
}

export interface CharacterRig { root: THREE.Group; pivots: Record<Pivot, THREE.Group>; gunMount: THREE.Group; bodyMat: THREE.MeshStandardMaterial }

const PIVOT_POS: Record<Pivot, [number, number, number]> = {
  root: [0, 0, 0], torso: [0, 0.85, 0], head: [0, 1.5, 0], armL: [-0.38, 1.42, 0], armR: [0.38, 1.42, 0], legL: [-0.15, 0.85, 0], legR: [0.15, 0.85, 0],
};

export function buildCharacter(def: CharacterDef, color: number, hat: string): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const pivots = { root: body } as Record<Pivot, THREE.Group>;
  for (const k of Object.keys(PIVOT_POS) as Pivot[]) {
    if (k === 'root') continue;
    const p = new THREE.Group(); p.position.set(...PIVOT_POS[k]); body.add(p); pivots[k] = p;
  }
  const bodyMat = addRim(new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02 }));
  const mat = (m: Mat) => (m === kit.body ? bodyMat : withRim(resolveMat(m)));
  const place = (geo: THREE.BufferGeometry, pivot: Pivot, m: Mat, x: number, y: number, z: number, rot?: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, mat(m));
    mesh.position.set(x, y, z); if (rot) mesh.rotation.set(...rot);
    mesh.castShadow = true; mesh.receiveShadow = true; pivots[pivot].add(mesh);
    return mesh;
  };
  const kit: CharacterKit = {
    body: { color },
    box(pivot, w, h, d, m, x, y, z, rot) { place(new THREE.BoxGeometry(w, h, d), pivot, m, x, y, z, rot); },
    roundBox(pivot, w, h, d, r, m, x, y, z, rot) { place(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - 1e-4), pivot, m, x, y, z, rot); },
    capsule(pivot, r, len, m, x, y, z, rot) { place(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 6, 14), pivot, m, x, y, z, rot); },
    sphere(pivot, r, m, x, y, z, scale) { const s = place(new THREE.SphereGeometry(r, 24, 16), pivot, m, x, y, z); if (scale) s.scale.set(...scale); },
    cylinder(pivot, rt, rb, h, m, x, y, z, rot, sides = 16) { place(new THREE.CylinderGeometry(rt, rb, h, sides), pivot, m, x, y, z, rot); },
    cone(pivot, r, h, sides, m, x, y, z, rotY = 0) { place(new THREE.ConeGeometry(r, h, sides), pivot, m, x, y, z, [0, rotY, 0]); },
  };
  def.build(kit);
  (def.hats[hat] ?? def.hats.none)?.(kit);
  // merge each pivot's parts by material: a character is ~15 draw calls instead of ~50
  for (const p of Object.values(pivots)) {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const c of [...p.children]) {
      const m = c as THREE.Mesh;
      if (!m.isMesh) continue;
      m.updateMatrix();
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
      g.deleteAttribute('uv');
      const key = m.material as THREE.Material;
      if (!byMat.has(key)) byMat.set(key, []);
      byMat.get(key)!.push(g);
      m.geometry.dispose();
      p.remove(m);
    }
    for (const [m, geos] of byMat) {
      const merged = new THREE.Mesh(mergeGeometries(geos), m);
      geos.forEach((g) => g.dispose());
      merged.castShadow = merged.receiveShadow = true;
      p.add(merged);
    }
  }
  const gunMount = new THREE.Group(); gunMount.position.set(0.28, 1.3, -0.1); body.add(gunMount);
  return { root, pivots, gunMount, bodyMat };
}

/**
 * First-person gloved hand with sleeve. Local frame: +y runs from the forearm
 * toward the knuckles, -z faces the muzzle. The fist is posed around a grip.
 */
export function buildViewHand(sleeveColor: number): THREE.Group {
  const h = new THREE.Group();
  const glove = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.7, metalness: 0.05 });
  const knit = new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.95 });
  const sleeve = new THREE.MeshStandardMaterial({ color: sleeveColor, roughness: 0.72 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x0f1013, roughness: 0.5 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rot?: [number, number, number], scale?: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(...rot); if (scale) mesh.scale.set(...scale);
    h.add(mesh); return mesh;
  };
  // palm and back of hand
  add(new RoundedBoxGeometry(0.074, 0.08, 0.05, 3, 0.02), glove, 0, 0, 0);
  add(new RoundedBoxGeometry(0.06, 0.05, 0.012, 2, 0.005), pad, 0, 0.005, 0.026); // knuckle guard
  // four curled fingers wrapping forward, each two segments
  for (let i = 0; i < 4; i++) {
    const x = -0.026 + i * 0.0175, len = i === 0 || i === 3 ? 0.03 : 0.036;
    add(new THREE.CapsuleGeometry(0.0105, len, 4, 10), glove, x, 0.044, -0.012, [Math.PI / 2 - 0.5, 0, 0]);
    add(new THREE.CapsuleGeometry(0.0095, len * 0.8, 4, 10), glove, x, 0.04, -0.042, [Math.PI - 0.2, 0, 0]);
  }
  // thumb along the side
  add(new THREE.CapsuleGeometry(0.012, 0.045, 4, 10), glove, -0.042, 0.01, -0.018, [0.9, 0, 0.45]);
  // wrist cuff and sleeve
  add(new THREE.CylinderGeometry(0.036, 0.04, 0.04, 16), knit, 0, -0.058, 0.002);
  add(new THREE.CylinderGeometry(0.041, 0.052, 0.42, 18), sleeve, 0, -0.29, 0.004);
  add(new THREE.TorusGeometry(0.042, 0.006, 6, 18), sleeve, 0, -0.082, 0.003, [Math.PI / 2, 0, 0]);
  return h;
}
