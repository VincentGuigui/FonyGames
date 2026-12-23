/**
 * Color Bazar's sounds, synthesised so they cost no file: a pop for a square
 * taken, pitched by its colour so a table hears who scored, a dull knock for a
 * decoy, the countdown's beeps and the closing gong.
 * Spec: docs/specs/games/color-bazar.md §4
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

/** A pentatonic step per colour: any two taken together still sound right. */
const NOTES = [523, 587, 659, 784, 880, 1047, 1175, 1319];

export function taken(colour: number): void {
  const f = NOTES[colour] ?? 523;
  tone('sine', f * 0.6, f, 0.05, 0.2);
  tone('triangle', f, f, 0.2, 0.18, 0.04);
}

export const decoy = (): void => tone('triangle', 180, 90, 0.14, 0.2);

export const beep = (last: boolean): void => tone('sine', last ? 1046 : 660, last ? 1046 : 660, last ? 0.35 : 0.1, 0.14);

export function gong(): void {
  tone('sine', 392, 388, 1.1, 0.22);
  tone('sine', 587, 583, 0.8, 0.12);
}
