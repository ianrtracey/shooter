/**
 * Synthesized audio. Everything is built from WebAudio nodes at play time:
 * filtered noise for blasts, pitched sine bodies for punch, a shared
 * convolution reverb for the room tail, and a compressor on the master bus.
 * Guns describe their sound with a few numbers (see WeaponDef.sfx).
 */
import type { WeaponDef } from '../shared/content/weapon';

let ctx: AudioContext | null = null;
let master: GainNode;
let reverb: ConvolverNode;
let reverbIn: GainNode;
let noise: AudioBuffer;
let slap: GainNode; // outdoor slapback echo send
let clipCurve: Float32Array<ArrayBuffer>;
export let volume = 0.7;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return; }
  ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.15;
  master = ctx.createGain(); master.gain.value = volume;
  master.connect(comp).connect(ctx.destination);
  // reverb: generated stereo impulse, a medium concrete room
  reverb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < 400 ? i / 400 : 1); }
  }
  reverb.buffer = ir;
  reverbIn = ctx.createGain(); reverbIn.gain.value = 0.55;
  const revLP = ctx.createBiquadFilter(); revLP.type = 'lowpass'; revLP.frequency.value = 3500;
  reverbIn.connect(revLP).connect(reverb).connect(master);
  // slapback: a short filtered echo off distant walls, what makes gunfire sound big
  slap = ctx.createGain(); slap.gain.value = 0.32;
  const dl = ctx.createDelay(1); dl.delayTime.value = 0.11;
  const fb = ctx.createGain(); fb.gain.value = 0.28;
  const slapLP = ctx.createBiquadFilter(); slapLP.type = 'lowpass'; slapLP.frequency.value = 1900;
  const slapHP = ctx.createBiquadFilter(); slapHP.type = 'highpass'; slapHP.frequency.value = 180;
  slap.connect(dl).connect(slapLP).connect(slapHP).connect(master);
  slapHP.connect(fb).connect(dl);
  // soft clipper: drives gunshot layers into each other like a recording that's a bit hot
  clipCurve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; clipCurve[i] = Math.tanh(x * 2.6) / Math.tanh(2.6); }
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
}
export function setVolume(v: number) { volume = v; if (ctx) master.gain.value = v; }

/** Output chain for one sound: distance muffling, gain, pan, and a reverb send. */
function out(dist: number, pan: number, wet: number, gainMul = 1) {
  const c = ctx!;
  const g = c.createGain();
  g.gain.value = gainMul / (1 + dist * 0.06);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(900, 18000 / (1 + dist * 0.12));
  const p = c.createStereoPanner(); p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
  g.connect(lp).connect(p).connect(master);
  const send = c.createGain(); send.gain.value = wet * (1 + Math.min(dist, 40) * 0.03);
  p.connect(send).connect(reverbIn);
  return g;
}

function env(g: GainNode, t0: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}

function noiseBurst(dest: AudioNode, t0: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number, decay: number) {
  const c = ctx!;
  const src = c.createBufferSource(); src.buffer = noise; src.loop = true;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + attack + decay);
  const g = c.createGain(); env(g, t0, peak, attack, decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + attack + decay + 0.05);
}

function tone(dest: AudioNode, t0: number, type: OscillatorType, f0: number, f1: number, slide: number, peak: number, attack: number, decay: number) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + slide);
  const g = c.createGain(); env(g, t0, peak, attack, decay);
  o.connect(g).connect(dest);
  o.start(t0); o.stop(t0 + attack + decay + 0.05);
}

/**
 * A gunshot from a weapon's sound recipe. Layers, from front to back:
 * a broadband transient, the supersonic crack, the muzzle blast body, a sub
 * thump, all saturated together; then mechanism clicks, a slapback echo and
 * the room reverb. Far away shots lose the top end and the transient.
 */
