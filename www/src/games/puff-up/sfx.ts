/**
 * Puff Up's sounds, synthesised so they cost no file: the airy stretch of a
 * balloon filling (rising with its level), the warning tick that speeds up near
 * the burst, the air leaving when let go, a knot and a pluck when tied off, a
 * pop when it bursts. Spec: docs/specs/games/puff-up.md §4
 */

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let listening = false;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  return context;
}

function ready(): AudioContext | null {
  const c = audio();
  return c && c.state === 'running' ? c : null;
}

/** Arm from any tap in the room, so later sounds may play. */
export function prepareSounds(): void {
  if (typeof document === 'undefined' || listening) return;
  listening = true;
  const arm = (): void => {
    const c = audio();
    if (c?.state === 'suspended') void c.resume();
  };
  document.addEventListener('pointerdown', arm, { passive: true });
  document.addEventListener('keydown', arm);
}

function noiseOf(c: AudioContext): AudioBuffer {
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** The balloon filling: breathy noise through a band that rises with the size. */
let filling: { src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode } | null = null;

export function startFill(): void {
  const c = ready();
  if (!c || filling) return;
  const src = c.createBufferSource();
  src.buffer = noiseOf(c);
  src.loop = true;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 6;
  band.frequency.value = 300;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, c.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.05);
  src.connect(band).connect(gain).connect(c.destination);
  src.start();
  filling = { src, band, gain };
}

/** Follow the size (0..100): the stretch climbs as the rubber thins. */
export function fillTo(size: number): void {
  const c = ready();
  if (!c || !filling) return;
  filling.band.frequency.setTargetAtTime(300 + size * 22, c.currentTime, 0.03);
}

export function stopFill(): void {
  const c = ready();
  if (!c || !filling) return;
  const f = filling;
  filling = null;
  f.gain.gain.cancelScheduledValues(c.currentTime);
  f.gain.gain.setValueAtTime(Math.max(0.0001, f.gain.gain.value), c.currentTime);
  f.gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.06);
  f.src.stop(c.currentTime + 0.08);
}

function tone(type: OscillatorType, from: number, to: number, len: number, vol: number, at = 0): void {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

/** The warning pulse: a sharp, clear tick, heard on every phone and computer. */
export const tick = (): void => {
  tone('square', 2000, 1600, 0.03, 0.09);
  tone('sine', 1000, 1000, 0.05, 0.08);
};

/** Let go: a short "pfff" of air leaving, with a low flutter of rubber. */
export function deflate(): void {
  stopFill();
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseOf(c);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1400, t);
  lp.frequency.exponentialRampToValueAtTime(300, t + 0.4);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
  src.connect(lp).connect(g).connect(c.destination);
  src.start(t);
  src.stop(t + 0.45);
  tone('sawtooth', 180, 110, 0.35, 0.04);
}

/** Tied off: a knot's squeak, then a bright pluck as it floats away, higher for more points. */
export function tied(points: number): void {
  stopFill();
  tone('sine', 900, 1300, 0.06, 0.07);
  const f = 440 + Math.min(160, points) * 3;
  tone('triangle', f, f, 0.18, 0.14, 0.07);
  tone('sine', f * 1.5, f * 1.5, 0.22, 0.08, 0.13);
}

/** Burst: a sharp crack of noise over a short low thump. */
export function popped(): void {
  stopFill();
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseOf(c);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 900;
  const g = c.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  src.connect(hp).connect(g).connect(c.destination);
  src.start(t);
  src.stop(t + 0.14);
  tone('sine', 160, 50, 0.18, 0.25);
}
