/**
 * Movement tuning. Every feel number lives here so it can be tweaked in one
 * place (and live from the in-game tuning panel in dev builds).
 */
export const MOVE = {
  runSpeed: 6.2, // default (no shift)
  sprintSpeed: 9.6, // hold shift
  crouchSpeed: 3.2,
  groundAccel: 16, // Quake-style: fraction of wish speed gained per second
  friction: 10,
  stopSpeed: 3.5,
  airAccel: 14,
  airCap: 2.2, // air steering cap (m/s); higher = more air control
  gravity: 30,
  jumpHeight: 1.15,
  fallGravityMult: 1.3, // extra gravity on the way down, so jumps feel heavy instead of floaty
  coyoteTime: 0.12,
  jumpBuffer: 0.12,
  slideMinSpeed: 5.5,
  slideBoost: 3.5,
  slideTime: 0.9,
  slideCooldown: 1.0,
  slideFriction: 0.6,
  slideSteer: 4,
  slideJumpKeep: 0.95,
  stepHeight: 0.45,
  adsSpeedMult: 0.72,
  halfWidth: 0.3,
  standHeight: 1.8,
  crouchHeight: 1.1,
  standEye: 1.62,
  crouchEye: 0.95,
};
export type MoveTuning = typeof MOVE;
