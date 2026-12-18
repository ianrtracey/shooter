/** Keyboard and mouse state with pointer lock, plus the shared look/move state touch controls drive. */
import type { Quality } from './render/retro';

/** Phones and tablets: a coarse primary pointer and no hover. `?touch=1` / `?touch=0` force it either way. */
export const isTouch = (() => {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  return matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches;
})();

export const settings = {
  sens: Number(localStorage.getItem('sens') ?? 0.0022),
  touchSens: Number(localStorage.getItem('touchSens') ?? 0.0065),
  fov: Number(localStorage.getItem('fov') ?? (isTouch ? 85 : 90)),
  quality: (localStorage.getItem('quality') ?? (isTouch ? 'mobile' : 'high')) as Quality,
  volume: Number(localStorage.getItem('volume') ?? 0.7),
};
export function saveSettings() {
  localStorage.setItem('sens', String(settings.sens));
  localStorage.setItem('touchSens', String(settings.touchSens));
  localStorage.setItem('fov', String(settings.fov));
  localStorage.setItem('quality', settings.quality);
  localStorage.setItem('volume', String(settings.volume));
}

export class Controls {
  keys = new Set<string>();
  mouse = new Set<number>();
  yaw = 0;
  pitch = 0;
  lookDX = 0; lookDY = 0; // accumulated this frame, for weapon sway
  locked = false;
  /** Analog movement from the touch stick, -1..1 (added to the keys). */
  moveX = 0; moveY = 0;
  touchSprint = false;
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (['Space', 'Tab', 'KeyC', 'ControlLeft'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.clear(); });
    el.addEventListener('mousedown', (e) => { if (this.locked) this.mouse.add(e.button); });
    window.addEventListener('mouseup', (e) => this.mouse.delete(e.button));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // ignore the occasional huge spike some browsers emit on lock / focus changes
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.look(e.movementX, e.movementY, settings.sens);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (!this.locked) { this.keys.clear(); this.mouse.clear(); }
      this.onLockChange(this.locked);
    });
  }

  /** Turn the view by a pointer delta in pixels. */
  look(dx: number, dy: number, sens: number) {
    const s = sens * this.sensScale;
    this.yaw -= dx * s;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * s));
    this.lookDX += dx; this.lookDY += dy;
  }

  /** Touch mode has no pointer lock: input is live for the whole match. */
  setTouchActive(on: boolean) {
    this.locked = on;
    if (!on) { this.keys.clear(); this.mouse.clear(); this.moveX = this.moveY = 0; this.touchSprint = false; }
    this.onLockChange(on);
  }

  sensScale = 1;
  lock() {
    // raw mouse input (no OS acceleration) where supported
    const el = this.el as HTMLElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    try {
      const p = el.requestPointerLock({ unadjustedMovement: true });
      if (p && 'catch' in p) p.catch(() => el.requestPointerLock());
    } catch { el.requestPointerLock(); }
  }
  key(...codes: string[]) { return codes.some((c) => this.keys.has(c)); }
}
