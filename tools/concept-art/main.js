// Concept-art renderer: throwaway mock scenes that show the proposed look.
// Not game code. Open index.html?shot=night|sun|moss|iso|lineup|inter (&raw=1, &seed=, &mood=, &recipe=)
import * as THREE from 'three';
const P = new URLSearchParams(location.search);
const shot = P.get('shot') || 'night';
const raw = P.get('raw') === '1';
const lo = P.get('lo') === '1'; // lo=1: the older, chunkier 480x270 heavy-dither look
const W = raw ? 1440 : lo ? 480 : 720, H = raw ? 810 : lo ? 270 : 405;

function rng(seed) { let s = seed >>> 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const MOODS = {
  night: { skyTop: '#060b14', skyBot: '#1d3a44', fog: 0x1d3a44, fogD: 0.017, amb: [0x3a5580, 2.6], sun: [0x6f90c8, 1.5, [-0.4, 1, 0.5]],
    pal: { con: '#676d76', con2: '#4a4f58', tile: '#3a4049', metal: '#2c3036', acc1: '#d0581c', acc2: '#19b3ad' }, grade: [0.98, 1.0, 1.08], levels: 12, gam: 0.72 },
  sun: { skyTop: '#5d8fd0', skyBot: '#e6dcc0', fog: 0xe6dcc0, fogD: 0.009, amb: [0x6d86d6, 1.7], sun: [0xfff0cf, 3.4, [0.55, 1, 0.45]],
    pal: { con: '#dccfb2', con2: '#c9b994', tile: '#e6dfcd', metal: '#7d838b', acc1: '#d4382a', acc2: '#ebb41c' }, grade: [1.04, 1.0, 0.95], levels: 16 },
  moss: { skyTop: '#6f8f6a', skyBot: '#c9cf8f', fog: 0x9fae72, fogD: 0.013, amb: [0x5a7c66, 1.8], sun: [0xffe08a, 3.4, [0.35, 1, -0.55]],
    pal: { con: '#868d78', con2: '#6b735f', tile: '#5b6350', metal: '#5e4c36', acc1: '#d0901c', acc2: '#2f9a86' }, grade: [1.0, 1.03, 0.92], levels: 14 },
};
const moodName = P.get('mood') || ({ night: 'night', sun: 'sun', moss: 'moss', inter: 'moss', lineup: 'sun' }[shot] || 'night');
const M = MOODS[moodName];

// ---------- tiny procedural textures (32px, nearest) ----------
function hex(c) { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function tex(kind, base, seed) {
  const S = 32, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const r = rng(seed), [R, G, B] = hex(base), id = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let n = (r() - 0.5) * 26;
    if (kind === 'concrete') { if (y % 16 === 0) n -= 26; if (x % 16 === 0 && (y >> 4) % 2 === 0) n -= 14; if (r() < 0.02) n -= 30; n -= (y % 16) * 0.6; }
    if (kind === 'tile') { if (x % 16 === 0 || y % 16 === 0) n -= 34; if (x % 16 === 1 || y % 16 === 1) n += 12; }
    if (kind === 'metal') { n = (r() - 0.5) * 10 + Math.sin(x * 1.7) * 7; if (y % 16 === 0) n -= 28; if (x % 8 === 4 && y % 16 === 3) n += 30; }
    if (kind === 'gunmetal') { n = (r() - 0.5) * 7 + (y % 8 === 0 ? -8 : 0); if (r() < 0.012) n += 30; if (r() < 0.02) n -= 14; }
    if (kind === 'wood') { n = Math.sin(y * 1.2 + Math.sin(x * 0.3) * 1.8) * 9 + (r() - 0.5) * 6; }
    if (kind === 'paint') { n = (r() - 0.5) * 12; if (r() < 0.035) n -= 45; if (y % 32 === 0) n -= 22; }
    const i = (y * S + x) * 4; id.data[i] = R + n; id.data[i + 1] = G + n; id.data[i + 2] = B + n; id.data[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const lam = (kind, col, seed) => new THREE.MeshLambertMaterial({ map: tex(kind, col, seed) });
const flat = (c) => new THREE.MeshLambertMaterial({ color: c });
const glow = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, fog: o >= 1 });
const MAT = { con: lam('concrete', M.pal.con, 1), con2: lam('concrete', M.pal.con2, 2), tile: lam('tile', M.pal.tile, 3), metal: lam('metal', M.pal.metal, 4),
  acc1: lam('paint', M.pal.acc1, 5), acc2: lam('paint', M.pal.acc2, 6), moss: lam('paint', '#4f7a2e', 7) };

const scene = new THREE.Scene();
function box(w, h, d, mat, x, y, z, parent = scene) { // y = bottom
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, s = 0.5, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] * s, uv.getY(k) * dims[f][1] * s); }
  const m = new THREE.Mesh(g, mat); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = !mat.isMeshBasicMaterial; parent.add(m); return m;
}
function pc(w, h, d, mat, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }

