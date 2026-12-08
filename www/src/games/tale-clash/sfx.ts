/**
 * Tale Clash's strike sounds: one per matchup, synthesised, so they cost no file.
 * Spec: docs/specs/games/tale-clash.md §2.2
 */

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let listening = false;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  return context;
}

/** Arm from any tap in the room, so the reveal may play sound. */
export function prepareStrikes(): void {
  if (typeof document === 'undefined' || listening) return;
  listening = true;
  const arm = (): void => {
    const c = audio();
    if (c?.state === 'suspended') void c.resume();
  };
  document.addEventListener('pointerdown', arm, { passive: true });
  document.addEventListener('keydown', arm);
}

type Tone = { type: OscillatorType; from: number; to: number; at: number; len: number; vol: number };

function tone(c: AudioContext, t0: number, { type, from, to, at, len, vol }: Tone): void {
  const o = c.createOscillator();
  const g = c.createGain();
  const start = t0 + at;
  o.type = type;
  o.frequency.setValueAtTime(from, start);
  o.frequency.exponentialRampToValueAtTime(to, start + len);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + len);
  o.connect(g).connect(c.destination);
  o.start(start);
  o.stop(start + len + 0.02);
}

type Hiss = { filter: BiquadFilterType; from: number; to: number; at: number; len: number; vol: number };

function hiss(c: AudioContext, t0: number, { filter, from, to, at, len, vol }: Hiss): void {
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = filter;
  const start = t0 + at;
  f.frequency.setValueAtTime(from, start);
  f.frequency.exponentialRampToValueAtTime(to, start + len);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + len);
  src.connect(f).connect(g).connect(c.destination);
  src.start(start);
  src.stop(start + len + 0.02);
}

/** Each matchup's sound, by `winner>loser`. */
const STRIKES: Record<string, (c: AudioContext, t: number) => void> = {
  // A falling three-note lullaby.
  'fairy>dragon': (c, t) => [784, 659, 523].forEach((f, i) => tone(c, t, { type: 'sine', from: f, to: f, at: i * 0.13, len: 0.22, vol: 0.18 })),
  // A rising sparkle as the spell comes undone.
  'fairy>wizard': (c, t) => [1047, 1319, 1568, 2093].forEach((f, i) => tone(c, t, { type: 'triangle', from: f, to: f * 1.02, at: i * 0.06, len: 0.18, vol: 0.12 })),
  // A roar of flame.
  'dragon>wizard': (c, t) => hiss(c, t, { filter: 'lowpass', from: 600, to: 2400, at: 0, len: 0.45, vol: 0.4 }),
  // Flame, then the sizzle.
  'dragon>troll': (c, t) => {
    hiss(c, t, { filter: 'lowpass', from: 500, to: 1800, at: 0, len: 0.3, vol: 0.35 });
    hiss(c, t, { filter: 'highpass', from: 4000, to: 6000, at: 0.2, len: 0.3, vol: 0.15 });
  },
  // A stony crack and thud.
  'wizard>troll': (c, t) => {
    hiss(c, t, { filter: 'bandpass', from: 1800, to: 900, at: 0, len: 0.08, vol: 0.4 });
    tone(c, t, { type: 'sine', from: 140, to: 60, at: 0.04, len: 0.3, vol: 0.4 });
  },
  // Ribbit.
  'wizard>knight': (c, t) => [0, 0.14].forEach((at) => tone(c, t, { type: 'square', from: 180, to: 110, at, len: 0.09, vol: 0.12 })),
  // Bonk: a drop in pitch.
  'troll>knight': (c, t) => tone(c, t, { type: 'sine', from: 520, to: 120, at: 0, len: 0.22, vol: 0.4 }),
  // A flat splat.
  'troll>fairy': (c, t) => {
    hiss(c, t, { filter: 'lowpass', from: 900, to: 200, at: 0, len: 0.18, vol: 0.45 });
    tone(c, t, { type: 'sine', from: 90, to: 50, at: 0, len: 0.15, vol: 0.3 });
  },
  // A helmet clang.
  'knight>fairy': (c, t) => [880, 1320, 1760].forEach((f) => tone(c, t, { type: 'triangle', from: f, to: f * 0.98, at: 0, len: 0.5, vol: 0.09 })),
  // A sword swish, then the strike.
  'knight>dragon': (c, t) => {
    hiss(c, t, { filter: 'bandpass', from: 800, to: 4000, at: 0, len: 0.16, vol: 0.35 });
    tone(c, t, { type: 'triangle', from: 1400, to: 1300, at: 0.14, len: 0.35, vol: 0.12 });
  },
};

export function strike(winner: string, loser: string): void {
  const c = audio();
  if (!c || c.state !== 'running') return;
  STRIKES[`${winner}>${loser}`]?.(c, c.currentTime);
}
