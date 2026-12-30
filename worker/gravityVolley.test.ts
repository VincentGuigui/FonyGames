import { GRAVITY_MAX_HEALTH, GRAVITY_MIN_HIT_DAMAGE, GRAVITY_SHOT_TIMEOUT_MS, gravityBodies, gravityHitDamage, type GravityVolley, type ServerMessage } from '../shared/protocol';
import { GRAVITY_CRASH_RADIUS, meetingAt, normaliseGravityMode, pointAt, simulateShot, type Seat } from '../shared/gravityFlight';
import { Sky } from '../www/src/games/gravity-shooter/sky';
import { nextDeadline, onGravityAim, onGravityShot, onPlayerGone, startGravityShooter, tick, type Ctx, type Gravity } from './gravityShooter';

/** Gravity Shooter, both at once. Spec: docs/specs/games/gravity-shooter.md §3.1 */

let failures = 0;
let checks = 0;
function check(label: string, cond: boolean, extra?: unknown): void {
  checks++;
  if (!cond) failures++;
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${label}`, cond || extra === undefined ? '' : JSON.stringify(extra));
}

const T0 = 1_000_000;
function harness(seed = 1) {
  let clock = T0;
  let rng = seed;
  let stored: Gravity | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => sent.length,
    random: () => (rng = (rng * 1_664_525 + 1_013_904_223) >>> 0) / 4_294_967_296,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Gravity) : null),
    save: async (g) => void (stored = JSON.parse(JSON.stringify(g)) as Gravity),
    setAlarm: async () => {},
  };
  const g = (): Gravity & { volley: GravityVolley } => {
    if (!stored?.volley) throw new Error('no volley');
    return { ...stored, volley: stored.volley };
  };
  return {
    ctx, sent, g,
    now: () => clock,
    to: async (at: number): Promise<void> => {
      clock = at;
      await tick(ctx);
    },
    wait: (ms: number): void => void (clock += ms),
    fire: (id: string, [angle, strength]: Aim) => onGravityShot(ctx, id, 1, angle, strength, true, 15_000),
  };
}
type Aim = [number, number];

/** A shot from this seat that ends this way, on this board. */
function aimFor(g: Gravity, seat: Seat, end: 'hit' | 'planet'): Aim {
  for (let angle = -1.4; angle <= 1.4; angle += 0.02)
    for (let strength = 0; strength <= 1; strength += 0.1) {
      const sim = simulateShot(gravityBodies(g.starRadius, g.planets), seat, angle, strength);
      if (end === 'hit' ? sim.hit : sim.absorbedAt !== undefined) return [angle, strength];
    }
  throw new Error(`no ${end} on this board`);
}

console.log('\nthe mode');
check('both at once unless asked otherwise', normaliseGravityMode(undefined) === 'together' && normaliseGravityMode({ mode: 'x' }) === 'together' && normaliseGravityMode({ mode: 'turns' }) === 'turns');

console.log('\nfiring');
let h = harness();
await startGravityShooter(h.ctx, 1, ['a', 'b']);
check('both may fire from the start', h.g().volley.fuse.every((at) => at === T0 + GRAVITY_SHOT_TIMEOUT_MS));
h.wait(500);
await h.fire('b', aimFor(h.g(), 1, 'planet'));
check('the second seat need not wait', h.g().volley.flights[1]?.end === 'planet' && h.g().volley.flights[0] === null);
const first = h.g().volley.flights[1]?.id;
h.wait(100);
await h.fire('b', aimFor(h.g(), 1, 'hit'));
check('one missile each in the air', h.g().volley.flights[1]?.id === first);
await onGravityAim(h.ctx, 'a', 1, 0.5);
check('an aim goes out whoever flies', h.sent[h.sent.length - 1]?.t === 'gravity-aim');
await h.to(h.g().volley.flights[1]?.endsAt ?? 0);
check('a miss costs nothing, and the fuse starts again', h.g().health.every((n) => n === GRAVITY_MAX_HEALTH) && h.g().volley.flights[1] === null && h.g().volley.fuse[1] === h.now() + GRAVITY_SHOT_TIMEOUT_MS);

console.log('\na hit');
h = harness(3);
await startGravityShooter(h.ctx, 1, ['a', 'b']);
const planets = JSON.stringify(h.g().planets);
const shot = aimFor(h.g(), 0, 'hit');
await h.fire('a', shot);
const flight = h.g().volley.flights[0];
if (!flight) throw new Error('not fired');
check('is the referee’s to say, and not hurt before it lands', flight.end === 'hit' && h.g().health[1] === GRAVITY_MAX_HEALTH);
await h.to(flight.endsAt - 1);
check('not a moment early', h.g().health[1] === GRAVITY_MAX_HEALTH);
await h.to(flight.endsAt);
check('costs what its flight is worth, whatever the phone claims', Math.abs(h.g().health[1] - (GRAVITY_MAX_HEALTH - gravityHitDamage(flight.endsAt - flight.firedAt))) < 1e-9, h.g().health);
check('and moves the planets', JSON.stringify(h.g().planets) !== planets && !h.g().volley.moving);

h = harness(3);
await startGravityShooter(h.ctx, 1, ['a', 'b']);
await h.fire('a', shot);
const lands = h.g().volley.flights[0]?.endsAt ?? 0;
await h.to(lands - 50);
const slow = aimFor(h.g(), 1, 'planet');
await h.fire('b', slow);
await h.to(lands);
check('not while another missile flies', h.g().volley.moving && JSON.stringify(h.g().planets) === planets);
await h.fire('a', shot);
check('and nobody fires meanwhile', h.g().volley.flights[0] === null);
await h.to(h.g().volley.flights[1]?.endsAt ?? 0);
check('until the sky is clear', !h.g().volley.moving && JSON.stringify(h.g().planets) !== planets && h.g().volley.fuse.every((at) => at === h.now() + GRAVITY_SHOT_TIMEOUT_MS));

console.log('\ntwo missiles that meet');
const line = (from: number, to: number) => Array.from({ length: 101 }, (_, i) => ({ x: 0.5, y: from + ((to - from) * i) / 100 }));
const met = meetingAt({ path: line(1, 0), firedAt: 0, endsAt: 833 }, { path: line(0, 1), firedAt: 0, endsAt: 833 });
check('head on, half way', met !== null && Math.abs(met - 416) < 60, met);
check('never, side by side', meetingAt({ path: line(1, 0), firedAt: 0, endsAt: 833 }, { path: line(0, 1).map((p) => ({ x: p.x + GRAVITY_CRASH_RADIUS + 0.01, y: p.y })), firedAt: 0, endsAt: 833 }) === null);
check('nor one after the other', meetingAt({ path: line(1, 0), firedAt: 0, endsAt: 833 }, { path: line(0, 1), firedAt: 834, endsAt: 1667 }) === null);

let crashed = 0;
let tries = 0;
let shown = false;
for (let seed = 1; seed <= 400; seed++) {
  const c = harness(seed);
  await startGravityShooter(c.ctx, 1, ['a', 'b']);
  const random = c.ctx.random;
  const aim = (): Aim => [(random() - 0.5) * 2.4, random()];
  await c.fire('a', aim());
  const before = c.g().volley.flights[0];
  c.wait(random() * 1500);
  await c.fire('b', aim());
  const [a, b] = c.g().volley.flights;
  if (!a || !b || !before) continue;
  tries++;
  if (a.end !== 'crash') continue;
  crashed++;
  if (shown) continue;
  shown = true;
  const bodies = gravityBodies(c.g().starRadius, c.g().planets);
  const at = a.endsAt;
  const p = pointAt(simulateShot(bodies, 0, a.angle, a.strength).path, at - a.firedAt);
  const q = pointAt(simulateShot(bodies, 1, b.angle, b.strength).path, at - b.firedAt);
  check('both end at the same moment, in the same place', b.end === 'crash' && b.endsAt === at && at <= before.endsAt && Math.hypot(p.x - q.x, (p.y - q.y) / 0.6) <= GRAVITY_CRASH_RADIUS);
  const sky = new Sky();
  sky.apply({ ...c.g(), volley: { ...c.g().volley, flights: [before, null] } }, before.firedAt);
  sky.apply(c.g(), b.firedAt);
  check('a phone already flying one learns it will crash', sky.of(0)?.end === 'crash' && sky.of(0)?.endsAt === at && sky.landed(at - 1).length === 0);
  check('and shows both end once', sky.landed(at).length === 2 && sky.landed(at + 1).length === 0);
  sky.apply(c.g(), at + 5);
  check('even told again', sky.clearSky);
  await c.to(at);
  check('and nobody is hurt', c.g().health.every((n) => n === GRAVITY_MAX_HEALTH) && c.g().volley.flights.every((f) => f === null) && !c.g().volley.moving && c.g().volley.fuse.every((f) => f === at + GRAVITY_SHOT_TIMEOUT_MS));
}
check('a crash happened', shown);
console.log(`  (missiles thrown at random meet ${Math.round((100 * crashed) / tries)}% of the time)`);

console.log('\nthe fuse');
h = harness();
await startGravityShooter(h.ctx, 1, ['a', 'b']);
await h.to(T0 + 12_000);
await h.fire('a', aimFor(h.g(), 0, 'planet'));
await h.to(T0 + GRAVITY_SHOT_TIMEOUT_MS);
check('goes off on whoever has not fired', h.g().volley.fizzles[1] === 1 && h.g().volley.fizzles[0] === 0 && Math.abs(h.g().health[1] - (GRAVITY_MAX_HEALTH - GRAVITY_MIN_HIT_DAMAGE)) < 1e-9 && h.g().health[0] === GRAVITY_MAX_HEALTH);
for (let i = 0; i < 40 && h.g().phase === 'running'; i++) await h.to(nextDeadline(h.g()));
check('and ends a match nobody plays', h.g().phase === 'done' && h.g().winner === 0 && nextDeadline(h.g()) === Infinity, h.g());

console.log('\nthe end');
h = harness(5);
await startGravityShooter(h.ctx, 1, ['a', 'b']);
for (let i = 0; i < 12 && h.g().phase === 'running'; i++) {
  await h.fire('b', aimFor(h.g(), 1, 'hit'));
  await h.to(h.g().volley.flights[1]?.endsAt ?? h.now());
}
check('out of health loses', h.g().phase === 'done' && h.g().winner === 1 && h.g().health[0] === 0);
h = harness();
await startGravityShooter(h.ctx, 1, ['a', 'b']);
await onPlayerGone(h.ctx, 'a');
check('leaving loses', h.g().phase === 'done' && h.g().winner === 1);

console.log('\nalone');
h = harness(2);
await startGravityShooter(h.ctx, 1, ['a'], true);
await h.to(T0 + 3_000);
check('the other ship fires by itself', h.g().volley.flights[1] !== null && h.g().volley.fizzles[1] === 0);
await h.fire('a', aimFor(h.g(), 0, 'planet'));
check('and I fly the first', h.g().volley.flights[0] !== null);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
