import { avatarSettled, fillAvatars } from '../../core/avatarArt';
import { CABLE_MAX, TALL, bendOf, heldBy, placeOf, reach, type Bonus, type Chain, type Map2, type Spot } from '../../../../shared/chained';
import type { LooseCoin } from '../../../../shared/protocol';
import type { Seen } from './predict';
import coinUrl from './art/coin.svg?url&no-inline';
import strengthUrl from './art/strength.svg?url&no-inline';
import balloonUrl from './art/balloon.svg?url&no-inline';
import magnetUrl from './art/magnet.svg?url&no-inline';
import jetpackUrl from './art/jetpack.svg?url&no-inline';
import elasticUrl from './art/elastic.svg?url&no-inline';
import springUrl from './art/spring.svg?url&no-inline';
import spikesUrl from './art/spikes.svg?url&no-inline';
import flagUrl from './art/flag.svg?url&no-inline';

/**
 * Chained Coop on canvas: a small picture of fat pixels, blown up unsmoothed,
 * with the figures written over it at full sharpness.
 * Spec: docs/specs/games/chained-coop.md §4
 */

type Pixels = { source: HTMLCanvasElement | null; w: number; h: number };
/**
 * A sprite at its own size, one pixel of the file to one of the picture: the
 * shared rasteriser's size steps would blur them.
 */
function pixels(url: string): Pixels {
  const p: Pixels = { source: null, w: 1, h: 1 };
  if (typeof Image === 'undefined') return p;
  const img = new Image();
  img.onload = () => {
    const el = document.createElement('canvas');
    [el.width, el.height] = [p.w, p.h] = [img.naturalWidth, img.naturalHeight];
    el.getContext('2d')?.drawImage(img, 0, 0);
    p.source = el;
  };
  img.src = url;
  return p;
}

export const COIN_URL = coinUrl;
export const BONUS_URL: Record<Bonus, string> = { strength: strengthUrl, balloon: balloonUrl, magnet: magnetUrl, elastic: elasticUrl, jetpack: jetpackUrl };
const coinArt = pixels(coinUrl);
const springArt = pixels(springUrl);
const spikesArt = pixels(spikesUrl);
const flagArt = pixels(flagUrl);
const bonusArt: Record<Bonus, Pixels> = { strength: pixels(strengthUrl), balloon: pixels(balloonUrl), magnet: pixels(magnetUrl), elastic: pixels(elasticUrl), jetpack: pixels(jetpackUrl) };

/** Pixels to a cell in the small picture. */
const PX = 16;
/** Cells from the top of the screen to the bottom. */
export const VIEW_H = 10;
/** How long a coin takes to fly out of a pocket, in ticks: the referee's own. */
const FLIGHT = 24;

export type Pop = { x: number; y: number; at: number; colour: string };
export type Scene = {
  map: Map2;
  tick: number;
  bodies: Seen[];
  /** How big each is drawn, and how far above their feet's place. */
  looks: { size: number; lift: number }[];
  /** Who has the jetpack on, or -1. */
  flyer: number;
  avatars: string[];
  me: number;
  cam: Spot;
  gone: ReadonlySet<number>;
  prizes: ReadonlySet<number>;
  loose: LooseCoin[];
  /** Coins on their way to whoever took them. */
  flying: { x: number; y: number; who: number; at: number }[];
  pops: Pop[];
  t: number;
  reduced: boolean;
};

const SKY = ['#101040', '#181858', '#282070', '#402880', '#603088', '#883878', '#B04858', '#D06840'];
const small = typeof document === 'undefined' ? null : document.createElement('canvas');
const faces = new Map<string, HTMLCanvasElement>();

