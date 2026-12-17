/**
 * Procedural surface textures. 128 px with smooth value noise, panel seams
 * and subtle wear, filtered with mipmaps and anisotropy so surfaces stay
 * clean at any distance. The 'retro' quality setting switches to nearest filtering.
 */
import * as THREE from 'three';
import { rng } from '../../shared/math';

export type TexKind = 'concrete' | 'tile' | 'metal' | 'gunmetal' | 'wood' | 'paint' | 'crate';

export const texOptions = { retro: false, anisotropy: 8 };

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

export function makeTexture(kind: TexKind, base: string, seed: number): THREE.Texture {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const r = rng(seed), [R, G, B] = hex(base), id = g.createImageData(S, S);
  const n1 = valueNoise(S, 4, r), n2 = valueNoise(S, 16, r), n3 = valueNoise(S, 64, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    // broad tonal variation + fine grain, kept subtle
    let n = (n1[i] - 0.5) * 14 + (n2[i] - 0.5) * 8 + (n3[i] - 0.5) * 5;
    const seam = (v: number, period: number, w = 1) => (v % period) < w;
    if (kind === 'concrete') {
      if (seam(y, 64, 2)) n -= 22; else if (seam(y + 2, 64, 1)) n += 6;
      if (seam(x + (y >= 64 ? 32 : 0), 64, 2)) n -= 16;
      n += (n2[i] > 0.78 ? -10 : 0); // stains
    }
    if (kind === 'tile') {
      if (seam(x, 64, 2) || seam(y, 64, 2)) n -= 26; else if (seam(x + 2, 64, 1) || seam(y + 2, 64, 1)) n += 8;
      n *= 0.7;
    }
    if (kind === 'metal') {
      n = (n3[i] - 0.5) * 6 + (n1[i] - 0.5) * 10 + Math.sin(x * 0.35) * 2.5;
      if (seam(y, 64, 2)) n -= 24;
      if ((x % 32 === 6 || x % 32 === 25) && (y % 64 === 8 || y % 64 === 56)) n += 30; // rivets
    }
    if (kind === 'gunmetal') n = (n2[i] - 0.5) * 8 + (n3[i] - 0.5) * 6;
    if (kind === 'wood') n = Math.sin(y * 0.3 + n1[i] * 9) * 9 + (n3[i] - 0.5) * 6;
    if (kind === 'paint') { n = (n1[i] - 0.5) * 10 + (n3[i] - 0.5) * 4; if (n2[i] > 0.82) n -= 30; } // chipped paint
    if (kind === 'crate') {
      n = (n3[i] - 0.5) * 6 + Math.sin(y * 0.22 + n1[i] * 4) * 5;
      if (x < 8 || x > 119 || y < 8 || y > 119) n -= 18;
      if (Math.abs(x - y) < 6 || Math.abs(x + y - 127) < 6) n -= 12;
    }
    const o = i * 4;
    id.data[o] = R + n; id.data[o + 1] = G + n; id.data[o + 2] = B + n; id.data[o + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (texOptions.retro) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = texOptions.anisotropy; }
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
