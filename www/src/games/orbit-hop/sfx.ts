/**
 * Orbit Hop's sounds, synthesised: a hollow, spatial glide as the ball takes
 * off, the same voice settling into orbit as a planet catches it (higher the
 * higher you are), its echo falling away when it is lost (or a sinking swirl,
 * swallowed by a black hole), and a sound for each bonus and malus.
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
const WEEE_S = 0.45;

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
/**
 * Caught by a planet: the take-off's hollow voice gliding down and settling
 * into orbit, over a soft low "whum" as gravity takes hold. It settles a
 * semitone higher for every planet climbed, wrapping every octave.
 */
export const caught = (height: number): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  fade(c, 0.06);
  const t = c.currentTime;
  const rest = 330 * 2 ** ((height % 12) / 12);
  hollow(c, c.destination, t, 0.35, 0.09, rest * 1.5, rest);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(140, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.25);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.3);
};

/** The take-off fading out under its own echo, falling away into space: the two overlap. */
export const lost = (): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  fade(c, 0.3);
  const t = c.currentTime;
  const master = c.createGain();
  master.gain.setValueAtTime(0.0001, t);
  master.gain.exponentialRampToValueAtTime(1, t + 0.12);
  master.gain.setValueAtTime(1, t + 0.35);
  master.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
  master.connect(c.destination);
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.2;
  const feedback = c.createGain();
  feedback.gain.value = 0.5;
  const dull = c.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 1500;
  delay.connect(dull).connect(feedback).connect(delay);
  dull.connect(master);
  hollow(c, delay, t, 0.5, 0.12, 480, 180).connect(master);
};

/** A bonus chimes up, a malus buzzes down. */
export const perkSound = (good: boolean): void => {
  if (good) [1, 1.25, 1.5, 2].forEach((m, i) => tone('triangle', 520 * m, 520 * m, 0.14, 0.1, i * 0.06));
  else tone('sawtooth', 300, 110, 0.4, 0.07);
};

/**
 * Swallowed by a black hole: the take-off pulled down into a deep, slowing
 * swirl — a falling tone whose wobble slows as it sinks, under a darkening hiss.
 */
export const swallowed = (): void => {
  const c = audio();
  if (!c || c.state !== 'running') return;
  fade(c, 0.15);
  const t = c.currentTime;
  const len = 1.6;
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.16, t + 0.05);
  out.gain.setValueAtTime(0.16, t + 0.5);
  out.gain.exponentialRampToValueAtTime(0.0001, t + len);
  out.connect(c.destination);
  const dark = c.createBiquadFilter();
  dark.type = 'lowpass';
  dark.frequency.setValueAtTime(3000, t);
  dark.frequency.exponentialRampToValueAtTime(120, t + len);
  dark.connect(out);
  const o = c.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(520, t);
  o.frequency.exponentialRampToValueAtTime(35, t + len);
  // The swirl: a wobble on the pitch, slowing as it sinks.
  const lfo = c.createOscillator();
  lfo.frequency.setValueAtTime(14, t);
  lfo.frequency.exponentialRampToValueAtTime(2, t + len);
  const depth = c.createGain();
  depth.gain.setValueAtTime(60, t);
  depth.gain.exponentialRampToValueAtTime(4, t + len);
  lfo.connect(depth).connect(o.frequency);
  o.connect(dark);
  const noise = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.35;
  const hiss = c.createBufferSource();
  hiss.buffer = noise;
  hiss.connect(dark);
  o.start(t);
  lfo.start(t);
  hiss.start(t);
  o.stop(t + len + 0.05);
  lfo.stop(t + len + 0.05);
};

/** An asteroid breaking a planet: a low, falling rumble. */
export const crash = (): void => {
  tone('sawtooth', 160, 40, 0.6, 0.12);
  tone('square', 90, 30, 0.5, 0.06, 0.03);
};

/** The grapple's beam locking on. */
export const tractor = (): void => tone('sine', 900, 300, 0.35, 0.09);
