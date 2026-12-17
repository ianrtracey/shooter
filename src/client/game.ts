/**
 * Client game: local prediction of your own player, interpolation of everyone
 * else, rendering through the retro pipeline, HUD and effects.
 */
import * as THREE from 'three';
import { World } from '../shared/world';
import { generateMap, type GameMap } from '../shared/mapgen';
import { stepBody, eyeHeight } from '../shared/movement';
import { stepWeapon, rayPlayer } from '../shared/combat';
import { WEAPON_BY_ID } from '../shared/content/weapons';
import { CHARACTERS } from '../shared/content/characters';
import { TWIST_BY_ID } from '../shared/content/twists';
import { RECIPE_BY_ID } from '../shared/content/recipes';
import { MOOD_BY_ID } from '../shared/content/moods';
import { MOVE } from '../shared/content/movement';
import { dirFromAngles, lerp, lerpAngle, type Vec3 } from '../shared/math';
import { DT, MAX_HP, defaultParams, emptyInput, newBody, type Body, type Held, type Input, type SimParams } from '../shared/types';
import type { GameEvent, MatchSnap, PlayerSnap, RosterEntry, ServerMsg } from '../shared/protocol';
import type { WeaponDef, HookCtx } from '../shared/content/weapon';
import { RetroRenderer } from './render/retro';
import { buildArena, type Arena } from './render/arena';
import { buildCharacter, buildGun, resolveMat, type CharacterRig } from './render/models';
import { Controls, settings } from './input';
import { initAudio, play, SFX } from './audio';
import { Hud } from './hud';

const INTERP_TICKS = 6; // render other players 100 ms in the past
const CHARACTER = CHARACTERS[0];

interface Remote { rig: CharacterRig; gunId: string | null; gun: THREE.Object3D | null; phase: number; color: number; hat: string; flash: THREE.Mesh }
interface Fx { obj: THREE.Object3D; life: number; max: number; scene: THREE.Scene }

