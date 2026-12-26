/**
 * Waterworld's sounds, synthesised so they cost no file: a splash into the
 * water, a pearl's ping, a chest's run, bubbles going down.
 * Spec: docs/specs/games/waterworld.md §4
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

export const splash = (): void => [700, 480, 900].forEach((f, i) => tone('triangle', f, f * 0.35, 0.12, 0.06, i * 0.03));
export const ashore = (): void => tone('sine', 300, 520, 0.12, 0.08);
export const pearl = (): void => [1175, 1760].forEach((f, i) => tone('sine', f, f, 0.22, 0.12, i * 0.07));
export const chest = (): void => [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.4, 0.13, i * 0.08));
/** Glub: bubbles, lower and lower. */
export const glub = (): void => [420, 340, 380, 260, 180].forEach((f, i) => tone('sine', f, f * 1.8, 0.11, 0.16, i * 0.17));
/** Breath running out: a heartbeat. */
export const thump = (): void => [0, 0.13].forEach((at) => tone('sine', 95, 50, 0.1, 0.3, at));
