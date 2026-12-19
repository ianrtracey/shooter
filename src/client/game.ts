/**
 * Client game: local prediction of your own player, interpolation of everyone
 * else, rendering, weapon feel (recoil, aim down sights, effects) and HUD.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { World } from '../shared/world';
import { generateMap, type GameMap } from '../shared/mapgen';
import { stepBody, eyeHeight } from '../shared/movement';
import { stepWeapon, rayPlayer, moveParams, shotSpread, shotDirs, shotSeed, type ShotInfo } from '../shared/combat';
import { WEAPON_BY_ID } from '../shared/content/weapons';
import { CHARACTERS } from '../shared/content/characters';
import { TWIST_BY_ID } from '../shared/content/twists';
import { RECIPE_BY_ID } from '../shared/content/recipes';
import { MOOD_BY_ID } from '../shared/content/moods';
import { MOVE } from '../shared/content/movement';
import { dirFromAngles, lerp, lerpAngle, rng } from '../shared/math';
import { DT, MAX_HP, defaultParams, emptyInput, newBody, type Body, type Held, type Input, type SimParams } from '../shared/types';
import type { GameEvent, MatchSnap, PlayerSnap, RosterEntry, ServerMsg } from '../shared/protocol';
import type { WeaponDef, HookCtx } from '../shared/content/weapon';
import { RetroRenderer } from './render/retro';
import { buildArena, type Arena } from './render/arena';
import { buildCharacter, buildGun, resolveMat, type CharacterRig } from './render/models';
import { Controls, settings, isTouch } from './input';
import { TouchControls } from './touch';
import { initAudio, play, gunshot, impact, whiz, shells, footstep, mechanism, updateLoops, type Surface, type Gait, type MechSound } from './audio';
import { Hud } from './hud';

const $menuOpen = () => document.getElementById('menu')?.hidden === false;
const INTERP_TICKS = 6; // render other players 100 ms in the past
const CHARACTER = CHARACTERS[0];
const STEP_DIST = 2.4; // meters between footsteps at run speed
const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Reload choreography, keyed to reload progress 0..1. Each style lists its sound cues;
 * the viewmodel pose for any moment comes from reloadPose().
 */
const RELOAD_CUES: Record<'mag' | 'shells' | 'cell', { at: number; s: MechSound; emptyOnly?: boolean; kick?: number }[]> = {
  mag: [{ at: 0.16, s: 'magOut' }, { at: 0.6, s: 'magIn', kick: 1 }, { at: 0.8, s: 'slideRelease', emptyOnly: true, kick: 0.7 }],
  shells: [{ at: 0.62, s: 'shellIn', kick: 0.5 }],
  cell: [{ at: 0.16, s: 'cellOut' }, { at: 0.58, s: 'cellIn', kick: 1 }, { at: 0.66, s: 'charge' }],
};
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const DEG = Math.PI / 180;

/** Damped spring step (semi-implicit Euler). */
const spring = (x: number, v: number, stiff: number, damp: number, dt: number): [number, number] => { v += (-x * stiff - v * damp) * dt; return [x + v * dt, v]; };
/** Run a stiff spring update in small steps so long frames stay stable. */
function substep(dt: number, fn: (h: number) => void) { const n = Math.max(1, Math.ceil(dt / 0.004)); for (let i = 0; i < n; i++) fn(dt / n); }

interface Remote { rig: CharacterRig; gunId: string | null; gun: THREE.Object3D | null; phase: number; color: number; hat: string; flash: THREE.Object3D; stepAcc: number; lastPos: THREE.Vector3; hitT: number; flinch: number }
interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; max: number; gravity: number; shrink: boolean }
interface Decal { mesh: THREE.Mesh; age: number }
interface Streak { mesh: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; dist: number; travelled: number; speed: number; len: number }

