/** Builds the three.js scene content for a generated map with its mood. */
import * as THREE from 'three';
import { gfx } from './retro';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapBox, SurfaceMat } from '../../shared/mapgen';
import { MOOD_BY_ID } from '../../shared/content/moods';
import type { MoodDef } from '../../shared/content/mood';
import { makeTexture } from './textures';

export interface Arena { group: THREE.Group; mood: MoodDef; dispose(): void }

function boxGeometry(b: MapBox) {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0;
  const g = new THREE.BoxGeometry(w, h, d);
  // world-scaled UVs: one texture tile per 2 m
  const uv = g.attributes.uv as THREE.BufferAttribute, s = 0.5;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] * s, uv.getY(k) * dims[f][1] * s);
  }
  g.translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  return g;
}

export function buildArena(map: GameMap, scene: THREE.Scene): Arena {
  const mood = MOOD_BY_ID[map.mood];
  const P = mood.palette;
  const std = (kind: Parameters<typeof makeTexture>[0], col: string, seed: number, roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ map: makeTexture(kind, col, seed), roughness, metalness });
  const mats: Record<SurfaceMat, THREE.MeshStandardMaterial> = {
    floor: std('tile', P.floor, 3, 0.7),
    wall: std('concrete', P.wall, 1, 0.92),
    wall2: std('concrete', P.wall2, 2, 0.92),
    metal: std('metal', P.metal, 4, 0.55, 0.15),
    accent1: std('paint', P.accent1, 5, 0.6),
    accent2: std('paint', P.accent2, 6, 0.6),
    crate: std('crate', '#8a6a3e', 7, 0.85),
  };
  const group = new THREE.Group();
  const byMat = new Map<SurfaceMat, THREE.BufferGeometry[]>();
  for (const b of map.boxes) {
    if (!byMat.has(b.mat)) byMat.set(b.mat, []);
    byMat.get(b.mat)!.push(boxGeometry(b));
  }
  for (const [m, geos] of byMat) {
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, mats[m]);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // sky gradient, fog and lights
  const sky = document.createElement('canvas'); sky.width = 4; sky.height = 128;
  const sg = sky.getContext('2d')!, gr = sg.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, mood.skyTop); gr.addColorStop(0.62, mood.skyBottom); gr.addColorStop(1, mood.skyBottom);
  sg.fillStyle = gr; sg.fillRect(0, 0, 4, 128);
  const skyT = new THREE.CanvasTexture(sky); skyT.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyT;
  scene.fog = new THREE.FogExp2(mood.fog, mood.fogDensity);
  group.add(new THREE.HemisphereLight(mood.ambient[0], 0x6a5a44, mood.ambient[1]));
  const sun = new THREE.DirectionalLight(mood.sun[0], mood.sun[1]);
  sun.position.set(...mood.sun[2]).normalize().multiplyScalar(60);
  sun.castShadow = true;
  const half = map.size / 2 + 4;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 160 });
  sun.shadow.mapSize.set(gfx.shadowSize, gfx.shadowSize);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  group.add(sun);
  scene.add(group);

  return {
    group, mood,
    dispose() {
      scene.remove(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
      Object.values(mats).forEach((m) => { m.map?.dispose(); m.dispose(); });
      skyT.dispose();
      sun.shadow.map?.dispose();
    },
  };
}
