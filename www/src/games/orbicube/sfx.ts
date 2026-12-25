/**
 * Orbicube's sounds, synthesised so they cost no file: a wooden click per notch
 * passed, a note per group brought together — six make a chord — and a rising
 * run when the figure is solved; ice cracking for the hint. Spec: docs/specs/games/orbicube.md §4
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
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

const CHORD = [392, 494, 587, 784, 988, 1175];

export const notch = (): void => tone('triangle', 900, 500, 0.03, 0.05);
export const settle = (): void => tone('triangle', 420, 210, 0.07, 0.14);
export const group = (g: number): void => tone('sine', CHORD[g] ?? 392, CHORD[g] ?? 392, 0.5, 0.13, 0.05);
export const hint = (): void => [660, 990].forEach((f, i) => tone('sine', f, f, 0.18, 0.1, i * 0.09));
/** The ice struck, a little higher as it gives; then shattering. */
export function crack(taps: number): void {
  tone('square', 1500 + taps * 45, 700, 0.025, 0.05);
  tone('triangle', 3200 + taps * 60, 2400, 0.05, 0.07);
}
export const shatter = (): void => [2600, 3400, 2100, 4100, 2900].forEach((f, i) => tone('triangle', f, f * 0.7, 0.16, 0.09, i * 0.035));

export const solved = (): void => CHORD.forEach((f, i) => tone('triangle', f, f, 0.45, 0.12, 0.08 + i * 0.07));
export const over = (): void => tone('sine', 330, 325, 1, 0.2);
