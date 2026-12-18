/**
 * On-screen controls for phones and tablets (landscape).
 *
 * Left side: a floating move stick that appears under your thumb; push it all
 * the way forward to sprint. Right side: drag anywhere to look. Buttons feed
 * the same virtual keys and mouse buttons the keyboard and mouse use, so the
 * game reads one input state whatever the device. Dragging a finger that
 * started on FIRE also turns the view, so you can shoot and track at once.
 */
import { Controls, settings } from './input';
import { initAudio } from './audio';

type Role =
  | { kind: 'stick'; ox: number; oy: number }
  | { kind: 'look'; x: number; y: number }
  | { kind: 'button'; el: HTMLElement; x: number; y: number; look: boolean };

const STICK_RADIUS = 52; // px of thumb travel for full speed

interface ButtonDef { id: string; label: string; key?: string; mouse?: number; toggle?: boolean; look?: boolean }
const BUTTONS: ButtonDef[] = [
  { id: 't-fire', label: 'FIRE', mouse: 0, look: true },
  { id: 't-fire2', label: 'FIRE', mouse: 0, look: true },
  { id: 't-aim', label: 'AIM', mouse: 2, toggle: true },
  { id: 't-jump', label: 'JUMP', key: 'Space', look: true },
  { id: 't-crouch', label: 'SLIDE', key: 'KeyC', look: true },
  { id: 't-reload', label: 'R', key: 'KeyR' },
  { id: 't-use', label: 'SWAP', key: 'KeyE' },
  { id: 't-scores', label: 'SCORES', key: 'Tab' },
];

export class TouchControls {
  private root: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private roles = new Map<number, Role>();
  private defs = new Map<HTMLElement, ButtonDef>();

  constructor(private controls: Controls) {
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.base = document.createElement('div');
    this.base.id = 'stick';
    this.knob = document.createElement('i');
    this.base.appendChild(this.knob);
    this.base.hidden = true;
    this.root.appendChild(this.base);
    for (const d of BUTTONS) {
      const b = document.createElement('div');
      b.id = d.id;
      b.className = 'tbtn';
      b.textContent = d.label;
      this.defs.set(b, d);
      this.root.appendChild(b);
    }
    document.body.insertBefore(this.root, document.getElementById('hud'));

    const r = this.root;
    r.addEventListener('pointerdown', (e) => this.down(e));
    r.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) r.addEventListener(t, (e) => this.up(e));
    // iOS: stop page scroll, rubber-banding, pinch zoom and the long-press magnifier during play
    const block = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    r.addEventListener('touchstart', block, { passive: false });
    r.addEventListener('touchmove', block, { passive: false });
    document.addEventListener('gesturestart', block);
    // audio can only start from a gesture; every tap re-arms it in case iOS suspended it
    r.addEventListener('touchend', () => initAudio());
  }

  /** Show the SWAP button only next to a weapon on the ground. */
  setNearPickup(near: boolean) { document.getElementById('t-use')!.classList.toggle('show', near); }
  setAiming(on: boolean) { document.getElementById('t-aim')!.classList.toggle('on', on); }
  setVisible(on: boolean) { this.root.hidden = !on; if (!on) this.releaseAll(); }

  private down(e: PointerEvent) {
    e.preventDefault();
    try { this.root.setPointerCapture(e.pointerId); } catch { /* finger already gone */ }
    const btn = (e.target as HTMLElement).closest('.tbtn') as HTMLElement | null;
    const def = btn ? this.defs.get(btn) : undefined;
    if (btn && def) {
      this.press(def, true);
      btn.classList.add('down');
      this.roles.set(e.pointerId, { kind: 'button', el: btn, x: e.clientX, y: e.clientY, look: !!def.look });
      return;
    }
    if (e.clientX < window.innerWidth * 0.42 && !this.hasStick()) {
      this.roles.set(e.pointerId, { kind: 'stick', ox: e.clientX, oy: e.clientY });
      this.base.hidden = false;
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.knob.style.transform = '';
      return;
    }
    this.roles.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  }

  private move(e: PointerEvent) {
    const role = this.roles.get(e.pointerId);
    if (!role) return;
    e.preventDefault();
    // use every coalesced sample so fast flicks are not lost between frames
    const evs = e.getCoalescedEvents?.() ?? [];
    const last = evs.length ? evs[evs.length - 1] : e;
    if (role.kind === 'stick') {
      let dx = last.clientX - role.ox, dy = last.clientY - role.oy;
      const len = Math.hypot(dx, dy);
      // the stick follows the thumb if it drags past the edge, so direction changes stay instant
      if (len > STICK_RADIUS * 1.4) {
        const k = (len - STICK_RADIUS * 1.4) / len;
        role.ox += dx * k; role.oy += dy * k;
        this.base.style.left = `${role.ox}px`;
        this.base.style.top = `${role.oy}px`;
        dx = last.clientX - role.ox; dy = last.clientY - role.oy;
      }
      const l = Math.hypot(dx, dy), cl = Math.min(l, STICK_RADIUS);
      const nx = l ? (dx / l) * cl : 0, ny = l ? (dy / l) * cl : 0;
      this.knob.style.transform = `translate(${nx}px, ${ny}px)`;
      // small dead zone, then full range
      const mag = Math.max(0, (cl - 6) / (STICK_RADIUS - 6));
      this.controls.moveX = l ? (dx / l) * mag : 0;
      this.controls.moveY = l ? (-dy / l) * mag : 0;
      this.controls.touchSprint = mag > 0.92 && this.controls.moveY > 0.75;
      return;
    }
    if (role.kind === 'button' && !role.look) return;
    let dx = 0, dy = 0, px = role.x, py = role.y;
    for (const s of evs.length ? evs : [e]) { dx += s.clientX - px; dy += s.clientY - py; px = s.clientX; py = s.clientY; }
    role.x = px; role.y = py;
    // light acceleration: slow drags are precise, fast swipes turn around quickly
    const speed = Math.hypot(dx, dy);
    const accel = 1 + Math.min(1.2, Math.max(0, speed - 8) * 0.03);
    this.controls.look(dx * accel, dy * accel, settings.touchSens);
  }

  private up(e: PointerEvent) {
    const role = this.roles.get(e.pointerId);
    if (!role) return;
    this.roles.delete(e.pointerId);
    if (role.kind === 'stick') {
      this.base.hidden = true;
      this.controls.moveX = this.controls.moveY = 0;
      this.controls.touchSprint = false;
    } else if (role.kind === 'button') {
      role.el.classList.remove('down');
      const def = this.defs.get(role.el)!;
      // another finger may still hold the same action (both fire buttons)
      const stillHeld = [...this.roles.values()].some((r) => r.kind === 'button' && this.defs.get(r.el)?.mouse === def.mouse && this.defs.get(r.el)?.key === def.key);
      if (!stillHeld) this.press(def, false);
    }
  }

  private press(def: ButtonDef, on: boolean) {
    const c = this.controls;
    if (def.toggle && def.mouse !== undefined) {
      if (on) { if (c.mouse.has(def.mouse)) c.mouse.delete(def.mouse); else c.mouse.add(def.mouse); }
      return;
    }
    if (def.mouse !== undefined) { if (on) c.mouse.add(def.mouse); else c.mouse.delete(def.mouse); }
    if (def.key) { if (on) c.keys.add(def.key); else c.keys.delete(def.key); }
  }

  private hasStick() { return [...this.roles.values()].some((r) => r.kind === 'stick'); }

  private releaseAll() {
    for (const [id] of this.roles) this.up({ pointerId: id } as PointerEvent);
    this.roles.clear();
    this.base.hidden = true;
  }
}
