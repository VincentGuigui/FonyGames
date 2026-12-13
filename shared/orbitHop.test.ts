import { BALL_SPEED, CHAIN_LENGTH, FLIGHT_MS, LOST_MS, BONUSES, COURSES, HEAVY_PULL, HOLE_PULL, MALUSES, PORTAL_HOPS, LIFT_PULLS, reshape, INFINITE_SEED, MOON_R, advance, holeAt, pullOf, cleanBall, ballAt, buildChain, centreAt, flyOut, moonAt, launch, planetOf, startBall, type Ball, type Planet } from './orbitHop';

/** Orbit Hop's chain and ball. Module: shared/orbitHop.ts · spec §2 */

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

console.log('\nthe chain (§2.1)');
const chain = buildChain(77);
check(`${CHAIN_LENGTH} planets, climbing`, chain.length === CHAIN_LENGTH && chain.every((p, i) => i === 0 || p.y > (chain[i - 1]?.y ?? 0)));
check('the same seed, the same chain', JSON.stringify(buildChain(77)) === JSON.stringify(chain) && JSON.stringify(buildChain(78)) !== JSON.stringify(chain));
check('every planet on the screen, drift included', chain.every((p) => p.x - (p.drift?.amp ?? 0) >= 0.05 && p.x + (p.drift?.amp ?? 0) <= 0.95));
check('it gets harder: tighter orbits, faster turns', (chain[60]?.orbit ?? 1) < (chain[1]?.orbit ?? 0) && Math.abs(chain[60]?.omega ?? 0) > Math.abs(chain[1]?.omega ?? 9));
check('higher up, some planets drift', chain.slice(25).some((p) => p.drift !== null) && chain.slice(0, 25).every((p) => p.drift === null));

console.log('\nthe ball (§2)');
const b0 = startBall();
const p0 = chain[0]!;
const at = ballAt(chain, b0, 500);
check('it circles its planet at its orbit', Math.abs(Math.hypot(at.x - p0.x, at.y - p0.y) - p0.orbit) < 1e-9);
const fly = launch(chain, b0, 500);
check('a tap lets go along the tangent at the ball speed', fly.mode === 'fly' && Math.abs(Math.hypot(fly.vx, fly.vy) - BALL_SPEED) < 1e-9 && Math.abs((fly.vx * (at.x - p0.x) + fly.vy * (at.y - p0.y))) < 1e-9);
const later = advance(chain, fly, 700).ball;
check('gravity bends the flight', later.mode === 'fly' && fly.mode === 'fly' && Math.abs(later.x - (fly.x + fly.vx * 0.2)) + Math.abs(later.y - (fly.y + fly.vy * 0.2)) > 1e-3);

console.log('\ngravity (§2)');
const lone: Planet[] = [{ x: 0.5, y: 0, r: 0.05, orbit: 0.1, omega: 3, drift: null, moons: [], hole: null, perk: null, hue: 0 }, { x: 0.5, y: 0.6, r: 0.05, orbit: 0.1, omega: 3, drift: null, moons: [], hole: null, perk: null, hue: 0 }];
const drop: Ball = { mode: 'fly', from: 0, x: 0.5, y: 0.35, vx: 0, vy: 0, at: 0, left: -1000, dir: 1 };
const dropped = advance(lone, drop, 300).ball;
check('a ball at rest falls towards the nearer planet', dropped.mode === 'fly' && dropped.y > 0.35);
const passing: Ball = { mode: 'fly', from: 0, x: 0.2, y: 0.3, vx: 1.6, vy: 0, at: 0, left: -1000, dir: 1 };
const passed = advance(lone, passing, 150).ball;
check('a flight between two planets is pulled by both', passed.mode === 'fly' && Math.abs(passed.vy) < 1e-6 && passed.vx > 1.6);
const skip = lone.concat([{ x: 0.5, y: 1.2, r: 0.05, orbit: 0.1, omega: 3, drift: null, moons: [], hole: null, perk: null, hue: 0 }]);
const past: Ball = { mode: 'fly', from: 0, x: 0.5, y: 0.75, vx: 0, vy: 1.6, at: 0, left: -1000, dir: 1 };
const skipped = flyOut(skip.map((p, i) => (i === 1 ? { ...p, x: 0.8 } : p)), past, 0);
check('any planet catches, not only the next', skipped.caught && planetOf(skipped.ball) === 2);
const home = flyOut(lone, { mode: 'fly', from: 0, x: 0.5, y: 0.25, vx: 0, vy: -0.2, at: 0, left: -1000, dir: 1 }, 0);
check('a ball that falls back is caught by the planet it left', home.caught && planetOf(home.ball) === 0);
check('each try turns the other way', skipped.ball.mode === 'orbit' && skipped.ball.dir === -1 && home.ball.mode === 'orbit' && home.ball.dir === -1);
const up = flyOut(lone, { mode: 'fly', from: 0, x: 0.1, y: 0.2, vx: 0, vy: 1.6, at: 0, left: -1000, dir: -1 }, 0);
check('leaving the view upwards is lost, and comes back turning the other way', up.lost && up.ball.mode === 'lost' && up.ball.dir === 1);
const turnIn10ms = (at: number): number => { const a = ballAt(chain, { mode: 'orbit', planet: 0, theta: 0, dir: 1, at }, at + 10); return Math.atan2(a.y - p0.y, a.x - p0.x); };
check('the orbits spin faster as the round goes on', turnIn10ms(170_000) > turnIn10ms(0) * 1.6 && Math.abs(turnIn10ms(400_000) - turnIn10ms(200_000)) < 1e-9);

