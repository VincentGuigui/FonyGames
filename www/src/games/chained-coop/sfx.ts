/**
 * Chained Coop's sounds: square waves and steps of pitch, as an early console
 * made them. Spec: docs/specs/games/chained-coop.md §4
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

/** Notes one after the other, each `len` seconds, held flat. */
function beeps(notes: readonly number[], len: number, vol: number, type: OscillatorType = 'square'): void {
  const c = context;
  if (!c || c.state !== 'running') return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  notes.forEach((f, i) => o.frequency.setValueAtTime(f, c.currentTime + i * len));
  const end = c.currentTime + notes.length * len;
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.setValueAtTime(vol, end - len * 0.4);
  g.gain.linearRampToValueAtTime(0, end);
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(end);
}

export const jump = (): void => beeps([220, 277, 349, 440], 0.025, 0.035);
export const coin = (): void => beeps([988, 1319], 0.055, 0.04);
export const drop = (): void => beeps([660, 440], 0.035, 0.035);
export const spring = (): void => beeps([196, 294, 392, 587, 784], 0.035, 0.05);
export const ouch = (): void => beeps([180, 90, 160, 80, 60], 0.045, 0.07, 'sawtooth');
export const bonus = (): void => beeps([523, 659, 784, 1047, 1319], 0.055, 0.045);
export const boom = (): void => beeps([400, 300, 210, 140, 90, 60], 0.04, 0.07, 'sawtooth');
export const fly = (): void => beeps([82, 98, 110, 131, 147, 175, 196, 233, 262, 311, 349, 415, 466, 554, 622], 0.05, 0.05, 'sawtooth');
export const no = (): void => beeps([130, 110], 0.09, 0.05);
export const lost = (): void => beeps([392, 330, 262, 196, 147, 98], 0.09, 0.06);
export const home = (): void => beeps([523, 523, 784, 659, 784, 1047], 0.1, 0.05);