// ---------- weapons (original designs: extruded side profiles + round barrels) ----------
function gtex(kind, base, seed) { const t = tex(kind, base, seed); t.repeat.set(4, 4); return new THREE.MeshLambertMaterial({ map: t }); }
const GM = { steel: gtex('gunmetal', '#3b4048', 11), dark: gtex('gunmetal', '#22252a', 12), wood: gtex('wood', '#7c4a26', 13), brass: gtex('gunmetal', '#b98a2c', 14), bone: gtex('paint', '#d6d0bd', 15), orange: gtex('paint', '#cf5a1e', 16) };
function prof(pts, t, mat, parent, hole, x = 0, bevel = 0.005) {
  const path = (p, a) => a.forEach((q, i) => q[0] === 'q' ? p.quadraticCurveTo(q[1], q[2], q[3], q[4]) : i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]));
  const sh = new THREE.Shape(); path(sh, pts); sh.closePath(); if (hole) { const h = new THREE.Path(); path(h, hole); h.closePath(); sh.holes.push(h); }
  const d = Math.max(0.001, t - 2 * bevel), g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -d / 2); g.rotateY(Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.x = x; m.castShadow = true; parent.add(m); return m;
}
function cyl(rFront, rBack, len, mat, f, u, parent, x = 0, seg = 12) { const g = new THREE.CylinderGeometry(rFront, rBack, len, seg); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, u, -f); m.castShadow = true; parent.add(m); return m; }
function gun(kind) {
  const g = new THREE.Group(), bx = (w, h, d, mat, f, u, x = 0) => pc(w, h, d, mat, x, u, -f, g);
  const guard = (f0, u0, w, h) => { prof([[f0, u0], [f0 + w, u0], ['q', f0 + w + 0.012, u0 - h * 0.6, f0 + w - 0.012, u0 - h], [f0 + 0.01, u0 - h], ['q', f0 - 0.006, u0 - h * 0.5, f0, u0]],
    0.012, GM.dark, g, [[f0 + 0.006, u0 - 0.006], [f0 + w - 0.004, u0 - 0.006], [f0 + w - 0.012, u0 - h + 0.007], [f0 + 0.012, u0 - h + 0.007]], 0, 0.002); };
  if (kind === 'sidearm') {
    prof([[-0.04, 0.02], [0.155, 0.02], [0.155, -0.002], [0.05, -0.008], [0.03, -0.012], [0.0, -0.118], ['q', -0.02, -0.13, -0.052, -0.124], [-0.046, -0.03], ['q', -0.05, 0.0, -0.07, 0.012], [-0.066, 0.02]], 0.03, GM.dark, g);
    prof([[-0.055, 0.022], [0.162, 0.022], [0.162, 0.048], ['q', 0.16, 0.06, 0.146, 0.06], [-0.045, 0.062], ['q', -0.056, 0.06, -0.055, 0.045]], 0.034, GM.steel, g);
    prof([[0.014, -0.036], [-0.006, -0.108], [-0.042, -0.108], [-0.036, -0.036]], 0.038, GM.brass, g, null, 0, 0.004);
    cyl(0.0085, 0.0085, 0.03, GM.dark, 0.166, 0.042, g); bx(0.006, 0.008, 0.01, GM.dark, 0.148, 0.065); bx(0.02, 0.008, 0.01, GM.dark, -0.04, 0.066);
    for (let i = 0; i < 5; i++) bx(0.036, 0.026, 0.004, GM.dark, -0.045 + i * 0.009, 0.042);
    guard(0.042, -0.008, 0.05, 0.042); const tr = bx(0.006, 0.028, 0.008, GM.steel, 0.066, -0.024); tr.rotation.x = -0.3;
    prof([[-0.058, 0.05], [-0.072, 0.062], [-0.068, 0.07], [-0.052, 0.06]], 0.01, GM.steel, g, null, 0, 0.002);
  } else if (kind === 'scatter') {
    for (const x of [-0.019, 0.019]) { cyl(0.0175, 0.0175, 0.44, GM.steel, 0.3, 0.052, g, x); cyl(0.0205, 0.0205, 0.018, GM.dark, 0.515, 0.052, g, x); cyl(0.011, 0.011, 0.002, flat(0x08090a), 0.5255, 0.052, g, x); }
    bx(0.009, 0.007, 0.44, GM.dark, 0.3, 0.071); bx(0.006, 0.01, 0.006, GM.brass, 0.512, 0.078);
    prof([[-0.065, 0.078], [0.09, 0.078], [0.092, 0.03], [0.04, 0.008], [-0.02, 0.002], ['q', -0.06, 0.004, -0.075, 0.035]], 0.058, GM.dark, g);
    prof([[0.1, 0.036], [0.3, 0.04], ['q', 0.31, 0.022, 0.285, 0.008], [0.13, 0.0], ['q', 0.1, 0.004, 0.1, 0.02]], 0.064, GM.wood, g);
    prof([[-0.06, 0.074], [-0.15, 0.064], [-0.37, 0.04], [-0.375, -0.07], [-0.34, -0.075], ['q', -0.24, -0.025, -0.17, -0.012], ['q', -0.12, -0.005, -0.1, -0.03], [-0.07, -0.035], ['q', -0.035, -0.01, -0.03, 0.03]], 0.046, GM.wood, g, null, 0, 0.008);
    bx(0.05, 0.118, 0.012, GM.dark, -0.378, -0.014); bx(0.066, 0.05, 0.03, GM.orange, 0.2, 0.05);
    for (const x of [-0.014, 0.014]) prof([[-0.05, 0.078], [-0.07, 0.1], [-0.06, 0.106], [-0.035, 0.08]], 0.01, GM.steel, g, null, x, 0.002);
    const lv = bx(0.01, 0.006, 0.05, GM.steel, -0.02, 0.083); lv.rotation.y = 0.25; guard(-0.03, 0.004, 0.075, 0.045);
    for (const f of [0.005, 0.025]) { const t = bx(0.005, 0.026, 0.007, GM.steel, f, -0.012); t.rotation.x = -0.35; }
  } else { // lance: long energy weapon
    cyl(0.013, 0.013, 0.58, GM.steel, 0.44, 0.05, g); cyl(0.024, 0.024, 0.2, GM.dark, 0.23, 0.05, g, 0, 8);
    for (let i = 0; i < 5; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.006, 6, 12), glow(0x35f0e0)); t.position.set(0, 0.05, -(0.38 + i * 0.07)); g.add(t); }
    cyl(0.026, 0.014, 0.06, GM.dark, 0.75, 0.05, g); for (const a of [0, 2.09, 4.19]) bx(0.006, 0.006, 0.07, GM.brass, 0.8, 0.05 + Math.cos(a) * 0.024, Math.sin(a) * 0.024);
    prof([[-0.11, 0.088], [0.1, 0.088], [0.145, 0.072], [0.145, 0.028], [0.08, 0.008], [-0.04, 0.0], ['q', -0.1, 0.0, -0.11, 0.03]], 0.054, GM.bone, g);
    prof([[-0.09, 0.07], [0.09, 0.07], [0.09, 0.05], [-0.09, 0.05]], 0.058, GM.orange, g, null, 0, 0.002);
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.075, 10), glow(0x35f0e0)); cell.position.set(0, -0.03, -0.08); g.add(cell); const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 10), GM.dark); cap.position.set(0, -0.072, -0.08); g.add(cap);
    prof([[-0.035, 0.002], [0.005, 0.002], [-0.012, -0.11], ['q', -0.03, -0.122, -0.062, -0.112]], 0.034, GM.dark, g);
    prof([[-0.1, 0.084], [-0.39, 0.074], ['q', -0.41, 0.02, -0.4, -0.045], [-0.365, -0.05], [-0.1, 0.02]], 0.034, GM.dark, g, [[-0.15, 0.062], [-0.35, 0.056], [-0.36, -0.012], [-0.15, 0.036]]);
    cyl(0.021, 0.021, 0.2, GM.dark, 0.0, 0.128, g); cyl(0.025, 0.021, 0.03, GM.dark, 0.11, 0.128, g); cyl(0.019, 0.019, 0.002, glow(0xff5a3a), 0.126, 0.128, g);
    bx(0.014, 0.024, 0.02, GM.dark, 0.06, 0.1); bx(0.014, 0.024, 0.02, GM.dark, -0.06, 0.1); guard(-0.005, 0.004, 0.06, 0.04);
  }
  g.userData.tip = kind === 'sidearm' ? 0.182 : kind === 'scatter' ? 0.53 : 0.84; return g;
}

