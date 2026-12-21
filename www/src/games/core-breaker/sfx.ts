/**
 * Core Breaker's sounds, synthesised so they cost no file: a shot, a brick
 * breaking, steel ringing, a gold chime, the core taking a hit, and the core
 * breaking. Spec: docs/specs/games/core-breaker.md §4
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

function crunch(len: number, vol: number, cutoff: number): void {
  const c = ready();
  if (!c) return;
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate / 2, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = cutoff;
  f.Q.value = 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
  src.stop(t + len + 0.02);
}

export const shot = (): void => tone('square', 320, 760, 0.07, 0.05);
export const broke = (): void => crunch(0.09, 0.35, 1800);
export const clink = (): void => tone('triangle', 2400, 2200, 0.08, 0.05);
export const gold = (): void => [1, 1.25, 1.5].forEach((m, i) => tone('triangle', 880 * m, 880 * m, 0.12, 0.08, i * 0.06));
export function coreHit(): void {
  tone('sine', 180, 60, 0.22, 0.3);
  tone('triangle', 660, 520, 0.12, 0.06, 0.02);
}
export function shattered(): void {
  crunch(0.7, 0.6, 600);
  tone('sine', 120, 35, 0.8, 0.35);
  [1, 1.5, 2].forEach((m, i) => tone('triangle', 520 * m, 520 * m, 0.3, 0.08, 0.15 + i * 0.1));
}
