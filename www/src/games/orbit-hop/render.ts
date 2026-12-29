import { fillAvatars } from '../../core/avatarArt';
import { HOLE_R, MOON_R, ballAt, centreAt, holeAt, isBonus, moonAt, planetOf, rng, type Ball, type Planet } from '../../../../shared/orbitHop';
import { PERK_LOOK } from './perks';

/**
 * Orbit Hop's canvas. Spec: docs/specs/games/orbit-hop.md §4
 *
 * World units across the screen's width, `y` upwards; the camera follows the
 * ball's planet up the chain. Stars at two depths, planets as glowing discs
 * (some with guard moons), black holes,
 * the other players' satellites, then mine, the player's avatar, with its trail.
 */

/** A moon's cracks, in units of its radius from its centre. */
const CRACKS: readonly (readonly [number, number])[][] = [
  [[-0.75, -0.35], [-0.35, -0.2], [-0.15, 0.15], [0.2, 0.25], [0.55, 0.6]],
  [[-0.15, 0.15], [-0.3, 0.55]],
  [[0.2, 0.25], [0.45, -0.1], [0.7, -0.3]],
  [[-0.1, -0.75], [0.05, -0.45], [-0.05, -0.25]],
];

/** The crowd's spiral: dots one CSS pixel wide, a pixel apart along and across, ten turns at most. */
const CROWD_GAP_PX = 5;
const CROWD_STEP_PX = 2;
const CROWD_TURNS = 10;
/** Radians a second. */
const CROWD_SPIN = 0.5;
const spirals = new Map<number, Float32Array>();

/** Dot offsets along an Archimedean spiral from radius `r0` outwards, cached by radius. */
function spiral(r0: number): Float32Array {
  const key = Math.round(r0);
  const cached = spirals.get(key);
  if (cached) return cached;
  const pts: number[] = [];
  for (let a = 0; a < CROWD_TURNS * Math.PI * 2; ) {
    const r = key + (a / (Math.PI * 2)) * CROWD_STEP_PX;
    pts.push(r * Math.cos(a), r * Math.sin(a));
    a += CROWD_STEP_PX / r;
  }
  const out = Float32Array.from(pts);
  spirals.set(key, out);
  return out;
}

/** How many dots a spiral from `r0` holds. */
export const crowdRoom = (r0: number): number => spiral(r0).length / 2;

/** The crowd on a planet: a train of white dots round it, turning `dir`. */
function drawCrowd(ctx: CanvasRenderingContext2D, cx: number, cy: number, r0: number, n: number, dir: number, ms: number, reduced: boolean): void {
  const pts = spiral(r0);
  const count = Math.min(n, pts.length / 2);
  const a = reduced ? 0 : (dir * CROWD_SPIN * ms) / 1000;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  for (let k = 0; k < count; k++) {
    const px = pts[2 * k] as number;
    const py = pts[2 * k + 1] as number;
    ctx.rect(cx + px * cos - py * sin - 0.5, cy + px * sin + py * cos - 0.5, 1, 1);
  }
  ctx.fill();
}

/** How many sparks a portal scatters the satellite into. */
const PORTAL_SPARKS = 18;

/**
 * The asteroid: a lumpy grey rock with a few craters, trailing a glowing tail
 * back up the way it came (it flies down and to the right).
 */
