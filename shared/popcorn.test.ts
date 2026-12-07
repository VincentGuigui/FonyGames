import { POPCORN_KERNELS, POPCORN_POP_MS } from './protocol';
import { CATCH_MIN_PX, RAMP_SHARE, buildPan, catchAt, flightAt, goneAt, poppedBy, roundLength } from './popcorn';

/** Popcorn's pan. Module: shared/popcorn.ts · spec §2 */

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

console.log('\nthe pan (§2)');
const pan = buildPan(1234);
check(`${POPCORN_KERNELS} kernels`, pan.length === POPCORN_KERNELS);
check('the same seed builds the same pan on every phone', JSON.stringify(buildPan(1234)) === JSON.stringify(pan));
check('another seed, another pan', JSON.stringify(buildPan(99)) !== JSON.stringify(pan));
check('in popping order, all within the popping time', pan.every((k, i) => k.at >= 0 && k.at <= POPCORN_POP_MS && (i === 0 || pan[i - 1]!.at <= k.at)));
const middle = pan.filter((k) => k.at > POPCORN_POP_MS / 4 && k.at < (3 * POPCORN_POP_MS) / 4).length;
check(`they bunch in the middle, like a real pan (${middle} of ${POPCORN_KERNELS} in the middle half)`, middle > 65);
check('kernels lie at the bottom of the screen', pan.every((k) => k.y > 0.8 && k.y < 1 && k.x > 0 && k.x < 1));

console.log('\nthe flights (§2.1)');
const k = pan[0]!;
check('nothing flies before its pop', flightAt(k, k.at - 1) === null);
check('it leaps up', (flightAt(k, k.at + 300)?.y ?? 1) < k.y);
const durations = pan.map((x) => goneAt(x) - x.at);
check(`every popcorn leaves the screen, in 0.7–3 s (${Math.min(...durations)}–${Math.max(...durations)} ms)`, durations.every((d) => d >= 700 && d <= 3000));
check('and once gone, it stays gone', flightAt(k, goneAt(k) + 500) === null);
const peaks = pan.map((x) => Math.min(...Array.from({ length: 300 }, (_, i) => flightAt(x, x.at + i * 10)?.y ?? 2)));
check('each climbs well up the screen', peaks.every((p) => p < 0.55));
check(`the round lasts until the last one is gone (${roundLength(pan)} ms)`, roundLength(pan) >= Math.max(...pan.map(goneAt)) && roundLength(pan) < POPCORN_POP_MS + 4000);

console.log('\nprogression (§2.2)');
const late = pan.filter((x) => x.at >= POPCORN_POP_MS * RAMP_SHARE);
const early = pan.filter((x) => x.at < POPCORN_POP_MS / 6);
const peakOf = (x: (typeof pan)[number]) => Math.min(...Array.from({ length: 800 }, (_, i) => flightAt(x, x.at + i * 10)?.y ?? 2));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
check('the last third flies at full speed', late.length > 0 && late.every((x) => x.pace === 1));
check('early pops fly slower', early.length > 0 && early.every((x) => x.pace < 0.75));
check(`and not as high (${mean(early.map(peakOf)).toFixed(2)} vs ${mean(late.map(peakOf)).toFixed(2)} from the top)`, mean(early.map(peakOf)) > mean(late.map(peakOf)) + 0.15);

console.log('\ncatching (§2)');
check('none has popped before the start, all by the end', poppedBy(pan, -1) === 0 && poppedBy(pan, POPCORN_POP_MS) === POPCORN_KERNELS);
const at = k.at + 400;
const f = flightAt(k, at)!;
const W = 400;
const H = 800;
check('a tap on a popcorn in flight catches it', catchAt(pan, new Set(), at, f.x * W, f.y * H, W, H) === 0);
check('a little off still catches it', catchAt(pan, new Set(), at, f.x * W + CATCH_MIN_PX * 0.7, f.y * H, W, H) === 0);
check('far off does not', catchAt([k], new Set(), at, f.x * W + 150, f.y * H, W, H) === -1);
check('a popcorn is caught only once', catchAt([k], new Set([0]), at, f.x * W, f.y * H, W, H) === -1);
check('nor before it pops', catchAt([k], new Set(), k.at - 10, k.x * W, k.y * H, W, H) === -1);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
