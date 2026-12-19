/** One game room: authoritative simulation, rounds and snapshots. */
import type { WebSocket } from 'ws';
import { World } from '../shared/world';
import { generateMap, type GameMap } from '../shared/mapgen';
import { stepBody, bodyHeight, eyeHeight } from '../shared/movement';
import { newHeld, stepWeapon, shotDirs, falloff, rayPlayer, moveParams, shotSpread, shotSeed, type ShotInfo } from '../shared/combat';
import { WEAPON_BY_ID, SIDEARM } from '../shared/content/weapons';
import { TWIST_BY_ID } from '../shared/content/twists';
import { rng, dirFromAngles, type Vec3 } from '../shared/math';
import { DT, MAX_HP, defaultParams, emptyInput, newBody, type Body, type Held, type Input, type SimParams } from '../shared/types';
import type { ClientMsg, GameEvent, MatchSnap, Phase, PlayerSnap, ServerMsg } from '../shared/protocol';
import type { HookCtx } from '../shared/content/weapon';

const MAX_PLAYERS = 8;
const COUNTDOWN = 3, ROUND_TIME = 75, ROUND_END = 3.5, MATCH_END = 7, WARMUP_RESPAWN = 2;
const HISTORY = 30; // ticks of position history for lag compensation (0.5 s)

interface Player {
  id: number; ws: WebSocket; name: string; color: number; hat: string;
  body: Body; held: Held | null; hp: number; alive: boolean;
  queue: Input[]; last: Input; ack: number;
  score: number; kills: number; deaths: number; respawnT: number; lastUse: boolean; life: number; spawnYaw: number;
}
interface Pickup { id: number; w: string; x: number; y: number; z: number; held: Held | null }

export class Room {
  players = new Map<number, Player>();
  tick = 0;
  map!: GameMap;
  world!: World;
  params: SimParams = defaultParams();
  phase: Phase = 'warmup';
  timer = 0;
  round = 0;
  target = 5;
  winner: number | null = null;
  pickups: Pickup[] = [];
  events: GameEvent[] = [];
  history: { tick: number; pos: Map<number, { x: number; y: number; z: number; h: number; alive: boolean }> }[] = [];
  emptySince = 0;
  private nextId = 1;
  private nextPickup = 1;

  constructor(public code: string) {
    this.loadMap(randomSeed());
  }

  get size() { return this.players.size; }

  join(ws: WebSocket, hello: Extract<ClientMsg, { t: 'hello' }>) {
    if (this.players.size >= MAX_PLAYERS) { send(ws, { t: 'full' }); ws.close(); return null; }
    const id = this.nextId++;
    const p: Player = {
      id, ws, name: (hello.name || 'player').slice(0, 14), color: hello.color >>> 0, hat: String(hello.hat || 'none').slice(0, 16),
      body: newBody(), held: null, hp: MAX_HP, alive: false, queue: [], last: emptyInput(), ack: 0,
      score: 0, kills: 0, deaths: 0, respawnT: 0, lastUse: false, life: 0, spawnYaw: 0,
    };
    this.players.set(id, p);
    send(ws, { t: 'welcome', id, room: this.code, tick: this.tick });
    if (this.phase === 'warmup') this.spawn(p, true);
    else if (this.phase === 'countdown') this.spawn(p, this.players.size > 2);
    return p;
  }

