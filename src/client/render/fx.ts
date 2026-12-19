/**
 * Effect sprites and the muzzle flash. All textures are drawn once on a canvas
 * and shared: a soft round glow, a lumpy smoke puff, and a four-pronged flash.
 * Sprites face the camera, so smoke and dust read as volumes from every angle
 * instead of as spheres or cubes.
 */
import * as THREE from 'three';

let soft: THREE.Texture | null = null, puff: THREE.Texture | null = null, flash: THREE.Texture | null = null, side: THREE.Texture | null = null;

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft radial falloff (glows, sparks, blood mist). */
export function softTex() {
  return (soft ??= canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }));
}

/** Lumpy smoke puff: a cluster of soft blobs. */
export function puffTex() {
  return (puff ??= canvasTex(128, (g, s) => {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = r() * s * 0.22, x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d, rad = s * (0.12 + r() * 0.18);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const v = 200 + Math.floor(r() * 55);
      gr.addColorStop(0, `rgba(${v},${v},${v},0.32)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
  }));
}

/** Front view of a muzzle flash: hot core and four tapered prongs. */
function flashTex() {
  return (flash ??= canvasTex(128, (g, s) => {
    g.translate(s / 2, s / 2);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      g.save(); g.rotate((i / 4) * Math.PI * 2 + 0.3);
      const gr = g.createLinearGradient(0, 0, s * 0.48, 0);
      gr.addColorStop(0, 'rgba(255,240,200,0.95)'); gr.addColorStop(0.5, 'rgba(255,170,60,0.55)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(0, -s * 0.05); g.quadraticCurveTo(s * 0.25, -s * 0.03, s * 0.48, 0); g.quadraticCurveTo(s * 0.25, s * 0.03, 0, s * 0.05); g.fill();
      g.restore();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.26);
    core.addColorStop(0, 'rgba(255,255,240,1)'); core.addColorStop(0.4, 'rgba(255,210,120,0.8)'); core.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = core; g.beginPath(); g.arc(0, 0, s * 0.26, 0, Math.PI * 2); g.fill();
  }));
}

/** Side view of a muzzle flash: a flame tongue, widest near the muzzle. */
function sideTex() {
  return (side ??= canvasTex(128, (g, s) => {
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const w = s * (0.22 - k * 0.05);
      const gr = g.createLinearGradient(0, s, 0, 0);
      gr.addColorStop(0, 'rgba(255,250,220,0.95)'); gr.addColorStop(0.35, 'rgba(255,190,90,0.6)'); gr.addColorStop(1, 'rgba(255,110,30,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(s / 2 - w, s); g.quadraticCurveTo(s / 2 - w * 0.9, s * 0.4, s / 2, s * (0.05 + k * 0.12)); g.quadraticCurveTo(s / 2 + w * 0.9, s * 0.4, s / 2 + w, s); g.fill();
    }
  }));
}

/** A camera-facing sprite. */
export function sprite(tex: THREE.Texture, color: THREE.ColorRepresentation, opacity: number, additive = false) {
  const m = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !additive });
  const s = new THREE.Sprite(m);
  s.material.rotation = Math.random() * Math.PI * 2;
  return s;
}

/**
 * Muzzle flash group, `size` is the front radius in meters. Forward is -Z.
 * Callers toggle visibility, spin it around Z and scale it per shot.
 */
export function buildMuzzleFlash(size: number) {
  const g = new THREE.Group();
  const hot = new THREE.Color(0xffd9a0).multiplyScalar(5);
  const mat = (t: THREE.Texture) => new THREE.MeshBasicMaterial({ map: t, color: hot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(size * 2.4, size * 2.4), mat(flashTex()));
  g.add(front);
  for (const rot of [0, Math.PI / 2]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(size * 1.5, size * 4.2), mat(sideTex()));
    p.geometry.translate(0, size * 2.1, 0);
    p.rotation.set(-Math.PI / 2, 0, 0);
    const holder = new THREE.Group(); holder.rotation.z = rot; holder.add(p);
    g.add(holder);
  }
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(size * 3.6, size * 3.6), new THREE.MeshBasicMaterial({ map: softTex(), color: new THREE.Color(0xff9a40).multiplyScalar(1.2), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  g.add(glow);
  return g;
}
