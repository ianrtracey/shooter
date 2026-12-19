import { describe, expect, it } from 'vitest';
import { Room } from '../src/server/room';
import { World } from '../src/shared/world';
import { emptyInput, newBody, DT, type Input } from '../src/shared/types';
import type { ServerMsg } from '../src/shared/protocol';

function fakeWs() {
  const msgs: ServerMsg[] = [];
  return { readyState: 1, send: (s: string) => msgs.push(JSON.parse(s)), close() {}, msgs } as any;
}

function setup(n: number) {
  const room = new Room('TEST');
  const socks = Array.from({ length: n }, () => fakeWs());
  const ids = socks.map((ws, i) => room.join(ws, { t: 'hello', name: `p${i}`, color: 0xff0000, hat: 'none' })!.id);
  return { room, socks, ids };
}

/** Run ticks, feeding each player one input per tick. */
function run(room: Room, ids: number[], ticks: number, make: (id: number, k: number) => Partial<Input> = () => ({})) {
  const seq = new Map<number, number>();
  for (let k = 0; k < ticks; k++) {
    for (const id of ids) {
      const s = (seq.get(id) ?? (room as any).players.get(id).ack) + 1; seq.set(id, s);
      room.onMessage(id, { t: 'in', i: [{ ...emptyInput(s), ...make(id, k) }] });
    }
    room.step();
  }
}

describe('room', () => {
  it('starts a match when a second player joins, with a countdown then play', () => {
    const { room, ids } = setup(2);
    run(room, ids, 2);
    expect(room.phase).toBe('countdown');
    run(room, ids, Math.ceil(3 / DT) + 2);
    expect(room.phase).toBe('playing');
  });

  it('hitscan kills award the round to the last player standing', () => {
    const { room, ids } = setup(3); // 3+ players spawn with the sidearm
    run(room, ids, Math.ceil(3 / DT) + 2);
    expect(room.phase).toBe('playing');
    // flat test arena, everyone lined up along -Z from the shooter
    room.world = new World([{ x0: -50, y0: -1, z0: -50, x1: 50, y1: 0, z1: 50 }]);
    const ps = (room as any).players;
    ps.get(ids[0]).body = newBody(0, 0, 0, 0);
    ps.get(ids[1]).body = newBody(0, 0, -8, 0);
    ps.get(ids[2]).body = newBody(3, 0, -8, 0);
    // shoot at p1's head (eye 1.62, head center ~1.65): pitch ~ 0. Tap slowly so recoil recovers between shots.
    // (wait out the lag-compensation history first: it still holds the positions from before the teleport)
    run(room, ids, 80, (id, k) => (id === ids[0] ? { fire: k > 30 && k % 24 === 0, yaw: 0, pitch: 0.003 } : {}));
    expect(ps.get(ids[1]).alive).toBe(false);
    expect(ps.get(ids[0]).kills).toBe(1);
    // now kill p2 at (3, -8): yaw so the forward direction points there
    const yaw = Math.atan2(-3, 8);
    run(room, ids, 60, (id, k) => (id === ids[0] ? { fire: k % 24 === 0, yaw, pitch: 0.003 } : {}));
    expect(ps.get(ids[2]).alive).toBe(false);
    expect(room.phase).toBe('roundEnd');
    expect(ps.get(ids[0]).score).toBe(1);
  });

  it('snapshots carry the acked input sequence', () => {
    const { room, ids, socks } = setup(1);
    run(room, ids, 4);
    room.broadcast();
    const snap = socks[0].msgs.find((m: ServerMsg) => m.t === 'snap');
    expect(snap.you.ack).toBe(4);
    expect(snap.you.alive).toBe(true);
  });
});