// ---------- characters (original blocky "courier" design) ----------
function dude(col, hat, pose = 'idle', weapon = 'sidearm') {
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g);
  const body = flat(col), dark = flat(0x1c1f25), pale = flat(0xd9d4c4);
  const limb = (x, y, mat, len, w) => { const p = new THREE.Group(); p.position.set(x, y, 0); pc(w, len, w + 0.02, mat, 0, -len / 2, 0, p); g.add(p); return p; };
  const legL = limb(-0.15, 0.85, dark, 0.85, 0.2), legR = limb(0.15, 0.85, dark, 0.85, 0.2);
  pc(0.24, 0.1, 0.3, pale, 0, -0.8, 0.04, legL); pc(0.24, 0.1, 0.3, pale, 0, -0.8, 0.04, legR);
  const torso = pc(0.56, 0.62, 0.3, body, 0, 1.16, 0, g); pc(0.6, 0.12, 0.34, dark, 0, 0.9, 0, g); pc(0.3, 0.36, 0.14, pale, 0, 1.2, -0.2, g); // backpack
  const head = pc(0.34, 0.32, 0.34, dark, 0, 1.66, 0, g); pc(0.3, 0.07, 0.02, glow(0xffe9a0), 0, 1.68, 0.18, g);
  const armL = limb(-0.38, 1.42, body, 0.6, 0.16), armR = limb(0.38, 1.42, body, 0.6, 0.16);
  if (hat === 'pyramid') { const c = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.34, 4), body); c.position.set(0, 1.99, 0); c.rotation.y = Math.PI / 4; c.castShadow = true; g.add(c); }
  if (hat === 'antenna') { pc(0.03, 0.5, 0.03, pale, 0.1, 2.05, -0.05, g); pc(0.08, 0.08, 0.08, glow(0xff4a3a), 0.1, 2.32, -0.05, g); }
  if (hat === 'bucket') { pc(0.42, 0.2, 0.42, pale, 0, 1.9, 0, g); pc(0.54, 0.04, 0.54, pale, 0, 1.82, 0, g); }
  if (hat === 'horns') { const a = pc(0.07, 0.3, 0.07, pale, -0.17, 1.94, 0, g), b = pc(0.07, 0.3, 0.07, pale, 0.17, 1.94, 0, g); a.rotation.z = 0.4; b.rotation.z = -0.4; }
  const w = gun(weapon); w.rotation.y = Math.PI; w.position.set(0.3, 1.32, 0.42); g.add(w); root.userData.gun = w;
  armR.rotation.x = -1.35; armL.rotation.x = -1.2; armL.rotation.z = -0.5;
  if (pose === 'run') { legL.rotation.x = -0.8; legR.rotation.x = 0.7; g.rotation.x = 0.18; }
  if (pose === 'jump') { legL.rotation.x = -1.0; legR.rotation.x = 0.35; g.position.y = 0.2; }
  if (pose === 'slide') { legL.rotation.x = -1.35; legR.rotation.x = -1.0; g.rotation.x = -0.75; g.position.y = -0.42; g.position.z = -0.2; }
  root.traverse(o => { if (o.isMesh) o.castShadow = true; }); return root;
}

