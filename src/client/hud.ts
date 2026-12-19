/** DOM heads-up display: health, ammo, round pips, killfeed, scoreboard, menus. */
import type { MatchSnap, RosterEntry } from '../shared/protocol';
import { settings, saveSettings, isTouch } from './input';
import { setVolume } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const css = (c: number) => `#${(c >>> 0).toString(16).padStart(6, '0')}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface HudState {
  hp: number; alive: boolean; weapon: string; ammo: string; reserve: string; lowAmmo: boolean;
  aim: number; scoped: boolean; spreadPx: number;
  roster: RosterEntry[]; me: number; match: MatchSnap; showScores: boolean; nearPickup: boolean;
}

export class Hud {
  onSettings = () => {};
  private centerTimer = 0;
  private hitTimer = 0;

  constructor(room: string) {
    $('hud').hidden = false;
    const link = `${location.origin}/r/${room}`;
    $('menu-link').textContent = link;
    for (const id of ['menu-copy']) $(id).onclick = (e) => { e.stopPropagation(); void navigator.clipboard?.writeText(link); $(id).textContent = 'COPIED'; setTimeout(() => ($(id).textContent = 'COPY LINK'), 1200); };
    $('gear').onclick = (e) => { e.stopPropagation(); this.setMenu($('menu').hidden === true); };
    $('menu-close').onclick = (e) => { e.stopPropagation(); this.setMenu(false); };
    const bind = (id: string, key: keyof typeof settings, parse: (v: string) => unknown) => {
      const el = $<HTMLInputElement | HTMLSelectElement>(id);
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = settings[key] as unknown as boolean;
      else el.value = String(settings[key]);
      el.onchange = el.oninput = () => {
        (settings as Record<string, unknown>)[key] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : parse(el.value);
        saveSettings(); setVolume(settings.volume); this.onSettings();
      };
    };
    bind('set-sens', 'sens', Number);
    bind('set-touch-sens', 'touchSens', Number);
    if (isTouch) $('prompt').textContent = 'TAP SWAP TO PICK UP';
    bind('set-fov', 'fov', Number);
    bind('set-quality', 'quality', String);
    bind('set-volume', 'volume', Number);
  }

  setMenu(open: boolean) { $('menu').hidden = !open; }
  /** Settings button only shows while the mouse is free. */
  setLocked(locked: boolean) { if (isTouch) return; $('gear').hidden = locked; if (locked) this.setMenu(false); }

  /** Red arc pointing toward an attacker. angle: radians, 0 = in front, positive = to the right. */
  damageFrom(angle: number) {
    const el = document.createElement('div');
    el.className = 'dmg-arc';
    el.style.transform = `rotate(${angle}rad)`;
    $('dmg').appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  setMap(title: string, sub: string, twist: string) {
    $('map-name').textContent = title;
    $('map-sub').textContent = sub;
    $('map-twist').textContent = twist;
  }

  center(big: string, small = '', ms = 2000, color?: number) {
    const el = $('center');
    el.hidden = false;
    $('center-big').textContent = big;
    $('center-big').style.color = color !== undefined ? css(color) : '';
    $('center-small').textContent = small;
    clearTimeout(this.centerTimer);
    this.centerTimer = window.setTimeout(() => (el.hidden = true), ms);
  }

  hitmarker(kind: 'body' | 'head' | 'kill') {
    const el = $('hitmarker');
    el.className = kind;
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => (el.hidden = true), kind === 'kill' ? 420 : kind === 'head' ? 260 : 200);
  }

  killBanner(name: string, head: boolean) {
    const el = $('kill-banner');
    el.textContent = `${head ? 'HEADSHOT ' : ''}ELIMINATED ${name.toUpperCase()}`;
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    setTimeout(() => (el.hidden = true), 1600);
  }

  killfeed(by: string, byCol: number, to: string, toCol: number, weapon: string, head: boolean) {
    const row = document.createElement('div');
    row.innerHTML = by
      ? `<b style="color:${css(byCol)}">${esc(by)}</b> <span>[${esc(weapon)}${head ? ' HS' : ''}]</span> <b style="color:${css(toCol)}">${esc(to)}</b>`
      : `<b style="color:${css(toCol)}">${esc(to)}</b> <span>[${esc(weapon)}]</span>`;
    $('killfeed').prepend(row);
    setTimeout(() => row.remove(), 5000);
    while ($('killfeed').children.length > 5) $('killfeed').lastChild!.remove();
  }

  update(s: HudState) {
    const m = s.match;
    $('hp-fill').style.width = `${Math.max(0, s.hp)}%`;
    $('hp-fill').classList.toggle('low', s.hp <= 40);
    $('hp-num').textContent = String(Math.max(0, s.hp));
    $('ammo').textContent = s.ammo;
    $('ammo').classList.toggle('low', s.lowAmmo);
    $('reserve').textContent = s.reserve;
    $('weapon').textContent = s.weapon;
    const ch = $('crosshair');
    ch.hidden = !s.alive || s.scoped;
    ch.style.opacity = String(1 - s.aim * 0.9);
    ch.style.setProperty('--gap', `${Math.round(Math.min(60, s.spreadPx))}px`);
    $('scope').hidden = !s.scoped;
    $('prompt').hidden = !s.nearPickup;
    $('dead').hidden = s.alive || m.phase === 'warmup';
    $('vitals').hidden = !s.alive;

    const waiting = m.phase === 'warmup';
    $('invite').hidden = !waiting;
    $('pips').hidden = waiting;
    if (!waiting) {
      const sorted = [...s.roster].sort((a, b) => b.score - a.score).slice(0, 4);
      $('pips').innerHTML = sorted.map((r) => `<div class="pip-row"><span style="color:${css(r.color)}">${esc(r.name)}${r.id === s.me ? ' (you)' : ''}</span>${Array.from({ length: m.target }, (_, i) => `<i style="${i < r.score ? `background:${css(r.color)}` : ''}"></i>`).join('')}</div>`).join('');
    }
    $('timer').textContent = m.phase === 'playing' ? `${Math.ceil(m.timer)}` : '';
    $('scores').hidden = !s.showScores;
    if (s.showScores) {
      $('scores-body').innerHTML = [...s.roster].sort((a, b) => b.score - a.score || b.kills - a.kills).map((r) =>
        `<tr${r.id === s.me ? ' class="me"' : ''}><td style="color:${css(r.color)}">${esc(r.name)}</td><td>${r.score}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`).join('');
      $('scores-title').textContent = waiting ? 'WARMUP' : `ROUND ${m.round}  /  FIRST TO ${m.target}`;
    }
  }
}