export class Game {
  private retro: RetroRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 400);
  private vmScene = new THREE.Scene();
  private vmCam = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10);
  private vmLight = new THREE.DirectionalLight(0xffffff, 2);
  private vmHemi = new THREE.HemisphereLight(0xffffff, 0x333333, 1.6);
  private vmFlashLight = new THREE.PointLight(0xffc870, 0, 2, 2);
  private worldFlash = new THREE.PointLight(0xffc870, 0, 12, 2);
  private controls: Controls;
  private hud: Hud;
  private touch: TouchControls | null = null;

  id = 0;
  private map: GameMap | null = null;
  private world = new World([]);
  private arena: Arena | null = null;
  private params: SimParams = defaultParams();

  private body: Body = newBody();
  private prev: Body = newBody();
  private held: Held | null = null;
  private alive = false;
  private life = 0;
  private hp = MAX_HP;
  private seq = 0;
  private pending: Input[] = [];
  private offset = new THREE.Vector3(); // visual-only correction after reconciliation
  private stepSmooth = 0; // visual-only smoothing of step-ups

  private snaps: { tick: number; players: Map<number, PlayerSnap> }[] = [];
  private clockTick = 0;
  private clockSynced = false;
  private remotes = new Map<number, Remote>();
  private pickups = new Map<number, THREE.Group>();
  roster: RosterEntry[] = [];
  match: MatchSnap = { phase: 'warmup', timer: 0, round: 0, seed: 0, target: 5, winner: null };

  // feel state
  private particles: Particle[] = [];
  private streaks: Streak[] = [];
  private viewmodel: THREE.Group | null = null;
  private viewGun: string | null = null;
  private vmFlash: THREE.Group;
  private equipT = 0;
  /** Viewmodel recoil springs (slightly underdamped so the gun snaps back with a little overshoot). */
  private kick = { z: 0, vz: 0, rx: 0, vrx: 0, roll: 0, vroll: 0, y: 0, vy: 0 };
  private shake = new THREE.Vector2(); // visual-only view punch on top of the real recoil
  private shakeV = new THREE.Vector2();
  private recoilVis = new THREE.Vector2(); // smoothed copy of the simulated recoil offset (pitch, yaw)
  private fovPunch = 0;
  private vmParticles: Particle[] = [];
  private decals: Decal[] = [];
  private bloom = 0; // crosshair spread from firing
  private bob = 0;
  private sway = new THREE.Vector2();
  private swayPos = new THREE.Vector2();
  private landKick = 0;
  private aim = 0; // 0 hip .. 1 aimed
  private fovKick = 0;
  private roll = 0;
  private stepAcc = 0;
  private cycleT = 9; // seconds since your last shot (drives slide / bolt / pump animation)
  private reloadP = -1; // reload progress last frame, for firing sound cues once
  private wasReloading = false;
  private wasAiming = false;
  private pumpPending = false;
  private hurtFlash = 0;
  private acc = 0;
  private last = performance.now();
  private lastPhase = '';
  private lastCountdown = -1;
  private spectate = 0;
  private running = true;
  private lastStrafe = 0;
  /** Dev only: pin the camera (used by screenshot scripts). */
  debugCam: { pos: [number, number, number]; look: [number, number, number] } | null = null;

  constructor(private canvas: HTMLCanvasElement, private ws: WebSocket, public room: string) {
    this.retro = new RetroRenderer(canvas);
    this.controls = new Controls(canvas);
    this.hud = new Hud(room);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera, this.worldFlash);
    // viewmodel lighting: mood key light + studio reflections so metal reads as metal
    const pmrem = new THREE.PMREMGenerator(this.retro.renderer);
    this.vmScene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.vmScene.environmentIntensity = 0.35;
    this.vmScene.add(this.vmLight, this.vmHemi);
    this.vmLight.position.set(-1, 1.2, 1);
    this.vmFlash = this.makeFlash(0.07);
    this.vmFlash.visible = false;
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    this.resize();
    this.controls.onLockChange = (locked) => { this.hud.setLocked(locked); if (locked) initAudio(); };
    if (isTouch) {
      this.touch = new TouchControls(this.controls);
      this.controls.setTouchActive(true);
    } else canvas.addEventListener('click', () => { if (!this.controls.locked) this.controls.lock(); });
    this.hud.onSettings = () => this.applySettings();
    ws.addEventListener('message', (e) => this.onMessage(JSON.parse(e.data) as ServerMsg));
    requestAnimationFrame((t) => this.frame(t));
  }

  stop() { this.running = false; }

  applySettings() {
    const before = this.retro.mode;
    this.retro.setQuality(settings.quality);
    if (before !== this.retro.mode && this.map) { const s = this.map.seed; this.map = null; this.loadMap(s); }
    this.resize();
  }

  private resize() {
    const w = window.innerWidth, h = window.visualViewport?.height ? Math.min(window.innerHeight, Math.round(window.visualViewport.height)) : window.innerHeight;
    this.retro.resize(w, h);
    this.camera.aspect = this.vmCam.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ network
  private onMessage(msg: ServerMsg) {
    if (msg.t === 'welcome') { this.id = msg.id; this.clockTick = msg.tick; return; }
    if (msg.t === 'full') { this.hud.center('ROOM IS FULL', 'max 8 players'); return; }
    if (msg.t !== 'snap') return;

    if (!this.clockSynced || Math.abs(this.clockTick - msg.tick) > 20) { this.clockTick = msg.tick; this.clockSynced = true; }
    else this.clockTick += (msg.tick - this.clockTick) * 0.05;

    this.roster = msg.roster;
    this.match = msg.match;
    if (!this.map || this.map.seed !== msg.match.seed) this.loadMap(msg.match.seed);

    this.snaps.push({ tick: msg.tick, players: new Map(msg.players.map((p) => [p.id, p])) });
    while (this.snaps.length > 30) this.snaps.shift();

    this.reconcile(msg.you);
    this.syncPickups(msg.pickups);
    for (const e of msg.ev) this.onEvent(e);
  }

  /**
   * Server reconciliation: rewind to the server's state for the last input it
   * processed, then replay the inputs it has not seen yet. The simulation is
   * deterministic so this normally lands exactly where we already were; any
   * difference is folded into a visual offset that decays, so the camera never pops.
   */
  private reconcile(you: Extract<ServerMsg, { t: 'snap' }>['you']) {
    const bx = this.body.x, by = this.body.y, bz = this.body.z;
    const wasHeld = this.held?.id;
    this.body = { ...you.body };
    this.held = you.held ? { ...you.held } : null;
    this.alive = you.alive;
    if (you.hp < this.hp && you.alive) this.hurtFlash = Math.min(1, this.hurtFlash + (this.hp - you.hp) / 50);
    this.hp = you.hp;
    this.pending = this.pending.filter((i) => i.seq > you.ack);
    for (const inp of this.pending) this.simulate(inp, false);
    if (you.life !== this.life) {
      // fresh spawn: face the spawn direction, drop stale inputs, no smoothing
      this.life = you.life;
      this.controls.yaw = you.spawnYaw; this.controls.pitch = 0;
      if (this.touch) this.controls.mouse.delete(2); // aim is a toggle on touch: start each life unaimed
      this.pending = [];
      this.prev = { ...this.body };
      this.offset.set(0, 0, 0);
      this.stepSmooth = 0;
      return;
    }
    if (this.held && this.held.id !== wasHeld) this.equipT = WEAPON_BY_ID[this.held.id]?.handling.equip ?? 0.3;
    const dx = bx - this.body.x, dy = by - this.body.y, dz = bz - this.body.z;
    if (dx * dx + dy * dy + dz * dz > 4) { this.offset.set(0, 0, 0); this.prev = { ...this.body }; return; }
    if (dx || dy || dz) {
      this.offset.x += dx; this.offset.y += dy; this.offset.z += dz;
      this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz;
    }
  }

  // ------------------------------------------------------------------ simulation
  private sample(): Input {
    const c = this.controls, k = (...a: string[]) => c.key(...a);
    const inp = emptyInput(++this.seq);
    inp.mx = Math.max(-1, Math.min(1, (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + c.moveX));
    inp.mz = Math.max(-1, Math.min(1, (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0) + c.moveY));
    inp.yaw = c.yaw; inp.pitch = c.pitch;
    inp.jump = k('Space');
    inp.crouch = k('KeyC', 'ControlLeft', 'ShiftRight');
    inp.sprint = (k('ShiftLeft') || c.touchSprint) && !c.mouse.has(2);
    inp.fire = c.mouse.has(0);
    inp.alt = c.mouse.has(2) && !!this.held;
    inp.reload = k('KeyR');
    inp.use = k('KeyE', 'KeyF');
    inp.view = Math.max(0, this.clockTick - INTERP_TICKS);
    this.lastStrafe = inp.mx;
    return inp;
  }

  private simulate(raw: Input, live: boolean) {
    if (!this.alive || !this.map) return;
    const inp = this.match.phase === 'countdown' ? { ...raw, mx: 0, mz: 0, jump: false, fire: false, use: false } : raw;
    const def = this.held ? WEAPON_BY_ID[this.held.id] : null;
    const wasGround = this.body.onGround, y0 = this.body.y, x0 = this.body.x, z0 = this.body.z;
    const ev = stepBody(this.body, inp, this.world, moveParams(this.params, def, inp), DT);
    if (live) {
      if (ev.jumped) play('jump');
      if (ev.landed) { play('land', 0, 0, ev.landed / 10); this.landKick = Math.min(1, ev.landed / 18); this.stepAcc = 0; }
      if (ev.slid) play('slide');
      // smooth small step-ups so the camera glides instead of snapping
      const dy = this.body.y - y0;
      if (wasGround && this.body.onGround && dy > 0.02 && dy <= MOVE.stepHeight + 0.01) this.stepSmooth -= dy;
      // footsteps
      if (this.body.onGround && this.body.slideT <= 0) {
        this.stepAcc += Math.hypot(this.body.x - x0, this.body.z - z0);
        const g = this.gait(Math.hypot(this.body.vx, this.body.vz), this.body.crouched);
        const stride = { walk: 1.7, run: STEP_DIST, sprint: 3.0, crouch: 1.5 }[g];
        if (this.stepAcc > stride) { this.stepAcc = 0; footstep(this.surfaceAt(this.body.x, this.body.y, this.body.z), g, 0, 0, 0.8); }
      }
    }
    if (this.held && def) {
      const before = this.held.reloadT;
      const shot = stepWeapon(this.held, inp, def, DT);
      if (shot.fired) {
        const self: HookCtx = {
          knockback() {},
          selfKnockback: (d, s) => { this.body.vx += d.x * s; this.body.vz += d.z * s; if (!this.body.onGround) this.body.vy += d.y * s; },
        };
        def.hooks?.onFire?.(self, dirFromAngles(inp.yaw, inp.pitch));
        if (live) this.localFire(def, inp, shot);
      } else if (live && inp.fire && !this.held.fireHeld && this.held.mag === 0 && this.held.reloadT <= 0) play('empty');
      void before;
    }
  }

  private localFire(def: WeaponDef, inp: Input, shot: ShotInfo) {
    const left = this.held?.mag ?? 0, lowAt = Math.max(2, Math.ceil(def.ammo.mag * 0.2));
    gunshot(def.sfx, 0, 0, def.ammo.mag > 3 && left < lowAt ? 1 - left / lowAt : 0);
    this.cycleT = 0;
    this.pumpPending = def.ammo.style === 'shells';
    // the real recoil lives in the shared sim (held.rp / held.ry, bullets follow it); this is the cosmetic punch on top
    const kick = def.handling.kick * (inp.alt ? 0.65 : 1);
    const r = def.handling.recoil;
    this.shakeV.x += (0.9 + r * 0.35) * kick * (0.85 + Math.random() * 0.3) * DEG * 40;
    this.shakeV.y += (Math.random() - 0.5) * 0.6 * kick * DEG * 40;
    this.fovPunch += (0.6 + r * 0.25) * kick;
    const k = this.kick;
    k.vz += (1.6 + r * 0.35) * kick;
    k.vrx += (5 + r * 2.2) * kick;
    k.vy += (0.35 + r * 0.1) * kick;
    k.vroll += (Math.random() - 0.5) * (2 + r) * kick;
    this.bloom = Math.min(1, this.bloom + r / 6 + 0.1);
    this.vmFlash.visible = true;
    this.vmFlash.userData.t = 0.04;
    this.vmFlash.rotation.z = Math.random() * Math.PI;
    this.vmFlash.scale.setScalar(0.85 + Math.random() * 0.4);
    this.vmFlashLight.intensity = 9;
    if (!def.sfx.zap) { this.ejectShell(def); shells(); }

    const eye = new THREE.Vector3(this.body.x, this.body.y + eyeHeight(this.body), this.body.z);
    const yaw = inp.yaw + shot.ry, pitch = inp.pitch + shot.rp;
    const aimDir = dirFromAngles(yaw, pitch);
    this.worldFlash.position.set(eye.x + aimDir.x * 0.8, eye.y + aimDir.y * 0.8, eye.z + aimDir.z * 0.8);
    this.worldFlash.intensity = 26;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const remotes = this.interpolated();
    // same seed and spread as the server, so predicted tracers land where the real bullets do
    const dirs = shotDirs(def, yaw, pitch, rng(shotSeed(this.id, inp.seq)), shotSpread(def, inp, this.body, shot.shots));
    const muzzle0 = eye.clone().addScaledVector(right, inp.alt ? 0.02 : 0.14).addScaledVector(UP, inp.alt ? -0.06 : -0.12).addScaledVector(new THREE.Vector3(aimDir.x, aimDir.y, aimDir.z), 0.7);
    this.smoke(muzzle0, new THREE.Vector3(aimDir.x, aimDir.y, aimDir.z), def.fire.pellets > 1 ? 2 : 1);
    dirs.forEach((d, i) => {
      let t = this.world.raycast(eye, d, def.fire.range), hitPlayer: number | null = null;
      for (const [id, s] of remotes) {
        if (id === this.id || !s.alive) continue;
        const hit = rayPlayer(eye, d, s.x, s.y, s.z, s.cr ? MOVE.crouchHeight : MOVE.standHeight);
        if (hit && hit.t < t) { t = hit.t; hitPlayer = id; }
      }
      const dir = new THREE.Vector3(d.x, d.y, d.z);
      const end = eye.clone().addScaledVector(dir, t);
      this.streak(muzzle0, end, def.tracer, i === 0 || def.fire.pellets <= 2 ? 1 : 0.5);
      if (t < def.fire.range) {
        if (hitPlayer !== null) this.bloodPuff(end, this.roster.find((r) => r.id === hitPlayer)?.color ?? 0xaa2020);
        else this.worldImpact(end, dir, def.tracer, i < 3);
      }
    });
  }

  /** Bullet hole, sparks, dust and a thwack where a bullet meets the world. */
  private worldImpact(p: THREE.Vector3, dir: THREE.Vector3, color: number, sound: boolean) {
    const n = this.surfaceNormal(p, dir);
    this.sparks(p, n, color);
    this.decal(p, n);
    if (sound) {
      const dx = p.x - this.camera.position.x, dz = p.z - this.camera.position.z, dist = Math.hypot(dx, dz), ry = this.camera.rotation.y;
      impact(dist, dist > 0.1 ? (dx * Math.cos(ry) - dz * Math.sin(ry)) / dist : 0, this.surfaceAt(p.x - n.x * 0.05, p.y - n.y * 0.05, p.z - n.z * 0.05, true));
    }
  }

  /** Face normal of the map box a bullet hit (maps are all boxes). */
  private surfaceNormal(p: THREE.Vector3, dir: THREE.Vector3) {
    let best = Infinity; const n = dir.clone().negate();
    for (const b of this.world.boxes) {
      if (p.x < b.x0 - 0.02 || p.x > b.x1 + 0.02 || p.y < b.y0 - 0.02 || p.y > b.y1 + 0.02 || p.z < b.z0 - 0.02 || p.z > b.z1 + 0.02) continue;
      const faces: [number, number, number, number][] = [
        [Math.abs(p.x - b.x0), -1, 0, 0], [Math.abs(p.x - b.x1), 1, 0, 0],
        [Math.abs(p.y - b.y0), 0, -1, 0], [Math.abs(p.y - b.y1), 0, 1, 0],
        [Math.abs(p.z - b.z0), 0, 0, -1], [Math.abs(p.z - b.z1), 0, 0, 1],
      ];
      for (const [dd, x, y, z] of faces) if (dd < best && x * dir.x + y * dir.y + z * dir.z < 0) { best = dd; n.set(x, y, z); }
    }
    return n;
  }

  private static holeMat: THREE.MeshBasicMaterial | null = null;
  private static holeGeo = new THREE.PlaneGeometry(1, 1);
  private decal(p: THREE.Vector3, n: THREE.Vector3) {
    if (!Game.holeMat) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(8,6,5,1)'); grad.addColorStop(0.22, 'rgba(12,10,8,0.95)'); grad.addColorStop(0.32, 'rgba(40,34,28,0.55)'); grad.addColorStop(1, 'rgba(60,50,40,0)');
      g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      Game.holeMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    }
    const m = new THREE.Mesh(Game.holeGeo, Game.holeMat);
    const s = 0.1 + Math.random() * 0.05;
    m.scale.set(s, s, 1);
    m.position.copy(p).addScaledVector(n, 0.004);
    m.quaternion.setFromUnitVectors(FWD, n);
    m.rotateZ(Math.random() * Math.PI * 2);
    this.scene.add(m);
    this.decals.push({ mesh: m, age: 0 });
    if (this.decals.length > 120) { const old = this.decals.shift()!; this.scene.remove(old.mesh); }
  }

  /** A brass casing flying out of the ejection port (lives in viewmodel space). */
  private static shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.024, 8);
  private static shellMat: THREE.MeshStandardMaterial | null = null;
  private ejectShell(def: WeaponDef) {
    if (!this.viewmodel) return;
    Game.shellMat ??= new THREE.MeshStandardMaterial({ color: 0xc9973a, metalness: 0.9, roughness: 0.3 });
    const m = new THREE.Mesh(Game.shellGeo, Game.shellMat);
    const gun = (this.viewmodel.userData.pivot as THREE.Group).children[0];
    gun.updateMatrixWorld(true);
    const port = gun.localToWorld(new THREE.Vector3(0.03, 0.06, -def.view.tip * 0.25));
    m.position.copy(port);
    m.rotation.set(Math.random() * 3, 0, Math.PI / 2);
    this.vmScene.add(m);
    const vel = new THREE.Vector3(1.1 + Math.random() * 0.5, 1.0 + Math.random() * 0.5, 0.25 + Math.random() * 0.3);
    this.vmParticles.push({ mesh: m, vel, life: 0.55, max: 0.55, gravity: 7, shrink: false });
  }

  /** A short-lived puff of muzzle smoke. */
  private smoke(p: THREE.Vector3, dir: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xc8c4bc, transparent: true, opacity: 0.22, depthWrite: false }));
      m.position.copy(p).addScaledVector(dir, 0.15 + Math.random() * 0.2);
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: dir.clone().multiplyScalar(1.2 + Math.random()).add(new THREE.Vector3(0, 0.5, 0)), life: 0.5, max: 0.5, gravity: -0.6, shrink: true });
    }
  }

  // ------------------------------------------------------------------ events
  private spatial(id: number) {
    const s = this.latest(id);
    if (!s) return { dist: 20, pan: 0 };
    const dx = s.x - this.camera.position.x, dz = s.z - this.camera.position.z;
    const dist = Math.hypot(dx, dz);
    const ry = this.camera.rotation.y;
    return { dist, pan: dist > 0.1 ? (dx * Math.cos(ry) - dz * Math.sin(ry)) / dist : 0 };
  }

  private onEvent(e: GameEvent) {
    const me = this.id;
    if (e.e === 'shot' && e.by !== me) {
      const def = WEAPON_BY_ID[e.w];
      const sp = this.spatial(e.by);
      if (def) gunshot(def.sfx, sp.dist, sp.pan);
      const r = this.remotes.get(e.by);
      let o = new THREE.Vector3(e.o[0], e.o[1] - 0.15, e.o[2]);
      if (r?.gun) { r.gun.updateMatrixWorld(true); o = r.gun.localToWorld(new THREE.Vector3(0, 0.05, -(r.gun.userData.tip as number))); }
      let whizzed = false;
      const cam = this.camera.position;
      e.ends.forEach((end, i) => {
        const p = new THREE.Vector3(end[0], end[1], end[2]);
        this.streak(o, p, def?.tracer ?? 0xfff0a0, 0.8);
        const dir = p.clone().sub(o).normalize();
        const hitsPlayer = [...this.interpolated().values()].some((s) => s.alive && s.id !== e.by && Math.hypot(s.x - p.x, s.z - p.z) < 0.6 && p.y > s.y - 0.1 && p.y < s.y + 2);
        if (!hitsPlayer) this.worldImpact(p, dir, def?.tracer ?? 0xfff0a0, i < 2 && sp.dist < 60);
        // near miss: the bullet passed close to our head
        if (!whizzed && this.alive) {
          const along = cam.clone().sub(o).dot(dir), seg = p.distanceTo(o);
          if (along > 2 && along < seg) {
            const miss = o.clone().addScaledVector(dir, along).distanceTo(cam);
            if (miss < 2.2) {
              whizzed = true;
              const rel = o.clone().addScaledVector(dir, along).sub(cam), ry = this.camera.rotation.y;
              whiz(Math.max(-1, Math.min(1, (rel.x * Math.cos(ry) - rel.z * Math.sin(ry)) / Math.max(0.3, miss))), 1 - miss / 2.2);
            }
          }
        }
      });
      if (r) { r.flash.visible = true; r.flash.userData.t = 0.05; r.flash.rotation.z = Math.random() * 3; }
    } else if (e.e === 'hit') {
      if (e.by === me) { play(e.head ? 'head' : 'hit'); this.hud.hitmarker(e.head ? 'head' : 'body'); }
      const victim = this.remotes.get(e.to);
      if (victim) { victim.hitT = 1; victim.flinch = Math.min(1, victim.flinch + e.dmg / 40); }
      if (e.to === me) {
        play('hurt');
        this.shakeV.x += 1.2 * DEG * 40; this.shakeV.y += (Math.random() - 0.5) * 2.4 * DEG * 40;
        const s = this.latest(e.by);
        if (s) {
          // angle of the attacker relative to where we look (0 = in front, clockwise positive)
          const ang = Math.atan2(s.x - this.body.x, s.z - this.body.z);
          const facing = Math.atan2(-Math.sin(this.controls.yaw), -Math.cos(this.controls.yaw));
          this.hud.damageFrom(facing - ang);
        }
      }
    } else if (e.e === 'kill') {
      const name = (id: number) => this.roster.find((r) => r.id === id)?.name ?? '???';
      const col = (id: number) => this.roster.find((r) => r.id === id)?.color ?? 0xffffff;
      this.hud.killfeed(e.by ? name(e.by) : '', e.by ? col(e.by) : 0, name(e.to), col(e.to), e.w ? WEAPON_BY_ID[e.w]?.name ?? '' : 'fell', e.head);
      if (e.by === me && e.to !== me) { play('kill'); this.hud.killBanner(name(e.to), e.head); this.hud.hitmarker('kill'); }
      if (e.to === me) { this.spectate = e.by; play('death'); }
      const s = this.latest(e.to);
      if (s && e.to !== me) this.bloodPuff(new THREE.Vector3(s.x, s.y + 1.1, s.z), col(e.to), 26);
    } else if (e.e === 'reload' && e.by !== me) {
      const sp = this.spatial(e.by);
      play('reload', sp.dist, sp.pan, (WEAPON_BY_ID[e.w]?.ammo.reload ?? 1.6) / 1.6);
    } else if (e.e === 'pickup') {
      if (e.by === me) play('pickup');
      else { const sp = this.spatial(e.by); play('pickup', sp.dist, sp.pan); }
    } else if (e.e === 'jump' && e.by !== me) { const sp = this.spatial(e.by); play('jump', sp.dist, sp.pan); }
    else if (e.e === 'land' && e.by !== me) { const sp = this.spatial(e.by); play('land', sp.dist, sp.pan, e.v / 10); }
  }

  // ------------------------------------------------------------------ map
  private loadMap(seed: number) {
    this.arena?.dispose();
    this.map = generateMap(seed);
    this.world = new World(this.map.boxes.filter((b) => b.solid !== false));
    this.params = defaultParams();
    TWIST_BY_ID[this.map.twist]?.apply(this.params);
    this.arena = buildArena(this.map, this.scene);
    const mood = this.arena.mood;
    this.retro.setMood(mood.grade, mood.exposure);
    this.vmLight.color.setHex(mood.viewLight[0]);
    this.vmLight.intensity = mood.viewLight[1] * 1.2;
    this.vmHemi.color.setHex(mood.ambient[0]);
    this.vmHemi.intensity = mood.id === 'sodium-night' ? 1.4 : 1.8;
    for (const g of this.pickups.values()) this.scene.remove(g);
    this.pickups.clear();
    const twist = TWIST_BY_ID[this.map.twist];
    this.hud.setMap(`MAP ${String(seed).padStart(3, '0')}  ${this.map.name}`, `${RECIPE_BY_ID[this.map.recipe].name} / ${MOOD_BY_ID[this.map.mood].name.toUpperCase()}`, twist && twist.id !== 'none' ? `TWIST: ${twist.name}` : '');
  }

  private syncPickups(list: { id: number; w: string; x: number; y: number; z: number }[]) {
    const seen = new Set<number>();
    for (const k of list) {
      seen.add(k.id);
      if (this.pickups.has(k.id)) continue;
      const def = WEAPON_BY_ID[k.w];
      if (!def) continue;
      const g = new THREE.Group();
      const gun = buildGun(def); gun.scale.setScalar(1.6); gun.position.y = 0.95; gun.name = 'gun';
      gun.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      g.add(gun);
      const power = def.spawn.rarity === 'power';
      const color = power ? 0x35f0e0 : 0xe9b21e;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32), resolveMat({ glow: color }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ring.name = 'ring'; g.add(ring);
      const glowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.6, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
      glowDisc.rotation.x = -Math.PI / 2; glowDisc.position.y = 0.015; g.add(glowDisc);
      if (power) {
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 30, 12, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
        beam.position.y = 15; g.add(beam);
      }
      g.position.set(k.x, k.y, k.z);
      this.scene.add(g);
      this.pickups.set(k.id, g);
    }
    for (const [id, g] of this.pickups) if (!seen.has(id)) { this.scene.remove(g); this.pickups.delete(id); }
  }

  // ------------------------------------------------------------------ interpolation
  private latest(id: number) { return this.snaps[this.snaps.length - 1]?.players.get(id); }

  private interpolated(): Map<number, PlayerSnap> {
    const out = new Map<number, PlayerSnap>();
    if (!this.snaps.length) return out;
    const rt = this.clockTick - INTERP_TICKS;
    let a = this.snaps[0], b = this.snaps[0];
    for (let i = 0; i < this.snaps.length; i++) {
      if (this.snaps[i].tick <= rt) a = this.snaps[i];
      if (this.snaps[i].tick > rt) { b = this.snaps[i]; break; }
      b = this.snaps[i];
    }
    const t = b.tick === a.tick ? 1 : Math.max(0, Math.min(1, (rt - a.tick) / (b.tick - a.tick)));
    for (const [id, pb] of b.players) {
      const pa = a.players.get(id) ?? pb;
      out.set(id, { ...pb, x: lerp(pa.x, pb.x, t), y: lerp(pa.y, pb.y, t), z: lerp(pa.z, pb.z, t), yaw: lerpAngle(pa.yaw, pb.yaw, t), pitch: lerp(pa.pitch, pb.pitch, t) });
    }
    return out;
  }

  // ------------------------------------------------------------------ frame
  private frame(now: number) {
    if (!this.running) return;
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.clockTick += dt / DT;
    this.acc += dt;
    const batch: Input[] = [];
    while (this.acc >= DT) {
      this.acc -= DT;
      const inp = this.sample();
      this.prev = { ...this.body };
      this.simulate(inp, true);
      this.pending.push(inp);
      batch.push(inp);
    }
    if (batch.length && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'in', i: batch }));
    if (this.pending.length > 240) this.pending.splice(0, this.pending.length - 240);
    this.render(dt);
  }

  private render(dt: number) {
    const alpha = this.acc / DT;
    const decay = (rate: number) => Math.exp(-dt * rate);
    this.offset.multiplyScalar(decay(14));
    this.stepSmooth *= decay(16);
    const remotes = this.interpolated();
    this.updateRemotes(remotes, dt);

    // aim down sights
    const def = this.held ? WEAPON_BY_ID[this.held.id] : null;
    const aimWanted = this.alive && !!def && this.controls.mouse.has(2) && (this.held?.reloadT ?? 0) <= 0 && this.equipT <= 0;
    const aimTime = def ? 0.12 + (1 - Math.min(1, def.handling.moveSpeedMult)) * 1.2 + (def.handling.zoomFov ? 0.1 : 0) : 0.1;
    this.aim = Math.max(0, Math.min(1, this.aim + (aimWanted ? 1 : -1) * dt / aimTime));
    if (aimWanted && !this.wasAiming) play('aim');
    this.wasAiming = aimWanted;
    const aimE = this.aim * this.aim * (3 - 2 * this.aim);
    const zoomFov = def?.handling.zoomFov ?? settings.fov / (def?.handling.adsZoom ?? 1);
    this.controls.sensScale = lerp(1, zoomFov / settings.fov, aimE);

    // FOV: smooth kick from speed and slides
    const speed = Math.hypot(this.body.vx, this.body.vz);
    const sliding = this.body.slideT > 0;
    const kickTarget = Math.min(10, Math.max(0, speed - MOVE.runSpeed) * 1.8) + (sliding ? 5 : 0);
    this.fovKick = lerp(this.fovKick, kickTarget, 1 - decay(6));
    this.camera.fov = lerp(settings.fov + this.fovKick, zoomFov, aimE) - this.fovPunch * (1 - aimE * 0.6);
    this.camera.updateProjectionMatrix();

    // view punch: a stiff spring, so the screen snaps and settles in ~100 ms (cosmetic, bullets ignore it)
    substep(dt, (h) => {
      [this.shake.x, this.shakeV.x] = spring(this.shake.x, this.shakeV.x, 600, 40, h);
      [this.shake.y, this.shakeV.y] = spring(this.shake.y, this.shakeV.y, 600, 40, h);
    });
    this.bloom *= decay(4);
    this.fovPunch *= decay(16);
    // the simulated recoil offset (bullets go here), smoothed between 60 Hz ticks
    const rp = this.held?.rp ?? 0, ry = this.held?.ry ?? 0;
    this.recoilVis.x = lerp(this.recoilVis.x, rp, 1 - decay(45));
    this.recoilVis.y = lerp(this.recoilVis.y, ry, 1 - decay(45));

    if (this.alive) {
      const p = new THREE.Vector3(lerp(this.prev.x, this.body.x, alpha), lerp(this.prev.y, this.body.y, alpha), lerp(this.prev.z, this.body.z, alpha)).add(this.offset);
      const eyeTarget = eyeHeight(this.body);
      this.camera.userData.eye = lerp(this.camera.userData.eye ?? eyeTarget, eyeTarget, 1 - decay(14));
      this.landKick *= decay(7);
      const grounded = this.body.onGround && !sliding;
      const bobY = grounded ? Math.abs(Math.sin(this.bob)) * 0.025 * Math.min(1, speed / 8) * (1 - aimE * 0.8) : 0;
      this.camera.position.set(p.x, p.y + this.camera.userData.eye + this.stepSmooth - this.landKick * 0.12 + bobY, p.z);
      const rollTarget = (sliding ? 0.07 : 0) - this.lastStrafe * 0.012 * Math.min(1, speed / 6);
      this.roll = lerp(this.roll, rollTarget, 1 - decay(8));
      this.camera.rotation.set(this.controls.pitch + this.recoilVis.x + this.shake.x, this.controls.yaw + this.recoilVis.y + this.shake.y, this.roll + this.kick.roll * 0.04);
    } else {
      // spectate: follow someone alive from behind
      let target = remotes.get(this.spectate);
      if (!target || !target.alive) target = [...remotes.values()].find((r) => r.alive && r.id !== this.id);
      if (target) {
        const back = dirFromAngles(target.yaw, -0.35);
        const want = new THREE.Vector3(target.x - back.x * 4, target.y + 2.6, target.z - back.z * 4);
        this.camera.position.lerp(want, 1 - decay(5));
        this.camera.lookAt(target.x, target.y + 1.3, target.z);
      } else if (this.map) {
        const t = performance.now() / 6000;
        this.camera.position.set(Math.sin(t) * this.map.size * 0.6, 14, Math.cos(t) * this.map.size * 0.6);
        this.camera.lookAt(0, 0, 0);
      }
    }
    if (this.debugCam) { this.camera.position.set(...this.debugCam.pos); this.camera.lookAt(...this.debugCam.look); }
    this.camera.updateMatrixWorld();

    this.updateViewmodel(dt, speed, aimE, def);
    this.updateFx(dt);
    const t = performance.now();
    for (const g of this.pickups.values()) {
      const gun = g.getObjectByName('gun');
      if (gun) { gun.rotation.y += dt * 1.2; gun.position.y = 0.95 + Math.sin(t / 450 + g.id) * 0.06; }
      const ring = g.getObjectByName('ring');
      if (ring) ring.scale.setScalar(1 + Math.sin(t / 300 + g.id) * 0.06);
    }

    this.vmFlashLight.intensity *= decay(40);
    this.worldFlash.intensity *= decay(40);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.6);
    this.retro.setFlash(0.75, 0.04, 0.03, this.hurtFlash * 0.55);
    const scoped = !!def?.handling.zoomFov && aimE > 0.85;
    updateLoops(dt, { speed, air: !this.body.onGround, sliding, hp: this.hp, alive: this.alive, night: this.map?.mood === 'sodium-night' });
    this.retro.adapt(dt);
    this.retro.render(this.scene, this.camera, this.alive && !scoped ? this.vmScene : undefined, this.vmCam);
    this.updateHud(def, aimE, scoped, speed);
    this.controls.lookDX = this.controls.lookDY = 0;
  }

  private updateViewmodel(dt: number, speed: number, aimE: number, def: WeaponDef | null) {
    const id = this.held?.id ?? null;
    if (id !== this.viewGun) {
      if (this.viewmodel) this.vmScene.remove(this.viewmodel);
      this.viewmodel = null;
      this.viewGun = id;
      if (id) {
        const d = WEAPON_BY_ID[id];
        const holder = new THREE.Group();
        const pivot = new THREE.Group(); // recoil pivots around the grip
        const gun = buildGun(d);
        pivot.add(gun);
        holder.add(pivot);
        this.addHands(gun, d);
        this.vmFlash.position.set(0, 0.045, -d.view.tip - 0.02);
        this.vmFlashLight.position.set(0, 0.05, -d.view.tip - 0.1);
        gun.add(this.vmFlash, this.vmFlashLight);
        holder.userData.pivot = pivot;
        holder.userData.equipMax = d.handling.equip;
        holder.position.set(d.view.pos[0], d.view.pos[1] - 0.3, d.view.pos[2]);
        const parts = gun.userData.parts as Record<string, THREE.Group>;
        holder.userData.gun = gun;
        holder.userData.mag = parts.mag ?? null;
        holder.userData.slide = parts.slide ?? null;
        this.viewmodel = holder;
        this.vmScene.add(holder);
        mechanism('draw');
        this.reloadP = -1; this.wasReloading = false; this.cycleT = 9;
        this.equipT = Math.max(this.equipT, d.handling.equip);
      }
    }
    if (!this.viewmodel || !def) return;
    const v = this.viewmodel, pivot = v.userData.pivot as THREE.Group;
    const decay = (rate: number) => Math.exp(-dt * rate);

    // recoil springs: impulses from each shot, underdamped so the gun slams back and settles
    const k = this.kick;
    substep(dt, (h) => {
      [k.z, k.vz] = spring(k.z, k.vz, 420, 26, h);
      [k.rx, k.vrx] = spring(k.rx, k.vrx, 360, 24, h);
      [k.y, k.vy] = spring(k.y, k.vy, 380, 28, h);
      [k.roll, k.vroll] = spring(k.roll, k.vroll, 260, 20, h);
    });
    const aimDamp = 1 - aimE * 0.45;

    // bob and sway
    const grounded = this.body.onGround && this.body.slideT <= 0;
    this.bob += dt * (grounded ? speed * 1.15 : 0);
    const bobA = grounded ? Math.min(1, speed / 8) * (1 - aimE * 0.85) : 0;
    this.sway.x = lerp(this.sway.x, -this.controls.lookDX * 0.0005, 1 - decay(12));
    this.sway.y = lerp(this.sway.y, this.controls.lookDY * 0.0005, 1 - decay(12));
    this.swayPos.x = lerp(this.swayPos.x, Math.max(-0.04, Math.min(0.04, this.sway.x)), 1 - decay(8));
    this.swayPos.y = lerp(this.swayPos.y, Math.max(-0.04, Math.min(0.04, this.sway.y)), 1 - decay(8));
    const swayAmt = 1 - aimE * 0.8;

    // reload and equip
    const rl = this.reloadAnim(def, dt);
    this.cycleT += dt;
    this.animateParts(def, v, rl);
    this.equipT = Math.max(0, this.equipT - dt);
    const eq = v.userData.equipMax ? this.equipT / (v.userData.equipMax as number) : 0;
    const eqE = eq * eq;

    const hip = def.view.pos, ads = def.view.ads;
    const sliding = this.body.slideT > 0;
    const air = this.body.onGround ? 0 : Math.max(-1, Math.min(1, this.body.vy / 8));
    const tx = lerp(hip[0], ads[0], aimE) + Math.sin(this.bob) * 0.011 * bobA + this.swayPos.x * swayAmt - this.lastStrafe * 0.006 * (1 - aimE);
    const ty = lerp(hip[1], ads[1], aimE) - Math.abs(Math.cos(this.bob)) * 0.01 * bobA - this.swayPos.y * swayAmt - this.landKick * 0.035 * (1 - aimE)
      - air * 0.012 - rl.dy - eqE * 0.3 + (sliding ? -0.015 : 0);
    const tz = lerp(hip[2], ads[2], aimE);
    const follow = 1 - decay(22);
    v.position.set(lerp(v.position.x, tx, follow), lerp(v.position.y, ty, follow), lerp(v.position.z, tz, follow));
    v.rotation.set(
      lerp(0.02, 0, aimE) + rl.pitch - eqE * 0.9 + this.swayPos.y * 2 * swayAmt,
      lerp(0.1, 0, aimE) + rl.yaw + this.swayPos.x * 2 * swayAmt,
      lerp(-0.03, 0, aimE) + (sliding ? 0.22 * (1 - aimE) : 0) - this.lastStrafe * 0.03 * (1 - aimE) + rl.roll,
    );
    // recoil goes on the inner pivot, unsmoothed, so the kick lands on the same frame as the shot
    pivot.position.set(0, k.y * 0.5 * aimDamp, k.z * 0.4 * aimDamp);
    pivot.rotation.set(k.rx * 0.15 * aimDamp, 0, k.roll * 0.25 * aimDamp);

    if (this.vmFlash.visible) {
      this.vmFlash.userData.t -= dt;
      if (this.vmFlash.userData.t <= 0) this.vmFlash.visible = false;
    }
  }

  /**
   * Reload progress, sound cues and the gun's pose for it. Progress comes from the
   * simulated reload timer, so it stays in step with when the ammo actually arrives.
   */
  private reloadAnim(def: WeaponDef, dt: number) {
    const h = this.held!;
    const style = def.ammo.style;
    const active = h.reloadT > 0 && h.reloadMax > 0;
    const p = active ? 1 - h.reloadT / h.reloadMax : -1;
    if (active) {
      if (p < this.reloadP) this.reloadP = 0; // next shell
      const from = Math.max(0, this.reloadP);
      for (const c of RELOAD_CUES[style]) {
        if (c.emptyOnly && !h.reloadEmpty) continue;
        if (from < c.at && p >= c.at) {
          mechanism(c.s);
          if (c.kick) { this.kick.vrx -= 4 * c.kick; this.kick.vy -= 0.5 * c.kick; this.kick.vz += 0.6 * c.kick; }
        }
      }
      this.reloadP = p;
    } else {
      // a shotgun finishing its shells racks the pump
      if (this.wasReloading && style === 'shells') { mechanism('pump'); this.cycleT = 0.18; }
      this.reloadP = -1;
    }
    this.wasReloading = active;
    // how far the gun is tipped into "reload pose" (smoothly held across shells)
    const hold = style === 'shells' ? (active ? 1 : 0) : active ? smoothstep(0, 0.14, p) * (1 - smoothstep(h.reloadEmpty ? 0.86 : 0.7, 1, p)) : 0;
    const prev = (this.viewmodel?.userData.reloadHold as number) ?? 0;
    const held = lerp(prev, hold, 1 - Math.exp(-dt * (style === 'shells' ? 10 : 30)));
    if (this.viewmodel) this.viewmodel.userData.reloadHold = held;
    const twoH = def.view.twoHanded;
    return {
      p, active, style,
      roll: held * (style === 'shells' ? 0.75 : twoH ? 0.5 : 0.35),
      pitch: held * (style === 'shells' ? 0.18 : 0.22),
      yaw: held * (twoH ? -0.15 : 0.05),
      dy: held * 0.035,
    };
  }

  /** Moving parts: the mag drops and a new one goes in, the slide / bolt / pump cycles. */
  private animateParts(def: WeaponDef, v: THREE.Group, rl: ReturnType<Game['reloadAnim']>) {
    const mag = v.userData.mag as THREE.Group | null, slide = v.userData.slide as THREE.Group | null;
    const gun = v.userData.gun as THREE.Group;
    const support = gun.userData.support as THREE.Group, supportBase = gun.userData.supportBase as THREE.Vector3;
    const p = rl.p, style = def.ammo.style;
    let magY = 0, magZ = 0, magVisible = true, hand = 0;
    if (rl.active && style !== 'shells') {
      if (p < 0.16) magY = 0;
      else if (p < 0.32) { const t = smoothstep(0.16, 0.32, p); magY = -0.32 * t * t; magZ = 0.03 * t; }
      else if (p < 0.4) magVisible = false;
      else if (p < 0.56) { const t = smoothstep(0.4, 0.56, p); magY = lerp(-0.22, -0.03, t); magZ = lerp(0.04, 0, t); }
      else if (p < 0.6) magY = lerp(-0.03, 0, smoothstep(0.56, 0.6, p));
      hand = smoothstep(0.3, 0.42, p) * (1 - smoothstep(0.62, 0.74, p));
    }
    if (rl.active && style === 'shells') hand = smoothstep(0.25, 0.5, p) * (1 - smoothstep(0.7, 0.95, p));
    if (mag) { mag.position.set(0, magY, magZ); mag.visible = magVisible; }
    if (support) {
      support.visible = def.view.twoHanded || hand > 0.02;
      // the hand travels down to the mag well (or the loading port on a shotgun)
      const tgt = style === 'shells' ? new THREE.Vector3(0.02, -0.06 + 0.03 * Math.sin(p * Math.PI), -0.08) : new THREE.Vector3(0, -0.1 + magY, -0.08 + magZ);
      const base = def.view.twoHanded ? supportBase : tgt.clone().add(new THREE.Vector3(-0.05, -0.25, 0.1));
      support.position.lerpVectors(base, tgt, hand);
    }
    if (slide) {
      // slide / bolt: snaps back on each shot; a pistol locks back when empty; the shotgun pump racks after the shot
      let back = 0;
      const h = this.held!;
      if (style === 'shells') {
        const t = this.cycleT - 0.18;
        if (t >= 0 && t < 0.3) back = Math.sin((t / 0.3) * Math.PI) * 0.07;
        if (this.pumpPending && t >= 0) { this.pumpPending = false; if (!rl.active) mechanism('pump', 0, 0, 0.9); }
      } else {
        const cyc = Math.min(0.09, 60 / def.fire.rpm * 0.8);
        if (this.cycleT < cyc) back = Math.sin((this.cycleT / cyc) * Math.PI) * 0.035;
        const locked = h.mag === 0 && style === 'mag' && !def.view.twoHanded;
        if (locked && !(rl.active && p >= 0.8)) back = 0.035;
        if (rl.active && h.reloadEmpty && def.view.twoHanded && p > 0.72 && p < 0.8) back = 0.04 * smoothstep(0.72, 0.77, p); // charging handle pulled
      }
      slide.position.z = back;
    }
  }

  private makeFlash(size: number) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(3), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, r = i % 2 ? size * 0.35 : size; if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(r, 0); }
    g.add(new THREE.Mesh(new THREE.ShapeGeometry(star), mat));
    for (const rot of [0, Math.PI / 2]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.9, size * 3.2), mat);
      side.rotation.set(Math.PI / 2, rot, 0); side.position.z = -size * 1.3; g.add(side);
    }
    g.add(new THREE.Mesh(new THREE.SphereGeometry(size * 0.3, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(4), fog: false })));
    return g;
  }

  private addHands(gun: THREE.Group, def: WeaponDef) {
    const glove = resolveMat({ color: 0x1c1f25 }), sleeve = new THREE.MeshStandardMaterial({ color: this.myColor(), roughness: 0.8 });
    const hand = (f: number, u: number, x: number, ang: [number, number, number]) => {
      const h = new THREE.Group(); h.position.set(x, u, -f); h.rotation.set(...ang); gun.add(h);
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 0.42, 10), sleeve); a.position.y = -0.25; h.add(a);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.045, 10), resolveMat({ color: 0xd9d4c4 })); c.position.y = -0.06; h.add(c);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.037, 10, 8), glove); p.scale.set(1, 1.15, 0.85); h.add(p);
      return h;
    };
    hand(-0.022, -0.055, 0.004, [-0.75, 0, -0.25]);
    // support hand: on the handguard for long guns; one-handed guns get a hidden one that only shows to swap the mag
    const support = def.view.twoHanded ? hand(def.view.support, 0.0, -0.01, [-0.55, 0, 0.75]) : hand(-0.05, -0.16, -0.02, [-0.4, 0, 0.6]);
    support.visible = def.view.twoHanded;
    gun.userData.support = support;
    gun.userData.supportBase = support.position.clone();
  }

  private myColor() { return this.roster.find((r) => r.id === this.id)?.color ?? 0xd4382a; }

  private updateRemotes(snaps: Map<number, PlayerSnap>, dt: number) {
    for (const [id, s] of snaps) {
      if (id === this.id) continue;
      const info = this.roster.find((r) => r.id === id);
      let r = this.remotes.get(id);
      if (r && info && (r.color !== info.color || r.hat !== info.hat)) { this.scene.remove(r.rig.root); this.remotes.delete(id); r = undefined; }
      if (!r) {
        const color = info?.color ?? 0xffffff, hat = info?.hat ?? 'none';
        const rig = buildCharacter(CHARACTER, color, hat);
        const flash = this.makeFlash(0.16);
        flash.visible = false;
        this.scene.add(rig.root);
        r = { rig, gunId: null, gun: null, phase: 0, color, hat, flash, stepAcc: 0, lastPos: new THREE.Vector3(s.x, s.y, s.z), hitT: 0, flinch: 0 };
        this.remotes.set(id, r);
      }
      const { rig } = r;
      rig.root.visible = !!s.alive;
      if (!s.alive) continue;
      rig.root.position.set(s.x, s.y, s.z);
      rig.root.rotation.y = s.yaw;
      if (r.gunId !== s.w) {
        if (r.gun) rig.gunMount.remove(r.gun);
        r.gun = s.w ? buildGun(WEAPON_BY_ID[s.w]) : null;
        if (r.gun) {
          r.gun.scale.setScalar(1.3);
          r.gun.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
          rig.gunMount.add(r.gun);
          r.flash.position.set(0, 0.05, -(r.gun.userData.tip as number) - 0.02);
          r.gun.add(r.flash);
        }
        r.gunId = s.w;
      }
      // footsteps from movement
      const moved = Math.hypot(s.x - r.lastPos.x, s.z - r.lastPos.z);
      r.lastPos.set(s.x, s.y, s.z);
      if (s.g && !s.sl && moved < 1) {
        r.stepAcc += moved;
        const g = this.gait(Math.hypot(s.vx, s.vz), !!s.cr);
        if (r.stepAcc > { walk: 1.7, run: STEP_DIST, sprint: 3.0, crouch: 1.5 }[g]) {
          r.stepAcc = 0;
          const sp = this.spatial(id);
          footstep(this.surfaceAt(s.x, s.y, s.z), g, sp.dist, sp.pan, 1.15);
        }
      }
      // animation
      const speed = Math.hypot(s.vx, s.vz);
      r.phase += dt * speed * 1.6;
      const p = rig.pivots;
      const swing = Math.sin(r.phase) * Math.min(1, speed / 6) * 0.8;
      p.root.position.set(0, Math.abs(Math.cos(r.phase)) * 0.04 * Math.min(1, speed / 6), 0);
      p.root.rotation.set(0, 0, 0);
      p.legL.rotation.set(swing, 0, 0); p.legR.rotation.set(-swing, 0, 0);
      if (!s.g) { p.legL.rotation.x = -0.9; p.legR.rotation.x = 0.3; }
      if (s.cr && !s.sl) { p.root.position.y = -0.45; p.legL.rotation.x = -1.3 + swing * 0.3; p.legR.rotation.x = -1.3 - swing * 0.3; }
      if (s.sl) { p.root.position.y = -0.5; p.root.rotation.x = 0.5; p.legL.rotation.x = -1.4; p.legR.rotation.x = -1.1; }
      p.head.rotation.x = s.pitch * 0.6;
      p.armR.rotation.set(1.35 + s.pitch, 0, 0);
      p.armL.rotation.set(1.2 + s.pitch, 0, 0.5);
      rig.gunMount.rotation.x = s.pitch;
      if (r.flash.visible) { r.flash.userData.t -= dt; if (r.flash.userData.t <= 0) r.flash.visible = false; }
      // hit reaction: a white flash and a jolt backwards
      r.hitT = Math.max(0, r.hitT - dt * 9);
      r.flinch *= Math.exp(-dt * 10);
      rig.bodyMat.emissive.setRGB(r.hitT * 0.9, r.hitT * 0.9, r.hitT * 0.9);
      p.root.rotation.x -= r.flinch * 0.35;
      p.head.rotation.x -= r.flinch * 0.5;
    }
    for (const [id, r] of this.remotes) if (!snaps.has(id)) { this.scene.remove(r.rig.root); this.remotes.delete(id); }
  }

  // ------------------------------------------------------------------ effects
  private static unitBox = new THREE.BoxGeometry(1, 1, 1);

  /** A bright streak that travels from the muzzle to the hit point. */
  private streak(from: THREE.Vector3, to: THREE.Vector3, color: number, width: number) {
    const dir = to.clone().sub(from);
    const dist = dir.length();
    if (dist < 0.6) return;
    dir.normalize();
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const len = Math.min(dist, 3.5);
    const m = new THREE.Mesh(Game.unitBox, mat);
    m.scale.set(0.018 * width, 0.018 * width, len);
    m.quaternion.setFromUnitVectors(FWD, dir);
    m.position.copy(from).addScaledVector(dir, len / 2);
    this.scene.add(m);
    this.streaks.push({ mesh: m, from: from.clone(), dir, dist, travelled: 0, speed: 260, len });
  }

  private sparks(p: THREE.Vector3, normal: THREE.Vector3, color: number, count = 8) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(i % 3 ? 0xffd08a : color).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(Game.unitBox, mat);
      m.scale.set(0.022, 0.022, 0.08);
      m.position.copy(p);
      const v = normal.clone().multiplyScalar(2 + Math.random() * 4).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(5));
      m.quaternion.setFromUnitVectors(FWD, v.clone().normalize());
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: v, life: 0.18 + Math.random() * 0.15, max: 0.3, gravity: 14, shrink: false });
    }
    // dust puff
    const dust = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xb8b0a0, transparent: true, opacity: 0.45, depthWrite: false }));
    dust.position.copy(p).addScaledVector(normal, 0.05);
    this.scene.add(dust);
    this.particles.push({ mesh: dust, vel: normal.clone().multiplyScalar(0.6), life: 0.45, max: 0.45, gravity: -0.5, shrink: true });
  }

  private bloodPuff(p: THREE.Vector3, color: number, count = 10) {
    const c = new THREE.Color(color).multiplyScalar(0.8);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(Game.unitBox, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false }));
      const s = 0.04 + Math.random() * 0.06;
      m.scale.set(s, s, s);
      m.position.copy(p);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(5);
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: v, life: 0.35 + Math.random() * 0.3, max: 0.6, gravity: 12, shrink: true });
    }
  }

  private updateFx(dt: number) {
    for (let i = this.vmParticles.length - 1; i >= 0; i--) {
      const p = this.vmParticles[i];
      p.life -= dt; p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 22; p.mesh.rotation.y += dt * 9;
      if (p.life <= 0) { this.vmScene.remove(p.mesh); this.vmParticles.splice(i, 1); }
    }
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const s = this.streaks[i];
      s.travelled += s.speed * dt;
      const head = Math.min(s.dist, s.travelled + s.len);
      const tail = Math.min(s.dist, s.travelled);
      const len = head - tail;
      if (len <= 0.01) {
        this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose();
        this.streaks.splice(i, 1);
        continue;
      }
      s.mesh.scale.z = len;
      s.mesh.position.copy(s.from).addScaledVector(s.dir, tail + len / 2);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const k = Math.max(0, p.life / p.max);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(1, k * 1.5) * (p.shrink ? 0.9 : 1);
      if (p.shrink) p.mesh.scale.multiplyScalar(p.gravity < 0 ? 1 + dt * 4 : 1 - dt * 1.5);
      if (p.life <= 0) {
        this.scene.remove(p.mesh); mat.dispose();
        if (p.mesh.geometry !== Game.unitBox) p.mesh.geometry.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ hud
  private updateHud(def: WeaponDef | null, aimE: number, scoped: boolean, speed: number) {
    const m = this.match;
    const name = (id: number | null) => this.roster.find((r) => r.id === id)?.name ?? '';
    const col = (id: number | null) => this.roster.find((r) => r.id === id)?.color ?? 0xffffff;
    // crosshair gap reflects real spread: base spread, movement, air, firing bloom
    let spread = 0;
    if (def) {
      const fake = emptyInput(); fake.alt = aimE > 0.5;
      spread = shotSpread(def, fake, this.body, this.held?.shots ?? 0) + this.bloom * 0.4;
      void speed;
    }
    this.hud.update({
      hp: this.alive ? this.hp : 0,
      alive: this.alive,
      weapon: def ? def.name.toUpperCase() : 'UNARMED',
      ammo: this.held ? (this.held.reloadT > 0 && def?.ammo.style !== 'shells' ? 'RELOADING' : `${this.held.mag}`) : '',
      reserve: this.held && this.held.reloadT <= 0 ? `/ ${this.held.reserve}` : '',
      lowAmmo: !!this.held && !!def && this.held.mag <= Math.ceil(def.ammo.mag * 0.25),
      aim: aimE,
      scoped,
      spreadPx: 5 + spread * 9,
      roster: this.roster,
      me: this.id,
      match: m,
      showScores: this.controls.keys.has('Tab') || m.phase === 'roundEnd' || m.phase === 'matchEnd',
      nearPickup: this.alive && !!this.held && this.nearPickup(),
    });
    if (this.touch) {
      this.touch.setNearPickup(this.alive && !!this.held && this.nearPickup());
      this.touch.setAiming(this.controls.mouse.has(2));
      this.touch.setVisible(!$menuOpen());
    }
    if (m.phase !== this.lastPhase) {
      if (m.phase === 'playing' && this.lastPhase === 'countdown') { play('go'); this.hud.center('GO', '', 600); }
      if (m.phase === 'roundEnd') play(m.winner === this.id ? 'roundWin' : 'roundLose');
      if (m.phase === 'roundEnd') this.hud.center(m.winner ? `${name(m.winner).toUpperCase()} WINS THE ROUND` : 'DRAW', `round ${m.round}`, 3000, m.winner ? col(m.winner) : undefined);
      if (m.phase === 'matchEnd') this.hud.center(`${name(m.winner).toUpperCase()} WINS THE MATCH`, 'rematch in a few seconds', 6500, col(m.winner));
      this.lastPhase = m.phase;
    }
    if (m.phase === 'countdown') {
      const n = Math.ceil(m.timer);
      if (n !== this.lastCountdown && n > 0) { this.lastCountdown = n; play('tick'); this.hud.center(String(n), `ROUND ${m.round}  FIRST TO ${m.target}`, 900); }
    } else this.lastCountdown = -1;
  }

  private gait(speed: number, crouched: boolean): Gait {
    if (crouched) return 'crouch';
    if (speed > MOVE.runSpeed + 0.8) return 'sprint';
    return speed < 4.5 ? 'walk' : 'run';
  }

  /** What the floor (or a wall, with `inside`) is made of at a point, for footsteps and impacts. */
  private surfaceAt(x: number, y: number, z: number, inside = false): Surface {
    if (!this.map) return 'concrete';
    for (const b of this.map.boxes) {
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (inside ? y >= b.y0 - 0.06 && y <= b.y1 + 0.06 : Math.abs(y - b.y1) < 0.12) return b.mat === 'metal' ? 'metal' : b.mat === 'crate' ? 'wood' : 'concrete';
    }
    return 'concrete';
  }

  private nearPickup() {
    for (const g of this.pickups.values()) if (Math.hypot(g.position.x - this.body.x, g.position.z - this.body.z) < 1.6 && Math.abs(g.position.y - this.body.y) < 1.4) return true;
    return false;
  }
}