/** The first launch, scanning from `from`, that catches the next planet. */
function firstCatch(ball: Ball, from: number): number | null {
  for (let t = from; t < from + 4000; t += 10) {
    const s = flyOut(chain, launch(chain, ball, t), t);
    if (s.caught && planetOf(s.ball) > planetOf(ball)) return t;
  }
  return null;
}
const t1 = firstCatch(b0, 0);
check('a well-timed tap climbs', t1 !== null);
const caught = flyOut(chain, launch(chain, b0, t1 ?? 0), t1 ?? 0);
check('caught: higher up, circling it', caught.caught && caught.ball.mode === 'orbit' && planetOf(caught.ball) >= 1);

let missAt = 0;
for (let t = 0; t < 4000; t += 10) if (flyOut(chain, launch(chain, b0, t), t).lost) { missAt = t; break; }
const missed = flyOut(chain, launch(chain, b0, missAt), missAt);
check('a badly timed tap is lost, flying away', missed.cause === 'away' && missed.lost && missed.ball.mode === 'lost' && planetOf(missed.ball) === 0);
const back = advance(chain, missed.ball, (missed.ball.mode === 'lost' ? missed.ball.until : 0) + 1);
check(`and ${LOST_MS / 1000} s later it is back on its planet`, back.ball.mode === 'orbit' && planetOf(back.ball) === 0);
check(`a flight lasts ${FLIGHT_MS / 1000} s at most`, missed.ball.mode === 'lost' && missed.ball.until - missAt <= FLIGHT_MS + LOST_MS + 40);

console.log('\nthe chain can be climbed (§2.1)');
let stuck = -1;
for (let n = 0; n < 80 && stuck < 0; n++) {
  const ball: Ball = { mode: 'orbit', planet: n, theta: 0, dir: 1, at: n * 3000 };
  let ok = false;
  for (let t = n * 3000; t < n * 3000 + 5000 && !ok; t += 10) {
    const s = flyOut(chain, launch(chain, ball, t), t);
    ok = s.caught && planetOf(s.ball) > n;
  }
  if (!ok) stuck = n;
}
check('from each of the first 80 planets, some tap climbs', stuck < 0, { stuck, planet: chain[stuck], next: chain[stuck + 1] });
check('higher up, some planets have a guard moon, wide of the orbit', chain.slice(15).some((p) => p.moons.length > 0) && chain.slice(0, 15).every((p) => p.moons.length === 0) && chain.every((p) => p.moons.every((m) => m.ring > p.orbit + MOON_R * 2)));
check('in the hardest stretch, some have two, never before', chain.slice(60).some((p) => p.moons.length === 2) && chain.slice(0, 60).every((p) => p.moons.length < 2));
check('a pair is opposite, crossing, or on two rings', chain.filter((p) => p.moons.length === 2).every(({ moons: [a, b] }) => a!.ring !== b!.ring || a!.omega === -b!.omega || Math.abs(Math.abs(b!.phase - a!.phase) - Math.PI) < 1e-9));
{
  const guarded: Planet[] = [lone[0]!, { ...lone[1]!, moons: [{ ring: 0.18, omega: 0, phase: -Math.PI / 2 }] }];
  const m = moonAt(guarded[1]!, guarded[1]!.moons[0]!, 0);
  const hit = flyOut(guarded, { mode: 'fly', from: 0, x: m.x, y: m.y - 0.15, vx: 0, vy: 1.6, at: 0, left: -1000, dir: 1 }, 0);
  check('touching a guard moon loses the flight', hit.lost && hit.cause === 'moon' && hit.ball.mode === 'lost' && planetOf(hit.ball) === 0);
  const aside: Planet[] = [lone[0]!, { ...lone[1]!, moons: [{ ring: 0.18, omega: 0, phase: 0 }] }];
  const clear = flyOut(aside, { mode: 'fly', from: 0, x: 0.5, y: 0.25, vx: 0, vy: 1.6, at: 0, left: -1000, dir: 1 }, 0);
  check('with the moon elsewhere on its ring, the same flight is caught', clear.caught && planetOf(clear.ball) === 1);
}
{
  const pair: Planet[] = [lone[0]!, { ...lone[1]!, moons: [{ ring: 0.18, omega: 0, phase: Math.PI / 2 }, { ring: 0.18, omega: 0, phase: -Math.PI / 2 }] }];
  const hit = flyOut(pair, { mode: 'fly', from: 0, x: 0.5, y: 0.25, vx: 0, vy: 1.6, at: 0, left: -1000, dir: 1 }, 0);
  check('the second moon guards as well as the first', hit.lost);
}

