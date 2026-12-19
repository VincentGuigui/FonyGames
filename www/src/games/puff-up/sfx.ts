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
  stopLeak();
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

/** The warning pulse: a soft, clear tick, heard on every phone and computer. */
export const tick = (): void => {
  tone('square', 2000, 1600, 0.03, 0.035);
  tone('sine', 1000, 1000, 0.05, 0.03);
};

/** Let go: air rushing out for as long as the balloon takes to empty, with a low flutter of rubber. */
let leaking: { src: AudioBufferSourceNode; gain: GainNode; flutter: OscillatorNode } | null = null;

export function deflate(seconds: number): void {
  stopFill();
  stopLeak();
  const c = ready();
  if (!c || seconds <= 0) return;
  const t = c.currentTime;
  const len = Math.max(0.3, seconds);
  const src = c.createBufferSource();
  src.buffer = noiseOf(c);
  src.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1600, t);
  lp.frequency.exponentialRampToValueAtTime(250, t + len);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.15, t + 0.03);
  gain.gain.setValueAtTime(0.15, t + len * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(lp).connect(gain).connect(c.destination);
  const flutter = c.createOscillator();
  flutter.type = 'sawtooth';
  flutter.frequency.setValueAtTime(190, t);
  flutter.frequency.exponentialRampToValueAtTime(90, t + len);
  const fg = c.createGain();
  fg.gain.value = 0.25;
  flutter.connect(fg).connect(gain);
  src.start(t);
  flutter.start(t);
  src.stop(t + len + 0.05);
  flutter.stop(t + len + 0.05);
  leaking = { src, gain, flutter };
}

function stopLeak(): void {
  const c = ready();
  if (!c || !leaking) return;
  const l = leaking;
  leaking = null;
  l.gain.gain.cancelScheduledValues(c.currentTime);
  l.gain.gain.setValueAtTime(Math.max(0.0001, l.gain.gain.value), c.currentTime);
  l.gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.05);
  l.src.stop(c.currentTime + 0.06);
  l.flutter.stop(c.currentTime + 0.06);
}

/** Tied off: a knot's squeak, then a bright pluck as it floats away, higher for more points; a fanfare at the max. */
export function tied(points: number, max = false): void {
  stopFill();
  stopLeak();
  tone('sine', 900, 1300, 0.06, 0.07);
  const f = 440 + Math.min(160, points) * 3;
  tone('triangle', f, f, 0.18, 0.14, 0.07);
  tone('sine', f * 1.5, f * 1.5, 0.22, 0.08, 0.13);
  // At the max: a rising fanfare on top.
  if (max) [1, 1.25, 1.5, 2].forEach((m, i) => tone('triangle', 660 * m, 660 * m, 0.16, 0.1, 0.25 + i * 0.08));
}

/** Burst: a sharp crack of noise over a short low thump. */
export function popped(): void {
  stopFill();
  stopLeak();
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
