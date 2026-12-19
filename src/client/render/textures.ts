/**
 * Procedural surface textures. Each kind is generated as a height field
 * (value noise, panel seams, rivets, wood grain, chips) and turned into three
 * maps: color, a normal map from the height's slopes, and a roughness map
 * (worn and chipped spots are smoother or rougher than the base). 256 px,
 * mipmapped with anisotropy so surfaces stay clean at any distance. The
 * 'retro' quality setting switches to 128 px and nearest filtering.
 */
import * as THREE from 'three';
import { rng } from '../../shared/math';

export type TexKind = 'concrete' | 'tile' | 'metal' | 'gunmetal' | 'wood' | 'paint' | 'crate' | 'plaster';

export const texOptions = { retro: false, anisotropy: 8 };

export interface TexSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; dispose(): void }

function hex(c: string) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

/** Tileable smooth value noise in [0,1]. */
function valueNoise(S: number, cells: number, r: () => number) {
  const g = Array.from({ length: cells * cells }, () => r());
  const at = (x: number, y: number) => g[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)];
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = (x / S) * cells, fy = (y / S) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    out[y * S + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}

function finish(t: THREE.Texture, srgb: boolean) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (texOptions.retro) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = texOptions.anisotropy; }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

const cache = new Map<string, { set: TexSet; users: number }>();

/**
 * Color + normal + roughness maps for a surface kind. `bump` scales the normal
 * strength. Sets are cached by their arguments and reference counted.
 */
