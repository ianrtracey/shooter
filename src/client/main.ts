/** Entry: lobby (name, color, hat, create or join a room), then the game. */
import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/700-italic.css';
import './style.css';
import { Game } from './game';
import { CHARACTERS } from '../shared/content/characters';
import { isTouch } from './input';
import { initAudio } from './audio';

if (isTouch) document.body.classList.add('touch');

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const CHAR = CHARACTERS[0];
const ROOM_RE = /^\/r\/([A-Za-z0-9]{3,8})\/?$/;

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
}

const profile = {
  name: localStorage.getItem('name') || `player${Math.floor(Math.random() * 900 + 100)}`,
  color: Number(localStorage.getItem('color') ?? CHAR.colors[Math.floor(Math.random() * CHAR.colors.length)]),
  hat: localStorage.getItem('hat') || 'pyramid',
};

function lobby() {
  const roomMatch = location.pathname.match(ROOM_RE);
  const nameEl = $<HTMLInputElement>('name');
  nameEl.value = profile.name;
  const swatches = $('colors');
  swatches.innerHTML = '';
  for (const c of CHAR.colors) {
    const b = document.createElement('button');
    b.className = 'swatch' + (c === profile.color ? ' on' : '');
    b.style.background = `#${c.toString(16).padStart(6, '0')}`;
    b.onclick = () => { profile.color = c; swatches.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on')); b.classList.add('on'); };
    swatches.appendChild(b);
  }
  const hats = $<HTMLSelectElement>('hat');
  hats.innerHTML = Object.keys(CHAR.hats).map((h) => `<option value="${h}">${h}</option>`).join('');
  hats.value = profile.hat;
  hats.onchange = () => (profile.hat = hats.value);

  const go = $<HTMLButtonElement>('go');
  go.textContent = roomMatch ? `JOIN ROOM ${roomMatch[1].toUpperCase()}` : 'CREATE ROOM';
  const start = () => {
    profile.name = nameEl.value.trim().slice(0, 14) || profile.name;
    localStorage.setItem('name', profile.name);
    localStorage.setItem('color', String(profile.color));
    localStorage.setItem('hat', profile.hat);
    const code = roomMatch ? roomMatch[1].toUpperCase() : newCode();
    if (!roomMatch) history.replaceState(null, '', `/r/${code}`);
    initAudio(); // inside the tap, so iOS lets sound start
    connect(code);
  };
  go.onclick = start;
  nameEl.onkeydown = (e) => { if (e.key === 'Enter') start(); };
  // For now: skip the lobby and drop straight into a match with the saved (or random default) name.
  // Audio has to wait for the first click / tap / key, since browsers block it until then.
  const unlock = () => { initAudio(); for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(ev, unlock, true); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, true);
  start();
}

function connect(code: string) {
  $('lobby').hidden = true;
  document.body.classList.add('ingame');
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?room=${code}`);
  const canvas = $<HTMLCanvasElement>('view');
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'hello', name: profile.name, color: profile.color, hat: profile.hat }));
    const game = new Game(canvas, ws, code);
    (window as unknown as { game: Game }).game = game;
  };
  ws.onclose = () => {
    $('disconnected').hidden = false;
  };
}

lobby();
