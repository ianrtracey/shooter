/**
 * Synthesized audio. Everything is built from WebAudio nodes at play time:
 * filtered noise for blasts, pitched sine bodies for punch, a shared
 * convolution reverb for the room tail, and a compressor on the master bus.
 * Guns describe their sound with a few numbers (see WeaponDef.sfx).
 */
import type { WeaponDef } from '../shared/content/weapon';
import { WEAPONS } from '../shared/content/weapons';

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
  loadSamples();
}

// ------------------------------------------------------------------ recorded gunshots

/**
 * Real gunshot recordings (The Free Firearm Sound Library, CC0), a few variants per gun,
 * picked at random with a small pitch change so repeated shots never sound identical.
 */
const samples = new Map<string, AudioBuffer[]>();
const lastPick = new Map<string, number>();

function loadSamples() {
  for (const w of WEAPONS) {
    for (let i = 1; i <= w.sfx.samples; i++) {
      fetch(`/sfx/guns/${w.id}-${i}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
        .then((b) => ctx!.decodeAudioData(b))
        .then((buf) => { const list = samples.get(w.id) ?? []; list.push(trimLead(buf)); samples.set(w.id, list); })
        .catch(() => {}); // missing file: that gun falls back to the synth
    }
  }
}

/** Cut decoder padding / silence before the shot so it lands on the same frame as the muzzle flash. */
function trimLead(buf: AudioBuffer): AudioBuffer {
  const ch = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < Math.min(ch.length, buf.sampleRate * 0.2); i++) peak = Math.max(peak, Math.abs(ch[i]));
  let start = 0;
  while (start < ch.length && Math.abs(ch[start]) < peak * 0.05) start++;
  start = Math.max(0, start - Math.floor(buf.sampleRate * 0.001));
  if (start < 8) return buf;
  const out = ctx!.createBuffer(buf.numberOfChannels, buf.length - start, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(start), c);
  return out;
}

function pickSample(id: string): AudioBuffer | null {
  const list = samples.get(id);
  if (!list?.length) return null;
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === lastPick.get(id)) i = (i + 1) % list.length;
  lastPick.set(id, i);
  return list[i];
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
export function gunshot(def: WeaponDef, dist = 0, pan = 0, lowAmmo = 0) {
  if (!ctx) return;
  const buf = pickSample(def.id);
  if (buf) return recordedShot(def, buf, dist, pan, lowAmmo);
  const s = def.sfx;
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
  // last rounds in the mag: a hollow, higher ring from the mechanism, so you hear you're running dry
  if (lowAmmo > 0 && dist === 0) tone(d, t + 0.01, 'sine', 3800 + lowAmmo * 900, 3700, 0.05, 0.12 * lowAmmo, 0.0005, 0.09);
  // energy weapons
  if (s.zap > 0) {
    tone(d, t, 'sawtooth', 2400, 160, 0.32, 0.18 * s.zap * v, 0.004, 0.4);
    tone(d, t, 'sine', 900, 1800, 0.25, 0.25 * s.zap * v, 0.01, 0.35);
  }
}

/**
 * A recorded shot, sweetened: the recording carries the crack and the blast, a sub
 * layer adds the chest thump a microphone misses, plus the gun's mechanism up close,
 * a slapback echo and the room. Far shots get darker, wetter and arrive a bit later.
 */
function recordedShot(def: WeaponDef, buf: AudioBuffer, dist: number, pan: number, lowAmmo: number) {
  const c = ctx!, s = def.sfx, v = s.volume;
  const t = c.currentTime + Math.min(0.12, dist / 343); // speed of sound
  const d = out(dist, pan, s.tail * 0.7, 1);
  const src = c.createBufferSource(); src.buffer = buf;
  src.playbackRate.value = 0.95 + Math.random() * 0.09;
  const g = c.createGain(); g.gain.value = s.sampleGain * v * 1.6;
  // a touch of saturation glues the recording and the sub together and makes it loud
  const sh = c.createWaveShaper(); sh.curve = clipCurve;
  src.connect(g).connect(sh).connect(d);
  src.start(t);
  if (dist < 25) tone(d, t, 'sine', s.thump * 1.6, s.thump * 0.45, 0.08, 0.7 * v * (1 - dist / 25), 0.002, Math.min(0.3, s.decay));
  const sl = c.createGain(); sl.gain.value = (0.4 + s.tail) * v * (dist > 0 ? 1.4 : 1);
  d.connect(sl).connect(slap);
  if (s.mech > 0 && dist < 15) {
    noiseBurst(d, t + 0.05 + Math.random() * 0.01, 'bandpass', 2800, 2300, 9, 0.22 * s.mech * v, 0.0005, 0.03);
  }
  if (lowAmmo > 0 && dist === 0) tone(d, t + 0.01, 'sine', 3800 + lowAmmo * 900, 3700, 0.05, 0.12 * lowAmmo, 0.0005, 0.09);
  if (s.zap > 0) {
    tone(d, t, 'sawtooth', 2400, 160, 0.32, 0.15 * s.zap * v, 0.004, 0.4);
    tone(d, t, 'sine', 900, 1800, 0.25, 0.2 * s.zap * v, 0.01, 0.35);
  }
}

/** A bullet hitting the world. Concrete cracks and kicks up grit, metal clangs, wood thunks; sometimes a ricochet. */
export function impact(dist: number, pan: number, surface: Surface = 'concrete') {
  if (!ctx) return;
  const t = ctx.currentTime, d = out(dist, pan, 0.15, 0.42);
  if (surface === 'metal') {
    noiseBurst(d, t, 'highpass', 3000, 2500, 0.7, 0.8, 0.0004, 0.02);
    const f = 1500 + Math.random() * 900;
    tone(d, t, 'triangle', f, f * 0.97, 0.2, 0.3, 0.0005, 0.28);
    tone(d, t, 'sine', f * 2.76, f * 2.7, 0.2, 0.15, 0.0005, 0.18);
  } else if (surface === 'wood') {
    noiseBurst(d, t, 'lowpass', 1600, 300, 1, 1, 0.0005, 0.06);
    tone(d, t, 'sine', 260, 150, 0.05, 0.5, 0.0005, 0.07);
    noiseBurst(d, t + 0.01, 'bandpass', 3000, 2000, 2, 0.3, 0.001, 0.05); // splinters
  } else {
    noiseBurst(d, t, 'bandpass', 2400 + Math.random() * 1500, 1200, 1.4, 0.9, 0.0005, 0.03);
    noiseBurst(d, t, 'lowpass', 900, 180, 1, 0.6, 0.001, 0.07);
    noiseBurst(d, t + 0.02, 'highpass', 4000, 3000, 0.5, 0.15, 0.01, 0.12); // debris
  }
  if (Math.random() < (surface === 'metal' ? 0.35 : 0.15) && dist < 30) tone(d, t + 0.01, 'sine', 3600 + Math.random() * 1500, 1600 + Math.random() * 500, 0.22, 0.09, 0.005, 0.24);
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

type Named = 'jump' | 'land' | 'step' | 'slide' | 'hit' | 'head' | 'kill' | 'hurt' | 'pickup' | 'empty' | 'reload' | 'tick' | 'go' | 'death' | 'equip' | 'aim' | 'roundWin' | 'roundLose';

/** Named game sounds. */
export function play(name: Named, dist = 0, pan = 0, intensity = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  switch (name) {
    case 'step': footstep('concrete', 'run', dist, pan, intensity); break;
    case 'jump': {
      // push-off scuff plus a cloth and gear whoosh
      const d = out(dist, pan, 0.05, 0.45);
      noiseBurst(d, t, 'bandpass', 1800, 900, 1.5, 0.45, 0.002, 0.05);
      noiseBurst(d, t + 0.02, 'bandpass', 600, 1600, 1.1, 0.4, 0.04, 0.16);
      gear(d, t + 0.03, 0.35);
      break;
    }
    case 'land': {
      // weight hitting the floor; hard landings rattle your kit
      const k = Math.min(1.6, intensity);
      const d = out(dist, pan, 0.12, 0.55 * k);
      noiseBurst(d, t, 'lowpass', 900, 120, 1, 1, 0.002, 0.12 + 0.06 * k);
      tone(d, t, 'sine', 120, 45, 0.12, 0.9, 0.002, 0.16);
      noiseBurst(d, t + 0.01, 'bandpass', 2600, 1800, 2, 0.35, 0.001, 0.04);
      if (k > 0.7) gear(d, t + 0.04, 0.5 * k);
      break;
    }
    case 'slide': {
      // knee-slide: a long friction scrape that fades out over the slide
      const d = out(dist, pan, 0.06, 0.38);
      noiseBurst(d, t, 'bandpass', 2200, 600, 0.9, 0.7, 0.03, 0.8);
      noiseBurst(d, t, 'lowpass', 500, 150, 1, 0.5, 0.02, 0.6);
      gear(d, t, 0.4);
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
      // dry fire: trigger reset and a hollow hammer click
      const d = out(0, 0, 0.04, 0.5);
      noiseBurst(d, t, 'bandpass', 3800, 3300, 9, 0.8, 0.0005, 0.018);
      tone(d, t, 'square', 2200, 1800, 0.01, 0.06, 0.0005, 0.02);
      noiseBurst(d, t + 0.03, 'bandpass', 1700, 1500, 6, 0.4, 0.0005, 0.02);
      break;
    }
    case 'reload': {
      // remote players reloading: a generic mag swap, positioned
      const d = out(dist, pan, 0.08, 0.6);
      mech(d, t + 0.15, 'magOut'); mech(d, t + 0.75 * intensity, 'magIn'); mech(d, t + 1.05 * intensity, 'rack');
      break;
    }
    case 'equip': {
      const d = out(0, 0, 0.05, 0.5);
      gear(d, t, 0.6);
      mech(d, t + 0.12, 'rack');
      break;
    }
    case 'aim': {
      const d = out(0, 0, 0.02, 0.3);
      noiseBurst(d, t, 'bandpass', 1400, 2200, 1.2, 0.4, 0.02, 0.09);
      noiseBurst(d, t + 0.05, 'bandpass', 3500, 3000, 5, 0.15, 0.001, 0.02);
      break;
    }
    case 'roundWin': {
      const d = out(0, 0, 0.35, 0.4);
      for (const [f, dt] of [[523, 0], [659, 0.09], [784, 0.18], [1047, 0.27]] as const) tone(d, t + dt, 'triangle', f, f, 0.1, 0.45, 0.004, 0.5);
      tone(d, t, 'sine', 90, 50, 0.3, 0.6, 0.005, 0.5);
      break;
    }
    case 'roundLose': {
      const d = out(0, 0, 0.35, 0.4);
      for (const [f, dt] of [[392, 0], [330, 0.14], [262, 0.28]] as const) tone(d, t + dt, 'triangle', f, f * 0.98, 0.3, 0.4, 0.006, 0.55);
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

// ------------------------------------------------------------------ movement and gear

export type Surface = 'concrete' | 'metal' | 'wood';
export type Gait = 'walk' | 'run' | 'sprint' | 'crouch';

/** Gear and cloth rattle (straps, mags on the vest). */
function gear(d: AudioNode, t: number, amt: number) {
  noiseBurst(d, t, 'bandpass', 900 + Math.random() * 300, 1400, 0.9, 0.3 * amt, 0.02, 0.1);
  for (let i = 0; i < 2; i++) noiseBurst(d, t + 0.015 + i * (0.03 + Math.random() * 0.03), 'bandpass', 3800 + Math.random() * 2000, 3400, 7, 0.12 * amt, 0.0005, 0.02);
}

/**
 * One footstep: heel strike then toe roll, shaped by the floor and how fast you move.
 * Enemy footsteps go through here too, so they are loud and positional, like in CS.
 */
export function footstep(surface: Surface, gait: Gait, dist = 0, pan = 0, intensity = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const loud = { walk: 0.45, run: 0.75, sprint: 1, crouch: 0.22 }[gait] * intensity;
  const d = out(dist, pan, surface === 'metal' ? 0.2 : 0.07, 0.5 * loud);
  const p = 0.9 + Math.random() * 0.2;
  if (surface === 'metal') {
    noiseBurst(d, t, 'lowpass', 1400 * p, 300, 1, 0.8, 0.001, 0.06);
    tone(d, t, 'triangle', 410 * p, 380 * p, 0.1, 0.25, 0.001, 0.16);
    tone(d, t, 'sine', 1230 * p, 1200 * p, 0.1, 0.12, 0.001, 0.12);
    noiseBurst(d, t + 0.05, 'bandpass', 3000 * p, 2600, 3, 0.25, 0.001, 0.03);
  } else if (surface === 'wood') {
    noiseBurst(d, t, 'lowpass', 900 * p, 180, 1, 0.9, 0.001, 0.07);
    tone(d, t, 'sine', 190 * p, 120, 0.06, 0.45, 0.001, 0.09);
    noiseBurst(d, t + 0.045, 'bandpass', 1500 * p, 1200, 4, 0.3, 0.001, 0.03);
  } else {
    noiseBurst(d, t, 'lowpass', 1100 * p, 200, 1, 0.9, 0.001, 0.06);
    noiseBurst(d, t + 0.04 + Math.random() * 0.01, 'bandpass', 3200 * p, 2400, 2, 0.3, 0.001, 0.035); // grit under the toe
  }
  if (gait === 'sprint' && dist < 30) gear(d, t + 0.02, 0.6);
}

// ------------------------------------------------------------------ weapon mechanics

export type MechSound = 'magOut' | 'magIn' | 'rack' | 'boltBack' | 'boltFwd' | 'slideRelease' | 'shellIn' | 'pump' | 'cellOut' | 'cellIn' | 'charge' | 'draw';

/** Metallic mechanism layer: a sharp click, a body clack and a short metal ring. */
function clack(d: AudioNode, t: number, f: number, body: number, ring: number, peak = 1) {
  noiseBurst(d, t, 'bandpass', f, f * 0.85, 6, 0.9 * peak, 0.0005, 0.02);
  noiseBurst(d, t + 0.002, 'lowpass', body, body * 0.4, 1, 0.6 * peak, 0.001, 0.05);
  if (ring) tone(d, t, 'sine', ring, ring * 0.99, 0.1, 0.08 * peak, 0.001, 0.12);
}

function mech(d: AudioNode, t: number, kind: MechSound) {
  switch (kind) {
    case 'magOut': noiseBurst(d, t, 'bandpass', 2000, 1400, 3, 0.5, 0.001, 0.04); noiseBurst(d, t + 0.02, 'bandpass', 900, 600, 1.2, 0.35, 0.01, 0.12); break;
    case 'magIn': clack(d, t, 2600, 1200, 3100, 1.1); clack(d, t + 0.045, 3400, 1500, 0, 0.6); break;
    case 'rack': clack(d, t, 3000, 1400, 2400, 0.8); clack(d, t + 0.11, 2400, 1700, 3600, 1.1); break;
    case 'boltBack': clack(d, t, 2800, 1300, 2200, 0.8); break;
    case 'boltFwd': case 'slideRelease': clack(d, t, 2300, 1800, 3400, 1.2); break;
    case 'shellIn': clack(d, t, 1600, 700, 0, 0.8); noiseBurst(d, t + 0.03, 'bandpass', 2600, 2200, 4, 0.3, 0.001, 0.03); break;
    case 'pump': noiseBurst(d, t, 'bandpass', 1300, 900, 2, 0.7, 0.002, 0.06); clack(d, t + 0.05, 2100, 900, 1800, 1); noiseBurst(d, t + 0.16, 'bandpass', 1500, 1100, 2, 0.6, 0.002, 0.05); clack(d, t + 0.2, 2600, 1200, 2600, 1.2); break;
    case 'cellOut': tone(d, t, 'sine', 900, 300, 0.2, 0.2, 0.005, 0.22); noiseBurst(d, t, 'bandpass', 2400, 1800, 3, 0.4, 0.001, 0.05); break;
    case 'cellIn': clack(d, t, 2200, 1000, 0, 1); tone(d, t + 0.02, 'square', 140, 140, 0.1, 0.05, 0.002, 0.06); break;
    case 'charge': tone(d, t, 'sawtooth', 180, 1500, 0.55, 0.08, 0.02, 0.6); tone(d, t, 'sine', 400, 2600, 0.55, 0.16, 0.02, 0.6); tone(d, t + 0.58, 'sine', 2600, 2600, 0.1, 0.12, 0.002, 0.2); break;
    case 'draw': gear(d, t, 0.6); clack(d, t + 0.1, 2800, 1300, 0, 0.6); break;
  }
}

/** Weapon mechanism sound for your own gun (reload steps, slide, pump). */
export function mechanism(kind: MechSound, dist = 0, pan = 0, gain = 1) {
  if (!ctx) return;
  mech(out(dist, pan, 0.06, 0.55 * gain), ctx.currentTime, kind);
}

// ------------------------------------------------------------------ loops

interface Loop { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }
let wind: Loop | null = null, slideLoop: Loop | null = null, amb: Loop | null = null, ambHum: OscillatorNode | null = null, ambGain: GainNode | null = null;

function loop(type: BiquadFilterType, f: number, q: number): Loop {
  const c = ctx!;
  const src = c.createBufferSource(); src.buffer = noise; src.loop = true;
  const filter = c.createBiquadFilter(); filter.type = type; filter.frequency.value = f; filter.Q.value = q;
  const gain = c.createGain(); gain.gain.value = 0;
  src.connect(filter).connect(gain).connect(master);
  src.start();
  return { src, gain, filter };
}

/**
 * Continuous sounds, updated every frame: wind rushing past at speed or in the air,
 * the scrape of a slide, the map's room tone, and a heartbeat when you're nearly dead.
 */
let beatT = 0;
export function updateLoops(dt: number, s: { speed: number; air: boolean; sliding: boolean; hp: number; alive: boolean; night: boolean }) {
  if (!ctx || ctx.state !== 'running') return;
  wind ??= loop('bandpass', 600, 0.6);
  slideLoop ??= loop('bandpass', 1600, 0.8);
  if (!amb) {
    amb = loop('lowpass', 400, 0.5);
    ambGain = ctx.createGain(); ambGain.gain.value = 0; ambGain.connect(master);
    ambHum = ctx.createOscillator(); ambHum.type = 'sine'; ambHum.frequency.value = 58; ambHum.connect(ambGain); ambHum.start();
  }
  const t = ctx.currentTime, tc = 0.08;
  const w = s.alive ? Math.max(0, Math.min(1, (s.speed - 8) / 10)) * 0.12 + (s.air ? 0.03 : 0) : 0;
  wind.gain.gain.setTargetAtTime(w, t, tc);
  wind.filter.frequency.setTargetAtTime(500 + s.speed * 60, t, tc);
  slideLoop.gain.gain.setTargetAtTime(s.sliding && s.alive ? 0.1 * Math.min(1, s.speed / 10) : 0, t, 0.05);
  slideLoop.filter.frequency.setTargetAtTime(900 + s.speed * 120, t, 0.05);
  // room tone: a little wind outside by day, electrical hum of sodium lamps at night
  amb.gain.gain.setTargetAtTime(s.night ? 0.03 : 0.045, t, 0.5);
  amb.filter.frequency.setTargetAtTime(s.night ? 260 : 520, t, 0.5);
  ambGain!.gain.setTargetAtTime(s.night ? 0.012 : 0, t, 0.5);
  // heartbeat under 35 hp, faster the closer to death
  if (s.alive && s.hp > 0 && s.hp < 35) {
    beatT -= dt;
    if (beatT <= 0) {
      beatT = 0.55 + (s.hp / 35) * 0.45;
      const d = out(0, 0, 0, 0.6 * (1 - s.hp / 50));
      tone(d, t, 'sine', 70, 45, 0.08, 1, 0.005, 0.12);
      tone(d, t + 0.16, 'sine', 62, 40, 0.08, 0.7, 0.005, 0.12);
    }
  } else beatT = 0;
}
