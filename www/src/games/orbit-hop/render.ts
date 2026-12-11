import { ballAt, centreAt, planetOf, rng, type Ball, type Planet } from '../../../../shared/orbitHop';

/**
 * Orbit Hop's canvas. Spec: docs/specs/games/orbit-hop.md §4
 *
 * World units across the screen's width, `y` upwards; the camera follows the
 * ball's planet up the chain. Stars at two depths, planets as glowing discs
 * with their orbit ring, the next one pulsing, the player's avatar as the
 * satellite, with its trail.
 */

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
  for (let i = 0; i < s.chain.length; i++) {
    const p = s.chain[i] as Planet;
    if (p.y < s.camY - 0.3) continue;
    if (p.y > viewTop) break;
    const c = centreAt(p, s.ms);
    const x = toX(c.x);
    const y = toY(c.y);
    // The orbit ring: a faint dashed circle, bright on the next target.
    const target = i === current + 1;
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = target ? 2 : 1;
    ctx.strokeStyle = target ? `hsla(${p.hue}, 90%, 75%, ${0.55 + 0.35 * Math.sin(s.ms / 160)})` : `hsla(${p.hue}, 60%, 70%, 0.25)`;
    ctx.beginPath();
    ctx.arc(x, y, p.orbit * w, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const body = ctx.createRadialGradient(x - p.r * w * 0.35, y - p.r * w * 0.35, p.r * w * 0.1, x, y, p.r * w);
    body.addColorStop(0, `hsl(${p.hue}, 85%, 72%)`);
    body.addColorStop(1, `hsl(${p.hue}, 70%, ${i < current ? 22 : 38}%)`);
    ctx.fillStyle = body;
    ctx.shadowColor = `hsl(${p.hue}, 90%, 60%)`;
    ctx.shadowBlur = i === current ? 18 : 8;
    ctx.beginPath();
    ctx.arc(x, y, p.r * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // The trail, then the ball.
  if (!s.reduced) {
    s.trail.forEach((t, k) => {
      ctx.globalAlpha = (k / s.trail.length) * 0.5;
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.arc(toX(t.x), toY(t.y), 0.012 * w * (k / s.trail.length), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  if (s.ball.mode !== 'lost') {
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
    ctx.font = `${Math.round(0.055 * w)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.avatar, bx, by);
  }

  if (s.flash > 0 && !s.reduced) {
    ctx.strokeStyle = `rgba(255, 70, 70, ${s.flash * 0.8})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, w, h);
  }
}