export function gunshot(s: WeaponDef['sfx'], dist = 0, pan = 0) {
  if (!ctx) return;
  const c = ctx, t = c.currentTime, v = s.volume, d = out(dist, pan, s.tail, 0.85);
  const near = Math.max(0, 1 - dist / 30);
  const jitter = 0.95 + Math.random() * 0.1;
  const sh = c.createWaveShaper(); sh.curve = clipCurve; sh.oversample = '2x';
  const pre = c.createGain(); pre.gain.value = 1.25;
  pre.connect(sh).connect(d);
  // transient: the first millisecond that makes it hit
  noiseBurst(pre, t, 'highpass', 1200, 900, 0.4, 1.3 * v * (0.3 + near * 0.7), 0.0004, 0.014);
  // crack
  noiseBurst(pre, t, 'bandpass', s.crack * 1.1 * jitter, s.crack * 0.6, 0.8, 1.0 * v, 0.001, 0.05);
  // blast body: dark noise that rolls off
  noiseBurst(pre, t, 'lowpass', s.crack * 0.55 * jitter, Math.max(90, s.thump * 0.9), 0.9, 1.1 * v, 0.0015, s.decay * 1.1);
  // sub thump: the chest punch
  tone(pre, t, 'sine', s.thump * 2.2 * jitter, s.thump * 0.45, 0.07, 1.5 * v, 0.0015, Math.min(0.45, s.decay * 1.3));
  tone(pre, t, 'triangle', s.thump * 4 * jitter, s.thump, 0.03, 0.45 * v, 0.001, 0.05);
  // slapback echo and a dark low tail
  const sl = c.createGain(); sl.gain.value = (0.6 + s.tail) * v * (dist > 0 ? 1.3 : 1);
  d.connect(sl).connect(slap);
  noiseBurst(d, t + 0.02, 'lowpass', 500, 80, 0.7, 0.35 * v * s.tail, 0.02, s.decay * 2.2 + 0.2);
  // mechanism: bolt / slide cycling, only audible up close
  if (s.mech > 0 && dist < 20) {
    noiseBurst(d, t + 0.006, 'bandpass', 4200, 3400, 7, 0.4 * s.mech * v, 0.0005, 0.018);
    noiseBurst(d, t + 0.05 + Math.random() * 0.01, 'bandpass', 2800, 2300, 9, 0.32 * s.mech * v, 0.0005, 0.03);
    tone(d, t + 0.05, 'square', 1900, 1500, 0.02, 0.05 * s.mech * v, 0.0005, 0.025);
  }
  // energy weapons
  if (s.zap > 0) {
    tone(d, t, 'sawtooth', 2400, 160, 0.32, 0.18 * s.zap * v, 0.004, 0.4);
    tone(d, t, 'sine', 900, 1800, 0.25, 0.25 * s.zap * v, 0.01, 0.35);
  }
}

/** A bullet hitting the world at a distance. Concrete thwack, sometimes a ricochet. */
export function impact(dist: number, pan: number, big = 1) {
  if (!ctx) return;
  const t = ctx.currentTime, d = out(dist, pan, 0.15, 0.4 * big);
  noiseBurst(d, t, 'bandpass', 2400 + Math.random() * 1500, 1200, 1.4, 0.9, 0.0005, 0.03);
  noiseBurst(d, t, 'lowpass', 900, 180, 1, 0.6, 0.001, 0.07);
  if (Math.random() < 0.18 && dist < 30) tone(d, t + 0.01, 'sine', 3600 + Math.random() * 1500, 1600 + Math.random() * 500, 0.22, 0.09, 0.005, 0.24);
}

/** A bullet passing close to your head. */
export function whiz(pan: number, closeness: number) {
  if (!ctx) return;
  const t = ctx.currentTime, d = out(0, pan, 0.05, 0.5 * closeness);
  noiseBurst(d, t, 'bandpass', 5200, 1800, 2.5, 0.9, 0.012, 0.11);
  tone(d, t, 'sine', 1800 + Math.random() * 600, 700, 0.12, 0.12, 0.01, 0.1);
}

/** Spent casings landing on the floor. */
export function shells(count = 1) {
  if (!ctx) return;
  const t = ctx.currentTime + 0.32 + Math.random() * 0.08, d = out(0, 0.4, 0.05, 0.16);
  for (let i = 0; i < count; i++) {
    const tt = t + i * 0.012;
    tone(d, tt, 'sine', 5200 + Math.random() * 1500, 5000, 0.05, 0.35, 0.0005, 0.06);
    tone(d, tt + 0.09, 'sine', 6100 + Math.random() * 1200, 6000, 0.05, 0.18, 0.0005, 0.04);
  }
}

type Named = 'jump' | 'land' | 'step' | 'slide' | 'hit' | 'head' | 'kill' | 'hurt' | 'pickup' | 'empty' | 'reload' | 'tick' | 'go' | 'death';

