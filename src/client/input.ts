/** Keyboard and mouse state with pointer lock. */
export const settings = {
  sens: Number(localStorage.getItem('sens') ?? 0.0022),
  fov: Number(localStorage.getItem('fov') ?? 90),
  quality: (localStorage.getItem('quality') ?? 'high') as 'high' | 'balanced' | 'retro',
  volume: Number(localStorage.getItem('volume') ?? 0.7),
};
export function saveSettings() {
  localStorage.setItem('sens', String(settings.sens));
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
      const s = settings.sens * this.sensScale;
      this.yaw -= e.movementX * s;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * s));
      this.lookDX += e.movementX; this.lookDY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (!this.locked) { this.keys.clear(); this.mouse.clear(); }
      this.onLockChange(this.locked);
    });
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
