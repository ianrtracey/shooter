/**
 * Kinematic character controller (Quake/Source style). Deterministic: the
 * client runs it for prediction and the server runs it for truth.
 */
import { MOVE } from './content/movement';
import type { Body, Input, SimParams } from './types';
import type { World } from './world';

export const bodyHeight = (b: Body) => (b.crouched ? MOVE.crouchHeight : MOVE.standHeight);
export const eyeHeight = (b: Body) => (b.crouched ? MOVE.crouchEye : MOVE.standEye);
export const hspeed = (b: Body) => Math.hypot(b.vx, b.vz);

export interface MoveEvents { jumped: boolean; landed: number; slid: boolean }

export function stepBody(b: Body, inp: Input, world: World, p: SimParams, dt: number): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: 0, slid: false };
  b.yaw = inp.yaw;
  b.pitch = inp.pitch;

  // timers and edge-triggered buttons
  if (inp.jump && !b.jumpHeld) b.jumpBuf = MOVE.jumpBuffer;
  else b.jumpBuf = Math.max(0, b.jumpBuf - dt);
  const crouchPressed = inp.crouch && !b.crouchHeld;
  b.jumpHeld = inp.jump;
  b.crouchHeld = inp.crouch;
  b.slideCd = Math.max(0, b.slideCd - dt);
  b.airT = b.onGround ? 0 : b.airT + dt;

  // wish direction from input, rotated by yaw (yaw 0 faces -Z)
  let mx = inp.mx, mz = inp.mz;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
  const wx = mx * c - mz * s, wz = -mx * s - mz * c;
  const wl = Math.hypot(wx, wz);
  const dx = wl > 0 ? wx / wl : 0, dz = wl > 0 ? wz / wl : 0;

  // crouch / slide
  if (inp.crouch) {
    if (!b.crouched) b.crouched = true;
    if (crouchPressed && b.onGround && b.slideCd <= 0 && hspeed(b) >= MOVE.slideMinSpeed) {
      const sp = hspeed(b);
      b.vx += (b.vx / sp) * MOVE.slideBoost;
      b.vz += (b.vz / sp) * MOVE.slideBoost;
      b.slideT = MOVE.slideTime;
      b.slideCd = MOVE.slideCooldown;
      ev.slid = true;
    }
  } else if (b.crouched && !world.overlaps(b.x, b.y, b.z, MOVE.halfWidth, MOVE.standHeight)) {
    b.crouched = false;
    b.slideT = 0;
  }
  if (b.slideT > 0) {
    b.slideT -= dt;
    if (hspeed(b) < 4 || !b.crouched) b.slideT = 0;
  }
  const sliding = b.slideT > 0;

  // jump (with coyote time and buffering)
  let jumpedNow = false;
  if (b.jumpBuf > 0 && (b.onGround || b.airT < MOVE.coyoteTime) && b.vy <= 0.01) {
    const g = MOVE.gravity * p.gravityMult;
    b.vy = Math.sqrt(2 * g * MOVE.jumpHeight * p.jumpMult);
    if (sliding) { b.vx *= MOVE.slideJumpKeep; b.vz *= MOVE.slideJumpKeep; b.slideT = 0; }
    b.onGround = false;
    b.airT = MOVE.coyoteTime;
    b.jumpBuf = 0;
    jumpedNow = true;
    ev.jumped = true;
  }

  // sprint works forward and sideways, not when backpedalling
  const sprinting = inp.sprint && inp.mz >= 0 && ml > 0.1;
  const wishSpeed = (b.crouched && !sliding ? MOVE.crouchSpeed : sprinting ? MOVE.sprintSpeed : MOVE.runSpeed) * p.speedMult * Math.min(1, ml);

  if (b.onGround && !jumpedNow) {
    // friction
    const sp = hspeed(b);
    if (sp > 0) {
      const fr = (sliding ? MOVE.slideFriction : MOVE.friction) * p.frictionMult;
      const drop = Math.max(sp, MOVE.stopSpeed) * fr * dt;
      const ns = Math.max(0, sp - drop) / sp;
      b.vx *= ns; b.vz *= ns;
    }
    if (sliding) accelerate(b, dx, dz, wishSpeed, MOVE.slideSteer * p.frictionMult, dt);
    else accelerate(b, dx, dz, wishSpeed, MOVE.groundAccel * Math.max(0.15, p.frictionMult), dt);
  } else {
    airAccelerate(b, dx, dz, wishSpeed, dt);
  }

  b.vy -= MOVE.gravity * p.gravityMult * (b.vy < 0 ? MOVE.fallGravityMult : 1) * dt;

  // integrate with collision, one axis at a time
  const wasGround = b.onGround;
  const fallSpeed = -b.vy;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.vx), Math.abs(b.vy), Math.abs(b.vz)) * dt / 0.2));
  const h = bodyHeight(b);
  b.onGround = false;
  for (let i = 0; i < steps; i++) {
    moveHorizontal(b, 'x', (b.vx * dt) / steps, world, h, wasGround);
    moveHorizontal(b, 'z', (b.vz * dt) / steps, world, h, wasGround);
    const vyd = (b.vy * dt) / steps;
    const ny = b.y + vyd;
    const hit = world.overlaps(b.x, ny, b.z, MOVE.halfWidth, h);
    if (hit) {
      if (vyd < 0) { b.y = hit.y1 + 1e-4; b.onGround = true; }
      else b.y = hit.y0 - h - 1e-4;
      b.vy = 0;
    } else b.y = ny;
  }
  if (b.onGround && !wasGround && fallSpeed > 4) ev.landed = fallSpeed;
  return ev;
}

function accelerate(b: Body, dx: number, dz: number, wishSpeed: number, accel: number, dt: number) {
  const cur = b.vx * dx + b.vz * dz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  const a = Math.min(accel * wishSpeed * dt, add);
  b.vx += a * dx; b.vz += a * dz;
}

function airAccelerate(b: Body, dx: number, dz: number, wishSpeed: number, dt: number) {
  const capped = Math.min(wishSpeed, MOVE.airCap);
  const cur = b.vx * dx + b.vz * dz;
  const add = capped - cur;
  if (add <= 0) return;
  const a = Math.min(MOVE.airAccel * wishSpeed * dt, add);
  b.vx += a * dx; b.vz += a * dz;
}

function moveHorizontal(b: Body, axis: 'x' | 'z', d: number, world: World, h: number, grounded: boolean) {
  if (d === 0) return;
  const nx = axis === 'x' ? b.x + d : b.x, nz = axis === 'z' ? b.z + d : b.z;
  const hit = world.overlaps(nx, b.y, nz, MOVE.halfWidth, h);
  if (!hit) { b.x = nx; b.z = nz; return; }
  // step up small ledges
  if (grounded && hit.y1 - b.y <= MOVE.stepHeight) {
    const sy = hit.y1 + 1e-3;
    if (!world.overlaps(nx, sy, nz, MOVE.halfWidth, h)) { b.x = nx; b.z = nz; b.y = sy; return; }
  }
  const hw = MOVE.halfWidth + 1e-4;
  if (axis === 'x') { b.x = d > 0 ? hit.x0 - hw : hit.x1 + hw; b.vx = 0; }
  else { b.z = d > 0 ? hit.z0 - hw : hit.z1 + hw; b.vz = 0; }
}
