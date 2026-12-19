/** three.js implementations of the content model kits (guns and characters). */
import * as THREE from 'three';
import type { CharacterKit, Mat, ModelKit, Part, Pivot, Pt } from '../../shared/content/kit';
import type { WeaponDef } from '../../shared/content/weapon';
import type { CharacterDef } from '../../shared/content/character';
import { makeTexture } from './textures';

let gunMats: Record<string, THREE.Material> | null = null;
function gunMaterials() {
  if (gunMats) return gunMats;
  const m = (kind: Parameters<typeof makeTexture>[0], c: string, s: number, roughness: number, metalness: number) => {
    const t = makeTexture(kind, c, s); t.repeat.set(4, 4);
    return new THREE.MeshStandardMaterial({ map: t, roughness, metalness });
  };
  gunMats = {
    steel: m('gunmetal', '#4a5058', 11, 0.38, 0.75), dark: m('gunmetal', '#25282d', 12, 0.5, 0.55), wood: m('wood', '#7c4a26', 13, 0.6, 0),
    brass: m('gunmetal', '#c49a3c', 14, 0.35, 0.85), bone: m('paint', '#d6d0bd', 15, 0.55, 0.05), paint: m('paint', '#8a8f96', 17, 0.5, 0.2),
    accent: m('paint', '#cf5a1e', 16, 0.5, 0.1), skin: new THREE.MeshStandardMaterial({ color: 0x1c1f25, roughness: 0.8 }),
    cloth: m('paint', '#d9d4c4', 18, 0.9, 0), black: new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.6 }),
  };
  return gunMats;
}

const matCache = new Map<string, THREE.Material>();
export function resolveMat(m: Mat): THREE.Material {
  if (typeof m === 'string') return gunMaterials()[m];
  const key = JSON.stringify(m);
  let out = matCache.get(key);
  if (!out) {
    out = 'glow' in m ? new THREE.MeshBasicMaterial({ color: new THREE.Color(m.glow).multiplyScalar(2.2) }) : new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.75 });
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
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mat = (m: Mat) => (m === kit.body ? bodyMat : resolveMat(m));
  const kit: CharacterKit = {
    body: { color },
    box(pivot, w, h, d, m, x, y, z, rot) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
      mesh.position.set(x, y, z); if (rot) mesh.rotation.set(...rot);
      mesh.castShadow = true; pivots[pivot].add(mesh);
    },
    cone(pivot, r, h, sides, m, x, y, z, rotY = 0) {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, sides), mat(m));
      mesh.position.set(x, y, z); mesh.rotation.y = rotY; mesh.castShadow = true; pivots[pivot].add(mesh);
    },
  };
  def.build(kit);
  (def.hats[hat] ?? def.hats.none)?.(kit);
  const gunMount = new THREE.Group(); gunMount.position.set(0.28, 1.3, -0.1); body.add(gunMount);
  return { root, pivots, gunMount, bodyMat };
}
