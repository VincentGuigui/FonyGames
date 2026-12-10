/**
 * Orbit Hop's sounds, synthesised: a whoosh as the ball lets go, a chime as a
 * planet catches it (higher the higher you are), a falling tone when it is lost.
 */

let context: AudioContext | null = null;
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

function tone(type: OscillatorType, from: number, to: number, len: number, vol: number, at = 0): void {
  const c = audio();
  if (!c || c.state !== 'running') return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

export const whoosh = (): void => tone('sine', 300, 700, 0.12, 0.1);

/** A rising major arpeggio, its root climbing a semitone a planet, wrapping every octave. */
export const caught = (height: number): void => {
  const root = 440 * 2 ** ((height % 12) / 12);
  [1, 1.26, 1.5].forEach((m, i) => tone('triangle', root * m, root * m, 0.16, 0.12, i * 0.05));
};

export const lost = (): void => tone('sawtooth', 400, 90, 0.45, 0.08);
