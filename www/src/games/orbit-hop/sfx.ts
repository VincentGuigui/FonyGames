/**
 * Orbit Hop's sounds, synthesised: a voice-like "weee" as the ball takes off, a
 * chime as a planet catches it (higher the higher you are), and the weee's
 * echo, fading, when it is lost.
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

/** How long a weee lasts. */
const WEEE_S = 2;

/**
 * A rising "weee": a buzzing voice whose pitch glides up, shaped by the
 * formants of "w" (oo) opening into "ee". Returns its output gain.
 */
function voice(c: AudioContext, to: AudioNode, t: number, len: number, vol: number): GainNode {
  const src = c.createOscillator();
  src.type = 'sawtooth';
  src.frequency.setValueAtTime(260, t);
  src.frequency.exponentialRampToValueAtTime(620, t + len * 0.75);
  src.frequency.exponentialRampToValueAtTime(560, t + len);
  const lfo = c.createOscillator();
  const depth = c.createGain();
  lfo.frequency.value = 6;
  depth.gain.value = 9;
  lfo.connect(depth).connect(src.frequency);
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vol, t + 0.08);
  out.gain.setValueAtTime(vol, t + len * 0.7);
  out.gain.exponentialRampToValueAtTime(0.0001, t + len);
  // The higher the pitch, the fewer harmonics land in the formants: lift it as it climbs.
  const lift = c.createGain();
  lift.gain.setValueAtTime(0.6, t);
  lift.gain.linearRampToValueAtTime(2.2, t + len * 0.75);
  lift.connect(out);
  const body = c.createBiquadFilter();
  body.type = 'lowpass';
  body.frequency.value = 1200;
  const bodyGain = c.createGain();
  bodyGain.gain.value = 0.35;
  src.connect(body).connect(bodyGain).connect(lift);
  // [oo, ee, gain] per formant.
  const formants: [number, number, number][] = [[300, 270, 1], [870, 2300, 0.55], [2240, 3000, 0.3]];
  for (const [oo, ee, gain] of formants) {
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(oo, t);
    f.frequency.exponentialRampToValueAtTime(ee, t + 0.18);
    const g = c.createGain();
    g.gain.value = gain * 3;
    src.connect(f).connect(g).connect(lift);
  }
  out.connect(to);
  src.start(t);
  lfo.start(t);
  src.stop(t + len + 0.05);
  lfo.stop(t + len + 0.05);
  return out;
}

/** The weee in flight, so a loss or the next take-off can cut it. */
let flying: GainNode | null = null;

function hush(c: AudioContext, s: number): void {
  if (!flying) return;
  const g = flying.gain;
  g.cancelScheduledValues(c.currentTime);
  g.setValueAtTime(Math.max(0.0001, g.value), c.currentTime);
  g.exponentialRampToValueAtTime(0.0001, c.currentTime + s);
  flying = null;
}

export const weee = (): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  hush(c, 0.05);
  flying = voice(c, c.destination, c.currentTime, WEEE_S, 0.16);
};

/** A rising major arpeggio, its root climbing a semitone a planet, wrapping every octave. */
export const caught = (height: number): void => {
  const root = 440 * 2 ** ((height % 12) / 12);
  [1, 1.26, 1.5].forEach((m, i) => tone('triangle', root * m, root * m, 0.16, 0.12, i * 0.05));
};

/** The weee cut short, then its echo dying away into space. */
export const lost = (): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  hush(c, 0.08);
  const t = c.currentTime + 0.05;
  const master = c.createGain();
  master.gain.setValueAtTime(1, t);
  master.gain.setValueAtTime(1, t + 0.6);
  master.gain.exponentialRampToValueAtTime(0.0001, t + 3);
  master.connect(c.destination);
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.26;
  const feedback = c.createGain();
  feedback.gain.value = 0.7;
  const dull = c.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 1800;
  delay.connect(dull).connect(feedback).connect(delay);
  dull.connect(master);
  const dry = c.createGain();
  dry.gain.value = 0.6;
  dry.connect(master);
  const echo = voice(c, delay, t, 0.9, 0.11);
  echo.connect(dry);
};
