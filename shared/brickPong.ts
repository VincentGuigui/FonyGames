import { PONG_BONUSES, type PlayerId, type PongBall, type PongBonusKind } from './protocol';

/**
 * Brick Pong's shared rules. Spec: docs/specs/games/brick-pong.md
 *
 * What both the phones and the referee need to agree on: how a ball crosses from
 * one phone's frame to the other's, what a ball on the wire may look like, and
 * who a draw lands on. The physics stays on the phones (`games/brick-pong/physics.ts`).
 */

/** The field each phone draws: 1 wide, 0.5 tall, y down from the net. */
export const FIELD_W = 1;
export const FIELD_H = 0.5;
export const MAX_SPEED = 2;

/**
 * A ball leaving my top enters theirs: the phones face each other, so my left is
 * their right, and what was going up the screen comes down it.
 */
export function mirror(ball: PongBall, xAtNet: number): PongBall {
  return { ...ball, x: FIELD_W - xAtNet, vx: -ball.vx, vy: -ball.vy };
}

/** A ball from the wire, made safe: in the field, moving down, not absurdly fast. Null if it is not a ball. */
export function cleanBall(raw: unknown, owners: readonly PlayerId[]): PongBall | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const b = raw as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const x = num(b['x']);
  const vx = num(b['vx']);
  const vy = num(b['vy']);
  if (x === null || vx === null || vy === null || typeof b['id'] !== 'string' || b['id'].length > 40) return null;
  if (typeof b['owner'] !== 'string' || !owners.includes(b['owner'])) return null;
  const speed = Math.hypot(vx, vy);
  const k = speed > MAX_SPEED ? MAX_SPEED / speed : 1;
  return {
    id: b['id'],
    x: Math.min(FIELD_W, Math.max(0, x)),
    vx: vx * k,
    vy: Math.max(0.05, Math.abs(vy * k)),
    owner: b['owner'],
    silver: b['silver'] === true,
    rocket: b['rocket'] === true,
  };
}

/** A draw at random; `r` is in 0..1. */
export function drawKind(r: number): PongBonusKind {
  return PONG_BONUSES[Math.min(PONG_BONUSES.length - 1, Math.floor(r * PONG_BONUSES.length))] as PongBonusKind;
}

/** Who a draw lands on: the reduced bar is the one malus, and it lands on the other player (§2.2). */
export function targetOf(kind: PongBonusKind, earner: PlayerId, other: PlayerId | null): PlayerId {
  return kind === 'narrow' && other !== null ? other : earner;
}
