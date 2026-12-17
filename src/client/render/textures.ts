/** Tiny procedural textures (32 px, nearest filtering) for the lo-fi look. */
import * as THREE from 'three';
import { rng } from '../../shared/math';

export type TexKind = 'concrete' | 'tile' | 'metal' | 'gunmetal' | 'wood' | 'paint' | 'crate';

function hex(c: string) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

export function makeTexture(kind: TexKind, base: string, seed: number): THREE.Texture {
  const S = 32, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const r = rng(seed), [R, G, B] = hex(base), id = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let n = (r() - 0.5) * 16;
    if (kind === 'concrete') { if (y % 16 === 0) n -= 26; if (x % 16 === 0 && (y >> 4) % 2 === 0) n -= 14; if (r() < 0.02) n -= 30; n -= (y % 16) * 0.6; }
    if (kind === 'tile') { if (x % 16 === 0 || y % 16 === 0) n -= 34; if (x % 16 === 1 || y % 16 === 1) n += 12; }
    if (kind === 'metal') { n = (r() - 0.5) * 10 + Math.sin(x * 1.7) * 7; if (y % 16 === 0) n -= 28; if (x % 8 === 4 && y % 16 === 3) n += 30; }
    if (kind === 'gunmetal') { n = (r() - 0.5) * 7 + (y % 8 === 0 ? -8 : 0); if (r() < 0.012) n += 30; if (r() < 0.02) n -= 14; }
    if (kind === 'wood') { n = Math.sin(y * 1.2 + Math.sin(x * 0.3) * 1.8) * 9 + (r() - 0.5) * 6; }
    if (kind === 'paint') { n = (r() - 0.5) * 12; if (r() < 0.035) n -= 45; if (y % 32 === 0) n -= 22; }
    if (kind === 'crate') { n = (r() - 0.5) * 10 + Math.sin(y * 0.9) * 5; if (x < 2 || x > 29 || y < 2 || y > 29) n -= 30; if (Math.abs(x - y) < 2 || Math.abs(x + y - 31) < 2) n -= 18; }
    const i = (y * S + x) * 4;
    id.data[i] = R + n; id.data[i + 1] = G + n; id.data[i + 2] = B + n; id.data[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