// ---------- arena generator (mock version of the recipe idea) ----------
const N = 7, C = 6, HALF = N * C / 2, STEP = 1.5;
function arena(seed, recipe, opts = {}) {
  const r = rng(seed), L = [];
  for (let i = 0; i < N; i++) { L.push([]); for (let j = 0; j < N; j++) {
    const mi = Math.min(i, N - 1 - i), ring = Math.max(Math.abs(i - 3), Math.abs(j - 3)), v = rng(seed * 131 + mi * 17 + j * 7)();
    let l = v < 0.52 ? 0 : v < 0.82 ? 1 : 2;
    if (recipe === 'towers') l = v < 0.45 ? 0 : v < 0.6 ? 1 : v < 0.78 ? 2 : v < 0.92 ? 4 : 6;
    if (recipe === 'pit') l = ring === 3 ? 2 : ring === 2 ? (v < 0.6 ? 1 : 2) : ring === 1 ? (v < 0.7 ? 0 : 1) : 0;
    L[i].push(l);
  } }
  if (!opts.iso) { L[3][6] = 0; L[3][5] = 0; L[3][4] = 0; L[2][6] = 0; L[4][6] = 0; }
  if (recipe !== 'pit') L[3][3] = 1;
  const cx = i => (i - 3) * C, lv = (i, j) => (i < 0 || j < 0 || i >= N || j >= N) ? 99 : L[i][j];
  box(N * C + 300, 1, N * C + 300, MAT.tile, 0, -1, 0);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const l = L[i][j], x = cx(i), z = cx(j);
    if (l > 0) {
      box(C, l * STEP, C, l >= 4 ? MAT.con2 : MAT.con, x, 0, z); box(C + 0.3, 0.25, C + 0.3, MAT.con2, x, l * STEP - 0.25, z);
      if (moodName === 'moss' && r() < 0.7) box(1.5 + r() * 3, 0.06, 1.5 + r() * 3, MAT.moss, x + (r() - 0.5) * 2, l * STEP, z + (r() - 0.5) * 2);
      for (const [dx, dz] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) if (lv(i + dx, j + dz) === l - 1 && (r() < 0.45 || (i === 3 && j === 3 && dz === 1))) {
        const n = 6, base = (l - 1) * STEP;
        for (let k = 0; k < n; k++) { const off = C / 2 + (n - k - 0.5) * 0.5; box(dx ? 0.5 : 2.6, (k + 1) * 0.25, dx ? 2.6 : 0.5, MAT.con2, x + dx * off, base, z + dz * off); }
      }
      if (l <= 2 && r() < 0.3) box(C, 1.0, 0.3, MAT.acc2, x, l * STEP, z - C / 2 + 0.2);
    } else if (!(i === 3 && j >= 4)) {
      const v = r();
      if (v < 0.22) { const s = 1.2 + r() * 0.8; const b = box(s, s, s, r() < 0.5 ? MAT.acc1 : MAT.metal, x + (r() - 0.5) * 3, 0, z + (r() - 0.5) * 3); b.rotation.y = r(); if (r() < 0.4) box(s * 0.7, s * 0.7, s * 0.7, MAT.acc2, b.position.x + 0.1, s, b.position.z); }
      else if (v < 0.36) box(3.4, 1.1, 0.45, MAT.con2, x, 0, z + (r() - 0.5) * 2);
      else if (v < 0.42) { box(1.6, 0.12, 1.6, MAT.metal, x, 0, z); box(1.2, 0.05, 1.2, glow(M.pal.acc2), x, 0.12, z); } // jump pad
    }
  }
  // colonnades
  const rows = recipe === 'pit' ? [] : [[1, 'x'], ...(r() < 0.7 ? [[1, 'z'], [6, 'z']] : [])];
  const lamps = [];
  for (const [k, ax] of rows) {
    const Hc = 10 + Math.floor(r() * 4), p = (k - 3.5) * C, a0 = ax === 'x' ? 0 : 2, a1 = ax === 'x' ? 7 : 6;
    for (let q = a0; q <= a1; q++) { const t = (q - 3.5) * C, x = ax === 'x' ? t : p, z = ax === 'x' ? p : t;
      box(1.1, Hc, 1.1, MAT.con, x, 0, z); box(1.6, 0.5, 1.6, MAT.con2, x, Hc - 0.5, z); box(1.5, 0.4, 1.5, MAT.con2, x, 0, z);
      if (q % 2 === 1) lamps.push([x, 4.2, z, ax]);
      if (moodName === 'moss' && r() < 0.6) box(0.12, 2 + r() * 4, 0.12, MAT.moss, x + 0.7, Hc - 2 - r() * 4 - 2, z + 0.3);
      if (moodName === 'sun' && r() < 0.45 && q < a1) { const bx = ax === 'x' ? x + C / 2 : x, bz = ax === 'x' ? z : z + C / 2; box(ax === 'x' ? 2.2 : 0.08, 3.6, ax === 'x' ? 0.08 : 2.2, r() < 0.5 ? MAT.acc1 : MAT.acc2, bx, Hc - 4.4, bz); }
    }
    const len = (a1 - a0) * C + 1.6, mid = ((a0 + a1) / 2 - 3.5) * C;
    box(ax === 'x' ? len : 1.3, 1.1, ax === 'x' ? 1.3 : len, MAT.con, ax === 'x' ? mid : p, Hc, ax === 'x' ? p : mid);
  }
  // perimeter walls
  for (let s = 0; s < 4; s++) for (let q = 0; q < N; q++) { if (r() < 0.14) continue; const h = 4 + Math.floor(r() * 4) * 2, t = cx(q), e = HALF + 0.5;
    const [x, z] = s === 0 ? [t, -e] : s === 1 ? [t, e] : s === 2 ? [-e, t] : [e, t]; box(s < 2 ? C : 1, h, s < 2 ? 1 : C, MAT.con2, x, 0, z); }
  // distant megastructures
  if (!opts.iso) for (let k = 0; k < 16; k++) { const a = r() * Math.PI * 2, rad = 55 + r() * 80, w = 14 + r() * 28, h = 30 + r() * 90, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    box(w, h, w, MAT.con2, x, 0, z); if (moodName === 'night') for (let b = 0; b < 4; b++) box(w + 0.3, 0.5, w + 0.3, glow(r() < 0.6 ? 0xff9a3a : 0x35e0d0), x, 6 + r() * (h - 10), z); }
  // lights
  if (moodName === 'night') {
    lamps.slice(0, 6).forEach(([x, y, z, ax]) => { const ox = ax === 'x' ? 0 : (x < 0 ? 0.7 : -0.7), oz = ax === 'x' ? 0.7 : 0; box(0.35, 0.5, 0.35, glow(0xffb060), x + ox, y, z + oz);
      const pl = new THREE.PointLight(0xff8a2a, 900, 40, 2); pl.position.set(x + ox * 2, y + 0.2, z + oz * 2); scene.add(pl); });
    box(5, 1.1, 0.15, glow(0x22e8d8), -6, 5.2, -HALF + 0.2); const sl = new THREE.PointLight(0x22e0d0, 500, 30, 2); sl.position.set(-6, 5, -HALF + 2); scene.add(sl);
  }
  if (moodName === 'moss' && !opts.dry) { const w = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x4fa890, transparent: true, opacity: 0.5 })); w.rotation.x = -Math.PI / 2; w.position.y = 0.28; scene.add(w); }
  // weapon pedestals
  const ped = (x, y, z, kind, power) => { box(1.2, 0.4, 1.2, MAT.metal, x, y, z); box(0.9, 0.06, 0.9, glow(power ? 0x35f0e0 : M.pal.acc1), x, y + 0.4, z);
    const w = gun(kind); w.scale.setScalar(1.7); w.position.set(x, y + 1.35, z); w.rotation.set(0.15, 1.0, 0.1); scene.add(w);
    if (power) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.35, 16, 0.35), new THREE.MeshBasicMaterial({ color: 0x35f0e0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })); b.position.set(x, y + 8, z); scene.add(b);
      const pl = new THREE.PointLight(0x35f0e0, 60, 12, 2); pl.position.set(x, y + 1.6, z); scene.add(pl); } };
  ped(0, L[3][3] * STEP, 0, 'lance', true); ped(-C * 2, L[1][4] * STEP, C, 'scatter'); ped(C * 2, L[5][4] * STEP, C, 'sidearm');
  return { L, h: (x, z) => { const i = Math.round(x / C) + 3, j = Math.round(z / C) + 3; return (lv(i, j) === 99 ? 0 : lv(i, j)) * STEP; } };
}

