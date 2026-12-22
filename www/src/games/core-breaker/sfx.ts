/**
 * Core Breaker's sounds, synthesised so they cost no file, all glass and
 * crystal: a shot, a brick breaking, steel ringing, a gold chime, the core
 * taking a hit (rising with a combo), the core shattering, a dry tick, a bomb,
 * a ring falling and coming back, and the core fighting back. Spec: docs/specs/games/core-breaker.md §4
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

/** A struck glass: a pure tone with its bright, slightly out-of-tune partials, ringing out. */
function bell(f: number, len: number, vol: number, at = 0): void {
  tone('sine', f, f, len, vol, at);
  tone('sine', f * 2.76, f * 2.76, len * 0.6, vol * 0.45, at);
  tone('sine', f * 5.4, f * 5.4, len * 0.35, vol * 0.2, at);
}

export const shot = (): void => tone('sine', 1400, 2200, 0.08, 0.05);
export function broke(): void {
  const f = 1800 + Math.random() * 900;
  bell(f, 0.22, 0.07);
  bell(f * 1.5, 0.15, 0.04, 0.03);
  crunch(0.04, 0.08, 6000);
}
export const clink = (): void => bell(3200, 0.12, 0.035);
export const gold = (): void => [1, 1.25, 1.5, 2].forEach((m, i) => bell(1320 * m, 0.35, 0.05, i * 0.07));
/** Each hit of a combo a semitone higher. */
export function coreHit(combo = 1): void {
  const m = 2 ** (Math.min(combo - 1, 12) / 12);
  bell(880 * m, 0.6, 0.1);
  bell(1320 * m, 0.45, 0.05, 0.02);
}
/** A tap with nothing in hand: a dull tick. */
export const dry = (): void => tone('triangle', 240, 150, 0.06, 0.06);
export function shattered(): void {
  crunch(0.5, 0.25, 5000);
  [1, 1.26, 1.5, 2, 2.52, 3].forEach((m, i) => bell(660 * m, 0.9, 0.06, i * 0.05 + Math.random() * 0.03));
}

export function boom(): void {
  crunch(0.3, 0.22, 900);
  tone('sine', 220, 45, 0.3, 0.16);
}
/** A whole ring down: a falling chime. */
export const ringDown = (): void => [2, 1.5, 1.25, 1].forEach((m, i) => bell(990 * m, 0.4, 0.05, i * 0.06));
/** And back: a rising one, softer. */
export const ringUp = (): void => [1, 1.5, 2].forEach((m, i) => bell(520 * m, 0.3, 0.035, i * 0.08));
/** The core fighting back. */
export function roar(): void {
  tone('sawtooth', 90, 240, 0.9, 0.09);
  tone('sine', 55, 110, 1.1, 0.16);
}
export const wave = (): void => tone('sine', 420, 90, 0.5, 0.08);
