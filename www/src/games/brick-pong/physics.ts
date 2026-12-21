import type { PlayerId, PongBall } from '../../../../shared/protocol';
import { FIELD_H, FIELD_W, mirror } from '../../../../shared/brickPong';

/**
 * One phone's half of the table. Spec: docs/specs/games/brick-pong.md §2
 *
 * Pure: the room feeds it time, the paddle and the effects in force, and gets
 * back the half-field and what happened on it — balls that crossed the net,
 * bonus bricks hit, balls missed.
 *
 * Field units: 1 wide, 0.5 tall, y down from the net at the top.
 */

export const COLS = 10;
export const ROWS = 4;
export const BRICK_TOP = 0.03;
export const BRICK_H = 0.026;
export const BRICK_GAP = 0.005;
/** The two bonus bricks: second row from the top, columns 2 and 7 (§2.3). */
export const SPECIALS: readonly [number, number][] = [
  [1, 2],
  [1, 7],
];
export const SPECIAL_REST_MS = 4000;
export const REFILL_MS = 3000;
export const PADDLE_Y = 0.455;
export const PADDLE_H = 0.012;
export const PADDLE_W = 0.2;
export const WIDE = 1.5;
export const NARROW = 0.6;
export const WALL_Y = 0.488;
export const BALL_R = 0.012;
/** The paddle sends a ball off at up to this angle from straight up, by where it hit. */
export const MAX_BOUNCE = (60 * Math.PI) / 180;
export const SERVE_DELAY_MS = 1000;
/** A phone serves no more than this many balls of its own at once from Multi-ball. */
export const MAX_OWN_BALLS = 4;
export const LOOP_R = 0.08;

export type Loop = { cx: number; cy: number; a: number; left: number; vx: number; vy: number };
export type Ball = { id: string; x: number; y: number; vx: number; vy: number; owner: PlayerId; silver: boolean; rocket: boolean; loop: Loop | null };
export type Brick = { row: number; col: number; special: boolean; alive: boolean; restUntil: number };
export type Field = { balls: Ball[]; bricks: Brick[]; refillAt: number | null; serial: number };

export type Out = {
  /** Balls that crossed the net, already in the other phone's frame. */
  passed: PongBall[];
  /** Owners whose ball hit a bonus brick here. */
  specials: PlayerId[];
  /** Balls lost behind the paddle, and whose each was. */
  missed: number;
  lost: PlayerId[];
  /** A ball bounced off something, for a sound. */
  bounced: boolean;
  /** The armed rocket went to a ball. */
  rocketUsed: boolean;
};

/** The ball's speed `ms` into the round, field widths a second. */
export function speedAt(ms: number): number {
  return Math.min(0.9, 0.55 + 0.01 * Math.max(0, ms) / 1000);
}

export function paddleWidth(wide: boolean, narrow: boolean): number {
  return PADDLE_W * (wide ? WIDE : 1) * (narrow ? NARROW : 1);
}

export function brickRect(b: Pick<Brick, 'row' | 'col'>): { x0: number; y0: number; x1: number; y1: number } {
  const w = FIELD_W / COLS;
  const y0 = BRICK_TOP + b.row * (BRICK_H + BRICK_GAP);
  return { x0: b.col * w + BRICK_GAP / 2, y0, x1: (b.col + 1) * w - BRICK_GAP / 2, y1: y0 + BRICK_H };
}

export function freshBricks(): Brick[] {
  const out: Brick[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      out.push({ row, col, special: SPECIALS.some(([r, c]) => r === row && c === col), alive: true, restUntil: 0 });
    }
  }
  return out;
}

export function freshField(): Field {
  return { balls: [], bricks: freshBricks(), refillAt: null, serial: 0 };
}

