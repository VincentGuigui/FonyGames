import type { Maker } from './worlds';

/**
 * Jump on Me's tower and climber. Spec: docs/specs/games/jump-on-me.md §2
 *
 * Pure, shared by the phones, the referee and the tower's own object. Lengths
 * are in units: the tower is `TOWER_W` wide, and heights go up from the ground.
 */

export const FOSSIL_ROUND_MS = 180_000;
export const FOSSIL_LIVES = 10;
export const TOWER_W = 14;
/** A floor's height. Its foot is a ledge the whole way across. */
export const FLOOR_H = 60;

export const GRAVITY = 26;
/** Speeds straight up: some 4 units high, and 11 off a springboard. */
export const JUMP = 14.4;
export const SPRING = 24;
/** The fastest a climber slides, in units a second. */
export const SLIDE = 22;
/** Half a climber's width. */
export const BODY = 0.5;
/** From the foot of a climber's spring to the top of their head. */
export const TALL = 2.6;
/** A fossil's top is this far under the feet of who made it. */
export const SET_UNDER = 0.6;

export const POSES = ['step', 'spring', 'trap'] as const;
export type Pose = (typeof POSES)[number];
export const HALF: Record<Pose, number> = { step: 1.1, spring: 0.9, trap: 0.9 };
/** How many climbers each pose bears before crumbling; a trap turns into whoever it caught. */
export const SPRING_USES = 5;

export type Stone = { id: number; x: number; y: number; pose: Pose; left: number; avatar?: string; name?: string };
/** A ledge of the tower itself: its middle, its top. */
export type Ledge = [x: number, y: number];
export const LEDGE_HALF = 1.3;
export const LEDGE_THICK = 0.55;
/** One floor as it stands. `v` goes up with each change. */
export type Floor = { n: number; v: number; ledges: Ledge[]; stones: Stone[] };
export type TowerChart = { top: number; stones: number; ends: number };

export const floorOf = (y: number): number => Math.max(0, Math.floor(y / FLOOR_H));
export const footOf = (n: number): number => n * FLOOR_H;
export const signed = (maker: Maker): Pick<Stone, 'avatar' | 'name'> => (maker ? { avatar: maker.avatar, name: maker.name } : {});

/** Where a fossil stands for a climber at `x`: whole between the walls. */
export const within = (x: number, pose: Pose): number => Math.max(HALF[pose], Math.min(TOWER_W - HALF[pose], x));

/** At most one fossil in five is a trap, and never without something safe beside it. */
export function trapAllowed(floor: Pick<Floor, 'stones' | 'ledges'>, y: number): boolean {
  const traps = floor.stones.filter((s) => s.pose === 'trap').length;
  const safe = [...floor.ledges.map((l) => l[1]), ...floor.stones.filter((s) => s.pose !== 'trap').map((s) => s.y)];
  return (traps + 1) * 5 <= floor.stones.length + 1 && safe.some((top) => Math.abs(top - y) < 1.5);
}

/** Whether a fossil would lie across another, or a ledge. */
export const taken = (floor: Pick<Floor, 'stones' | 'ledges'>, x: number, y: number): boolean =>
  [...floor.stones.map((s): Ledge => [s.x, s.y]), ...floor.ledges].some(([sx, sy]) => Math.abs(sx - x) < 1.2 && Math.abs(sy - y) < 0.8);

export type Climber = { x: number; y: number; vy: number };
/** What the feet came down on. */
export type Landing = { on: 'ledge' } | { on: 'stone'; stone: Stone } | null;

/**
 * `dt` seconds on, sliding towards `tx`. Fossils and the foot of each floor are
 * solid from above only; a ledge of the tower is solid all round.
 */
export function climb(c: Climber, tx: number, dt: number, floors: Iterable<Floor>): { c: Climber; landing: Landing } {
  let x = Math.max(BODY, Math.min(TOWER_W - BODY, c.x + Math.max(-SLIDE * dt, Math.min(SLIDE * dt, tx - c.x))));
  const vy = c.vy - GRAVITY * dt;
  const y = c.y + ((c.vy + vy) / 2) * dt;
  const reach = LEDGE_HALF + BODY * 0.7;
  const all = [...floors];
  for (const [lx, ly] of all.flatMap((f) => f.ledges)) {
    const under = ly - LEDGE_THICK;
    if (c.y < ly - 1e-6 && c.y + TALL > under + 1e-6) {
      // Beside it: it is a wall.
      if (Math.abs(c.x - lx) >= reach && Math.abs(x - lx) < reach) x = lx + Math.sign(c.x - lx) * reach;
    } else if (vy > 0 && c.y + TALL <= under + 1e-6 && y + TALL > under && Math.abs(x - lx) < reach) {
      return { c: { x, y: under - TALL, vy: 0 }, landing: null };
    }
  }
  if (vy > 0) return { c: { x, y, vy }, landing: null };
  let top = -Infinity;
  let landing: Landing = null;
  const meets = (at: number, sx: number, half: number): boolean => at <= c.y + 1e-6 && at >= y && at > top && Math.abs(sx - x) < half + BODY * 0.7;
  const consider = (at: number, l: Landing): void => {
    top = at;
    landing = l;
  };
  const foot = footOf(floorOf(c.y + 1e-6));
  if (meets(foot, x, 1)) consider(foot, { on: 'ledge' });
  for (const f of all) {
    for (const [lx, ly] of f.ledges) if (meets(ly, lx, LEDGE_HALF)) consider(ly, { on: 'ledge' });
    for (const s of f.stones) if (meets(s.y, s.x, HALF[s.pose])) consider(s.y, { on: 'stone', stone: s });
  }
  const on = landing as Landing;
  if (!on) return { c: { x, y, vy }, landing: null };
  return { c: { x, y: top, vy: on.on === 'stone' && on.stone.pose === 'spring' ? SPRING : JUMP }, landing: on };
}
