import { BALLOONS, GROWTH, KINDS, MAX_SIZE, PULSE_FAST_MS, PULSE_SLOW_MS, buildBalloons, pulseGap, resultOf, sizeAfter, totalOf, type Kind } from './puffUp';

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
check('every burst inside its colour\'s range, below the top', many.every((x) => x.burst >= KINDS[x.kind].low && x.burst < MAX_SIZE));
const share = (k: Kind): number => many.filter((x) => x.kind === k).length / many.length;
check('the colours come up about as often as they should', (Object.keys(KINDS) as Kind[]).every((k) => Math.abs(share(k) - KINDS[k].share) < 0.03), Object.fromEntries((Object.keys(KINDS) as Kind[]).map((k) => [k, share(k)])));

console.log('\nholding and letting go (§2)');
check(`it grows at ${GROWTH} a second, up to ${MAX_SIZE}`, sizeAfter(1000) === GROWTH && sizeAfter(0) === 0 && sizeAfter(60_000) === MAX_SIZE);
const green = { kind: 'green' as const, burst: 70 };
check('let go below the burst: the size, rounded down', resultOf(green, 69.9) === 69);
check('at the burst point: it bursts', resultOf(green, 70) === null);
check('gold pays triple', resultOf({ kind: 'gold', burst: 90 }, 50.5) === 150);
check('the warning pulse quickens as the burst nears, from slow to fast', pulseGap(0, 60) === PULSE_SLOW_MS && pulseGap(60, 60) === PULSE_FAST_MS && pulseGap(30, 60) < pulseGap(10, 60) && pulseGap(50, 60) < pulseGap(30, 60));
check('the total skips bursts', totalOf([40, -1, 25, -1]) === 65);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