/** A ball served from the paddle, straight-ish up. */
export function serve(f: Field, paddleX: number, me: PlayerId, ms: number): Field {
  const speed = speedAt(ms);
  const tilt = ((f.serial % 3) - 1) * 0.25;
  const ball: Ball = { id: `${me}-${f.serial}`, x: paddleX, y: PADDLE_Y - BALL_R * 2, vx: speed * Math.sin(tilt), vy: -speed * Math.cos(tilt), owner: me, silver: false, rocket: false, loop: null };
  return { ...f, balls: [...f.balls, ball], serial: f.serial + 1 };
}

/** A ball from the other phone, entering at the top: behind my bricks, the far side of the one wall the two screens share. */
export function receive(f: Field, b: PongBall): Field {
  if (f.balls.some((x) => x.id === b.id)) return f;
  return { ...f, balls: [...f.balls, { id: b.id, x: b.x, y: BALL_R, vx: b.vx, vy: Math.abs(b.vy), owner: b.owner, silver: b.silver, rocket: b.rocket, loop: null }] };
}

/** Silver: every ball `owner` has here breaks through bricks until a paddle sends it back. */
export function silverFor(f: Field, owner: PlayerId): Field {
  return { ...f, balls: f.balls.map((b) => (b.owner === owner ? { ...b, silver: true } : b)) };
}

/** A ball lost costs a life only when no other ball is left on this screen (or on its way to it). */
export const costsALife = (missed: number, ballsLeft: number): boolean => missed > 0 && ballsLeft === 0;

/**
 * The other player's balls lost behind my paddle go back to them, to serve
 * again: a ball never just vanishes from the table. When the loss costs me a
 * life, my own serve stands in for one of them.
 */
export function returnsOf(lost: readonly PlayerId[], me: PlayerId, costLife: boolean): PlayerId[] {
  const theirs = lost.filter((o) => o !== me);
  return costLife && theirs.length === lost.length ? theirs.slice(1) : theirs;
}

export const ownBalls = (f: Field, me: PlayerId): number => f.balls.filter((b) => b.owner === me).length;

export type Step = {
  me: PlayerId;
  paddleX: number;
  paddleW: number;
  wall: boolean;
  /** Alone: the net is a wall. */
  solo: boolean;
  rocketArmed: boolean;
};

