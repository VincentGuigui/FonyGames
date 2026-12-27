/** Climb Duo's sounds. Spec: docs/specs/games/climb-duo.md §4 */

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

/** Notes one after the other, each `len` seconds, dying away. */
function notes(pitches: readonly number[], len: number, vol: number, type: OscillatorType = 'triangle'): void {
  const c = context;
  if (!c || c.state !== 'running') return;
  pitches.forEach((f, i) => {
    const at = c.currentTime + i * len;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len * 1.6);
    o.connect(g).connect(c.destination);
    o.start(at);
    o.stop(at + len * 1.6);
  });
}

export const step = (): void => notes([520], 0.05, 0.05);
export const climb = (): void => notes([520, 700], 0.05, 0.07);
export const turn = (): void => notes([330], 0.04, 0.04);
export const settle = (): void => notes([130], 0.08, 0.14);
export const line = (n: number): void => notes([523, 659, 784, 1047].slice(0, n + 1), 0.07, 0.1);
export const squash = (): void => notes([300, 160, 80], 0.07, 0.12, 'sawtooth');
export const warn = (): void => notes([440, 440, 440], 0.16, 0.08, 'square');
export const hit = (): void => notes([200, 120], 0.08, 0.12, 'sawtooth');
export const swap = (): void => notes([392, 523, 659, 784, 659, 1047], 0.13, 0.1);