function drawComet(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ms: number, reduced: boolean): void {
  const ux = -0.537;
  const uy = -0.844;
  const len = r * 7;
  const tail = ctx.createLinearGradient(x, y, x + ux * len, y + uy * len);
  tail.addColorStop(0, 'rgba(255, 200, 120, 0.85)');
  tail.addColorStop(0.35, 'rgba(255, 120, 60, 0.45)');
  tail.addColorStop(1, 'rgba(160, 60, 200, 0)');
  ctx.fillStyle = tail;
  const flicker = reduced ? 1 : 1 + 0.08 * Math.sin(ms / 60);
  ctx.beginPath();
  ctx.moveTo(x - uy * r * 0.95, y + ux * r * 0.95);
  ctx.lineTo(x + ux * len * flicker, y + uy * len * flicker);
  ctx.lineTo(x + uy * r * 0.95, y - ux * r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'rgba(255, 160, 80, 0.9)';
  ctx.shadowBlur = r;
  const rock = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  rock.addColorStop(0, '#D6CFC7');
  rock.addColorStop(1, '#6B6259');
  ctx.fillStyle = rock;
  ctx.beginPath();
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const rr = r * (0.85 + 0.15 * ((k * 3) % 4) / 3);
    if (k === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(60, 52, 46, 0.7)';
  for (const [cx, cy, cr] of [[0.3, -0.2, 0.22], [-0.25, 0.3, 0.16], [-0.1, -0.4, 0.12]] as const) {
    ctx.beginPath();
    ctx.arc(x + cx * r, y + cy * r, cr * r, 0, Math.PI * 2);
    ctx.fill();
  }
}

const EMOJI_FONT = 'system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/** How far behind the avatar its trail reaches, in CSS pixels. */
const TRAIL_PX = 100;

export type Scene = {
  chain: readonly Planet[];
  ball: Ball;
  ms: number;
  /** World `y` at the bottom of the screen. */
  camY: number;
  trail: readonly { x: number; y: number }[];
  colour: string;
  /** The player's avatar: it is the satellite. */
  avatar: string;
  /** Infinite: players from other rooms on each planet, drawn as a spiral of dots. */
  crowd: ReadonlyMap<number, number>;
  /** Infinite: a dashed line at each milestone, labelled by this. */
  milestones: { level: number; label: string }[];
  /** Planets whose bonus or malus this player has used: no badge. */
  used: ReadonlySet<number>;
  /** The grapple's beam, to this point, while it reels the ball in. */
  beam: { x: number; y: number } | null;
  /** The portal: the satellite scattering (`out`) or gathering, `k` 0..1 through it. */
  burst: { x: number; y: number; k: number; out: boolean } | null;
  /** An asteroid on its way to planet `target`, `k` 0..1 of the way. */
  asteroid: { target: number; k: number } | null;
  /** Broken planets growing back, `k` 0..1 through it. */
  regrow: ReadonlyMap<number, number>;
  /** Debris where a planet broke, `k` 0..1 through it. */
  impact: { x: number; y: number; k: number } | null;
  /** The satellite is between portals: not drawn. */
  hidden: boolean;
  /** Holding a grapple: the planets glow as targets. */
  aiming: boolean;
  /** The other players' satellites, drawn smaller and fainter. */
  others: readonly { x: number; y: number; avatar: string; colour: string }[];
  /** 0..1 since the last miss, for the red flash. */
  flash: number;
  reduced: boolean;
};

const STARS = (() => {
  const r = rng(99);
  return Array.from({ length: 140 }, () => ({ x: r(), y: r() * 3, s: r() < 0.15 ? 2 : 1, depth: r() < 0.5 ? 0.2 : 0.45 }));
})();

export function draw(ctx: CanvasRenderingContext2D, w: number, h: number, s: Scene): void {
  const toX = (x: number): number => x * w;
  const toY = (y: number): number => h - (y - s.camY) * w;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  const lift = Math.min(1, s.camY / 60);
  g.addColorStop(0, `hsl(${250 + 40 * lift}, 55%, 8%)`);
  g.addColorStop(1, `hsl(${230 + 40 * lift}, 50%, 16%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Stars, scrolling slower than the planets.
  ctx.fillStyle = '#fff';
  for (const st of STARS) {
    const span = 3 * w;
    const y = ((((h - (st.y * w - s.camY * w * st.depth)) % span) + span) % span) - (span - h) / 2;
    ctx.globalAlpha = st.depth === 0.2 ? 0.45 : 0.8;
    ctx.fillRect(st.x * w, y, st.s, st.s);
  }
  ctx.globalAlpha = 1;

  const current = planetOf(s.ball);
  const viewTop = s.camY + h / w + 0.3;
  // Milestones: a dashed line across at the planet's height, its tally above it.
  if (s.milestones.length > 0) {
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    for (const m of s.milestones) {
      const p = s.chain[m.level];
      if (!p) continue;
      const y = toY(p.y);
      if (y < -20 || y > h + 20) continue;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillText(m.label, 8, y - 4);
    }
    ctx.restore();
  }

  // Black holes under the planets: a dark core in a swirling accretion ring.
  for (const p of s.chain) {
    if (p.y < s.camY - 0.6) continue;
    if (p.y > viewTop) break;
    if (!p.hole) continue;
    const k = holeAt(p.hole, s.ms);
    const x = toX(k.x);
    const y = toY(k.y);
    const R = HOLE_R * w;
    const halo = ctx.createRadialGradient(x, y, R * 0.8, x, y, R * 3.2);
    halo.addColorStop(0, 'rgba(255, 150, 60, 0.75)');
    halo.addColorStop(0.35, 'rgba(190, 60, 200, 0.35)');
    halo.addColorStop(1, 'rgba(120, 40, 200, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, R * 3.2, 0, Math.PI * 2);
    ctx.fill();
    if (!s.reduced) {
      ctx.strokeStyle = 'rgba(255, 200, 120, 0.6)';
      ctx.lineWidth = 1.5;
      for (let arm = 0; arm < 3; arm++) {
        const a0 = s.ms / 400 + (arm * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(x, y, R * (1.5 + 0.4 * arm), a0, a0 + 1.6);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < s.chain.length; i++) {
    const p = s.chain[i] as Planet;
    if (p.y < s.camY - 0.3) continue;
    if (p.y > viewTop) break;
    const c = centreAt(p, s.ms);
    const x = toX(c.x);
    const y = toY(c.y);
    if (p.broken) {
      // What an asteroid left: a few fragments drifting where the planet was.
      ctx.fillStyle = `hsl(${p.hue}, 25%, 40%)`;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + s.ms / 3000;
        const r = 0.03 * w * (1 + (k % 3) * 0.4);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 2 + (k % 3), 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }
    // Growing back after an asteroid: from nothing to full size, with a little overshoot.
    const grow = s.regrow.get(i);
    const pr = grow === undefined ? p.r : p.r * Math.sin(grow * Math.PI * 0.6) / Math.sin(Math.PI * 0.6);
    const body = ctx.createRadialGradient(x - pr * w * 0.35, y - pr * w * 0.35, pr * w * 0.1, x, y, pr * w);
    body.addColorStop(0, `hsl(${p.hue}, 85%, 72%)`);
    body.addColorStop(1, `hsl(${p.hue}, 70%, ${i < current ? 22 : 38}%)`);
    ctx.fillStyle = body;
    ctx.shadowColor = `hsl(${p.hue}, 90%, 60%)`;
    ctx.shadowBlur = i === current ? 18 : 8;
    ctx.beginPath();
    ctx.arc(x, y, pr * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (s.aiming && i !== current) {
      ctx.strokeStyle = `rgba(120, 230, 255, ${0.35 + 0.25 * Math.sin(s.ms / 150)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, p.orbit * w, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (p.perk && !s.used.has(i)) {
      // The badge: the bonus or malus, ringed green or red, on the planet's shoulder.
      const bx = x + p.r * w * 0.8;
      const by = y - p.r * w * 0.8;
      ctx.fillStyle = 'rgba(10, 8, 30, 0.85)';
      ctx.strokeStyle = isBonus(p.perk) ? '#4ADE80' : '#F87171';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `13px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(PERK_LOOK[p.perk].emoji, bx, by + 1);
    }
    const crowd = s.crowd.get(i) ?? 0;
    if (crowd > 0) drawCrowd(ctx, x, y, p.orbit * w + CROWD_GAP_PX, crowd, i % 2 === 0 ? 1 : -1, s.ms, s.reduced);
    // The guard moons: barren grey rocks, cracked.
    for (const moon of p.moons) {
      const m = moonAt(p, moon, s.ms);
      const mx = toX(m.x);
      const my = toY(m.y);
      const R = MOON_R * w;
      const rock = ctx.createRadialGradient(mx - R * 0.35, my - R * 0.35, R * 0.1, mx, my, R);
      rock.addColorStop(0, '#C9C6CC');
      rock.addColorStop(1, '#5E5B63');
      ctx.fillStyle = rock;
      ctx.beginPath();
      ctx.arc(mx, my, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 38, 44, 0.85)';
      ctx.lineWidth = Math.max(1, R * 0.09);
      ctx.lineJoin = 'round';
      for (const crack of CRACKS) {
        ctx.beginPath();
        crack.forEach(([cx, cy], k) => (k === 0 ? ctx.moveTo(mx + cx * R, my + cy * R) : ctx.lineTo(mx + cx * R, my + cy * R)));
        ctx.stroke();
      }
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(0.045 * w)}px ${EMOJI_FONT}`;
  for (const o of s.others) {
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = o.colour;
    ctx.beginPath();
    ctx.arc(toX(o.x), toY(o.y), 0.026 * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.75;
    fillAvatars(ctx, o.avatar, toX(o.x), toY(o.y));
  }
  ctx.globalAlpha = 1;

  // The trail, then the ball: a streak in the player's colour, fading and
  // thinning over its last TRAIL_PX on screen.
  if (!s.reduced && s.trail.length > 1) {
    ctx.lineCap = 'butt';
    ctx.strokeStyle = s.colour;
    let run = 0;
    for (let k = s.trail.length - 1; k > 0 && run < TRAIL_PX; k--) {
      const a = s.trail[k] as { x: number; y: number };
      const b = s.trail[k - 1] as { x: number; y: number };
      const ax = toX(a.x);
      const ay = toY(a.y);
      const bx = toX(b.x);
      const by = toY(b.y);
      const fade = 1 - run / TRAIL_PX;
      run += Math.hypot(bx - ax, by - ay);
      ctx.globalAlpha = 0.7 * fade;
      ctx.lineWidth = 0.035 * w * fade;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (s.asteroid) {
    // From off the top left, slowly, growing as it closes in.
    const p = s.chain[s.asteroid.target];
    if (p) {
      const c = centreAt(p, s.ms);
      const k = Math.min(1, s.asteroid.k);
      drawComet(ctx, toX(c.x - 0.7 * (1 - k)), toY(c.y + 1.1 * (1 - k)), (0.024 + 0.02 * k) * w, s.ms, s.reduced);
    }
  }
  if (s.impact) {
    const cx = toX(s.impact.x);
    const cy = toY(s.impact.y);
    ctx.fillStyle = '#B8B2C0';
    ctx.globalAlpha = 1 - s.impact.k;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const r = 6 + s.impact.k * 0.22 * w * (0.6 + 0.4 * ((k * 5) % 3) / 2);
      ctx.fillRect(cx + Math.cos(a) * r - 2, cy + Math.sin(a) * r - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }
  if (s.burst) {
    // Sparks in the player's colour flying out from the satellite, or in to where it reappears.
    const spread = s.burst.out ? s.burst.k : 1 - s.burst.k;
    const cx = toX(s.burst.x);
    const cy = toY(s.burst.y);
    ctx.fillStyle = s.colour;
    for (let k = 0; k < PORTAL_SPARKS; k++) {
      const a = (k / PORTAL_SPARKS) * Math.PI * 2 + spread * 2;
      const r = (8 + spread * 0.18 * w) * (0.7 + 0.3 * ((k * 7) % 5) / 4);
      ctx.globalAlpha = s.burst.out ? 1 - s.burst.k : s.burst.k;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.5 + 2 * (1 - spread), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // The avatar itself fades out as it scatters, in as it gathers.
    ctx.globalAlpha = s.burst.out ? Math.max(0, 1 - s.burst.k * 2) : Math.max(0, s.burst.k * 2 - 1);
    ctx.font = `${Math.round(0.055 * w)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fillAvatars(ctx, s.avatar, cx, cy);
    ctx.globalAlpha = 1;
  }
  if (s.beam && s.ball.mode !== 'lost') {
    const b = ballAt(s.chain, s.ball, s.ms);
    ctx.strokeStyle = 'rgba(120, 230, 255, 0.8)';
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.moveTo(toX(b.x), toY(b.y));
    ctx.lineTo(toX(s.beam.x), toY(s.beam.y));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (s.ball.mode !== 'lost' && !s.hidden) {
    const b = ballAt(s.chain, s.ball, s.ms);
    const bx = toX(b.x);
    const by = toY(b.y);
    ctx.fillStyle = s.colour;
    ctx.globalAlpha = 0.35;
    ctx.shadowColor = s.colour;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(bx, by, 0.032 * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.font = `${Math.round(0.055 * w)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fillAvatars(ctx, s.avatar, bx, by);
  }

  if (s.flash > 0 && !s.reduced) {
    ctx.strokeStyle = `rgba(255, 70, 70, ${s.flash * 0.8})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, w, h);
  }
}