/** `dt` seconds pass; `ms` is the time since the start, after them. */
export function step(f0: Field, s: Step, dt: number, ms: number): { field: Field; out: Out } {
  const out: Out = { passed: [], specials: [], missed: 0, lost: [], bounced: false, rocketUsed: false };
  const bricks = f0.bricks.map((b) => ({ ...b }));
  const speed = speedAt(ms);
  const balls: Ball[] = [];
  let rocket = s.rocketArmed;

  for (const b0 of f0.balls) {
    const b: Ball = { ...b0, loop: b0.loop ? { ...b0.loop } : null };
    // Every ball keeps its direction and takes the round's speed.
    const v = Math.hypot(b.vx, b.vy) || 1;
    b.vx = (b.vx / v) * speed;
    b.vy = (b.vy / v) * speed;
    const n = Math.max(1, Math.ceil((speed * dt) / (BALL_R * 0.7)));
    const h = dt / n;
    let gone = false;
    for (let i = 0; i < n && !gone; i++) {
      if (b.loop) {
        const turn = (speed / LOOP_R) * h;
        b.loop.a += turn;
        b.loop.left -= turn;
        b.x = b.loop.cx + LOOP_R * Math.cos(b.loop.a);
        b.y = b.loop.cy + LOOP_R * Math.sin(b.loop.a);
        if (b.loop.left <= 0) {
          b.vx = b.loop.vx;
          b.vy = b.loop.vy;
          b.loop = null;
          b.rocket = false;
        }
        continue;
      }
      const prevY = b.y;
      b.x += b.vx * h;
      b.y += b.vy * h;

      // A rocket coming down the other screen loops at its middle (§2.2).
      if (b.rocket && b.vy > 0 && prevY < FIELD_H / 2 && b.y >= FIELD_H / 2) {
        const ux = b.vx / speed;
        const uy = b.vy / speed;
        const a = Math.atan2(-ux, uy);
        const cx = Math.min(FIELD_W - LOOP_R - BALL_R, Math.max(LOOP_R + BALL_R, b.x - LOOP_R * Math.cos(a)));
        b.loop = { cx, cy: b.y - LOOP_R * Math.sin(a), a, left: Math.PI * 2, vx: b.vx, vy: b.vy };
        continue;
      }

      if (b.x < BALL_R) {
        b.x = BALL_R;
        b.vx = Math.abs(b.vx);
        out.bounced = true;
      } else if (b.x > FIELD_W - BALL_R) {
        b.x = FIELD_W - BALL_R;
        b.vx = -Math.abs(b.vx);
        out.bounced = true;
      }

      if (b.vy < 0 && b.y < 0) {
        if (s.solo) {
          b.y = 0;
          b.vy = Math.abs(b.vy);
          out.bounced = true;
        } else {
          out.passed.push(mirror({ id: b.id, x: b.x, vx: b.vx, vy: b.vy, owner: b.owner, silver: b.silver, rocket: b.rocket }, b.x));
          gone = true;
          continue;
        }
      }

      // Bricks.
      for (const k of bricks) {
        if (!k.alive) continue;
        const r = brickRect(k);
        const nx = Math.max(r.x0, Math.min(b.x, r.x1));
        const ny = Math.max(r.y0, Math.min(b.y, r.y1));
        if ((b.x - nx) ** 2 + (b.y - ny) ** 2 > BALL_R * BALL_R) continue;
        if (k.special) {
          if (ms >= k.restUntil) {
            out.specials.push(b.owner);
            k.restUntil = ms + SPECIAL_REST_MS;
          }
        } else k.alive = false;
        // Silver goes through every brick, gift bricks included.
        if (b.silver) continue;
        // Bounce off the side it came through: the axis it overlaps least on.
        const ox = Math.min(r.x1 - (b.x - BALL_R), b.x + BALL_R - r.x0);
        const oy = Math.min(r.y1 - (b.y - BALL_R), b.y + BALL_R - r.y0);
        if (ox < oy) b.vx = b.x < (r.x0 + r.x1) / 2 ? -Math.abs(b.vx) : Math.abs(b.vx);
        else b.vy = b.y < (r.y0 + r.y1) / 2 ? -Math.abs(b.vy) : Math.abs(b.vy);
        out.bounced = true;
        break;
      }

      // The paddle: where it hits sets the angle, and the ball becomes mine.
      if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H && Math.abs(b.x - s.paddleX) <= s.paddleW / 2 + BALL_R) {
        const off = Math.max(-1, Math.min(1, (b.x - s.paddleX) / (s.paddleW / 2)));
        b.vx = speed * Math.sin(off * MAX_BOUNCE);
        b.vy = -speed * Math.cos(off * MAX_BOUNCE);
        b.y = PADDLE_Y - BALL_R;
        b.owner = s.me;
        b.silver = false;
        if (rocket) {
          b.rocket = true;
          rocket = false;
          out.rocketUsed = true;
        }
        out.bounced = true;
      }

      if (s.wall && b.vy > 0 && b.y + BALL_R >= WALL_Y) {
        b.y = WALL_Y - BALL_R;
        b.vy = -Math.abs(b.vy);
        out.bounced = true;
      } else if (b.y - BALL_R > FIELD_H) {
        out.missed++;
        out.lost.push(b.owner);
        gone = true;
      }
    }
    if (!gone) balls.push(b);
  }

  let refillAt = f0.refillAt;
  if (bricks.every((k) => k.special || !k.alive)) {
    if (refillAt === null) refillAt = ms + REFILL_MS;
    else if (ms >= refillAt) {
      for (const k of bricks) k.alive = true;
      refillAt = null;
    }
  }
  return { field: { ...f0, balls, bricks, refillAt }, out };
}
