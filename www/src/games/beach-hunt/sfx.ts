/**
 * Beach Hunt's sounds, synthesised so they cost no file: the detector's radar ping and
 * one cue per thing a tool does. Spec: docs/specs/games/beach-hunt.md §4, §5
 */

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let listening = false;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  return context;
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

function ready(): AudioContext | null {
  const c = audio();
  return c && c.state === 'running' ? c : null;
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

function hiss(filter: BiquadFilterType, from: number, to: number, len: number, vol: number): void {
  const c = ready();
  if (!c) return;
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + len);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
  src.stop(t + len + 0.02);
}

/** The radar's echo line: every ping also rings back, quieter and duller, a moment later. */
let echo: AudioNode | null = null;
function echoOf(c: AudioContext): AudioNode {
  if (echo) return echo;
  const d = c.createDelay(1);
  d.delayTime.value = 0.11;
  const back = c.createGain();
  back.gain.value = 0.35;
  const dull = c.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 2200;
  const out = c.createGain();
  out.gain.value = 0.5;
  d.connect(dull).connect(back).connect(d);
  dull.connect(out).connect(c.destination);
  echo = d;
  return d;
}

/**
 * The detector, as a radar ping: a pure tone struck sharp, sagging a little in
 * pitch as it rings out, with its echo. Higher the nearer (`level` 0..1).
 */
export const beep = (level: number, at = 0, len = 0.22): void => {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + at;
  const f = 700 + 800 * level;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.94, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g);
  g.connect(c.destination);
  g.connect(echoOf(c));
  o.start(t);
  o.stop(t + len + 0.02);
};

export const SOUNDS = {
  dig: (): void => hiss('lowpass', 900, 300, 0.12, 0.18),
  clang: (): void => {
    tone('square', 900, 700, 0.12, 0.08);
    tone('triangle', 1800, 1700, 0.2, 0.06);
  },
  creak: (): void => tone('sawtooth', 240, 320, 0.15, 0.05),
  crack: (): void => hiss('bandpass', 2500, 1200, 0.1, 0.4),
  flat: (): void => hiss('highpass', 3000, 1500, 0.6, 0.2),
  open: (): void => [523, 659, 784].forEach((f, i) => tone('triangle', f, f, 0.18, 0.12, i * 0.07)),
  coins: (): void => [1568, 2093, 1760].forEach((f, i) => tone('triangle', f, f, 0.1, 0.08, i * 0.05)),
  bag: (): void => tone('sine', 400, 900, 0.12, 0.2),
  map: (): void => hiss('bandpass', 1200, 2400, 0.3, 0.15),
  nudge: (): void => tone('sine', 300, 500, 0.08, 0.1),
};