console.log('\nthe wire (§6)');
check('a ball from the wire comes back as it went', JSON.stringify(cleanBall(fly)) === JSON.stringify(fly) && JSON.stringify(cleanBall(b0)) === JSON.stringify(b0));
check('anything else is refused', cleanBall({ mode: 'orbit', planet: 9999, theta: 0, at: 0 }) === null && cleanBall({ mode: 'fly', from: 0, x: 'a' }) === null && cleanBall(null) === null && cleanBall({ mode: 'warp' }) === null);
console.log('\nblack holes (§2.1)');
check('from the middle stretch on, some black holes, never before', chain.slice(28).some((p) => p.hole) && chain.slice(0, 28).every((p) => !p.hole));
check('some still, some moving', chain.some((p) => p.hole && !p.hole.drift) && chain.some((p) => p.hole?.drift) && (() => { const k = chain.find((p) => p.hole?.drift)!.hole!; return holeAt(k, 0).x !== holeAt(k, 900).x; })());
check('on the screen, between a planet and the next', chain.every((p, i) => !p.hole || (p.hole.x - (p.hole.drift?.amp ?? 0) >= 0.05 && p.hole.x + (p.hole.drift?.amp ?? 0) <= 0.95 && p.hole.y > p.y && p.hole.y < chain[i + 1]!.y)));
check('a black hole pulls harder than any planet', chain.every((p) => pullOf(p) < HOLE_PULL));
{
  const sky: Planet[] = [{ ...lone[0]!, hole: { x: 0.5, y: 0.3, drift: null } }, lone[1]!];
  const fall = flyOut(sky, { mode: 'fly', from: 0, x: 0.5, y: 0.2, vx: 0, vy: 1.6, at: 0, left: -1000, dir: 1 }, 0);
  check('touching a black hole loses the flight, swallowed', fall.lost && fall.cause === 'hole' && planetOf(fall.ball) === 0);
  const near = advance(sky, { mode: 'fly', from: 0, x: 0.35, y: 0.3, vx: 0, vy: 0, at: 0, left: -1000, dir: 1 }, 100).ball;
  check('and it drags a flight passing by', near.mode === 'fly' && near.x > 0.35);
}

check('a drifting planet moves', (() => { const p = chain.find((q) => q.drift)!; return centreAt(p, 0).x !== centreAt(p, 700).x; })());

