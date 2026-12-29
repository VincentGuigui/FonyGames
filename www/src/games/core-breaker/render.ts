import { fillAvatars } from '../../core/avatarArt';
import type { CoreState } from '../../../../shared/protocol';
import { BALL_R, CORE_R, LAUNCH_R, MAG, REBUILD_MS, WALL_R, clampAim, inDanger, isBroken, ringAngle, ringFallen, seatAngle, waveAt, waveIn, type Arena, type Ball } from '../../../../shared/coreBreaker';

/**
 * Core Breaker's drawing and its effects: shards, sparks, rising numbers,
 * shake, recoil. Spec: docs/specs/games/core-breaker.md §4
 */

export const BRICK = ['#7C5CFF', '#60A5FA', '#5EEAD4', '#A3E635', '#F472B6'];
const STEEL = '#6b7180';
const GOLD = '#FFC400';
export const CORE_COLOURS = ['#fff3c4', '#FF6B00', '#FFC400', '#8a2300'];

export type Flying = { ball: Ball; at: number; owner: string; trail: { x: number; y: number }[] };
/** A shard or spark, in arena coordinates; `born` is `performance.now()`. */
type Spark = { x: number; y: number; vx: number; vy: number; born: number; life: number; colour: string; size: number };
/** A number rising from where it was scored: placed in the arena, drawn upright. */
type Float = { x: number; y: number; born: number; text: string; colour: string; size: number };

export type Fx = {
  sparks: Spark[];
  floats: Float[];
  shakeAt: number;
  shake: number;
  /** The core's last hit, for its flash. */
  flash: number;
  /** A tap with nothing in hand. */
  dryAt: number;
  /** When each player last fired, for the barrel's recoil, and where each aims. */
  recoil: Record<string, number>;
  aims: Record<string, number>;
};

export const newFx = (): Fx => ({ sparks: [], floats: [], shakeAt: -Infinity, shake: 0, flash: -Infinity, dryAt: -Infinity, recoil: {}, aims: {} });

const MAX_SPARKS = 500;
const SHAKE_MS = 260;
const FLOAT_MS = 900;
const TRAIL = 6;
const GROW_MS = 500;

/** `n` sparks from (x, y), heading `dir` give or take half of `spread`. */
export function burst(fx: Fx, x: number, y: number, n: number, colours: readonly string[], o: { speed: number; life: number; size: number; dir?: number; spread?: number }): void {
  const at = performance.now();
  for (let i = 0; i < n && fx.sparks.length < MAX_SPARKS; i++) {
    const a = (o.dir ?? 0) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2);
    const v = o.speed * (0.4 + Math.random() * 0.8);
    fx.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: at, life: o.life * (0.6 + Math.random() * 0.6), colour: colours[i % colours.length] as string, size: o.size * (0.6 + Math.random() * 0.8) });
  }
}

export function shake(fx: Fx, power: number): void {
  const at = performance.now();
  const left = Math.max(0, 1 - (at - fx.shakeAt) / SHAKE_MS) * fx.shake;
  fx.shake = Math.max(left, power);
  fx.shakeAt = at;
}

export function float(fx: Fx, x: number, y: number, text: string, colour: string, size = 18): void {
  fx.floats.push({ x, y, born: performance.now(), text, colour, size });
}

export function trail(f: Flying): void {
  f.trail.push({ x: f.ball.x, y: f.ball.y });
  if (f.trail.length > TRAIL) f.trail.shift();
}

/** Where brick `slot` of ring `k` stands at round time `t`. */
export function brickAt(arena: Arena, k: number, slot: number, t: number, rageAt: number | null): { x: number; y: number; colour: string } {
  const ring = arena[k]!;
  const a = ringAngle(ring, t, rageAt) + ((slot + 0.5) * Math.PI * 2) / ring.kinds.length;
  const mid = (ring.inner + ring.outer) / 2;
  const kind = ring.kinds[slot];
  return { x: Math.cos(a) * mid, y: Math.sin(a) * mid, colour: kind === 'gold' ? GOLD : kind === 'steel' ? STEEL : (BRICK[k] as string) };
}

/** The arena's centre and scale on a canvas this size: my launcher near the bottom, the rings across the width. */
export function frameOf(w: number, h: number): { cx: number; cy: number; R: number } {
  return { cx: w / 2, cy: h / 2, R: Math.min((h / 2 - 36) / LAUNCH_R, w / 2 / 0.92) };
}

