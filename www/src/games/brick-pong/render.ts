import { FIELD_H, FIELD_W } from '../../../../shared/brickPong';
import { BALL_R, PADDLE_H, PADDLE_Y, WALL_Y, brickRect, type Ball, type Field } from './physics';

/**
 * Brick Pong's half-table on a canvas. Spec: docs/specs/games/brick-pong.md §4
 *
 * The logical field (1 × 0.5) is letterboxed into whatever the screen is, so
 * the two phones agree on where a ball crosses whatever their shapes.
 */

export type Frame = {
  /** CSS pixels. */
  w: number;
  h: number;
  dpr: number;
  ms: number;
  field: Field;
  me: string;
  paddleX: number;
  paddleW: number;
  wall: boolean;
  accent: string;
  /** The other player's colour, for their balls. */
  rival: string;
  rocketArmed: boolean;
  reduced: boolean;
};

const ROW_COLOURS = ['#F87171', '#FBBF24', '#34D399', '#60A5FA'];

/** Where the field sits on the screen: its scale and top-left corner. */
export function layout(w: number, h: number): { k: number; ox: number; oy: number } {
  const k = Math.min(w / FIELD_W, h / FIELD_H);
  return { k, ox: (w - FIELD_W * k) / 2, oy: (h - FIELD_H * k) / 2 };
}

/** A screen x, in CSS pixels, as a field x. */
export function fieldX(clientX: number, w: number, h: number): number {
  const { k, ox } = layout(w, h);
  return (clientX - ox) / k;
}

function ball(ctx: CanvasRenderingContext2D, b: Ball, k: number, f: Frame): void {
  const x = b.x * k;
  const y = b.y * k;
  const r = BALL_R * k;
  if (b.rocket || b.loop) {
    const heading = Math.atan2(b.loop ? Math.cos(b.loop.a) : b.vy, b.loop ? -Math.sin(b.loop.a) : b.vx);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading + Math.PI / 4);
    ctx.font = `${Math.round(r * 3.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🚀', 0, 0);
    ctx.restore();
    return;
  }
  if (b.silver) {
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r * 1.2);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(1, '#8A94A6');
    ctx.fillStyle = g;
  } else ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Whose ball it is: a ring in their colour; silver gets a bright double ring.
  ctx.strokeStyle = b.silver ? '#E5E7EB' : b.owner === f.me ? f.accent : f.rival;
  ctx.lineWidth = Math.max(1.5, r * 0.35);
  ctx.beginPath();
  ctx.arc(x, y, r * (b.silver ? 1.6 : 1.25), 0, Math.PI * 2);
  ctx.stroke();
}

export function draw(ctx: CanvasRenderingContext2D, f: Frame): void {
  ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
  ctx.fillStyle = '#0B1020';
  ctx.fillRect(0, 0, f.w, f.h);
  const { k, ox, oy } = layout(f.w, f.h);
  ctx.save();
  ctx.translate(ox, oy);

  ctx.fillStyle = '#111A33';
  ctx.fillRect(0, 0, FIELD_W * k, FIELD_H * k);
  // The net: the edge this phone shares with the other one.
  ctx.strokeStyle = '#ffffff55';
  ctx.setLineDash([k * 0.02, k * 0.015]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 1);
  ctx.lineTo(FIELD_W * k, 1);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const b of f.field.bricks) {
    if (!b.alive) continue;
    const r = brickRect(b);
    const resting = b.special && f.ms < b.restUntil;
    ctx.globalAlpha = resting ? 0.35 : 1;
    ctx.fillStyle = b.special ? '#FACC15' : (ROW_COLOURS[b.row] ?? '#fff');
    ctx.beginPath();
    ctx.roundRect(r.x0 * k, r.y0 * k, (r.x1 - r.x0) * k, (r.y1 - r.y0) * k, k * 0.004);
    ctx.fill();
    if (b.special) {
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `${Math.round((r.y1 - r.y0) * k * 0.85)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🎁', ((r.x0 + r.x1) / 2) * k, ((r.y0 + r.y1) / 2) * k + 1);
    }
    ctx.globalAlpha = 1;
  }

  if (f.wall) {
    const pulse = f.reduced ? 1 : 0.7 + 0.3 * Math.sin(f.ms / 120);
    ctx.fillStyle = `rgba(96, 165, 250, ${pulse})`;
    ctx.fillRect(0, WALL_Y * k, FIELD_W * k, k * 0.008);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect((f.paddleX - f.paddleW / 2) * k, PADDLE_Y * k, f.paddleW * k, PADDLE_H * k, k * 0.006);
  ctx.fill();
  if (f.rocketArmed) {
    ctx.font = `${Math.round(k * 0.03)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('🚀', f.paddleX * k, PADDLE_Y * k - 2);
  }

  for (const b of f.field.balls) ball(ctx, b, k, f);
  ctx.restore();
}