// ---------- renderer + retro post pass ----------
const glc = document.getElementById('gl'); glc.width = W; glc.height = H;
const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: raw, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = raw ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap; renderer.autoClear = false;
const sky = document.createElement('canvas'); sky.width = 4; sky.height = 128; { const g = sky.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, M.skyTop); gr.addColorStop(0.62, M.skyBot); gr.addColorStop(1, M.skyBot); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); }
const skyT = new THREE.CanvasTexture(sky); skyT.colorSpace = THREE.SRGBColorSpace; scene.background = skyT;
scene.fog = new THREE.FogExp2(M.fog, shot === 'iso' ? 0.003 : shot === 'inter' ? M.fogD * 0.35 : M.fogD);
scene.add(new THREE.HemisphereLight(M.amb[0], 0x30281c, M.amb[1]));
const sun = new THREE.DirectionalLight(M.sun[0], M.sun[1]); sun.position.set(...M.sun[2]).normalize().multiplyScalar(70); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.003; scene.add(sun);

let camera = new THREE.PerspectiveCamera(88, W / H, 0.1, 400);
const vm = new THREE.Scene(), vmCam = new THREE.PerspectiveCamera(58, W / H, 0.01, 10);
vm.add(new THREE.HemisphereLight(0xffffff, 0x333333, moodName === 'night' ? 1.1 : 2.2)); { const d = new THREE.DirectionalLight(moodName === 'night' ? 0xff9a4a : 0xfff0d0, moodName === 'night' ? 2 : 2.5); d.position.set(-1, 1, 1); vm.add(d); }
function viewmodel(kind, flash) { const g = gun(kind), long = kind !== 'sidearm'; g.position.set(long ? 0.15 : 0.17, long ? -0.17 : -0.15, long ? -0.42 : -0.52); g.rotation.set(0.03, 0.13, -0.04); vm.add(g);
  const skin = flat(0x1c1f25), cuff = flat(0xd9d4c4); const hand = (f, u, x, ang) => { const h = new THREE.Group(); h.position.set(x, u, -f); h.rotation.set(ang[0], ang[1], ang[2]); g.add(h);
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.42, 8), skin); a.position.y = -0.25; h.add(a); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), cuff); c.position.y = -0.06; h.add(c);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 5), skin); p.scale.set(1, 1.15, 0.8); h.add(p); };
  hand(-0.022, -0.055, 0.004, [-0.75, 0, -0.25]); if (long) hand(kind === 'scatter' ? 0.2 : 0.2, 0.0, -0.01, [-0.55, 0, 0.75]);
  if (flash) { const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), glow(0xffe27a)); f.position.set(0, 0.042, -g.userData.tip - 0.06); f.scale.set(1, 1, 1.9); g.add(f); const f2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.025), glow(0xffffff)); f2.position.copy(f.position); g.add(f2); } }