/** Named game sounds. */
export function play(name: Named, dist = 0, pan = 0, intensity = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  switch (name) {
    case 'step': {
      const d = out(dist, pan, 0.05, 0.35 * intensity);
      noiseBurst(d, t, 'lowpass', 900 + Math.random() * 300, 200, 1, 0.8, 0.004, 0.07);
      noiseBurst(d, t, 'bandpass', 3000, 2500, 2, 0.12, 0.002, 0.03);
      break;
    }
    case 'jump': {
      const d = out(dist, pan, 0.05, 0.4);
      noiseBurst(d, t, 'bandpass', 500, 1400, 1.2, 0.35, 0.03, 0.14);
      noiseBurst(d, t, 'lowpass', 700, 200, 1, 0.5, 0.003, 0.06);
      break;
    }
    case 'land': {
      const d = out(dist, pan, 0.1, 0.5 * Math.min(1.5, intensity));
      noiseBurst(d, t, 'lowpass', 700, 120, 1, 1, 0.003, 0.14);
      tone(d, t, 'sine', 110, 50, 0.1, 0.6, 0.003, 0.12);
      break;
    }
    case 'slide': {
      const d = out(dist, pan, 0.05, 0.3);
      noiseBurst(d, t, 'bandpass', 1800, 700, 0.8, 0.6, 0.03, 0.55);
      break;
    }
    case 'hit': {
      // hitmarker tick plus a meaty body thud
      const d = out(0, 0, 0, 0.55);
      noiseBurst(d, t, 'bandpass', 2700, 2300, 2.5, 0.9, 0.0005, 0.022);
      tone(d, t, 'triangle', 1250, 1150, 0.03, 0.22, 0.0005, 0.035);
      noiseBurst(d, t + 0.004, 'lowpass', 750, 140, 1.2, 0.9, 0.001, 0.08);
      tone(d, t + 0.004, 'sine', 170, 70, 0.08, 0.7, 0.001, 0.09);
      break;
    }
    case 'head': {
      // headshot: a bright metallic ping that cuts through everything
      const d = out(0, 0, 0.15, 0.55);
      noiseBurst(d, t, 'highpass', 3500, 3000, 0.7, 0.8, 0.0004, 0.02);
      tone(d, t, 'sine', 2960, 2930, 0.2, 0.55, 0.0006, 0.32);
      tone(d, t, 'sine', 4420, 4400, 0.2, 0.3, 0.0006, 0.22);
      tone(d, t, 'sine', 6230, 6200, 0.2, 0.15, 0.0006, 0.14);
      tone(d, t, 'sine', 180, 70, 0.08, 0.6, 0.001, 0.08);
      break;
    }
    case 'kill': {
      // kill confirm: heavy thump plus a rising two-note chime
      const d = out(0, 0, 0.25, 0.55);
      tone(d, t, 'sine', 140, 45, 0.2, 1, 0.002, 0.28);
      noiseBurst(d, t, 'lowpass', 1400, 120, 1, 0.7, 0.001, 0.16);
      tone(d, t + 0.05, 'triangle', 988, 988, 0.1, 0.32, 0.002, 0.14);
      tone(d, t + 0.12, 'triangle', 1480, 1480, 0.1, 0.32, 0.002, 0.3);
      break;
    }
    case 'death': {
      const d = out(0, 0, 0.4, 0.5);
      tone(d, t, 'sine', 300, 60, 0.6, 0.6, 0.01, 0.7);
      noiseBurst(d, t, 'lowpass', 600, 80, 1, 0.5, 0.005, 0.4);
      break;
    }
    case 'hurt': {
      const d = out(0, 0, 0.05, 0.55);
      tone(d, t, 'sine', 160, 70, 0.12, 0.9, 0.002, 0.14);
      noiseBurst(d, t, 'lowpass', 1200, 200, 1, 0.5, 0.002, 0.08);
      break;
    }
    case 'pickup': {
      const d = out(dist, pan, 0.1, 0.5);
      noiseBurst(d, t, 'bandpass', 2200, 1800, 5, 0.6, 0.001, 0.04);
      noiseBurst(d, t + 0.09, 'bandpass', 3200, 2800, 6, 0.6, 0.001, 0.05);
      tone(d, t + 0.09, 'sine', 420, 380, 0.05, 0.25, 0.002, 0.08);
      break;
    }
    case 'empty': {
      const d = out(0, 0, 0.05, 0.4);
      noiseBurst(d, t, 'bandpass', 3500, 3000, 8, 0.7, 0.001, 0.025);
      break;
    }
    case 'reload': {
      const d = out(dist, pan, 0.08, 0.45);
      noiseBurst(d, t + 0.1, 'bandpass', 1600, 1400, 4, 0.6, 0.002, 0.05); // mag out
      noiseBurst(d, t + 0.55 * intensity, 'bandpass', 2400, 2100, 5, 0.7, 0.002, 0.05); // mag in
      noiseBurst(d, t + 0.85 * intensity, 'bandpass', 3400, 3000, 6, 0.6, 0.001, 0.04); // rack
      break;
    }
    case 'tick': {
      const d = out(0, 0, 0.15, 0.3);
      tone(d, t, 'sine', 880, 880, 0.1, 0.6, 0.004, 0.12);
      break;
    }
    case 'go': {
      const d = out(0, 0, 0.3, 0.35);
      for (const [f, dt] of [[660, 0], [990, 0.05], [1320, 0.1]] as const) tone(d, t + dt, 'sine', f, f, 0.1, 0.5, 0.005, 0.35);
      break;
    }
  }
}
