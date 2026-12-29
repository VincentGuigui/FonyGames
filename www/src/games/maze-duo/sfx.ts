/** Maze Duo's sounds. Spec: docs/specs/games/maze-duo.md §11 */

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

/** Notes one after the other, each `len` seconds, sliding by `slide` and dying away. */
function notes(pitches: readonly number[], len: number, vol: number, type: OscillatorType = 'triangle', slide = 1): void {
  const c = context;
  if (!c || c.state !== 'running') return;
  pitches.forEach((f, i) => {
    const at = c.currentTime + i * len;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, at + len * 1.5);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len * 1.6);
    o.connect(g).connect(c.destination);
    o.start(at);
    o.stop(at + len * 1.6);
  });
}

export const foot = (left: boolean): void => notes([left ? 95 : 84], 0.05, 0.1, 'sine', 0.6);
export const coin = (): void => notes([988, 1319], 0.07, 0.09);
export const spikes = (): void => notes([1400, 220], 0.07, 0.12, 'sawtooth', 0.5);
export const trap = (): void => notes([700], 0.5, 0.14, 'sine', 0.12);
export const growl = (): void => notes([82, 70], 0.18, 0.16, 'sawtooth', 0.8);
export const strike = (): void => notes([150, 90], 0.09, 0.22, 'square', 0.5);
export const hit = (): void => notes([240], 0.05, 0.14, 'square', 0.6);
export const dead = (): void => notes([392, 330, 262, 523], 0.09, 0.12, 'square');
export const ghost = (): void => notes([420, 560, 380], 0.2, 0.1, 'sine', 1.3);
export const land = (): void => notes([660, 990], 0.12, 0.06, 'sine');
export const met = (): void => notes([587], 0.06, 0.05);
export const out = (): void => notes([523, 659, 784, 1047], 0.12, 0.13);