const hud = document.getElementById('hud'); hud.width = 480; hud.height = 270; const hg = hud.getContext('2d');
const tmp = document.createElement('canvas'); tmp.width = 480; tmp.height = 24; const tg = tmp.getContext('2d', { willReadFrequently: true });
function text(s, x, y, col = '#f2ecd8', size = 10, align = 'left') { tg.clearRect(0, 0, 480, 24); tg.font = `bold ${size}px "DejaVu Sans Mono", monospace`; tg.fillStyle = '#fff'; tg.textBaseline = 'top';
  const w = Math.ceil(tg.measureText(s).width); const d = tg.getImageData(0, 0, Math.max(1, w), 24).data; tg.fillText(s, 0, 2); const dd = tg.getImageData(0, 0, Math.max(1, w), 24).data;
  const ox = align === 'right' ? x - w : align === 'center' ? Math.round(x - w / 2) : x;
  for (const [sx, sy, c] of [[1, 1, 'rgba(0,0,0,0.75)'], [0, 0, col]]) { hg.fillStyle = c; for (let j = 0; j < 24; j++) for (let i = 0; i < w; i++) if (dd[(j * w + i) * 4 + 3] > 110) hg.fillRect(ox + i + sx, y + j + sy, 1, 1); } return w; }
const rect = (x, y, w, h, c) => { hg.fillStyle = c; hg.fillRect(x, y, w, h); };
function gameHud({ hp, ammo, weapon, you, rival, map, twist, feed }) {
  rect(239, 134, 2, 2, '#f2ecd8'); rect(233, 134, 4, 2, '#f2ecd8'); rect(243, 134, 4, 2, '#f2ecd8'); rect(239, 128, 2, 4, '#f2ecd8'); rect(239, 138, 2, 4, '#f2ecd8');
  rect(10, 250, 62, 8, 'rgba(0,0,0,0.6)'); rect(11, 251, Math.round(60 * hp / 100), 6, hp > 40 ? '#e9b21e' : '#d4382a'); text(String(hp), 76, 244, '#f2ecd8', 14);
  text(ammo, 470, 240, '#f2ecd8', 16, 'right'); text(weapon, 470, 228, '#35f0e0', 9, 'right');
  for (let i = 0; i < 5; i++) { rect(196 + i * 8, 10, 6, 6, i < you ? '#e9b21e' : 'rgba(0,0,0,0.6)'); rect(246 + i * 8, 10, 6, 6, i < rival ? '#d4382a' : 'rgba(0,0,0,0.6)'); }
  text('YOU', 190, 6, '#e9b21e', 9, 'right'); text('MOTH', 290, 6, '#d4382a', 9);
  text(map, 8, 6, '#f2ecd8', 9); if (twist) text(twist, 8, 18, '#35f0e0', 9); if (feed) text(feed, 472, 6, '#f2ecd8', 9, 'right');
}
function label(s, v3, dy = 0, col) { const p = v3.clone().project(camera); text(s, Math.round((p.x + 1) / 2 * 480), Math.round((1 - p.y) / 2 * 270) + dy, col, 9, 'center'); }
function tracer(a, b, col = 0xfff0a0) { const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, d.length()), glow(col)); m.position.copy(a).add(d.clone().multiplyScalar(0.5)); m.lookAt(b); scene.add(m); }
function foe(A, col, hat, pose, weapon, x, z, face, flash) { const e = dude(col, hat, pose, weapon); e.position.set(x, A.h(x, z), z); e.lookAt(face.x, e.position.y, face.z); scene.add(e);
  if (flash) { e.updateMatrixWorld(true); const tip = e.userData.gun.localToWorld(new THREE.Vector3(0, 0.06, -e.userData.gun.userData.tip)); const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), glow(0xffe27a)); f.position.copy(tip); scene.add(f);
    const pl = new THREE.PointLight(0xffc860, 40, 9, 2); pl.position.copy(tip); scene.add(pl); return tip; } return e; }

