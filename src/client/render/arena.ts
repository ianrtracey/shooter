/**
 * Builds the three.js scene content for a generated map with its mood: merged
 * box geometry per surface material (color, normal and roughness maps plus
 * baked ambient occlusion), a shader sky with sun, clouds and stars, image-based
 * lighting rendered from that sky, a shadow-casting sun and, for moods that ask
 * for them, lamps on the perimeter walls.
 */
import * as THREE from 'three';
import { gfx } from './retro';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapBox, SurfaceMat } from '../../shared/mapgen';
import { MOOD_BY_ID } from '../../shared/content/moods';
import type { MoodDef } from '../../shared/content/mood';
import { makeTextureSet, type TexKind, type TexSet } from './textures';
import { applyAO, bakeAO } from './ao';
import { rimColor } from './models';

export interface Arena { group: THREE.Group; mood: MoodDef; sky: THREE.Mesh; dispose(): void }

function boxGeometry(b: MapBox, s: number) {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0;
  const g = new THREE.BoxGeometry(w, h, d);
  // world-anchored UVs (s = texture tiles per meter), so neighboring boxes line up
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, cz = (b.z0 + b.z1) / 2;
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i, x = pos.getX(k) + cx, y = pos.getY(k) + cy, z = pos.getZ(k) + cz;
    // faces: +x, -x, +y, -y, +z, -z
    if (f < 2) uv.setXY(k, (f === 0 ? -z : z) * s, y * s);
    else if (f < 4) uv.setXY(k, x * s, (f === 2 ? -z : z) * s);
    else uv.setXY(k, (f === 4 ? x : -x) * s, y * s);
  }
  g.translate(cx, cy, cz);
  return g;
}

const SKY_FRAG = `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 glowCol;
  uniform float sunDisc; uniform float clouds; uniform float stars; uniform float time; varying vec3 vDir;
  float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float hash2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=0.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
  void main(){
    vec3 d=normalize(vDir);
    float y=d.y;
    vec3 col=mix(horizon, top, pow(clamp(y,0.,1.),0.5));
    if(y<0.) col=mix(horizon, bottom, smoothstep(0.,-0.2,y));
    float s=max(dot(d,sunDir),0.);
    col+=glowCol*(pow(s,6.)*0.18+pow(s,48.)*0.5)*max(sunDisc,0.3);
    if(stars>0.){
      vec3 p=d*180.; vec3 c=floor(p); float h=hash(c);
      float st=step(0.997,h)*smoothstep(0.5,0.1,length(fract(p)-0.5));
      col+=vec3(0.9,0.95,1.)*st*stars*smoothstep(0.,0.3,y)*(0.6+0.4*sin(time*2.+h*60.))*3.;
    }
    if(y>0.){
      vec2 uv=d.xz/(y+0.12)*0.9+vec2(time*0.006,time*0.002);
      float c=fbm(uv*1.4);
      float cover=smoothstep(1.-clouds-0.15,1.-clouds+0.45,c)*smoothstep(0.,0.2,y);
      float lit=0.65+0.35*smoothstep(0.,1.,s)+0.25*fbm(uv*3.1+3.);
      vec3 cc=mix(horizon, vec3(1.), 0.55)*lit;
      col=mix(col, cc*mix(1.,0.35,stars), cover*0.85);
    }
    col+=sunCol*smoothstep(0.99965,0.9998,s)*40.*sunDisc;
    gl_FragColor=vec4(col,1.);
  }`;