/** What I have in hand: a reloading stack, an unlimited one, or Avalanche's balls left. */
export type Hand = { kind: 'stack'; n: number } | { kind: 'unlimited' } | { kind: 'avalanche'; left: number };

export type Scene = {
  arena: Arena;
  broken: number[];
  t: number;
  turn: number;
  s: CoreState;
  me: string;
  hand: Hand;
  mine: Flying[];
  theirs: Flying[];
  aim: { x: number; y: number } | null;
  mySeat: number;
  reduced: boolean;
  avatarOf: (id: string) => string;
  connected: (id: string) => boolean;
  colours: string[];
};

export function draw(el: HTMLCanvasElement | null, sc: Scene, fx: Fx): void {
  if (!el) return;
  const w = el.clientWidth;
  const h = el.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const g = el.getContext('2d');
  if (!g) return;
  const now = performance.now();
  const { cx, cy, R } = frameOf(w, h);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const k = sc.reduced ? 0 : Math.max(0, 1 - (now - fx.shakeAt) / SHAKE_MS) * fx.shake;
  g.save();
  g.translate(cx + (Math.random() * 2 - 1) * k, cy + (Math.random() * 2 - 1) * k);
  g.scale(R, R);
  g.rotate(sc.turn);
  const px = 1 / R;

  // The wall.
  g.beginPath();
  g.arc(0, 0, WALL_R, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.03)';
  g.fill();
  g.lineWidth = 2 * px;
  g.strokeStyle = '#3a2c52';
  g.stroke();

  // The rings, brick by brick.
  const gap = 1.2 * px;
  sc.arena.forEach((ring, k) => {
    const base = ringAngle(ring, sc.t, sc.s.rageAt);
    const step = (Math.PI * 2) / ring.kinds.length;
    const mid = (ring.inner + ring.outer) / 2;
    // A fallen ring: a dashed ghost, and an arc running out until it comes back.
    const back = Math.max(0, ...(sc.s.gone[k] ?? [])) - sc.t;
    if (back > 0 && back <= REBUILD_MS && ringFallen(ring, k, sc.broken)) {
      g.setLineDash([4 * px, 8 * px]);
      g.lineWidth = 1.5 * px;
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.beginPath();
      g.arc(0, 0, mid, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      const top = -Math.PI / 2 - sc.turn;
      g.lineWidth = 3 * px;
      g.strokeStyle = BRICK[k] as string;
      g.beginPath();
      g.arc(0, 0, mid, top, top + Math.PI * 2 * (1 - back / REBUILD_MS));
      g.stroke();
    }
    ring.kinds.forEach((kind, slot) => {
      if (isBroken(sc.broken, k, slot)) return;
      // Growing back: it fades in, white at first.
      const until = sc.s.gone[k]?.[slot] ?? 0;
      const grown = sc.t - until;
      const fresh = until > 0 && grown >= 0 && grown < GROW_MS ? grown / GROW_MS : 1;
      const a0 = base + slot * step + gap / mid;
      const a1 = base + (slot + 1) * step - gap / mid;
      g.beginPath();
      g.arc(0, 0, ring.outer, a0, a1);
      g.arc(0, 0, ring.inner, a1, a0, true);
      g.closePath();
      g.fillStyle = kind === 'steel' ? STEEL : kind === 'gold' ? GOLD : (BRICK[k] as string);
      g.globalAlpha = fresh;
      g.fill();
      if (fresh < 1) {
        g.fillStyle = `rgba(255,255,255,${0.8 * (1 - fresh)})`;
        g.fill();
      }
      g.globalAlpha = 1;
      if (kind === 'steel') {
        g.beginPath();
        g.arc(0, 0, mid, a0, a1);
        g.lineWidth = 1.5 * px;
        g.strokeStyle = '#a3a9b6';
        g.stroke();
      } else if (kind === 'gold') {
        const a = (a0 + a1) / 2;
        const twinkle = sc.reduced ? 1 : 0.7 + 0.5 * Math.sin(now / 160 + slot);
        g.beginPath();
        g.arc(Math.cos(a) * mid, Math.sin(a) * mid, 2 * px * twinkle, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
      }
    });
  });

  // The core: a glow, a flash on each hit, cracks as hits add up, a ring of what it has left,
  // throbbing red in its last sixth. Gone once broken.
  const total = Object.values(sc.s.hits).reduce((a, b) => a + b, 0);
  const left = Math.max(0, sc.s.target - total);
  if (sc.s.brokeAt === null) {
    const since = now - fx.flash;
    const danger = inDanger(left, sc.s.target);
    // Fighting back: it burns red, and swells just before each shockwave leaves.
    const raging = sc.s.rageAt !== null && sc.t >= sc.s.rageAt;
    const next = waveIn(sc.t, sc.s.rageAt);
    const charge = next !== null && next < 800 ? 1 - next / 800 : 0;
    let pulse = since < 220 && !sc.reduced ? 1 + 0.2 * (1 - since / 220) : 1;
    if (danger && !sc.reduced) pulse *= 1 + 0.06 * Math.sin(now / 80);
    if (!sc.reduced) pulse *= 1 + 0.25 * charge;
    const glow = g.createRadialGradient(0, 0, CORE_R * 0.5, 0, 0, CORE_R * 2.2);
    glow.addColorStop(0, charge > 0 ? `rgba(255,255,255,${0.25 + 0.5 * charge})` : danger || raging ? 'rgba(255,60,40,0.45)' : 'rgba(255,107,0,0.35)');
    glow.addColorStop(1, 'rgba(255,107,0,0)');
    g.beginPath();
    g.arc(0, 0, CORE_R * 2.2, 0, Math.PI * 2);
    g.fillStyle = glow;
    g.fill();
    const grad = g.createRadialGradient(-CORE_R * 0.3, -CORE_R * 0.3, 0, 0, 0, CORE_R * pulse);
    grad.addColorStop(0, '#fff3c4');
    grad.addColorStop(0.45, danger || raging ? '#ff3b1f' : '#FF6B00');
    grad.addColorStop(1, '#8a2300');
    g.beginPath();
    g.arc(0, 0, CORE_R * pulse, 0, Math.PI * 2);
    g.fillStyle = grad;
    g.fill();
    if (since < 120) {
      g.fillStyle = `rgba(255,255,255,${0.7 * (1 - since / 120)})`;
      g.fill();
    }
    const cracks = Math.floor((total / sc.s.target) * 12);
    g.strokeStyle = '#2a0d00';
    g.lineWidth = 1.5 * px;
    for (let i = 0; i < cracks; i++) {
      const a = i * 2.39996;
      g.beginPath();
      g.moveTo(Math.cos(a) * CORE_R * 0.15, Math.sin(a) * CORE_R * 0.15);
      g.lineTo(Math.cos(a + 0.3) * CORE_R * 0.55, Math.sin(a + 0.3) * CORE_R * 0.55);
      g.lineTo(Math.cos(a - 0.1) * CORE_R * 0.95, Math.sin(a - 0.1) * CORE_R * 0.95);
      g.stroke();
    }
    const top = -Math.PI / 2 - sc.turn;
    g.lineWidth = 0.012;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0, 0, CORE_R + 0.028, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,255,255,0.1)';
    g.stroke();
    if (left > 0) {
      g.beginPath();
      g.arc(0, 0, CORE_R + 0.028, top, top + (Math.PI * 2 * left) / sc.s.target);
      g.strokeStyle = danger ? '#ff4d3d' : '#fff3c4';
      g.stroke();
    }
    g.lineCap = 'butt';
  }

  // The shockwave.
  const front = sc.s.brokeAt === null ? waveAt(sc.t, sc.s.rageAt) : null;
  if (front !== null) {
    g.beginPath();
    g.arc(0, 0, front, 0, Math.PI * 2);
    g.lineWidth = 0.045;
    g.strokeStyle = 'rgba(255,90,60,0.35)';
    g.stroke();
    g.lineWidth = 3 * px;
    g.strokeStyle = 'rgba(255,220,200,0.9)';
    g.stroke();
  }

  // The launchers: a pad on the wall and a barrel that follows the aim and kicks back on each shot.
  const n = sc.s.seats.length;
  const here = sc.s.seats.filter((id) => id === sc.me || sc.connected(id));
  sc.s.seats.forEach((id, i) => {
    if (!here.includes(id)) return;
    const a = seatAngle(i, n);
    const colour = sc.colours[i] as string;
    g.save();
    g.rotate(a);
    g.translate(LAUNCH_R + 0.03, 0);
    g.fillStyle = colour;
    g.beginPath();
    g.roundRect(-0.03, -0.07, 0.05, 0.14, 0.025);
    g.fill();
    g.restore();
    const aim = clampAim(a, fx.aims[id] ?? a + Math.PI);
    const kick = sc.reduced ? 0 : Math.max(0, 1 - (now - (fx.recoil[id] ?? -Infinity)) / 120) * 0.03;
    const ox = Math.cos(a) * LAUNCH_R;
    const oy = Math.sin(a) * LAUNCH_R;
    g.beginPath();
    g.moveTo(ox - Math.cos(aim) * kick, oy - Math.sin(aim) * kick);
    g.lineTo(ox + Math.cos(aim) * (0.08 - kick), oy + Math.sin(aim) * (0.08 - kick));
    g.lineWidth = 0.034;
    g.lineCap = 'round';
    g.strokeStyle = colour;
    g.stroke();
    g.lineCap = 'butt';
  });

  // My aim, while a finger is down: a dotted guide out of my launcher.
  if (sc.aim) {
    const ox = Math.cos(sc.mySeat) * LAUNCH_R;
    const oy = Math.sin(sc.mySeat) * LAUNCH_R;
    const a = clampAim(sc.mySeat, Math.atan2(sc.aim.y - oy, sc.aim.x - ox));
    g.setLineDash([6 * px, 6 * px]);
    g.lineWidth = 2 * px;
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.moveTo(ox, oy);
    g.lineTo(ox + Math.cos(a) * 0.7, oy + Math.sin(a) * 0.7);
    g.stroke();
    g.setLineDash([]);
  }

  // The balls, each in its player's colour, with a glow and a short trail; a fireball orange.
  const ball = (f: Flying, colour: string): void => {
    const life = f.ball.born + f.ball.life - sc.t;
    const fade = Math.max(0.2, Math.min(1, life / 600));
    const c = f.ball.fire ? '#FF6B00' : colour;
    g.fillStyle = c;
    f.trail.forEach((p, i) => {
      const k = (i + 1) / (f.trail.length + 1);
      g.globalAlpha = 0.35 * k * fade;
      g.beginPath();
      g.arc(p.x, p.y, BALL_R * (0.35 + 0.55 * k), 0, Math.PI * 2);
      g.fill();
    });
    g.globalAlpha = 0.2 * fade;
    g.beginPath();
    g.arc(f.ball.x, f.ball.y, BALL_R * 1.9, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = fade;
    g.beginPath();
    g.arc(f.ball.x, f.ball.y, BALL_R, 0, Math.PI * 2);
    g.fill();
    // What a bonus gave this ball shows on it: a gold rim for fire, violet for the magnet,
    // a white spike for the drill, a fuse's flicker for the bomb.
    if (f.ball.fire) {
      g.lineWidth = 3 * px;
      g.strokeStyle = GOLD;
      g.stroke();
    }
    if (f.ball.magnet) {
      g.beginPath();
      g.arc(f.ball.x, f.ball.y, BALL_R * 1.55, 0, Math.PI * 2);
      g.lineWidth = 2 * px;
      g.strokeStyle = '#c084fc';
      g.stroke();
    }
    if (f.ball.drill) {
      const v = Math.hypot(f.ball.vx, f.ball.vy) || 1;
      g.beginPath();
      g.moveTo(f.ball.x, f.ball.y);
      g.lineTo(f.ball.x + (f.ball.vx / v) * BALL_R * 2.4, f.ball.y + (f.ball.vy / v) * BALL_R * 2.4);
      g.lineWidth = 3 * px;
      g.strokeStyle = '#fff';
      g.stroke();
    }
    if (f.ball.bomb) {
      g.beginPath();
      g.arc(f.ball.x, f.ball.y, BALL_R * 0.55, 0, Math.PI * 2);
      g.fillStyle = sc.reduced || Math.floor(now / 110) % 2 ? '#1d1630' : '#ff3b1f';
      g.fill();
    }
    g.globalAlpha = 1;
  };
  const mineColour = sc.colours[sc.s.seats.indexOf(sc.me)] ?? '#fff';
  for (const f of sc.theirs) ball(f, sc.colours[sc.s.seats.indexOf(f.owner)] ?? '#fff');
  for (const f of sc.mine) ball(f, mineColour);

  // Shards and sparks, slowing as they fly.
  fx.sparks = fx.sparks.filter((s) => now - s.born < s.life);
  for (const s of fx.sparks) {
    const age = (now - s.born) / 1000;
    const k = 1 - (now - s.born) / s.life;
    const d = (1 - Math.exp(-3 * age)) / 3;
    const size = s.size * (0.4 + 0.6 * k);
    g.globalAlpha = Math.min(1, k * 1.5);
    g.fillStyle = s.colour;
    g.fillRect(s.x + s.vx * d - size / 2, s.y + s.vy * d - size / 2, size, size);
  }
  g.globalAlpha = 1;
  g.restore();

  // What I have in hand, beside my launcher: a stack refilling ball by ball, gold once unlimited;
  // in Avalanche, small balls in columns of ten. It shakes red on a tap with nothing in it.
  const dry = now - fx.dryAt < 320;
  const bx = cx + 0.2 * R + (dry && !sc.reduced ? Math.sin(now / 18) * 3 : 0);
  const by = cy + (LAUNCH_R + 0.04) * R;
  const empty = dry ? '#ff4d3d' : 'rgba(255,255,255,0.28)';
  g.lineWidth = 1.5;
  if (sc.hand.kind === 'avalanche') {
    const br = BALL_R * R * 0.6;
    g.fillStyle = mineColour;
    for (let i = 0; i < sc.hand.left; i++) {
      g.beginPath();
      g.arc(bx + Math.floor(i / 10) * br * 2.3, by - (i % 10) * br * 2.15, br, 0, Math.PI * 2);
      g.fill();
    }
    if (sc.hand.left === 0) {
      g.beginPath();
      g.arc(bx, by, br, 0, Math.PI * 2);
      g.strokeStyle = empty;
      g.stroke();
    }
  } else {
    const br = BALL_R * R * 1.15;
    const full = sc.hand.kind === 'unlimited' ? MAG : Math.floor(sc.hand.n);
    const part = sc.hand.kind === 'stack' ? sc.hand.n - full : 0;
    for (let i = 0; i < MAG; i++) {
      const y = by - i * br * 2.15;
      g.beginPath();
      g.arc(bx, y, br, 0, Math.PI * 2);
      if (i < full) {
        g.fillStyle = sc.hand.kind === 'unlimited' ? GOLD : mineColour;
        g.fill();
        continue;
      }
      g.strokeStyle = empty;
      g.stroke();
      if (i === full && part > 0) {
        g.beginPath();
        g.arc(bx, y, br * part, 0, Math.PI * 2);
        g.fillStyle = mineColour;
        g.globalAlpha = 0.6;
        g.fill();
        g.globalAlpha = 1;
      }
    }
  }

  const toScreen = (x: number, y: number): { x: number; y: number } => ({
    x: cx + R * (x * Math.cos(sc.turn) - y * Math.sin(sc.turn)),
    y: cy + R * (x * Math.sin(sc.turn) + y * Math.cos(sc.turn)),
  });

  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Numbers rising from the core where they were scored.
  fx.floats = fx.floats.filter((f) => now - f.born < FLOAT_MS);
  for (const f of fx.floats) {
    const k = (now - f.born) / FLOAT_MS;
    const p = toScreen(f.x, f.y);
    g.globalAlpha = 1 - k * k;
    g.font = `900 ${Math.round(f.size * (1 + 0.3 * Math.max(0, 1 - k * 5)))}px system-ui, sans-serif`;
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(13,10,22,0.8)';
    g.strokeText(f.text, p.x, p.y - 40 * k);
    g.fillStyle = f.colour;
    g.fillText(f.text, p.x, p.y - 40 * k);
  }
  g.globalAlpha = 1;

  // Everyone's hits, upright, just inside their launcher — held on screen when their seat is off it.
  g.font = '700 15px system-ui, sans-serif';
  sc.s.seats.forEach((id, i) => {
    if (!here.includes(id)) return;
    const a = seatAngle(i, n) + sc.turn;
    const r = (LAUNCH_R - 0.16) * R;
    g.fillStyle = sc.colours[i] as string;
    fillAvatars(g, `${sc.avatarOf(id)} ${sc.s.hits[id] ?? 0}`, Math.max(30, Math.min(w - 30, cx + Math.cos(a) * r)), Math.max(16, Math.min(h - 16, cy + Math.sin(a) * r)));
  });
}
