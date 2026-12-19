/** Shared runtime state types. */

/** One tick of player input. Sent from client to server every simulation tick. */
export interface Input {
  seq: number;
  mx: number; // strafe -1..1 (right positive)
  mz: number; // forward -1..1 (forward positive)
  yaw: number;
  pitch: number;
  jump: boolean;
  crouch: boolean;
  sprint: boolean;
  fire: boolean;
  alt: boolean; // aim / zoom
  reload: boolean;
  use: boolean; // pick up / swap weapon
  view: number; // server tick the client is rendering other players at (for lag compensation)
}

export const emptyInput = (seq = 0): Input => ({
  seq, mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, crouch: false, sprint: false,
  fire: false, alt: false, reload: false, use: false, view: 0,
});

/** Everything about a player's body that the movement sim needs. Predicted on the client. */
export interface Body {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  onGround: boolean;
  crouched: boolean;
  slideT: number; // >0 while sliding
  slideCd: number;
  airT: number; // time since last on ground (coyote)
  jumpBuf: number;
  jumpHeld: boolean;
  crouchHeld: boolean;
}

export const newBody = (x = 0, y = 0, z = 0, yaw = 0): Body => ({
  x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, onGround: false, crouched: false,
  slideT: 0, slideCd: 0, airT: 0, jumpBuf: 0, jumpHeld: false, crouchHeld: false,
});

/** Weapon carried by a player. */
export interface Held {
  id: string;
  mag: number;
  reserve: number;
  cooldown: number;
  reloadT: number;
  fireHeld: boolean;
  /** Recoil offset added to aim (radians). Bullets and the camera both follow it. */
  rp: number;
  ry: number;
  /** Consecutive shots in the current spray (decays when not firing). */
  shots: number;
  /** Seconds since the last shot. */
  since: number;
  /** Total length of the reload in progress (seconds), and whether it started from empty. */
  reloadMax: number;
  reloadEmpty: boolean;
}

/** Simulation parameters a map twist can change. */
export interface SimParams {
  gravityMult: number;
  frictionMult: number;
  speedMult: number;
  damageMult: number;
  jumpMult: number;
}

export const defaultParams = (): SimParams => ({ gravityMult: 1, frictionMult: 1, speedMult: 1, damageMult: 1, jumpMult: 1 });

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAP_RATE = 30;
export const MAX_HP = 100;