  leave(id: number) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.alive && p.held) this.drop(p);
    this.players.delete(id);
    if (this.players.size === 0) this.emptySince = Date.now();
  }

  onMessage(id: number, msg: ClientMsg) {
    const p = this.players.get(id);
    if (!p) return;
    if (msg.t === 'in' && Array.isArray(msg.i)) {
      for (const inp of msg.i.slice(0, 16)) if (inp && inp.seq > p.ack && !p.queue.some((q) => q.seq === inp.seq)) p.queue.push(sanitize(inp));
      if (p.queue.length > 30) p.queue.splice(0, p.queue.length - 30);
    } else if (msg.t === 'ping') send(p.ws, { t: 'pong', c: msg.c, s: this.tick });
  }

  // ---------------------------------------------------------------- simulation
  step() {
    this.tick++;
    this.timer = Math.max(0, this.timer - DT);
    const frozen = this.phase === 'countdown';
    for (const p of this.players.values()) {
      const inputs = p.queue.splice(0, 8);
      for (const raw of inputs) {
        p.ack = raw.seq;
        p.last = raw;
        if (!p.alive) continue;
        const inp = frozen ? { ...raw, mx: 0, mz: 0, jump: false, fire: false, use: false } : raw;
        const def = p.held ? WEAPON_BY_ID[p.held.id] : null;
        const mev = stepBody(p.body, inp, this.world, moveParams(this.params, def, inp), DT);
        if (mev.jumped) this.events.push({ e: 'jump', by: p.id });
        if (mev.landed) this.events.push({ e: 'land', by: p.id, v: Math.round(mev.landed) });
        if (p.held && def) {
          const shot = stepWeapon(p.held, inp, def, DT);
          if (shot.fired) this.fire(p, inp, def, shot);
          if (shot.reloadStarted) this.events.push({ e: 'reload', by: p.id, w: def.id });
        }
        this.tryPickup(p, inp);
        if (p.body.y < -30) this.kill(p, null, false);
      }
    }
    this.recordHistory();
    this.updatePhase();
  }

  private fire(p: Player, inp: Input, def: (typeof WEAPON_BY_ID)[string], shot: ShotInfo) {
    const eye = { x: p.body.x, y: p.body.y + eyeHeight(p.body), z: p.body.z };
    const r = rng(shotSeed(p.id, inp.seq));
    const dirs = shotDirs(def, inp.yaw + shot.ry, inp.pitch + shot.rp, r, shotSpread(def, inp, p.body, shot.shots));
    const rewound = this.rewind(inp.view);
    const ends: [number, number, number][] = [];
    const dmgBy = new Map<number, { dmg: number; head: boolean; dir: Vec3 }>();
    for (const d of dirs) {
      const wall = this.world.raycast(eye, d, def.fire.range);
      let best = wall, hitId = -1, head = false;
      for (const [id, pos] of rewound) {
        if (id === p.id || !pos.alive) continue;
        const hit = rayPlayer(eye, d, pos.x, pos.y, pos.z, pos.h);
        if (hit && hit.t < best) { best = hit.t; hitId = id; head = hit.head; }
      }
      ends.push([round2(eye.x + d.x * best), round2(eye.y + d.y * best), round2(eye.z + d.z * best)]);
      if (hitId >= 0) {
        const dmg = def.damage.base * falloff(def, best) * (head ? def.damage.headMult : 1) * this.params.damageMult;
        const cur = dmgBy.get(hitId) ?? { dmg: 0, head: false, dir: d };
        cur.dmg += dmg; cur.head ||= head; dmgBy.set(hitId, cur);
      }
    }
    this.events.push({ e: 'shot', by: p.id, w: def.id, o: [round2(eye.x), round2(eye.y), round2(eye.z)], ends });
    const ctx = this.hookCtx(p);
    def.hooks?.onFire?.(ctx, dirFromAngles(inp.yaw, inp.pitch));
    for (const [id, h] of dmgBy) {
      const t = this.players.get(id);
      if (!t || !t.alive) continue;
      const dmg = Math.round(h.dmg);
      t.hp -= dmg;
      this.events.push({ e: 'hit', by: p.id, to: id, dmg, head: h.head });
      def.hooks?.onHit?.(ctx, p.id, id, h.dir);
      if (t.hp <= 0) this.kill(t, p, h.head);
    }
  }

  private hookCtx(p: Player): HookCtx {
    return {
      knockback: (id, dir, s) => { const t = this.players.get(id); if (t) { t.body.vx += dir.x * s; t.body.vy += Math.max(0, dir.y * s) + s * 0.3; t.body.vz += dir.z * s; t.body.onGround = false; } },
      selfKnockback: (dir, s) => { p.body.vx += dir.x * s; p.body.vz += dir.z * s; if (!p.body.onGround) p.body.vy += dir.y * s; },
    };
  }

  private kill(t: Player, by: Player | null, head: boolean) {
    if (!t.alive) return;
    t.alive = false; t.hp = 0; t.deaths++;
    if (by && by !== t) by.kills++;
    this.events.push({ e: 'kill', by: by?.id ?? 0, to: t.id, w: by?.held?.id ?? null, head });
    if (t.held) this.drop(t);
    t.respawnT = WARMUP_RESPAWN;
  }

  private drop(p: Player) {
    if (!p.held) return;
    if (p.held.mag + p.held.reserve > 0) this.pickups.push({ id: this.nextPickup++, w: p.held.id, x: p.body.x, y: p.body.y, z: p.body.z, held: { ...p.held, cooldown: 0, reloadT: 0, rp: 0, ry: 0, shots: 0, since: 9, reloadMax: 0, reloadEmpty: false } });
    p.held = null;
  }

  private tryPickup(p: Player, inp: Input) {
    if (!p.alive) return;
    const swap = inp.use && !p.lastUse;
    p.lastUse = inp.use;
    if (p.held && !swap) return;
    let best: Pickup | null = null, bd = 1.6;
    for (const k of this.pickups) {
      const d = Math.hypot(k.x - p.body.x, k.z - p.body.z);
      if (d < bd && Math.abs(k.y - p.body.y) < 1.4) { bd = d; best = k; }
    }
    if (!best) return;
    this.pickups.splice(this.pickups.indexOf(best), 1);
    if (p.held) this.drop(p);
    p.held = best.held ?? newHeld(WEAPON_BY_ID[best.w]);
    p.held.cooldown = Math.max(p.held.cooldown, WEAPON_BY_ID[best.w].handling.equip);
    this.events.push({ e: 'pickup', by: p.id, w: best.w });
  }

  private recordHistory() {
    const pos = new Map<number, { x: number; y: number; z: number; h: number; alive: boolean }>();
    for (const p of this.players.values()) pos.set(p.id, { x: p.body.x, y: p.body.y, z: p.body.z, h: bodyHeight(p.body), alive: p.alive });
    this.history.push({ tick: this.tick, pos });
    if (this.history.length > HISTORY) this.history.shift();
  }

  /** Player positions as the shooter saw them (interpolated history at `view`). */
  private rewind(view: number) {
    const now = this.history[this.history.length - 1].pos;
    if (!view || view >= this.tick) return now;
    const v = Math.max(view, this.tick - HISTORY + 1);
    const i = this.history.findIndex((h) => h.tick > v);
    if (i <= 0) return i === 0 ? this.history[0].pos : now;
    const a = this.history[i - 1], b = this.history[i], t = (v - a.tick) / (b.tick - a.tick);
    const out = new Map<number, { x: number; y: number; z: number; h: number; alive: boolean }>();
    for (const [id, pa] of a.pos) {
      const pb = b.pos.get(id) ?? pa;
      out.set(id, { x: pa.x + (pb.x - pa.x) * t, y: pa.y + (pb.y - pa.y) * t, z: pa.z + (pb.z - pa.z) * t, h: pb.h, alive: pa.alive && pb.alive });
    }
    return out;
  }

  // ---------------------------------------------------------------- rounds
  private updatePhase() {
    const n = this.players.size;
    if (this.phase === 'warmup') {
      for (const p of this.players.values()) if (!p.alive && (p.respawnT -= DT) <= 0) this.spawn(p, true);
      if (n >= 2) this.startMatch();
      return;
    }
    if (n < 2) { this.phase = 'warmup'; this.winner = null; for (const p of this.players.values()) if (!p.alive) this.spawn(p, true); return; }
    if (this.phase === 'countdown' && this.timer <= 0) { this.phase = 'playing'; this.timer = ROUND_TIME; }
    else if (this.phase === 'playing') {
      const alive = [...this.players.values()].filter((p) => p.alive);
      if (alive.length <= 1 || this.timer <= 0) {
        this.winner = alive.length === 1 ? alive[0].id : null;
        if (alive.length === 1) alive[0].score++;
        this.phase = 'roundEnd'; this.timer = ROUND_END;
      }
    } else if (this.phase === 'roundEnd' && this.timer <= 0) {
      const champ = [...this.players.values()].find((p) => p.score >= this.target);
      if (champ) { this.phase = 'matchEnd'; this.timer = MATCH_END; this.winner = champ.id; }
      else this.startRound();
    } else if (this.phase === 'matchEnd' && this.timer <= 0) this.startMatch();
  }

  private startMatch() {
    for (const p of this.players.values()) { p.score = 0; p.kills = 0; p.deaths = 0; }
    this.round = 0;
    this.target = this.players.size <= 2 ? 5 : 7;
    this.startRound();
  }

  private startRound() {
    this.round++;
    this.winner = null;
    this.loadMap(randomSeed());
    const order = [...this.players.values()].sort(() => Math.random() - 0.5);
    order.forEach((p, i) => this.spawn(p, this.players.size > 2, i));
    this.phase = 'countdown';
    this.timer = COUNTDOWN;
  }

  private loadMap(seed: number) {
    this.map = generateMap(seed);
    this.world = new World(this.map.boxes.filter((b) => b.solid !== false));
    this.params = defaultParams();
    TWIST_BY_ID[this.map.twist]?.apply(this.params);
    this.pickups = this.map.weapons.map((w) => ({ id: this.nextPickup++, w: w.weapon, x: w.x, y: w.y, z: w.z, held: null }));
    this.history = [];
  }

  private spawn(p: Player, withSidearm: boolean, index?: number) {
    const spawns = this.map.spawns;
    const s = index !== undefined ? spawns[index % spawns.length] : this.farthestSpawn(p);
    p.body = newBody(s.x, s.y, s.z, s.yaw);
    p.body.onGround = true;
    p.hp = MAX_HP; p.alive = true; p.life++; p.spawnYaw = s.yaw;
    p.held = withSidearm ? newHeld(WEAPON_BY_ID[SIDEARM]) : null;
  }

  private farthestSpawn(p: Player) {
    let best = this.map.spawns[0], bd = -1;
    for (const s of this.map.spawns) {
      let d = Infinity;
      for (const o of this.players.values()) if (o !== p && o.alive) d = Math.min(d, Math.hypot(o.body.x - s.x, o.body.z - s.z));
      d += Math.random() * 4;
      if (d > bd) { bd = d; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- snapshots
  broadcast() {
    const players: PlayerSnap[] = [];
    for (const p of this.players.values()) {
      const b = p.body;
      players.push({ id: p.id, x: round3(b.x), y: round3(b.y), z: round3(b.z), yaw: round3(b.yaw), pitch: round3(b.pitch), vx: round2(b.vx), vz: round2(b.vz),
        cr: b.crouched ? 1 : 0, sl: b.slideT > 0 ? 1 : 0, g: b.onGround ? 1 : 0, hp: p.hp, alive: p.alive ? 1 : 0, w: p.held?.id ?? null });
    }
    const match: MatchSnap = { phase: this.phase, timer: Math.round(this.timer * 10) / 10, round: this.round, seed: this.map.seed, target: this.target, winner: this.winner };
    const roster = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, score: p.score, kills: p.kills, deaths: p.deaths }));
    const pickups = this.pickups.map((k) => ({ id: k.id, w: k.w, x: round2(k.x), y: round2(k.y), z: round2(k.z) }));
    const ev = this.events;
    this.events = [];
    for (const p of this.players.values()) {
      send(p.ws, { t: 'snap', tick: this.tick, you: { ack: p.ack, body: p.body, held: p.held, hp: p.hp, alive: p.alive, life: p.life, spawnYaw: p.spawnYaw }, players, pickups, match, roster, ev });
    }
  }
}

function send(ws: WebSocket, msg: ServerMsg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
const round2 = (v: number) => Math.round(v * 100) / 100;
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const randomSeed = () => 1 + Math.floor(Math.random() * 999);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

function sanitize(i: Input): Input {
  return {
    seq: Math.floor(num(i.seq, 0, 1e12)), mx: num(i.mx, -1, 1), mz: num(i.mz, -1, 1), yaw: num(i.yaw, -1e6, 1e6), pitch: num(i.pitch, -1.55, 1.55),
    jump: !!i.jump, crouch: !!i.crouch, sprint: !!i.sprint, fire: !!i.fire, alt: !!i.alt, reload: !!i.reload, use: !!i.use, view: num(i.view, 0, 1e12),
  };
}
