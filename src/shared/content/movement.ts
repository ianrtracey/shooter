/**
 * Movement tuning. Every feel number lives here so it can be tweaked in one
 * place (and live from the in-game tuning panel in dev builds).
 */
export const MOVE = {
  runSpeed: 7.5,
  sprintSpeed: 10,
  crouchSpeed: 3.5,
  groundAccel: 12, // Quake-style: fraction of wish speed gained per second
  friction: 6.5,
  stopSpeed: 2,
  airAccel: 14,
  airCap: 2.2, // air steering cap (m/s); higher = more air control
  gravity: 20,
  jumpHeight: 1.2,
  coyoteTime: 0.12,
  jumpBuffer: 0.12,
  slideMinSpeed: 6.0,
  slideBoost: 3,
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