// ---------- shots ----------
const seed = +(P.get('seed') || 0);
if (shot === 'night') {
  const A = arena(seed || 7, 'courtyard'); camera.position.set(0.6, 1.55, 17.2); camera.lookAt(-1.2, 2.3, 0); camera.rotation.z = -0.045;
  const tip = foe(A, 0xd4382a, 'antenna', 'slide', 'sidearm', -2.4, 13.4, camera.position, true); tracer(tip, new THREE.Vector3(-0.2, 1.4, 19));
  viewmodel('scatter'); gameHud({ hp: 64, ammo: '2 / 8', weapon: 'SCATTERCAN', you: 2, rival: 3, map: 'MAP 041  COLONNADE', twist: 'TWIST: NONE' });
} else if (shot === 'sun') {
  const A = arena(seed || 12, 'courtyard'); camera.position.set(-1.4, 1.6, 16.5); camera.lookAt(1.2, 3.0, 0);
  foe(A, 0x2f6fd0, 'pyramid', 'jump', 'scatter', 1.6, 12.2, camera.position).position.y += 1.1; foe(A, 0xe9b21e, 'bucket', 'run', 'sidearm', -3.2, 7.5, new THREE.Vector3(0, 0, 0));
  viewmodel('sidearm', true); gameHud({ hp: 100, ammo: '9 / 27', weapon: 'PIPSQUEAK', you: 1, rival: 0, map: 'MAP 112  TERRACES', twist: 'TWIST: LOW GRAVITY', feed: 'FREE FOR ALL  3 ALIVE' });
} else if (shot === 'moss') {
  const A = arena(seed || 21, 'courtyard'); camera.position.set(1.2, 1.75, 17); camera.lookAt(-0.8, 2.6, 0); camera.rotation.z = 0.03;
  foe(A, 0xe07a1c, 'horns', 'run', 'scatter', -2.2, 12.6, new THREE.Vector3(8, 0, 9));
  viewmodel('lance'); gameHud({ hp: 31, ammo: '1 / 2', weapon: 'ARC LANCE', you: 4, rival: 4, map: 'MAP 207  PUMP HALL', twist: 'TWIST: FLOODED', feed: 'MATCH POINT' });
} else if (shot === 'iso') {
  arena(seed || 3, P.get('recipe') || 'courtyard', { iso: true }); const s = 25; camera = new THREE.OrthographicCamera(-s * W / H, s * W / H, s, -s, 1, 400); camera.position.set(70, 70, 70); camera.lookAt(0, 2, 0);
  text(`${(P.get('recipe') || 'courtyard').toUpperCase()}  SEED ${seed}`, 8, 6, '#f2ecd8', 18);
} else if (shot === 'inter') {
  arena(seed || 33, 'pit', { iso: true }); camera = new THREE.PerspectiveCamera(48, W / H, 0.5, 500); camera.position.set(34, 30, 44); camera.lookAt(0, -6, 0);
  rect(0, 0, 480, 270, 'rgba(6,10,12,0.28)'); rect(24, 150, 190, 98, 'rgba(6,10,12,0.78)'); rect(24, 150, 190, 2, '#e9b21e');
  text('ROUND 4 GOES TO', 34, 156, '#f2ecd8', 9); text('MOTH', 34, 166, '#d4382a', 22);
  [['MOTH', 3, '#d4382a'], ['YOU', 2, '#e9b21e'], ['BRINE', 2, '#2f6fd0'], ['OKAPI', 0, '#e07a1c']].forEach(([n, s, c], i) => { text(n, 34, 196 + i * 12, c, 9); for (let k = 0; k < 5; k++) rect(90 + k * 9, 199 + i * 12, 7, 6, k < s ? c : 'rgba(255,255,255,0.14)'); });
  rect(266, 150, 190, 98, 'rgba(6,10,12,0.78)'); rect(266, 150, 190, 2, '#35f0e0'); text('NEXT UP IN 3', 276, 156, '#f2ecd8', 9); text('MAP 207', 276, 166, '#35f0e0', 22); text('PUMP HALL  /  PIT', 276, 196, '#f2ecd8', 9); text('TWIST: FLOODED', 276, 208, '#35f0e0', 9); text('WEAPONS: 3 ON MAP', 276, 220, '#f2ecd8', 9); text('POWER: ARC LANCE', 276, 232, '#f2ecd8', 9);
} else if (shot === 'lineup') {
  box(60, 1, 40, MAT.tile, 0, -1, 0); box(60, 14, 1, MAT.con, 0, 0, -5); box(60, 0.5, 1.4, MAT.acc1, 0, 4.2, -4.9);
  camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 100); camera.position.set(0, 1.6, 8.6); camera.lookAt(0, 1.1, 0); scene.fog.density = 0.004;
  const who = [[0xd4382a, 'antenna', 'MOTH', 'idle'], [0x2f6fd0, 'pyramid', 'BRINE', 'run'], [0xe9b21e, 'bucket', 'DUNE', 'idle'], [0xe07a1c, 'horns', 'OKAPI', 'jump']], lbl = [];
  who.forEach(([c, h, n, p], i) => { const d = dude(c, h, p, ['sidearm', 'scatter', 'sidearm', 'lance'][i]); d.position.set(-3.3 + i * 2.2, 0, 0); d.rotation.y = 0.3 - i * 0.2; scene.add(d); lbl.push([n, new THREE.Vector3(-3.3 + i * 2.2, 0, 0)]); });
  camera.updateMatrixWorld(); camera.updateProjectionMatrix(); rect(0, 0, 480, 22, 'rgba(6,10,12,0.85)'); rect(0, 240, 480, 30, 'rgba(6,10,12,0.85)'); lbl.forEach(([n, v], i) => { const p = v.clone().project(camera); text(n, Math.round((p.x + 1) / 2 * 480), 248, i < 4 ? '#f2ecd8' : '#35f0e0', 10, 'center'); }); text('CHARACTERS: SAME HITBOX, DIFFERENT HATS', 8, 4, '#f2ecd8', 10); text('PLACEHOLDERS', 472, 4, '#35f0e0', 10, 'right');
}