console.log('\nbonuses and maluses (§2.3)');
check('some planets carry one, from planet 8, never too near the end', chain.slice(8).some((p) => p.perk) && chain.slice(0, 8).every((p) => !p.perk) && chain.slice(-PORTAL_HOPS - 1).every((p) => !p.perk));
check('every kind turns up', [...BONUSES, ...MALUSES].every((k) => buildChain(INFINITE_SEED, COURSES.infinite).some((p) => p.perk === k)));
check('the same seed, the same perks', JSON.stringify(buildChain(77).map((p) => p.perk)) === JSON.stringify(chain.map((p) => p.perk)));
{
  const at = (fast?: number): number => { const a = ballAt(chain, { mode: 'orbit', planet: 0, theta: 0, dir: 1, at: 0, ...(fast !== undefined ? { fast } : {}) }, 100); return Math.atan2(a.y - p0.y, a.x - p0.x); };
  check('spin: the orbit turns twice as fast until it wears off', Math.abs(at(5000) - 2 * at()) < 1e-6 && Math.abs(at(0) - at()) < 1e-9);
  const drop: Ball = { mode: 'fly', from: 0, x: 0.5, y: 0.35, vx: 0, vy: 0, at: 0, left: -1000, dir: 1 };
  const light = advance(lone, drop, 200).ball;
  const heavy = advance(lone, drop, 200, undefined, HEAVY_PULL).ball;
  check('heavy: gravity pulls harder', light.mode === 'fly' && heavy.mode === 'fly' && heavy.vy > light.vy * 1.5);
  const none = new Set<number>();
  const more = reshape(chain, { moon: true, broken: none, lift: null });
  check('moon: one more guard moon on every planet, outside the others', more.every((p, i) => p.moons.length === chain[i]!.moons.length + 1 && p.moons.at(-1)!.ring > p.orbit * 2) && more.spinUp === chain.spinUp);
  const smashed = reshape(chain, { moon: true, broken: new Set([3]), lift: null });
  check('asteroid: a broken planet neither pulls nor catches, and has no moons', smashed[3]!.broken === true && pullOf(smashed[3]!) === 0 && smashed[3]!.orbit === 0 && smashed[3]!.moons.length === 0 && !smashed[4]!.broken);
  const past: Ball = { mode: 'fly', from: 0, x: chain[1]!.x, y: chain[1]!.y - 0.01, vx: 0, vy: 0.5, at: 0, left: -1000, dir: 1 };
  const through = advance(reshape(chain, { moon: false, broken: new Set([1]), lift: null }), past, 40);
  check('a flight passes straight through where it was', !through.caught);
  const lifted = reshape(chain, { moon: false, broken: none, lift: 30 });
  const times = (i: number): number => pullOf(lifted[i]!) / pullOf(chain[i]!);
  check('Gravity+: my planet pulls nothing, the next four ×2, ×4, ×8, ×16, the rest as usual', JSON.stringify([30, 31, 32, 33, 34, 35, 29].map((i) => Math.round(times(i) * 1000) / 1000)) === JSON.stringify([0, 2, 4, 8, 16, 1, 1]) && LIFT_PULLS.length === 5);
  check('and the moons and black holes are gone', lifted.every((p) => p.moons.length === 0 && p.hole === null) && chain.some((p) => p.hole));
  check('a spun-up ball crosses the wire', JSON.stringify(cleanBall({ mode: 'orbit', planet: 1, theta: 0, dir: 1, at: 5, fast: 900 })) === JSON.stringify({ mode: 'orbit', planet: 1, theta: 0, dir: 1, at: 5, fast: 900 }));
}

console.log('\ninfinite (§3)');
const endless = buildChain(INFINITE_SEED, COURSES.infinite);
check('one long map, the same every time', endless.length === COURSES.infinite.length && JSON.stringify(buildChain(INFINITE_SEED, COURSES.infinite).slice(0, 50)) === JSON.stringify(endless.slice(0, 50)));
check('it hardens three times slower', endless.slice(0, 45).every((p) => p.moons.length === 0) && endless.slice(0, 84).every((p) => !p.hole) && endless.slice(45).some((p) => p.moons.length > 0) && Math.abs(endless[100]?.moons.length ?? 0) <= 2 && !endless.slice(0, 45).some((p) => p.drift));
check('its first planet spins half as fast again as Normal\'s', Math.abs(Math.abs(endless[0]!.omega) - 1.5 * Math.abs(chain[0]!.omega)) < 1e-9);
check('and its orbits do not spin up with the clock', endless.spinUp === 0 && (() => {
  const turn = (at: number): number => { const a = ballAt(endless, { mode: 'orbit', planet: 0, theta: 0, dir: 1, at }, at + 10); return Math.atan2(a.y - endless[0]!.y, a.x - endless[0]!.x); };
  return Math.abs(turn(500_000) - turn(0)) < 1e-9;
})());
let endlessStuck = -1;
for (let n = 0; n < 150 && endlessStuck < 0; n++) {
  const ball: Ball = { mode: 'orbit', planet: n, theta: 0, dir: 1, at: n * 3000 };
  let ok = false;
  for (let t = n * 3000; t < n * 3000 + 5000 && !ok; t += 10) {
    const s = flyOut(endless, launch(endless, ball, t), t);
    ok = s.caught && planetOf(s.ball) > n;
  }
  if (!ok) endlessStuck = n;
}
check('from each of its first 150 planets, some tap climbs', endlessStuck < 0, { endlessStuck });

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
