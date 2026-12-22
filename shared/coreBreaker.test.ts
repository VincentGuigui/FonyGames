import { BALL_LIFE_MS, BALL_R, CORE_R, MAG, RELOAD_MS, RINGS, WALL_R, WAVE_EVERY_MS, WAVE_FIRST_MS, advance, ammoNow, breakableLeft, brokenAt, ringFallen, waveAt, bricksIn, buildArena, clampAim, isBroken, ringAngle, seatAngle, shoot, slotAt, type Ball } from './coreBreaker';

/** Core Breaker's arena and balls. Module: shared/coreBreaker.ts · spec §2 */

let failures = 0;
let checks = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`, detail === undefined ? '' : JSON.stringify(detail));
  }
}

console.log('\nthe arena (§2.2)');
const arena = buildArena(7);
check(`${RINGS} rings, the same for a seed`, arena.length === RINGS && JSON.stringify(buildArena(7)) === JSON.stringify(arena) && JSON.stringify(buildArena(8)) !== JSON.stringify(arena));
check('more bricks the further out', arena.every((r, k) => r.kinds.length === bricksIn(k)) && bricksIn(9) > bricksIn(0));
check('rings nest outside the core, inside the edge', arena[0]!.inner > CORE_R && arena[RINGS - 1]!.outer < 0.9 && arena.every((r, k) => k === 0 || r.inner > arena[k - 1]!.outer));
check('each ring out turns slower than the last, the outermost the other way', arena.slice(0, -1).every((r, k) => r.speed > 0 && (k === 0 || r.speed < arena[k - 1]!.speed)) && arena[RINGS - 1]!.speed < 0);
const all = Array.from({ length: 200 }, (_, i) => buildArena(i)).flat();
const share = (kind: string): number => all.flatMap((r) => r.kinds).filter((k) => k === kind).length / all.flatMap((r) => r.kinds).length;
check('mostly breakable, some steel, a few gold', share('brick') > 0.55 && share('steel') > 0.1 && share('steel') < 0.22 && share('gold') > 0.07 && share('gold') < 0.13);
check('never a ring of steel all round', all.every((r) => r.kinds.some((k) => k !== 'steel')));
const r0 = arena[0]!;
check('a ring turns with the clock', Math.abs(ringAngle(r0, 1000) - ringAngle(r0, 0) - r0.speed) < 1e-9);
check('the brick under an angle moves as the ring turns', slotAt(r0, ringAngle(r0, 0) + 0.01, 0) === 0 && slotAt(r0, ringAngle(r0, 500) + 0.01, 500) === 0);

console.log('\nseats and aim (§2)');
check('seat 0 at the bottom, the rest evenly round', Math.abs(seatAngle(0, 4) - Math.PI / 2) < 1e-9 && Math.abs(seatAngle(2, 4) - (3 * Math.PI) / 2) < 1e-9);
const seat = seatAngle(0, 1);
check('aim straight in stays', Math.abs(clampAim(seat, seat + Math.PI) - (seat + Math.PI)) < 1e-9);
check('aim outwards is held to the widest angle in', Math.abs(Math.abs(clampAim(seat, seat) - (seat + Math.PI)) - (75 * Math.PI) / 180) < 1e-9);
check('a triple shot fires three balls, one of them fire if fire', shoot(seat, seat + Math.PI, 0, { triple: true, fire: true, life: BALL_LIFE_MS }).filter((b) => b.fire).length === 1 && shoot(seat, seat + Math.PI, 0, { triple: true, fire: false, life: BALL_LIFE_MS }).length === 3);

console.log('\nballs (§2)');
// An empty arena but for one ring: everything broken except what a test needs.
const none = (): number[] => arena.map((r) => (1 << r.kinds.length) - 1);
{
  const b = shoot(seat, seat + Math.PI, 0, { triple: false, fire: false, life: BALL_LIFE_MS })[0]!;
  const out = advance(b, arena, none(), 0, BALL_LIFE_MS, true);
  check('through an empty arena, straight at the core: it hits and dies', out.hits.at(-1)?.kind === 'core' && !out.alive && Math.hypot(b.x, b.y) <= CORE_R + BALL_R + 0.01);
}
{
  const b: Ball = { x: 0.3, y: 1.2, vx: 1.1, vy: 0, born: 0, life: BALL_LIFE_MS, fire: false };
  const out = advance(b, arena, none(), 0, BALL_LIFE_MS + 1000, true);
  check('it bounces off the edge, never leaves, and dies at the end of its life', out.hits.some((h) => h.kind === 'wall') && !out.alive && Math.hypot(b.x, b.y) < WALL_R);
}
{
  const broken = none();
  broken[RINGS - 1] = 0;
  const b = shoot(seat, seat + Math.PI, 0, { triple: false, fire: false, life: BALL_LIFE_MS })[0]!;
  const out = advance(b, arena, broken, 0, 700, true);
  const first = out.hits.find((h) => h.kind === 'brick');
  check('it meets the outer ring first and bounces back out', first?.kind === 'brick' && first.ring === RINGS - 1 && b.vx * b.x + b.vy * b.y > 0);
  if (first?.kind === 'brick' && first.brick !== 'steel') check('a breakable brick it hits breaks', isBroken(broken, RINGS - 1, first.slot));
  else check('a steel brick it hits stays', first?.kind === 'brick' && !isBroken(broken, RINGS - 1, first.slot));
}
{
  const broken = none();
  const k = RINGS - 1;
  broken[k] = 0;
  const ring = arena[k]!;
  // Turn every brick of ring 9 breakable for this one: a fireball goes through.
  const soft = arena.map((r, i) => (i === k ? { ...r, kinds: r.kinds.map(() => 'brick' as const) } : r));
  const b = shoot(seat, seat + Math.PI, 0, { triple: false, fire: true, life: BALL_LIFE_MS })[0]!;
  const out = advance(b, soft, broken, 0, BALL_LIFE_MS, true);
  check('a fireball goes through breakable bricks to the core', out.hits.at(-1)?.kind === 'core' && broken[k] !== 0 && ring.kinds.length > 0);
}

console.log('\nballs in hand (§2)');
check('an empty hand reloads one ball at a time', ammoNow({ n: 0, at: 0 }, RELOAD_MS / 2, RELOAD_MS) === 0.5 && ammoNow({ n: 0, at: 0 }, RELOAD_MS, RELOAD_MS) === 1);
check('up to a full stack, no more', ammoNow({ n: MAG - 1, at: 0 }, RELOAD_MS * 10, RELOAD_MS) === MAG);
const steelOnly = arena.map((r) => r.kinds.reduce((m, kind, slot) => (kind === 'steel' ? m : m | (1 << slot)), 0));
check('a breakable brick standing, or none', breakableLeft(arena, arena.map(() => 0)) && !breakableLeft(arena, steelOnly));
check('a brick is broken until it grows back', brokenAt([[0, 500, 2000]], 1000)[0] === 0b100 && brokenAt([[0, 500, 2000]], 100)[0] === 0b110);
const plain = buildArena(7, false);
check('no gold: gold bricks are plain, the rest the same', plain.every((r, k) => r.kinds.every((kind, slot) => kind !== 'gold' && (kind === 'steel') === (arena[k]!.kinds[slot] === 'steel'))));

console.log('\nthe core fights back (§2)');
const inner = arena[0]!;
check('the rings spin faster from then on, without jumping', Math.abs(ringAngle(inner, 5000, 5000) - ringAngle(inner, 5000)) < 1e-9 && ringAngle(inner, 7000, 5000) > ringAngle(inner, 7000));
const first = 1000 + WAVE_FIRST_MS;
check('no wave before, then one after another', waveAt(9000, null) === null && waveAt(first - 10, 1000) === null && waveAt(first, 1000) === CORE_R && waveAt(first + WAVE_EVERY_MS, 1000) === CORE_R && waveAt(first + WAVE_EVERY_MS - 100, 1000) === null);
{
  // Empty arena, a ball heading for the core just as the wave leaves it.
  const b: Ball = { x: 0, y: 0.5, vx: 0, vy: -1.35, born: first, life: BALL_LIFE_MS, fire: false };
  const out = advance(b, arena, none(), first, first + 400, true, 1000);
  check('a shockwave throws a ball back', !out.hits.some((h) => h.kind === 'core') && b.vy > 0, { y: b.y, vy: b.vy });
}

console.log('\nball bonuses (§2.1)');
{
  const b: Ball = { x: 0.5, y: 1.2, vx: -0.3, vy: -1.3, born: 0, life: BALL_LIFE_MS, fire: false, magnet: true };
  const plain: Ball = { ...b, magnet: false };
  const out = advance(b, arena, none(), 0, 1500, true);
  const without = advance(plain, arena, none(), 0, 1500, true);
  check('a magnet bends a near miss into the core', out.hits.some((h) => h.kind === 'core') && !without.hits.some((h) => h.kind === 'core'));
}
{
  const steel = arena.map((r) => ({ ...r, kinds: r.kinds.map(() => 'steel' as const) }));
  const b: Ball = { x: 0, y: 1.2, vx: 0, vy: -1.35, born: 0, life: BALL_LIFE_MS, fire: false, drill: true };
  const out = advance(b, steel, steel.map(() => 0), 0, 2000, true);
  check('a drill goes through steel to the core', out.hits.at(-1)?.kind === 'core' && !out.hits.some((h) => h.kind === 'brick'));
}
{
  const soft = arena.map((r) => ({ ...r, kinds: r.kinds.map(() => 'brick' as const) }));
  const broken = soft.map(() => 0);
  const b: Ball = { x: 0, y: 1.2, vx: 0, vy: -1.35, born: 0, life: BALL_LIFE_MS, fire: false, bomb: true };
  const out = advance(b, soft, broken, 0, 500, true);
  const gone = out.hits.filter((h) => h.kind === 'brick');
  check('a bomb takes its neighbours with it, once', out.hits.filter((h) => h.kind === 'boom').length === 1 && !b.bomb && gone.length >= 4 && new Set(gone.map((h) => (h.kind === 'brick' ? h.ring : -1))).size === 2, gone);
}
check('a ring is down once its breakable bricks are', ringFallen(arena[0]!, 0, [(1 << bricksIn(0)) - 1]) && !ringFallen(arena[0]!, 0, [0]));

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
