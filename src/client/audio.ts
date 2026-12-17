/**
 * Procedural sound effects. A sound is 7 numbers:
 * [volume, frequency Hz, attack s, sustain s, decay s, noise 0..1, pitch slide (octaves/s)].
 * Weapons carry their own numbers in their definition, so new guns get sounds for free.
 */
export type Sfx = number[];

export const SFX = {
  jump: [0.12, 260, 0.005, 0.02, 0.08, 0.1, 6],
  land: [0.18, 90, 0.002, 0.02, 0.1, 0.7, -4],
  slide: [0.12, 200, 0.02, 0.25, 0.2, 0.95, -1],
  hit: [0.25, 1500, 0.001, 0.02, 0.05, 0, 0],
  head: [0.3, 2200, 0.001, 0.03, 0.08, 0, 4],
  hurt: [0.3, 120, 0.002, 0.05, 0.15, 0.5, -6],
  kill: [0.3, 660, 0.005, 0.08, 0.25, 0, 3],
  pickup: [0.2, 440, 0.005, 0.03, 0.1, 0, 8],
  empty: [0.15, 1200, 0.001, 0.005, 0.03, 0.2, 0],
  reload: [0.12, 330, 0.005, 0.03, 0.06, 0.5, 2],
  tick: [0.18, 880, 0.002, 0.04, 0.08, 0, 0],
  go: [0.25, 660, 0.005, 0.15, 0.2, 0, 1],
} satisfies Record<string, Sfx>;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const cache = new Map<string, AudioBuffer>();
export let volume = 0.7;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return; }
  ctx = new AudioContext();
  master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
}
export function setVolume(v: number) { volume = v; if (master) master.gain.value = v; }

function render(p: Sfx): AudioBuffer {
  const key = p.join(',');
  const hit = cache.get(key); if (hit) return hit;
  const [vol, freq, a, s, d, noise, slide] = p;
  const sr = ctx!.sampleRate, len = Math.ceil((a + s + d) * sr), buf = ctx!.createBuffer(1, len, sr), data = buf.getChannelData(0);
  let phase = 0, lastNoise = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = t < a ? t / a : t < a + s ? 1 : Math.max(0, 1 - (t - a - s) / d);
    const f = freq * Math.pow(2, slide * t);
    phase += f / sr;
    const tone = (phase % 1) < 0.5 ? 1 : -1;
    if (i % Math.max(1, Math.round(sr / (f * 4))) === 0) lastNoise = Math.random() * 2 - 1;
    data[i] = (tone * (1 - noise) + lastNoise * noise) * env * vol * 0.6;
  }
  cache.set(key, buf);
  return buf;
}

/** Play a sound. `dist` in meters attenuates it; pan -1..1. */
export function play(p: Sfx, dist = 0, pan = 0) {
  if (!ctx || !master) return;
  const gainV = 1 / (1 + dist * 0.08);
  if (gainV < 0.04) return;
  const src = ctx.createBufferSource(); src.buffer = render(p);
  src.playbackRate.value = 0.95 + Math.random() * 0.1;
  const g = ctx.createGain(); g.gain.value = gainV;
  const panner = ctx.createStereoPanner(); panner.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(g).connect(panner).connect(master);
  src.start();
}