export function makeTextureSet(kind: TexKind, base: string, seed: number, bump = 1): TexSet {
  const key = `${kind}|${base}|${seed}|${bump}|${texOptions.retro}`;
  const hit = cache.get(key);
  if (hit) { hit.users++; return hit.set; }
  const S = texOptions.retro ? 128 : 256, k = S / 128; // k: feature scale relative to the 128 px design size
  const r = rng(seed), [R, G, B] = hex(base);
  const n1 = valueNoise(S, 4, r), n2 = valueNoise(S, 16, r), n3 = valueNoise(S, 64, r), n4 = valueNoise(S, 128, r);
  const height = new Float32Array(S * S), tone = new Float32Array(S * S), rough = new Float32Array(S * S);
  const tint = new Float32Array(S * S * 3);
  const tileTint = Array.from({ length: 16 }, () => (r() - 0.5) * 10);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, X = x / k, Y = y / k; // X,Y in 128 px design space
    let n = (n1[i] - 0.5) * 14 + (n2[i] - 0.5) * 8 + (n3[i] - 0.5) * 5;
    let h = (n2[i] - 0.5) * 0.3 + (n3[i] - 0.5) * 0.25 + (n4[i] - 0.5) * 0.15;
    let ro = 0;
    const seam = (v: number, period: number, w = 1) => (v % period) < w;
    const groove = (v: number, period: number, w: number) => { const d = Math.min(v % period, period - (v % period)); return d < w ? 1 - d / w : 0; };
    if (kind === 'concrete' || kind === 'plaster') {
      const gy = groove(Y, 64, 2.2), gx = groove(X + (Y >= 64 ? 32 : 0), 64, 2.2);
      const g = Math.max(gy, gx);
      if (kind === 'concrete') { n -= g * 24; h = h * 0.25 - g * 1.6; }
      else { n = (n1[i] - 0.5) * 10 + (n4[i] - 0.5) * 6; h = (n3[i] - 0.5) * 0.4 + (n4[i] - 0.5) * 0.5; }
      // two small form-tie marks per panel
      if (kind === 'concrete') for (const [hx, hy] of [[16, 32], [48, 32]]) {
        const d = Math.hypot((X % 64) - hx, (Y % 64) - hy);
        if (d < 1.6) { h -= (1.6 - d) * 0.25; n -= 10 * (1 - d / 1.6); }
      }
      if (n2[i] > 0.74) { n -= (n2[i] - 0.74) * 60; ro += 0.08; } // damp stains
    }
    if (kind === 'tile') {
      const g = Math.max(groove(X, 32, 1.6), groove(Y, 32, 1.6));
      n = n * 0.6 + tileTint[(Math.floor(X / 32) % 4) + (Math.floor(Y / 32) % 4) * 4];
      n -= g * 30; h = h * 0.4 - g * 1.4; ro += g * 0.25;
      if (n3[i] > 0.8) ro -= 0.15; // polished wear
    }
    if (kind === 'metal') {
      n = (n3[i] - 0.5) * 6 + (n1[i] - 0.5) * 10 + Math.sin(X * 0.35) * 2.5;
      h = Math.sin(X * 0.35) * 0.08 + (n4[i] - 0.5) * 0.1;
      const g = groove(Y, 64, 1.8);
      n -= g * 26; h -= g * 1.5;
      for (const [rx, ry] of [[6, 8], [25, 8], [6, 56], [25, 56]]) {
        const d = Math.hypot((X % 32) - rx, (Y % 64) - ry);
        if (d < 2.2) { h += Math.sqrt(1 - (d / 2.2) ** 2) * 1.2; n += 18; ro -= 0.2; }
      }
      if (n2[i] > 0.7) { ro += 0.15; n -= 10; } // rust/grime patches
    }
    if (kind === 'gunmetal') { n = (n1[i] - 0.5) * 6 + (n2[i] - 0.5) * 4; h = (n2[i] - 0.5) * 0.05; ro = (n1[i] - 0.5) * 0.3 + (n3[i] - 0.5) * 0.08; }
    if (kind === 'wood') {
      const grain = Math.sin(Y * 0.3 + n1[i] * 9 + n2[i] * 2);
      n = grain * 9 + (n3[i] - 0.5) * 6; h = grain * 0.25 + (n4[i] - 0.5) * 0.15; ro = grain * 0.06;
    }
    if (kind === 'paint') {
      n = (n1[i] - 0.5) * 10 + (n3[i] - 0.5) * 4; h = (n4[i] - 0.5) * 0.08;
      if (n2[i] > 0.86 && n3[i] > 0.45) { const c = Math.min(1, (n2[i] - 0.86) * 30); n -= 22 * c; h -= 0.35 * c; ro += 0.2 * c; } // chipped paint
    }
    if (kind === 'crate') {
      const grain = Math.sin(Y * 0.22 + n1[i] * 4);
      n = (n3[i] - 0.5) * 6 + grain * 5; h = grain * 0.2;
      const frame = X < 10 || X > 117 || Y < 10 || Y > 117;
      const brace = Math.abs(X - Y) < 7 || Math.abs(X + Y - 127) < 7;
      if (frame || brace) { n -= 16; h += 1.2; } else h -= 0.2;
      if (seam(X, 18, 1) && !frame && !brace) { n -= 18; h -= 0.8; } // plank gaps
    }
    tone[i] = n; height[i] = h * k; rough[i] = ro;
    tint[i * 3] = R; tint[i * 3 + 1] = G; tint[i * 3 + 2] = B;
  }
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cc = mk(), cn = mk(), cr = mk();
  const ic = cc.getContext('2d')!.createImageData(S, S), inn = cn.getContext('2d')!.createImageData(S, S), ir = cr.getContext('2d')!.createImageData(S, S);
  const at = (x: number, y: number) => height[((y + S) % S) * S + ((x + S) % S)];
  const strength = 2.2 * bump;
  // ambient-occlusion-like darkening in deep grooves keeps the color and normal maps agreeing
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, o = i * 4;
    const n = tone[i];
    ic.data[o] = tint[i * 3] + n; ic.data[o + 1] = tint[i * 3 + 1] + n; ic.data[o + 2] = tint[i * 3 + 2] + n; ic.data[o + 3] = 255;
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    inn.data[o] = (-dx / l * 0.5 + 0.5) * 255; inn.data[o + 1] = (dy / l * 0.5 + 0.5) * 255; inn.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; inn.data[o + 3] = 255;
    const rv = Math.max(0, Math.min(1, 0.85 + rough[i] + (n4Of(i) - 0.5) * 0.1)) * 255;
    ir.data[o] = rv; ir.data[o + 1] = rv; ir.data[o + 2] = rv; ir.data[o + 3] = 255;
  }
  function n4Of(i: number) { return n4[i]; }
  cc.getContext('2d')!.putImageData(ic, 0, 0);
  cn.getContext('2d')!.putImageData(inn, 0, 0);
  cr.getContext('2d')!.putImageData(ir, 0, 0);
  const set: TexSet = {
    map: finish(new THREE.CanvasTexture(cc), true),
    normalMap: finish(new THREE.CanvasTexture(cn), false),
    roughnessMap: finish(new THREE.CanvasTexture(cr), false),
    dispose() {
      const e = cache.get(key);
      if (e && --e.users > 0) return;
      cache.delete(key);
      set.map.dispose(); set.normalMap.dispose(); set.roughnessMap.dispose();
    },
  };
  cache.set(key, { set, users: 1 });
  return set;
}

/** Color map only (kept for callers that only need albedo). */
export function makeTexture(kind: TexKind, base: string, seed: number): THREE.Texture {
  return makeTextureSet(kind, base, seed).map;
}
