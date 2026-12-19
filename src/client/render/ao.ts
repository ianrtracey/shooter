/**
 * Baked ambient occlusion for generated maps. Maps are axis-aligned boxes, so
 * the map is rasterized into a top-down height field (0.25 m texels) and each
 * texel's occlusion is a horizon estimate: in 12 directions, how high do nearby
 * surfaces rise above this one. The result goes in a float texture
 * (R = height, G = visibility) that a small shader patch reads:
 *  - upward faces use the texel's visibility (dark at the foot of walls, under
 *    crates, in corners),
 *  - side faces darken toward the ground they stand on, more so in inside corners.
 * It costs two texture reads per pixel and no extra render passes, so it runs on phones too.
 */
import * as THREE from 'three';
import type { MapBox } from '../../shared/mapgen';

const RES = 0.25; // meters per texel

export interface AoBake { tex: THREE.DataTexture; uniforms: { aoTex: { value: THREE.Texture }; aoBox: { value: THREE.Vector4 }; aoStrength: { value: number } } }

export function bakeAO(boxes: MapBox[], strength = 1): AoBake {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x0); z0 = Math.min(z0, b.z0); x1 = Math.max(x1, b.x1); z1 = Math.max(z1, b.z1); }
  const W = Math.ceil((x1 - x0) / RES), D = Math.ceil((z1 - z0) / RES);
  const h = new Float32Array(W * D).fill(-2);
  for (const b of boxes) {
    if (b.solid === false) continue;
    const i0 = Math.max(0, Math.round((b.x0 - x0) / RES)), i1 = Math.min(W, Math.round((b.x1 - x0) / RES));
    const j0 = Math.max(0, Math.round((b.z0 - z0) / RES)), j1 = Math.min(D, Math.round((b.z1 - z0) / RES));
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (b.y1 > h[j * W + i]) h[j * W + i] = b.y1;
  }
  const data = new Float32Array(W * D * 4);
  const DIRS = 12, RADII = [0.3, 0.6, 1.0, 1.6, 2.5, 3.6];
  const dirs = Array.from({ length: DIRS }, (_, k) => [Math.cos((k / DIRS) * Math.PI * 2), Math.sin((k / DIRS) * Math.PI * 2)]);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const here = h[j * W + i];
    let occ = 0;
    for (const [dx, dz] of dirs) {
      let best = 0;
      for (const r of RADII) {
        const a = Math.round(i + (dx * r) / RES), c = Math.round(j + (dz * r) / RES);
        if (a < 0 || c < 0 || a >= W || c >= D) continue;
        const rise = h[c * W + a] - here;
        if (rise > 0.02) best = Math.max(best, rise / r);
      }
      occ += best / Math.sqrt(1 + best * best); // sin of the horizon angle
    }
    const o = (j * W + i) * 4;
    data[o] = here;
    data[o + 1] = 1 - Math.min(1, occ / DIRS) * 0.95;
    data[o + 3] = 1;
  }
  const tex = new THREE.DataTexture(data, W, D, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { tex, uniforms: { aoTex: { value: tex }, aoBox: { value: new THREE.Vector4(x0, z0, W * RES, D * RES) }, aoStrength: { value: strength } } };
}

/** Patch a standard material so it reads the baked occlusion. */
export function applyAO(mat: THREE.MeshStandardMaterial, bake: AoBake) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, bake.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAoPos; varying vec3 vAoN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAoPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vAoN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAoPos; varying vec3 vAoN; uniform sampler2D aoTex; uniform vec4 aoBox; uniform float aoStrength;
        vec2 aoAt(vec2 xz){ return texture2D(aoTex, (xz - aoBox.xy) / aoBox.zw).rg; }
        /** Height-aware bilinear: only blend texels that belong to this surface, so ledge tops keep clean edges. */
        float aoTop(vec2 xz, float y){
          vec2 sz = vec2(textureSize(aoTex, 0)); vec2 f = (xz - aoBox.xy) / aoBox.zw * sz - 0.5; vec2 b = floor(f); vec2 t = f - b;
          float acc = 0., ws = 0.;
          for (int k = 0; k < 4; k++) {
            vec2 o = vec2(float(k & 1), float(k >> 1));
            vec2 v = texture2D(aoTex, (b + o + 0.5) / sz).rg;
            float w = (o.x > 0.5 ? t.x : 1. - t.x) * (o.y > 0.5 ? t.y : 1. - t.y) * step(abs(v.r - y), 0.08) + 1e-4;
            acc += v.g * w; ws += w;
          }
          return acc / ws;
        }
        float aoVis(){
          vec3 n = normalize(vAoN);
          if (n.y > 0.5) return aoTop(vAoPos.xz, vAoPos.y);
          if (n.y < -0.5) return 1.;
          vec2 ground = aoAt(vAoPos.xz + n.xz * 0.14);
          float up = vAoPos.y - max(ground.r, -1.);
          float fall = smoothstep(0., 1.4, up);
          return mix(ground.g * 0.6, 1., fall * fall * (3. - 2. * fall));
        }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { float vis = mix(1., aoVis(), aoStrength);
          reflectedLight.indirectDiffuse *= vis;
          reflectedLight.indirectSpecular *= vis;
          reflectedLight.directDiffuse *= mix(1., vis, 0.45);
          reflectedLight.directSpecular *= mix(1., vis, 0.45); }`);
  };
  mat.customProgramCacheKey = () => 'bakedAO';
}