if (shot === 'weapons') {
  scene.background = new THREE.Color(0xb4ad9a); scene.fog.density = 0; box(30, 20, 0.5, flat(0xb4ad9a), 0, -10, -1.2); rect(0, 0, 150, 270, 'rgba(6,10,12,0.82)');
  camera = new THREE.PerspectiveCamera(20, W / H, 0.1, 100); camera.position.set(0, 0, 9.4); camera.lookAt(0, 0, 0);
  const key = new THREE.DirectionalLight(0xfff2dc, 3.4); key.position.set(-2, 4, 5); key.castShadow = true; scene.add(key); scene.add(new THREE.AmbientLight(0xa0b0d0, 2.4)); sun.intensity = 0;
  [['sidearm', 'PIPSQUEAK', 'SIDEARM  9 ROUNDS', 5.4, 1.2, 0.7], ['scatter', 'SCATTERCAN', 'CLOSE RANGE  2 SHELLS', 3.1, -0.05, 0.75], ['lance', 'ARC LANCE', 'POWER WEAPON  ONE HIT', 2.3, -1.1, 0.5]].forEach(([k, n, d, sc, y, x]) => {
    const w = gun(k); w.scale.setScalar(sc); w.rotation.set(0, -Math.PI / 2 + 0.28, 0); w.rotation.order = 'YXZ'; w.rotation.x = 0.0; w.position.set(x, y, 0); scene.add(w);
    camera.updateMatrixWorld(); const p = new THREE.Vector3(0, y, 0).project(camera), py = Math.round((1 - p.y) / 2 * 270); text(n, 10, py - 16, '#35f0e0', 14); text(d, 10, py + 2, '#f2ecd8', 9); });
  text('FIRST THREE WEAPONS', 10, 8, '#f2ecd8', 9); text('PLACEHOLDERS', 10, 252, '#f2ecd8', 9);
}

const rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
const post = new THREE.ShaderMaterial({ uniforms: { t: { value: rt.texture }, grade: { value: new THREE.Vector3(...M.grade) }, levels: { value: lo ? M.levels : M.levels * 4 }, amt: { value: lo ? 1 : 0.5 }, gam: { value: M.gam || 1 }, raw: { value: raw ? 1 : 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `uniform sampler2D t; uniform vec3 grade; uniform float levels; uniform float raw; uniform float gam; uniform float amt; varying vec2 vUv;
    const float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
    void main(){ vec3 c=texture2D(t,vUv).rgb; c=pow(clamp(c,0.,1.),vec3(1./2.2));
      if(raw<0.5){ c=pow(c,vec3(gam)); c*=grade; c=mix(c,smoothstep(0.,1.,c),0.55); float v=distance(vUv,vec2(.5)); c*=1.-v*v*0.4;
        ivec2 p=ivec2(gl_FragCoord.xy); float d=(m[(p.x&3)+(p.y&3)*4]/16.-0.5)*amt; c=floor(c*levels+d+0.5)/levels; }
      gl_FragColor=vec4(c,1.); }` });
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post), qs = new THREE.Scene(), qc = new THREE.Camera(); qs.add(quad);
renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera); renderer.clearDepth(); if (vm.children.length > 2) renderer.render(vm, vmCam);
renderer.setRenderTarget(null); renderer.clear(); renderer.render(qs, qc);
if (raw) hud.style.display = 'none';
document.title = 'done';
