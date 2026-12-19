import { BALLOONS, KINDS, MAX_LEVEL, NEAR, PULSE_FAST_MS, PULSE_SLOW_MS, MAX_BONUS, atMax, buildBalloons, fillSpeed, maxOf, pointsAt, pulseGap, resultOf, totalOf, type Kind } from './puffUp';

/** Puff Up's balloons. Module: shared/puffUp.ts · spec §2 */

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

console.log('\nthe balloons (§2)');
const b = buildBalloons(42);
check(`${BALLOONS} balloons, the same for a seed`, b.length === BALLOONS && JSON.stringify(buildBalloons(42)) === JSON.stringify(b) && JSON.stringify(buildBalloons(43)) !== JSON.stringify(b));
const many = Array.from({ length: 400 }, (_, i) => buildBalloons(i)).flat();
check('every burst inside its colour\'s range, below the top', many.every((x) => x.burst >= KINDS[x.kind].low && x.burst < MAX_LEVEL));
const share = (k: Kind): number => many.filter((x) => x.kind === k).length / many.length;
check('the colours come up about as often as they should', (Object.keys(KINDS) as Kind[]).every((k) => Math.abs(share(k) - KINDS[k].share) < 0.03), Object.fromEntries((Object.keys(KINDS) as Kind[]).map((k) => [k, share(k)])));

console.log('\ncolours (§2)');
const order: Kind[] = ['green', 'yellow', 'red', 'violet'];
check('the richer the colour, the bigger and the faster it fills', order.every((k, i) => i === 0 || (KINDS[k].max > KINDS[order[i - 1]!].max && KINDS[k].scale > KINDS[order[i - 1]!].scale && KINDS[k].speed > KINDS[order[i - 1]!].speed)));

console.log('\nfilling (§2)');
const red = { kind: 'red' as const, burst: 70 };
check('it fills at its colour\'s speed, far from the burst', fillSpeed(red, 10) === KINDS.red.speed);
check(`within ${NEAR} levels of the burst it slows, more the nearer`, fillSpeed(red, 62) < KINDS.red.speed && fillSpeed(red, 68) < fillSpeed(red, 62) && fillSpeed(red, 70) > 0);

console.log('\npoints (§2)');
check('worth the square of how full it is', pointsAt('red', 50) === Math.round(KINDS.red.max * 0.25) && pointsAt('red', 100) === KINDS.red.max && pointsAt('red', 0) === 0);
check('so the last stretch pays the most', pointsAt('violet', 90) - pointsAt('violet', 80) > pointsAt('violet', 30) - pointsAt('violet', 20));
check('tied below its maximum: its points', resultOf(red, 60) === pointsAt('red', 60) && !atMax(red, 68.9));
check(`its maximum is the last whole level before the burst; tied there: +${MAX_BONUS}`, maxOf(red) === 69 && atMax(red, 69.9) && resultOf(red, 69.9) === pointsAt('red', 69.9) + MAX_BONUS);
check('at the burst point: it bursts', resultOf(red, 70) === null);
check('the warning pulse quickens as the burst nears, from slow to fast', pulseGap(0, 60) === PULSE_SLOW_MS && pulseGap(60, 60) === PULSE_FAST_MS && pulseGap(30, 60) < pulseGap(10, 60) && pulseGap(50, 60) < pulseGap(30, 60));
check('the total skips bursts', totalOf([40, -1, 25, -1]) === 65);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