export class Game {
  private retro: RetroRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 400);
  private vmScene = new THREE.Scene();
  private vmCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.01, 10);
  private vmLight = new THREE.DirectionalLight(0xffffff, 2);
  private vmHemi = new THREE.HemisphereLight(0xffffff, 0x333333, 1.6);
  private controls: Controls;
  private hud: Hud;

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
  private offset = new THREE.Vector3();

  private snaps: { tick: number; players: Map<number, PlayerSnap> }[] = [];
  private clockTick = 0;
  private clockSynced = false;
  private remotes = new Map<number, Remote>();
  private pickups = new Map<number, THREE.Group>();
  roster: RosterEntry[] = [];
  match: MatchSnap = { phase: 'warmup', timer: 0, round: 0, seed: 0, target: 5, winner: null };

  private fx: Fx[] = [];
  private viewmodel: THREE.Group | null = null;
  private viewGun: string | null = null;
  private vmFlash: THREE.Mesh;
  private recoil = 0;
  private bob = 0;
  private sway = new THREE.Vector2();
  private landKick = 0;
  private zoom = 0;
  private hurtFlash = 0;
  private acc = 0;
  private last = performance.now();
  private lastPhase = '';
  private lastCountdown = -1;
  private spectate = 0;
  private running = true;
  /** Dev only: pin the camera (used by screenshot scripts). */
  debugCam: { pos: [number, number, number]; look: [number, number, number] } | null = null;

  constructor(private canvas: HTMLCanvasElement, private ws: WebSocket, public room: string) {
    this.retro = new RetroRenderer(canvas);
    this.controls = new Controls(canvas);
    this.hud = new Hud(room);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.vmScene.add(this.vmLight, this.vmHemi);
    this.vmLight.position.set(-1, 1, 1);
    this.vmFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), new THREE.MeshBasicMaterial({ color: 0xffe27a }));
    this.vmFlash.scale.set(1, 1, 2);
    this.vmFlash.visible = false;
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.controls.onLockChange = (locked) => { this.hud.setMenu(!locked); if (locked) initAudio(); };
    canvas.addEventListener('click', () => { if (!this.controls.locked) this.controls.lock(); });
    this.hud.onResume = () => this.controls.lock();
    this.hud.onSettings = () => this.applySettings();
    ws.addEventListener('message', (e) => this.onMessage(JSON.parse(e.data) as ServerMsg));
    requestAnimationFrame((t) => this.frame(t));
  }

  stop() { this.running = false; }

  applySettings() {
    this.retro.mode = settings.pixels;
    this.retro.setDither(settings.dither);
    this.resize();
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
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

  private reconcile(you: Extract<ServerMsg, { t: 'snap' }>['you']) {
    const before = this.renderPos(this.acc / DT);
    const wasAlive = this.alive;
    this.body = { ...you.body };
    this.held = you.held ? { ...you.held } : null;
    this.alive = you.alive;
    if (you.hp < this.hp && you.alive) this.hurtFlash = Math.min(1, this.hurtFlash + (this.hp - you.hp) / 60);
    this.hp = you.hp;
    this.pending = this.pending.filter((i) => i.seq > you.ack);
    for (const inp of this.pending) this.simulate(inp, false);
    this.prev = { ...this.body };
    const after = this.renderPos(this.acc / DT);
    if (wasAlive && this.alive) {
      this.offset.add(before.sub(after));
      if (this.offset.length() > 2) this.offset.set(0, 0, 0);
    } else this.offset.set(0, 0, 0);
    if (you.life !== this.life) {
      // fresh spawn: face the spawn direction and drop stale inputs
      this.life = you.life;
      this.controls.yaw = you.spawnYaw; this.controls.pitch = 0;
      this.pending = [];
      this.prev = { ...this.body };
      this.offset.set(0, 0, 0);
    }
  }

  // ------------------------------------------------------------------ simulation
  private sample(): Input {
    const c = this.controls, k = (...a: string[]) => c.key(...a);
    const inp = emptyInput(++this.seq);
    inp.mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    inp.mz = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
    inp.yaw = c.yaw; inp.pitch = c.pitch;
    inp.jump = k('Space');
    inp.crouch = k('KeyC', 'ControlLeft', 'ShiftRight');
    inp.sprint = k('ShiftLeft');
    inp.fire = c.mouse.has(0);
    inp.alt = c.mouse.has(2);
    inp.reload = k('KeyR');
    inp.use = k('KeyE', 'KeyF');
    inp.view = Math.max(0, this.clockTick - INTERP_TICKS);
    return inp;
  }

  private simulate(raw: Input, live: boolean) {
    if (!this.alive || !this.map) return;
    const inp = this.match.phase === 'countdown' ? { ...raw, mx: 0, mz: 0, jump: false, fire: false, use: false } : raw;
    const def = this.held ? WEAPON_BY_ID[this.held.id] : null;
    const mult = def ? def.handling.moveSpeedMult : 1;
    const params = mult === 1 ? this.params : { ...this.params, speedMult: this.params.speedMult * mult };
    const ev = stepBody(this.body, inp, this.world, params, DT);
    if (live) {
      if (ev.jumped) play(SFX.jump);
      if (ev.landed) { play(SFX.land); this.landKick = Math.min(1, ev.landed / 14); }
      if (ev.slid) play(SFX.slide);
    }
    if (this.held && def) {
      const before = this.held.reloadT;
      const { fired } = stepWeapon(this.held, inp, def, DT);
      if (fired) {
        const self: HookCtx = {
          knockback() {},
          selfKnockback: (d, s) => { this.body.vx += d.x * s; this.body.vz += d.z * s; if (!this.body.onGround) this.body.vy += d.y * s; },
        };
        def.hooks?.onFire?.(self, dirFromAngles(inp.yaw, inp.pitch));
        if (live) this.localFire(def, inp);
      } else if (live && inp.fire && !this.held.fireHeld && this.held.mag === 0) play(SFX.empty);
      if (live && before <= 0 && this.held.reloadT > 0) play(SFX.reload);
    }
  }

  private localFire(def: WeaponDef, inp: Input) {
    play(def.sfx.fire);
    this.recoil = Math.min(1.5, this.recoil + def.handling.recoil / 6);
    this.vmFlash.visible = true;
    this.vmFlash.userData.t = 0.05;
    const eye = { x: this.body.x, y: this.body.y + eyeHeight(this.body), z: this.body.z };
    const spread = (def.fire.spread * Math.PI) / 180;
    for (let i = 0; i < def.fire.pellets; i++) {
      const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * spread;
      const d = dirFromAngles(inp.yaw + Math.cos(a) * m, inp.pitch + Math.sin(a) * m);
      let t = this.world.raycast(eye, d, def.fire.range);
      for (const [id, s] of this.interpolated()) {
        if (id === this.id || !s.alive) continue;
        const hit = rayPlayer(eye, d, s.x, s.y, s.z, s.cr ? MOVE.crouchHeight : MOVE.standHeight);
        if (hit && hit.t < t) t = hit.t;
      }
      const right = { x: Math.cos(inp.yaw), y: 0, z: -Math.sin(inp.yaw) };
      const o = { x: eye.x + right.x * 0.18 + d.x * 0.6, y: eye.y - 0.12 + d.y * 0.6, z: eye.z + right.z * 0.18 + d.z * 0.6 };
      const end = { x: eye.x + d.x * t, y: eye.y + d.y * t, z: eye.z + d.z * t };
      this.tracer(o, end, def.tracer);
      if (t < def.fire.range) this.impact(end);
    }
  }

  // ------------------------------------------------------------------ events
  private onEvent(e: GameEvent) {
    const me = this.id;
    const dist = (id: number) => {
      const s = this.latest(id);
      return s ? Math.hypot(s.x - this.body.x, s.z - this.body.z) : 20;
    };
    if (e.e === 'shot' && e.by !== me) {
      const def = WEAPON_BY_ID[e.w];
      play(def?.sfx.fire ?? SFX.hit, dist(e.by));
      const o = { x: e.o[0], y: e.o[1] - 0.15, z: e.o[2] };
      for (const end of e.ends) { const p = { x: end[0], y: end[1], z: end[2] }; this.tracer(o, p, def?.tracer ?? 0xfff0a0); this.impact(p); }
      const r = this.remotes.get(e.by);
      if (r) { r.flash.visible = true; r.flash.userData.t = 0.06; }
    } else if (e.e === 'hit') {
      if (e.by === me) { play(e.head ? SFX.head : SFX.hit); this.hud.hitmarker(e.head); }
      if (e.to === me) play(SFX.hurt);
    } else if (e.e === 'kill') {
      const name = (id: number) => this.roster.find((r) => r.id === id)?.name ?? '???';
      const col = (id: number) => this.roster.find((r) => r.id === id)?.color ?? 0xffffff;
      this.hud.killfeed(e.by ? name(e.by) : '', e.by ? col(e.by) : 0, name(e.to), col(e.to), e.w ? WEAPON_BY_ID[e.w]?.name ?? '' : 'fell', e.head);
      if (e.by === me && e.to !== me) { play(SFX.kill); this.hud.killBanner(name(e.to), e.head); }
      if (e.to === me) { this.spectate = e.by; }
    } else if (e.e === 'pickup') {
      if (e.by === me) play(SFX.pickup);
      else play(SFX.pickup, dist(e.by));
    } else if (e.e === 'land' && e.by !== me) play(SFX.land, dist(e.by));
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
    this.retro.setMood(mood.grade, mood.gamma);
    this.vmLight.color.setHex(mood.viewLight[0]);
    this.vmLight.intensity = mood.viewLight[1];
    this.vmHemi.intensity = mood.id === 'sodium-night' ? 1.1 : 2.2;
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
      const gun = buildGun(def); gun.scale.setScalar(1.7); gun.position.y = 0.9; gun.name = 'gun';
      g.add(gun);
      const power = def.spawn.rarity === 'power';
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 16), resolveMat({ glow: power ? 0x35f0e0 : 0xe9b21e }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; g.add(ring);
      if (power) {
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 30, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x35f0e0, transparent: true, opacity: 0.25, depthWrite: false, fog: false }));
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

  private renderPos(alpha: number) {
    return new THREE.Vector3(lerp(this.prev.x, this.body.x, alpha), lerp(this.prev.y, this.body.y, alpha), lerp(this.prev.z, this.body.z, alpha));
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
    this.offset.multiplyScalar(Math.exp(-dt * 12));
    const remotes = this.interpolated();
    this.updateRemotes(remotes, dt);

    // camera
    const def = this.held ? WEAPON_BY_ID[this.held.id] : null;
    const zoomWanted = this.alive && !!def?.handling.zoomFov && this.controls.mouse.has(2) && (this.held?.reloadT ?? 0) <= 0;
    this.zoom += ((zoomWanted ? 1 : 0) - this.zoom) * Math.min(1, dt * 14);
    this.controls.sensScale = zoomWanted ? 0.45 : 1;
    const speed = Math.hypot(this.body.vx, this.body.vz);
    const sliding = this.body.slideT > 0;
    const fovKick = Math.min(8, Math.max(0, speed - MOVE.runSpeed) * 2.2) + (sliding ? 4 : 0);
    const baseFov = settings.fov + fovKick;
    this.camera.fov = lerp(baseFov, def?.handling.zoomFov ?? baseFov, this.zoom);
    this.camera.updateProjectionMatrix();

    if (this.alive) {
      const p = this.renderPos(alpha).add(this.offset);
      const eyeTarget = eyeHeight(this.body);
      this.camera.userData.eye = lerp(this.camera.userData.eye ?? eyeTarget, eyeTarget, Math.min(1, dt * 18));
      this.landKick = Math.max(0, this.landKick - dt * 4);
      this.camera.position.set(p.x, p.y + this.camera.userData.eye - this.landKick * 0.15, p.z);
      this.camera.rotation.set(this.controls.pitch + this.recoil * 0.02, this.controls.yaw, sliding ? 0.06 : 0);
    } else {
      // spectate: follow someone alive from behind
      let target = remotes.get(this.spectate);
      if (!target || !target.alive) target = [...remotes.values()].find((r) => r.alive && r.id !== this.id);
      if (target) {
        const back = dirFromAngles(target.yaw, -0.35);
        const want = new THREE.Vector3(target.x - back.x * 4, target.y + 2.6, target.z - back.z * 4);
        this.camera.position.lerp(want, Math.min(1, dt * 5));
        this.camera.lookAt(target.x, target.y + 1.3, target.z);
      } else if (this.map) {
        const t = performance.now() / 6000;
        this.camera.position.set(Math.sin(t) * this.map.size * 0.6, 14, Math.cos(t) * this.map.size * 0.6);
        this.camera.lookAt(0, 0, 0);
      }
    }
    if (this.debugCam) { this.camera.position.set(...this.debugCam.pos); this.camera.lookAt(...this.debugCam.look); }
    this.camera.updateMatrixWorld();

    this.updateViewmodel(dt, speed);
    this.updateFx(dt);
    for (const g of this.pickups.values()) {
      const gun = g.getObjectByName('gun');
      if (gun) { gun.rotation.y += dt * 1.4; gun.position.y = 0.9 + Math.sin(performance.now() / 400 + g.id) * 0.08; }
    }

    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.8);
    this.retro.setFlash(0.8, 0.05, 0.03, this.hurtFlash * 0.6);
    this.retro.render(this.scene, this.camera, this.alive && this.zoom < 0.6 ? this.vmScene : undefined, this.vmCam);
    this.updateHud(def);
    this.controls.lookDX = this.controls.lookDY = 0;
  }

  private updateViewmodel(dt: number, speed: number) {
    const id = this.held?.id ?? null;
    if (id !== this.viewGun) {
      if (this.viewmodel) this.vmScene.remove(this.viewmodel);
      this.viewmodel = null;
      this.viewGun = id;
      if (id) {
        const def = WEAPON_BY_ID[id];
        const holder = new THREE.Group();
        const gun = buildGun(def);
        gun.rotation.set(0.03, 0.13, -0.04);
        holder.add(gun);
        this.addHands(gun, def);
        this.vmFlash.position.set(0, 0.045, -def.view.tip - 0.05);
        gun.add(this.vmFlash);
        holder.userData.base = def.view.pos;
        holder.position.set(def.view.pos[0], def.view.pos[1] - 0.3, def.view.pos[2]);
        this.viewmodel = holder;
        this.vmScene.add(holder);
      }
    }
    if (!this.viewmodel) return;
    const [bx, by, bz] = this.viewmodel.userData.base as [number, number, number];
    const grounded = this.body.onGround && this.body.slideT <= 0;
    this.bob += dt * (grounded ? speed * 1.25 : 0);
    const bobA = grounded ? Math.min(1, speed / 8) : 0;
    this.sway.x += (-this.controls.lookDX * 0.0006 - this.sway.x) * Math.min(1, dt * 10);
    this.sway.y += (this.controls.lookDY * 0.0006 - this.sway.y) * Math.min(1, dt * 10);
    this.recoil = Math.max(0, this.recoil - dt * 6 * (this.recoil + 0.3));
    const reloadDip = (this.held?.reloadT ?? 0) > 0 ? 0.12 : 0;
    const sliding = this.body.slideT > 0;
    const v = this.viewmodel;
    const tx = bx + Math.sin(this.bob) * 0.012 * bobA + this.sway.x;
    const ty = by + Math.abs(Math.cos(this.bob)) * 0.012 * bobA - reloadDip - this.sway.y - this.landKick * 0.04 + (sliding ? -0.02 : 0);
    const tz = bz + this.recoil * 0.06;
    const k = Math.min(1, dt * 16);
    v.position.set(lerp(v.position.x, tx, k), lerp(v.position.y, ty, k), lerp(v.position.z, tz, k));
    v.rotation.set(this.recoil * 0.12 + reloadDip * 3, this.sway.x * 2, sliding ? 0.25 : 0);
    if (this.vmFlash.visible) {
      this.vmFlash.userData.t -= dt;
      this.vmFlash.rotation.z = Math.random() * 3;
      if (this.vmFlash.userData.t <= 0) this.vmFlash.visible = false;
    }
  }

  private addHands(gun: THREE.Group, def: WeaponDef) {
    const skin = resolveMat({ color: 0x1c1f25 }), cuff = resolveMat({ color: this.myColor() });
    const hand = (f: number, u: number, x: number, ang: [number, number, number]) => {
      const h = new THREE.Group(); h.position.set(x, u, -f); h.rotation.set(...ang); gun.add(h);
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.42, 8), cuff); a.position.y = -0.25; h.add(a);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 8), resolveMat({ color: 0xd9d4c4 })); c.position.y = -0.06; h.add(c);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 5), skin); p.scale.set(1, 1.15, 0.8); h.add(p);
    };
    hand(-0.022, -0.055, 0.004, [-0.75, 0, -0.25]);
    if (def.view.twoHanded) hand(def.view.support, 0.0, -0.01, [-0.55, 0, 0.75]);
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
        const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), resolveMat({ glow: 0xffe27a }));
        flash.visible = false;
        this.scene.add(rig.root);
        r = { rig, gunId: null, gun: null, phase: 0, color, hat, flash };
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
        if (r.gun) { r.gun.scale.setScalar(1.3); rig.gunMount.add(r.gun); r.flash.position.set(0, 0.06, -(r.gun.userData.tip as number) - 0.05); r.gun.add(r.flash); }
        r.gunId = s.w;
      }
      // animation
      const speed = Math.hypot(s.vx, s.vz);
      r.phase += dt * speed * 1.6;
      const p = rig.pivots;
      const swing = Math.sin(r.phase) * Math.min(1, speed / 6) * 0.8;
      p.root.position.set(0, 0, 0); p.root.rotation.set(0, 0, 0);
      p.legL.rotation.set(swing, 0, 0); p.legR.rotation.set(-swing, 0, 0);
      if (!s.g) { p.legL.rotation.x = -0.9; p.legR.rotation.x = 0.3; }
      if (s.cr && !s.sl) { p.root.position.y = -0.45; p.legL.rotation.x = -1.3 + swing * 0.3; p.legR.rotation.x = -1.3 - swing * 0.3; }
      if (s.sl) { p.root.position.y = -0.5; p.root.rotation.x = 0.5; p.legL.rotation.x = -1.4; p.legR.rotation.x = -1.1; }
      p.head.rotation.x = s.pitch * 0.6;
      p.armR.rotation.set(1.35 + s.pitch, 0, 0);
      p.armL.rotation.set(1.2 + s.pitch, 0, 0.5);
      rig.gunMount.rotation.x = s.pitch;
      if (r.flash.visible) { r.flash.userData.t -= dt; if (r.flash.userData.t <= 0) r.flash.visible = false; }
    }
    for (const [id, r] of this.remotes) if (!snaps.has(id)) { this.scene.remove(r.rig.root); this.remotes.delete(id); }
  }

  // ------------------------------------------------------------------ effects
  private tracer(a: Vec3, b: Vec3, color: number) {
    const av = new THREE.Vector3(a.x, a.y, a.z), bv = new THREE.Vector3(b.x, b.y, b.z);
    const len = av.distanceTo(bv);
    if (len < 0.5) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, len), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, fog: false }));
    m.position.copy(av).lerp(bv, 0.5);
    m.lookAt(bv);
    this.addFx(m, 0.07);
  }

  private impact(p: Vec3) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true }));
    m.position.set(p.x, p.y, p.z);
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    this.addFx(m, 0.12);
  }

  private addFx(obj: THREE.Object3D, life: number) { this.scene.add(obj); this.fx.push({ obj, life, max: life, scene: this.scene }); }

  private updateFx(dt: number) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      const mesh = f.obj as THREE.Mesh;
      (mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, f.life / f.max);
      if (f.life <= 0) {
        f.scene.remove(f.obj); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
        this.fx.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ hud
  private updateHud(def: WeaponDef | null) {
    const m = this.match;
    const name = (id: number | null) => this.roster.find((r) => r.id === id)?.name ?? '';
    const col = (id: number | null) => this.roster.find((r) => r.id === id)?.color ?? 0xffffff;
    this.hud.update({
      hp: this.alive ? this.hp : 0,
      alive: this.alive,
      weapon: def ? def.name.toUpperCase() : 'UNARMED',
      ammo: this.held ? (this.held.reloadT > 0 ? 'RELOADING' : `${this.held.mag} / ${this.held.reserve}`) : '',
      zoom: this.zoom,
      roster: this.roster,
      me: this.id,
      match: m,
      speed: Math.hypot(this.body.vx, this.body.vz),
      showScores: this.controls.keys.has('Tab') || m.phase === 'roundEnd' || m.phase === 'matchEnd',
      nearPickup: this.alive && !!this.held && this.nearPickup(),
    });
    if (m.phase !== this.lastPhase) {
      if (m.phase === 'playing' && this.lastPhase === 'countdown') { play(SFX.go); this.hud.center('GO', '', 600); }
      if (m.phase === 'roundEnd') this.hud.center(m.winner ? `${name(m.winner).toUpperCase()} WINS THE ROUND` : 'DRAW', `round ${m.round}`, 3000, m.winner ? col(m.winner) : undefined);
      if (m.phase === 'matchEnd') this.hud.center(`${name(m.winner).toUpperCase()} WINS THE MATCH`, 'rematch in a few seconds', 6500, col(m.winner));
      this.lastPhase = m.phase;
    }
    if (m.phase === 'countdown') {
      const n = Math.ceil(m.timer);
      if (n !== this.lastCountdown && n > 0) { this.lastCountdown = n; play(SFX.tick); this.hud.center(String(n), `ROUND ${m.round}  FIRST TO ${m.target}`, 900); }
    } else this.lastCountdown = -1;
  }

  private nearPickup() {
    for (const g of this.pickups.values()) if (Math.hypot(g.position.x - this.body.x, g.position.z - this.body.z) < 1.6 && Math.abs(g.position.y - this.body.y) < 1.4) return true;
    return false;
  }
}
