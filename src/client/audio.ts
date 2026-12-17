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

/** A gunshot from a weapon's sound recipe. */
export function gunshot(s: WeaponDef['sfx'], dist = 0, pan = 0) {
  if (!ctx) return;
  const t = ctx.currentTime, v = s.volume, d = out(dist, pan, s.tail, 0.9);
  const jitter = 0.94 + Math.random() * 0.12;
  // blast: bright filtered noise that darkens as it decays
  noiseBurst(d, t, 'lowpass', s.crack * jitter, s.crack * 0.12, 0.7, 0.9 * v, 0.002, s.decay);
  // crack: very short high transient
  noiseBurst(d, t, 'highpass', 2500, 1800, 0.5, 0.5 * v, 0.001, 0.035);
  // body: pitched thump
  tone(d, t, 'sine', s.thump * 3 * jitter, s.thump * 0.55, 0.09, 1.1 * v, 0.002, Math.min(0.35, s.decay * 0.9));
  tone(d, t, 'triangle', s.thump * 1.5 * jitter, s.thump * 0.4, 0.06, 0.35 * v, 0.002, 0.08);
  // mechanism: slide / bolt clicks
  if (s.mech > 0 && dist < 25) {
    noiseBurst(d, t + 0.004, 'bandpass', 3800, 3000, 6, 0.35 * s.mech * v, 0.001, 0.02);
    noiseBurst(d, t + 0.055 + Math.random() * 0.01, 'bandpass', 2600, 2200, 8, 0.25 * s.mech * v, 0.001, 0.025);
  }
  // energy weapons
  if (s.zap > 0) {
    tone(d, t, 'sawtooth', 2400, 160, 0.32, 0.18 * s.zap * v, 0.004, 0.4);
    tone(d, t, 'sine', 900, 1800, 0.25, 0.25 * s.zap * v, 0.01, 0.35);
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
      const d = out(0, 0, 0, 0.45);
      tone(d, t, 'sine', 1650, 1550, 0.05, 0.7, 0.001, 0.06);
      noiseBurst(d, t, 'highpass', 5000, 4000, 1, 0.25, 0.001, 0.02);
      break;
    }
    case 'head': {
      const d = out(0, 0, 0.1, 0.5);
      tone(d, t, 'sine', 2350, 2300, 0.1, 0.7, 0.001, 0.12);
      tone(d, t + 0.03, 'sine', 3150, 3100, 0.1, 0.5, 0.001, 0.16);
      break;
    }
    case 'kill': {
      const d = out(0, 0, 0.25, 0.45);
      tone(d, t, 'sine', 880, 880, 0.1, 0.6, 0.003, 0.18);
      tone(d, t + 0.07, 'sine', 1320, 1320, 0.1, 0.5, 0.003, 0.3);
      tone(d, t, 'sine', 110, 60, 0.15, 0.6, 0.003, 0.2);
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
