/**
 * Jump on Me's sounds, synthesised so they cost no file: a hop, a springboard's
 * boing, stone setting, a trap's crunch, a floor reached.
 * Spec: docs/specs/games/jump-on-me.md §4
 */

let context: AudioContext | null = null;
let listening = false;

/** Arm from any tap in the room, so later sounds may play. */
export function prepareSounds(): void {
  if (typeof document === 'undefined' || typeof AudioContext === 'undefined' || listening) return;
  listening = true;
  const arm = (): void => {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
  };
  document.addEventListener('pointerdown', arm, { passive: true });
  document.addEventListener('keydown', arm);
}

function tone(type: OscillatorType, from: number, to: number, len: number, vol: number, at = 0): void {
  const c = context;
  if (!c || c.state !== 'running') return;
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

export const hop = (): void => tone('sine', 260, 430, 0.09, 0.06);
export const boing = (): void => [0, 0.09, 0.18].forEach((at, i) => tone('triangle', 200 + i * 90, 620 + i * 160, 0.16, 0.14, at));
export const stone = (): void => {
  tone('square', 150, 60, 0.12, 0.14);
  tone('triangle', 90, 45, 0.25, 0.22, 0.06);
};
export const crunch = (): void => [0, 0.05, 0.1, 0.17].forEach((at, i) => tone('sawtooth', 420 - i * 80, 90, 0.09, 0.13, at));
export const floorUp = (): void => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.3, 0.13, i * 0.08));
