/**
 * Orbit Hop's sounds, synthesised: a hollow, spatial glide as the ball takes
 * off, a chime as a planet catches it (higher the higher you are), its echo
 * falling away when it is lost, and a sound for each bonus and malus.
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

/** How long a take-off lasts. */
const WEEE_S = 2;

/**
 * A hollow, spatial glide: two soft detuned tones sliding up, through a short
 * comb filter (the hollow, tube-like colour) and a long echo (the space). No
 * vibrato. Returns its output gain, so it can be faded out.
 */
function hollow(c: AudioContext, to: AudioNode, t: number, len: number, vol: number, from: number, peak: number): GainNode {
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vol, t + 0.12);
  out.gain.setValueAtTime(vol, t + len * 0.6);
  out.gain.exponentialRampToValueAtTime(0.0001, t + len);
  const mix = c.createGain();
  for (const [type, detune, gain] of [['sine', 0, 0.7], ['triangle', 7, 0.35]] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.detune.value = detune;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(peak, t + len * 0.8);
    const g = c.createGain();
    g.gain.value = gain;
    o.connect(g).connect(mix);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  // Comb: a few milliseconds' delay fed back on itself.
  const comb = c.createDelay(0.05);
  comb.delayTime.value = 0.009;
  const combBack = c.createGain();
  combBack.gain.value = 0.55;
  mix.connect(comb).connect(combBack).connect(comb);
  const soft = c.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 2400;
  mix.connect(soft);
  comb.connect(soft);
  soft.connect(out);
  // Space: a long, quiet echo.
  const echo = c.createDelay(1);
  echo.delayTime.value = 0.22;
  const echoBack = c.createGain();
  echoBack.gain.value = 0.35;
  const echoOut = c.createGain();
  echoOut.gain.value = 0.4;
  out.connect(echo).connect(echoBack).connect(echo);
  echo.connect(echoOut).connect(to);
  out.connect(to);
  return out;
}

/** The take-off in flight, so a loss or the next take-off can fade it. */
let flying: GainNode | null = null;

function fade(c: AudioContext, s: number): void {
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
  fade(c, 0.08);
  flying = voice(c);
};

function voice(c: AudioContext): GainNode {
  return hollow(c, c.destination, c.currentTime, WEEE_S, 0.1, 220, 520);
}

/** A rising major arpeggio, its root climbing a semitone a planet, wrapping every octave. */
export const caught = (height: number): void => {
  const root = 440 * 2 ** ((height % 12) / 12);
  [1, 1.26, 1.5].forEach((m, i) => tone('triangle', root * m, root * m, 0.16, 0.12, i * 0.05));
};

/** The take-off fading out under its own echo, falling away into space: the two overlap. */
export const lost = (): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  fade(c, 0.7);
  const t = c.currentTime;
  const master = c.createGain();
  master.gain.setValueAtTime(0.0001, t);
  master.gain.exponentialRampToValueAtTime(1, t + 0.25);
  master.gain.setValueAtTime(1, t + 0.8);
  master.gain.exponentialRampToValueAtTime(0.0001, t + 3);
  master.connect(c.destination);
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.28;
  const feedback = c.createGain();
  feedback.gain.value = 0.62;
  const dull = c.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 1500;
  delay.connect(dull).connect(feedback).connect(delay);
  dull.connect(master);
  hollow(c, delay, t, 1, 0.12, 480, 180).connect(master);
};

/** A bonus chimes up, a malus buzzes down. */
export const perkSound = (good: boolean): void => {
  if (good) [1, 1.25, 1.5, 2].forEach((m, i) => tone('triangle', 520 * m, 520 * m, 0.14, 0.1, i * 0.06));
  else tone('sawtooth', 300, 110, 0.4, 0.07);
};

/** An asteroid breaking a planet: a low, falling rumble. */
export const crash = (): void => {
  tone('sawtooth', 160, 40, 0.6, 0.12);
  tone('square', 90, 30, 0.5, 0.06, 0.03);
};

/** The grapple's beam locking on. */
export const tractor = (): void => tone('sine', 900, 300, 0.35, 0.09);