function makeSky(mood: MoodDef) {
  const lin = (c: string) => new THREE.Color(c);
  const sk = mood.sky ?? {};
  const dir = new THREE.Vector3(...mood.sun[2]).normalize();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: lin(mood.skyTop) }, horizon: { value: lin(sk.horizon ?? mood.skyBottom) }, bottom: { value: lin(mood.skyBottom).multiplyScalar(0.6) },
      sunDir: { value: dir }, sunCol: { value: new THREE.Color(mood.sun[0]) }, glowCol: { value: lin(sk.glow ?? '#ffffff') },
      sunDisc: { value: sk.sunDisc ?? 1 }, clouds: { value: sk.clouds ?? 0.3 }, stars: { value: sk.stars ?? 0 }, time: { value: 0 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
    fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

const KIND: Record<SurfaceMat, [TexKind, number, number, number]> = {
  // texture kind, seed, roughness, metalness
  floor: ['tile', 3, 0.85, 0], wall: ['concrete', 1, 1, 0], wall2: ['concrete', 2, 1, 0], metal: ['metal', 4, 0.7, 0.45],
  accent1: ['paint', 5, 0.75, 0], accent2: ['paint', 6, 0.75, 0], crate: ['crate', 7, 0.95, 0],
};

export function buildArena(map: GameMap, scene: THREE.Scene): Arena {
  const mood = MOOD_BY_ID[map.mood];
  const P = mood.palette;
  const color: Record<SurfaceMat, string> = { floor: P.floor, wall: P.wall, wall2: P.wall2, metal: P.metal, accent1: P.accent1, accent2: P.accent2, crate: '#8a6a3e' };
  const ao = bakeAO(map.boxes);
  const sets: TexSet[] = [];
  const mats = {} as Record<SurfaceMat, THREE.MeshStandardMaterial>;
  for (const k of Object.keys(KIND) as SurfaceMat[]) {
    const [kind, seed, roughness, metalness] = KIND[k];
    const set = makeTextureSet(kind, color[k], seed, k === 'floor' ? 0.8 : 1);
    sets.push(set);
    const detail = gfx.detailMaps ? { normalMap: set.normalMap, roughnessMap: set.roughnessMap } : {};
    const m = new THREE.MeshStandardMaterial({ map: set.map, ...detail, roughness, metalness });
    applyAO(m, ao);
    mats[k] = m;
  }
  const group = new THREE.Group();
  const byMat = new Map<SurfaceMat, THREE.BufferGeometry[]>();
  for (const b of map.boxes) {
    if (!byMat.has(b.mat)) byMat.set(b.mat, []);
    byMat.get(b.mat)!.push(boxGeometry(b, b.mat === 'wall' || b.mat === 'wall2' ? 0.25 : b.mat === 'crate' ? 0.75 : 0.5));
  }
  for (const [m, geos] of byMat) {
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, mats[m]);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // sky, fog, image-based light from the sky
  rimColor.value.set(mood.sky?.glow ?? '#ffffff').multiplyScalar(mood.sky?.stars ? 0.3 : 0.12);
  const sky = makeSky(mood);
  group.add(sky);
  scene.background = null;
  scene.fog = new THREE.FogExp2(mood.fog, mood.fogDensity);
  let envRT: THREE.WebGLRenderTarget | null = null;
  scene.environment = null;
  if (gfx.renderer && gfx.ibl) {
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(sky.geometry, sky.material));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(250, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.floor).multiplyScalar(mood.ambient[1] * 0.35), side: THREE.DoubleSide }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -3;
    envScene.add(ground);
    const pmrem = new THREE.PMREMGenerator(gfx.renderer);
    envRT = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    pmrem.dispose();
    ground.geometry.dispose(); (ground.material as THREE.Material).dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = mood.envIntensity ?? 0.7;
  }
  group.add(new THREE.HemisphereLight(mood.ambient[0], new THREE.Color(P.floor).multiplyScalar(0.5), mood.ambient[1] * (envRT ? 1 : 1.0 + (mood.envIntensity ?? 0.7) * 1.4)));
  const sun = new THREE.DirectionalLight(mood.sun[0], mood.sun[1]);
  sun.position.set(...mood.sun[2]).normalize().multiplyScalar(60);
  sun.castShadow = true;
  const half = map.size / 2 + 4;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 160 });
  sun.shadow.mapSize.set(gfx.shadowSize, gfx.shadowSize);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2.5;
  group.add(sun);

  // perimeter lamps: emissive fixtures everywhere, a few real point lights on desktop tiers
  const lampGeos: THREE.BufferGeometry[] = [], housingGeos: THREE.BufferGeometry[] = [];
  let lampMat: THREE.MeshBasicMaterial | null = null, housingMat: THREE.MeshStandardMaterial | null = null;
  if (mood.lamps) {
    const [lc, li] = mood.lamps;
    const hs = map.size / 2, y = 6.2, step = 8;
    let lights = 0;
    for (let side = 0; side < 4; side++) {
      for (let a = -hs + step / 2; a < hs; a += step) {
        // side 0: z = -hs wall facing +z, 1: z = +hs, 2: x = -hs, 3: x = +hs
        const nx = side === 2 ? 1 : side === 3 ? -1 : 0, nz = side === 0 ? 1 : side === 1 ? -1 : 0;
        const x = nx ? -nx * hs : a, z = nz ? -nz * hs : a;
        const along = nx ? [0.12, 0.08, 1.1] : [1.1, 0.08, 0.12];
        const panel = new THREE.BoxGeometry(along[0], along[1], along[2]); panel.translate(x + nx * 0.12, y - 0.05, z + nz * 0.12); lampGeos.push(panel);
        const housing = new THREE.BoxGeometry(nx ? 0.26 : 1.25, 0.16, nx ? 1.25 : 0.26); housing.translate(x + nx * 0.13, y + 0.04, z + nz * 0.13); housingGeos.push(housing);
        const middle = Math.abs(a) < step / 2 + 0.01 || (Math.abs(a - step / 2) < 0.01);
        if (gfx.lamps && middle && lights < 4) {
          const pl = new THREE.PointLight(lc, li, 20, 1.8);
          pl.position.set(x + nx * 0.9, y - 0.6, z + nz * 0.9);
          group.add(pl); lights++;
        }
      }
    }
    lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(lc).multiplyScalar(6) });
    housingMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.5, metalness: 0.6 });
    const lm = new THREE.Mesh(mergeGeometries(lampGeos), lampMat);
    const hm = new THREE.Mesh(mergeGeometries(housingGeos), housingMat);
    hm.castShadow = true;
    lampGeos.forEach((g) => g.dispose()); housingGeos.forEach((g) => g.dispose());
    group.add(lm, hm);
  }
  scene.add(group);

  return {
    group, mood, sky,
    dispose() {
      scene.remove(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
      Object.values(mats).forEach((m) => m.dispose());
      sets.forEach((s) => s.dispose());
      ao.tex.dispose();
      (sky.material as THREE.Material).dispose();
      lampMat?.dispose(); housingMat?.dispose();
      if (envRT) { envRT.dispose(); if (scene.environment === envRT.texture) scene.environment = null; }
      sun.shadow.map?.dispose();
    },
  };
}
