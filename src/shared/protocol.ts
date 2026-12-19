/** Network messages (JSON for v1; easy to swap for a binary encoding later). */
import type { Body, Held, Input } from './types';

export type ClientMsg =
  | { t: 'hello'; name: string; color: number; hat: string }
  | { t: 'in'; i: Input[] }
  | { t: 'ping'; c: number };

export interface PlayerSnap {
  id: number;
  x: number; y: number; z: number; yaw: number; pitch: number;
  vx: number; vz: number;
  cr: 0 | 1; sl: 0 | 1; g: 0 | 1;
  hp: number; alive: 0 | 1;
  w: string | null; // weapon id
}

export interface RosterEntry { id: number; name: string; color: number; hat: string; score: number; kills: number; deaths: number }

export type Phase = 'warmup' | 'countdown' | 'playing' | 'roundEnd' | 'matchEnd';
export interface MatchSnap {
  phase: Phase;
  timer: number; // seconds left in phase
  round: number;
  seed: number; // map seed
  target: number; // rounds to win
  winner: number | null; // round or match winner id
}

export type GameEvent =
  | { e: 'shot'; by: number; w: string; o: [number, number, number]; ends: [number, number, number][] }
  | { e: 'hit'; by: number; to: number; dmg: number; head: boolean }
  | { e: 'kill'; by: number; to: number; w: string | null; head: boolean }
  | { e: 'pickup'; by: number; w: string }
  | { e: 'reload'; by: number; w: string }
  | { e: 'jump'; by: number }
  | { e: 'land'; by: number; v: number };

export interface SelfSnap { ack: number; body: Body; held: Held | null; hp: number; alive: boolean; life: number; spawnYaw: number }

export type ServerMsg =
  | { t: 'welcome'; id: number; room: string; tick: number }
  | { t: 'snap'; tick: number; you: SelfSnap; players: PlayerSnap[]; pickups: { id: number; w: string; x: number; y: number; z: number }[]; match: MatchSnap; roster: RosterEntry[]; ev: GameEvent[] }
  | { t: 'pong'; c: number; s: number }
  | { t: 'full' };
