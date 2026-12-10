/**
 * Popcorn's pop: a click of band-passed noise with a soft thump under it,
 * synthesised, so it costs no file. Each one is pitched a little differently so
 * a burst of pops sounds like a pan, not a metronome.
 */

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let listening = false;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  return context;
}

/** Arm from any tap in the room, so the first pop may play. */
export function preparePops(): void {
  if (typeof document === 'undefined' || listening) return;
  listening = true;
  const arm = (): void => {
    const c = audio();
    if (c?.state === 'suspended') void c.resume();
  };
  document.addEventListener('pointerdown', arm, { passive: true });
  document.addEventListener('keydown', arm);
}

export function pop(): void {
  const c = audio();
  if (!c || c.state !== 'running') return;
  if (!noise) {
    noise = c.createBuffer(1, Math.round(c.sampleRate * 0.06), c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const at = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 450 + Math.random() * 550;
  band.Q.value = 1.4;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.5, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  src.connect(band).connect(g).connect(c.destination);
  src.start(at);
  src.stop(at + 0.06);

  const thump = c.createOscillator();
  const tg = c.createGain();
  thump.frequency.setValueAtTime(140 + Math.random() * 50, at);
  thump.frequency.exponentialRampToValueAtTime(55, at + 0.07);
  tg.gain.setValueAtTime(0.0001, at);
  tg.gain.exponentialRampToValueAtTime(0.4, at + 0.004);
  tg.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
  thump.connect(tg).connect(c.destination);
  thump.start(at);
  thump.stop(at + 0.11);
}
