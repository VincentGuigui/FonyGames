import { BALL_SPEED, CHAIN_LENGTH, FLIGHT_MS, LOST_MS, advance, ballAt, buildChain, centreAt, flyOut, heightOf, launch, startBall, type Ball } from './orbitHop';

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
check('and goes straight on', fly.mode === 'fly' && Math.abs(ballAt(chain, fly, 700).x - (fly.x + fly.vx * 0.2)) < 1e-9);

/** The first launch, scanning from `from`, that catches the next planet. */
function firstCatch(ball: Ball, from: number): number | null {
  for (let t = from; t < from + 4000; t += 10) {
    const s = flyOut(chain, launch(chain, ball, t), t);
    if (s.caught) return t;
  }
  return null;
}
const t1 = firstCatch(b0, 0);
check('a well-timed tap catches the next planet', t1 !== null);
const caught = flyOut(chain, launch(chain, b0, t1 ?? 0), t1 ?? 0);
check('caught: one planet higher, circling it', caught.caught && caught.ball.mode === 'orbit' && heightOf(caught.ball) === 1);

let missAt = 0;
for (let t = 0; t < 4000; t += 10) if (flyOut(chain, launch(chain, b0, t), t).lost) { missAt = t; break; }
const missed = flyOut(chain, launch(chain, b0, missAt), missAt);
check('a badly timed tap is lost', missed.lost && missed.ball.mode === 'lost' && heightOf(missed.ball) === 0);
const back = advance(chain, missed.ball, (missed.ball.mode === 'lost' ? missed.ball.until : 0) + 1);
check(`and ${LOST_MS / 1000} s later it is back on its planet`, back.ball.mode === 'orbit' && heightOf(back.ball) === 0);
check(`a flight lasts ${FLIGHT_MS / 1000} s at most`, missed.ball.mode === 'lost' && missed.ball.until - missed.ball.at <= FLIGHT_MS + LOST_MS + 40);

console.log('\nthe chain can be climbed (§2.1)');
let stuck = -1;
for (let n = 0; n < 80 && stuck < 0; n++) {
  const ball: Ball = { mode: 'orbit', planet: n, theta: 0, at: n * 3000 };
  let ok = false;
  for (let t = n * 3000; t < n * 3000 + 5000 && !ok; t += 10) {
    const s = flyOut(chain, launch(chain, ball, t), t);
    ok = s.caught && heightOf(s.ball) === n + 1;
  }
  if (!ok) stuck = n;
}
check('from each of the first 80 planets, some tap reaches the next', stuck < 0, { stuck, planet: chain[stuck], next: chain[stuck + 1] });
check('a drifting planet moves', (() => { const p = chain.find((q) => q.drift)!; return centreAt(p, 0).x !== centreAt(p, 700).x; })());

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
