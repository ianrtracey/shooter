/**
 * Game server: serves the built client and runs rooms over WebSocket.
 * Dev: Vite serves the client on :5173 and proxies /ws here (:8787).
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './room';
import type { ClientMsg } from '../shared/protocol';
import { DT, SNAP_RATE, TICK_RATE } from '../shared/types';

const PORT = Number(process.env.PORT || 8787);
const STATIC = fileURLToPath(new URL('../../dist/client', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff' };

const rooms = new Map<string, Room>();

const http = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname === '/health') { res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: [...rooms.values()].reduce((s, r) => s + r.size, 0) })); return; }
  let path = normalize(join(STATIC, decodeURIComponent(url.pathname)));
  if (!path.startsWith(STATIC)) { res.writeHead(403).end(); return; }
  try { if (!(await stat(path)).isFile()) throw 0; } catch { path = join(STATIC, 'index.html'); }
  try {
    const body = await readFile(path);
    const immutable = path.includes(`${STATIC}/assets/`);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(body);
  } catch { res.writeHead(404).end('Build the client first: npm run build'); }
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', (ws, req) => {
  const code = (new URL(req.url || '', 'http://x').searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!code) { ws.close(); return; }
  let id: number | null = null;
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (id === null) {
      if (msg.t !== 'hello') return;
      let room = rooms.get(code);
      if (!room) { room = new Room(code); rooms.set(code, room); }
      id = room.join(ws, msg)?.id ?? null;
      return;
    }
    rooms.get(code)?.onMessage(id, msg);
  });
  ws.on('close', () => { if (id !== null) rooms.get(code)?.leave(id); });
});

// fixed-step simulation loop
let last = performance.now(), acc = 0, ticks = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (acc >= DT) {
    acc -= DT;
    ticks++;
    for (const [code, room] of rooms) {
      if (room.size === 0) { if (Date.now() - room.emptySince > 30_000) rooms.delete(code); continue; }
      room.step();
      if (ticks % (TICK_RATE / SNAP_RATE) === 0) room.broadcast();
    }
  }
}, 4);

http.listen(PORT, () => console.log(`TurboTat server on :${PORT}`));