/** An avatar as fat pixels, `size` of them high. */
function face(avatar: string, size: number): HTMLCanvasElement {
  const key = `${avatar}${size}`;
  let el = faces.get(key);
  if (!el) {
    el = document.createElement('canvas');
    el.width = el.height = Math.ceil(size * 1.2) + 2;
    const g = el.getContext('2d')!;
    g.font = `${size}px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    fillAvatars(g, avatar, el.width / 2, el.height / 2);
    if (avatarSettled(avatar)) faces.set(key, el);
  }
  return el;
}

const hash = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

export function draw(out: CanvasRenderingContext2D, cw: number, ch: number, s: Scene): void {
  const g = small?.getContext('2d');
  if (!small || !g) return;
  const H = VIEW_H * PX;
  const W = Math.round((cw / ch) * H);
  if (small.width !== W || small.height !== H) {
    small.width = W;
    small.height = H;
  }
  g.imageSmoothingEnabled = false;
  const sx = (x: number): number => Math.round((x - s.cam.x) * PX + W / 2);
  const sy = (y: number): number => Math.round(H - (y - s.cam.y) * PX);
  const box = (x: number, y: number, w: number, h: number, fill: string): void => {
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
  };
  /** A sprite standing on (x, y), `k` times its size. */
  const put = (p: Pixels, x: number, y: number, k = 1): void => {
    if (p.source) g.drawImage(p.source, Math.round(x - (p.w * k) / 2), Math.round(y - p.h * k), p.w * k, p.h * k);
  };
  const seen = (x: number, w = 1): boolean => sx(x + w) > -PX * 2 && sx(x) < W + PX * 2;

  // The sky in flat bands, stars, and two rows of towers that move less than the rest.
  SKY.forEach((c, i) => box(0, Math.floor((H * i) / SKY.length), W, Math.ceil(H / SKY.length) + 1, c));
  for (let i = 0; i < 40; i++) {
    const x = (((hash(i) * 700 - s.cam.x * 1.2) % 700) + 700) % 700;
    if (x < W) box(Math.floor(x), Math.floor(hash(i + 50) * H * 0.5), 1, 1, hash(i + 90) > 0.5 ? '#fff' : '#a0a0e0');
  }
  for (const [far, colour, tall] of [[3, '#301858', 70], [6, '#200c3c', 44]] as const) {
    const from = Math.floor((s.cam.x * far - W) / 26);
    for (let i = from; i < from + W / 26 + 42; i++) {
      const x = Math.round(i * 26 - s.cam.x * far + W / 2);
      if (x < -26 || x > W) continue;
      const h = Math.round(tall * (0.45 + hash(i * far) * 0.55));
      box(x, H - h, 22, h, colour);
      for (let k = 0; k < 3; k++) if (hash(i * 7 + k) > 0.5) box(x + 4 + k * 6, H - h + 5 + Math.floor(hash(i + k) * 12), 2, 3, '#7868a8');
    }
  }
  // What one falls into.
  const pit = sy(-4.4);
  ['#D06840', '#B02818', '#701008'].forEach((c, i) => box(0, pit + i * 5 + (s.reduced ? 0 : Math.floor(s.t / 260 + i) % 2), W, H, c));

  const now = s.tick;
  s.map.platforms.forEach((p, k) => {
    const at = placeOf(p, now);
    if (!seen(at.x, p.w)) return;
    const [x, y, w] = [sx(at.x), sy(at.y), Math.round(p.w * PX)];
    const [top, body, dark] = p.period ? ['#80D8F8', '#3878D8', '#183878'] : p.loft ? ['#F0A0F0', '#A848B8', '#501860'] : p.rest ? ['#78E060', '#A85820', '#582808'] : ['#F8C040', '#C05020', '#682008'];
    box(x, y, w, 8, body);
    box(x, y, w, 2, top);
    box(x, y + 7, w, 1, dark);
    for (let i = p.period ? 4 : 8; i < w - 2; i += 8) box(x + i, y + 2, p.period ? 2 : 1, p.period ? 3 : 5, dark);
    if (p.spikes) for (let i = p.spikes[0]; i < p.spikes[1] - 0.2; i += 0.875) put(spikesArt, sx(at.x + i + 0.44), y);
    if (p.spring !== undefined) put(springArt, sx(at.x + p.spring), y);
    if (k === s.map.platforms.length - 1) put(flagArt, sx(s.map.exit) + 10, y, 2);
  });

  const beat = s.reduced ? 0 : s.t / 1000;
  s.map.coins.forEach((c, k) => {
    if (!s.gone.has(k) && seen(c.x)) put(coinArt, sx(c.x), sy(c.y) + 4 + Math.round(Math.sin(beat * 5 + c.x)));
  });
  for (const c of s.loose) {
    const k = Math.max(0, Math.min(1, (now - c.at) / FLIGHT));
    const x = c.fx + (c.x - c.fx) * k;
    const y = c.fy + (c.y - c.fy) * k + 4 * 1.8 * k * (1 - k);
    if (seen(x)) put(coinArt, sx(x), sy(y) + 4);
  }
  s.map.prizes.forEach((p, k) => {
    if (s.prizes.has(k) || !seen(p.x)) return;
    const y = sy(p.y) + Math.round(Math.sin(beat * 3 + p.x) * 2);
    box(sx(p.x) - 9, y - 9, 18, 18, '#F8F8F8');
    box(sx(p.x) - 8, y - 8, 16, 16, '#181830');
    put(bonusArt[p.bonus], sx(p.x), y + 6);
  });

  const at = (i: number): { x: number; y: number; size: number } => {
    const [b, k] = [s.bodies[i]!, s.looks[i] ?? { size: 1, lift: 0 }];
    return { x: b.px, y: b.py + k.lift, size: k.size };
  };
  const flyer = s.bodies[s.flyer];
  // Going fast: streaks of wind, and the smoke left behind.
  if (flyer && !s.reduced) {
    const rush = Math.min(1, Math.abs(flyer.vx) / 10);
    for (let i = 0; i < 16; i++) {
      const long = 14 + hash(i + 7) * 26;
      const x = W + long - ((s.t * (0.32 + hash(i) * 0.3) + hash(i + 3) * 900) % (W + long * 2));
      g.globalAlpha = 0.45 * rush;
      box(Math.round(x), Math.round(hash(i + 20) * H), Math.round(long * rush), 1, '#C8D8FF');
    }
    for (let i = 0; i < 18; i++) {
      const age = (s.t / 700 + i / 18) % 1;
      const r = 1 + Math.round(age * 4);
      g.globalAlpha = 0.7 * (1 - age);
      box(sx(flyer.px - 0.45 - age * flyer.vx * 0.28) - r, sy(flyer.py - 0.1 - age * 0.9 + (hash(i) - 0.5) * age * 1.2) - r, r * 2, r * 2, age < 0.15 ? '#F8D038' : age < 0.3 ? '#F8903C' : '#B8B8D0');
    }
    g.globalAlpha = 1;
  }

  // The cables: links of light and dark, reddening as they stretch.
  const shown: Chain = { tick: Math.round(now), bodies: s.bodies.map((b) => ({ ...b, x: b.px, y: b.py })) };
  const mid = TALL / 2;
  for (let i = 0; i + 1 < s.bodies.length; i++) {
    const [a, b] = [shown.bodies[i]!, shown.bodies[i + 1]!];
    const max = reach(shown.bodies, i);
    const corner = bendOf(s.map, shown.tick, a, b, max);
    const path: Spot[] = [{ x: a.x, y: at(i).y + mid * at(i).size }, ...(corner ? [corner] : []), { x: b.x, y: at(i + 1).y + mid * at(i + 1).size }];
    const length = path.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - path[k]!.x, p.y - path[k]!.y), 0);
    const tight = Math.max(0, Math.min(1, (length - max / 1.25) / (max * 0.2)));
    const sag = corner || flyer ? 0 : Math.max(0, Math.min(0.55, (max / 1.25 - length) * 0.3));
    const light = tight > 0.66 ? '#F85030' : tight > 0.1 ? '#F8B030' : max > CABLE_MAX ? '#28C8C0' : '#D0D8E0';
    let n = 0;
    path.slice(1).forEach((to, k) => {
      const from = path[k]!;
      const steps = Math.max(1, Math.round((Math.hypot(to.x - from.x, to.y - from.y) * PX) / 3));
      for (let j = 0; j <= steps; j++, n++) {
        const u = j / steps;
        box(sx(from.x + (to.x - from.x) * u) - 1, sy(from.y + (to.y - from.y) * u - sag * 4 * u * (1 - u)) - 1, 2, 2, n % 2 ? '#404858' : light);
      }
    });
  }

  // Whoever holds, holds over whoever hangs; one's own avatar over all.
  const order = s.bodies.map((_, i) => i).sort((i, j) => Number(i === s.me) - Number(j === s.me) || i - j);
  for (const i of order) {
    const b = s.bodies[i]!;
    const k = at(i).size;
    const [x, y] = [sx(b.px), sy(at(i).y)];
    if (b.bonus === 'balloon') {
      put(bonusArt.balloon, x, y - Math.round(15 * k), 2);
    }
    if (b.bonus === 'magnet' && !s.reduced) {
      const r = Math.round(10 + ((s.t / 40) % 14));
      g.strokeStyle = '#F87868';
      g.lineWidth = 1;
      g.strokeRect(x - r + 0.5, y - 8 - r + 0.5, r * 2, r * 2);
    }
    const img = face(s.avatars[i] ?? '🙂', Math.round(15 * k));
    g.save();
    if (b.away) g.globalAlpha = 0.4;
    // Just bitten by spikes: it blinks.
    if (b.hurt > s.tick && Math.floor(s.t / 80) % 2) g.globalAlpha = 0.35;
    g.translate(x, y);
    if (i === s.flyer) {
      g.rotate(0.3 * Math.min(1, Math.abs(b.vx) / 8));
      const lick = s.reduced ? 5 : 4 + Math.floor((s.t / 45) % 3) * 2;
      const back = -Math.round(9 * k);
      for (const dx of [-3, 3]) {
        box(back + dx - 2, -4, 4, lick, '#F85030');
        box(back + dx - 1, -4, 2, lick - 2, '#F8D038');
      }
      put(bonusArt.jetpack, back, 0, 1);
    } else if (flyer) g.rotate(Math.max(-0.4, Math.min(0.4, 0.25 - b.vy * 0.05)));
    if (heldBy(shown, i) >= 0) g.rotate(Math.max(-0.5, Math.min(0.5, b.vx * 0.05)));
    g.drawImage(img, -img.width / 2, -img.height + 1);
    g.restore();
  }
  for (const c of s.flying) {
    const b = s.bodies[c.who];
    if (!b) continue;
    const k = Math.min(1, (s.t - c.at) / 170);
    put(coinArt, sx(c.x + (b.px - c.x) * k), sy(c.y + (b.py + mid - c.y) * k) + 4);
  }
  for (const p of s.pops) {
    const k = (s.t - p.at) / 350;
    for (let i = 0; i < 8; i++) box(sx(p.x) + Math.round(Math.cos(i * 0.785) * k * 16), sy(p.y) + Math.round(Math.sin(i * 0.785) * k * 16), 2, 2, p.colour);
  }

  out.imageSmoothingEnabled = false;
  out.drawImage(small, 0, 0, cw, ch);

  // The figures: everybody's coins over their head.
  const z = ch / H;
  const size = Math.max(11, Math.round(z * 7.5));
  out.font = `700 ${size}px ui-monospace, Menlo, monospace`;
  out.textBaseline = 'middle';
  out.textAlign = 'left';
  const labels: { l: number; r: number; y: number }[] = [];
  s.bodies.forEach((b, i) => {
    let y = (sy(at(i).y) - (b.bonus === 'balloon' ? 25 : 3) - 18 * at(i).size) * z;
    const words = String(b.coins);
    const wide = out.measureText(words).width;
    const icon = size * 0.95;
    const extra = b.bonus ? icon + 3 : 0;
    const left = sx(b.px) * z - (icon + 3 + wide + extra) / 2;
    // Players in one place: their figures pile up rather than cover each other.
    const right = left + icon + 7 + wide + extra;
    for (let k = 0; k < labels.length; k++) {
      const o = labels[k]!;
      if (left < o.r && right > o.l && Math.abs(y - o.y) < size * 1.3) {
        y = o.y - size * 1.45;
        k = -1;
      }
    }
    labels.push({ l: left, r: right, y });
    out.fillStyle = i === s.me ? 'rgb(0 0 0 / 85%)' : 'rgb(0 0 0 / 55%)';
    out.fillRect(left - 4, y - size * 0.68, icon + 11 + wide + extra, size * 1.36);
    const glyph = (p: Pixels, x: number): void => {
      if (p.source) out.drawImage(p.source, x, y - icon / 2, icon, icon);
    };
    glyph(coinArt, left);
    out.fillStyle = i === s.me ? '#F8D038' : '#fff';
    out.fillText(words, left + icon + 3, y + 1);
    if (b.bonus) glyph(bonusArt[b.bonus], left + icon + 6 + wide);
  });
}
