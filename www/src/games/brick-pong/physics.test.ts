import { FIELD_H, FIELD_W } from '../../../../shared/brickPong';
import {
  BALL_R,
  COLS,
  MAX_BOUNCE,
  PADDLE_Y,
  REFILL_MS,
  ROWS,
  SPECIAL_REST_MS,
  brickRect,
  freshBricks,
  freshField,
  returnsOf,
  paddleWidth,
  costsALife,
  receive,
  serve,
  silverFor,
  speedAt,
  step,
  type Ball,
  type Field,
  type Step,
} from './physics';

/** One phone's half of the table. Module: brick-pong/physics.ts · spec §2 */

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

const ME = 'me';
const THEM = 'them';
const base: Step = { me: ME, paddleX: 0.5, paddleW: 0.2, wall: false, solo: false, rocketArmed: false };
const noBricks = (): Field => ({ ...freshField(), bricks: freshField().bricks.map((b) => ({ ...b, alive: false, special: false })) });
const withBall = (f: Field, b: Partial<Ball>): Field => ({ ...f, balls: [...f.balls, { id: 'b', x: 0.5, y: 0.25, vx: 0, vy: 0.55, owner: THEM, silver: false, rocket: false, loop: null, ...b }] });

/** Run for `ms` at 60 fps from `start`, collecting what happened. */
function run(f0: Field, ms: number, s: Partial<Step> = {}, start = 0) {
  let f = f0;
  const seen = { passed: [] as ReturnType<typeof step>['out']['passed'], specials: [] as string[], missed: 0, rocketUsed: false };
  for (let t = start; t < start + ms; t += 1000 / 60) {
    const r = step(f, { ...base, ...s }, 1 / 60, t + 1000 / 60);
    f = r.field;
    seen.passed.push(...r.out.passed);
    seen.specials.push(...r.out.specials);
    seen.missed += r.out.missed;
    seen.rocketUsed ||= r.out.rocketUsed;
  }
  return { f, seen };
}

console.log('\nthe field (§2.1)');
check(`${ROWS} rows of ${COLS} bricks, two of them bonus bricks`, freshBricks().length === ROWS * COLS && freshBricks().filter((b) => b.special).length === 2);
check('the bonus bricks sit in the second row from the top', freshBricks().filter((b) => b.special).every((b) => b.row === 1));
check('bricks fit the field and sit at its top', freshBricks().every((b) => { const r = brickRect(b); return r.x0 >= 0 && r.x1 <= FIELD_W && r.y1 < 0.2; }));
check('the ball speeds up over time, to a limit', speedAt(0) === 0.55 && speedAt(10_000) > 0.6 && speedAt(600_000) === 0.9);
check('a wide bar is wider, a narrow one narrower', paddleWidth(true, false) > paddleWidth(false, false) && paddleWidth(false, true) < paddleWidth(false, false));

console.log('\nbounces (§2)');
const side = run(withBall(noBricks(), { x: 0.05, vx: -0.4, vy: 0.1 }), 400);
check('off the side edges', (side.f.balls[0]?.vx ?? 0) > 0 && (side.f.balls[0]?.x ?? -1) >= BALL_R);
const hit = run(withBall(noBricks(), { x: 0.5, y: 0.3 }), 600);
const b = hit.f.balls[0];
check('the paddle sends it back up, and it is mine now', b !== undefined && b.vy < 0 && b.owner === ME);
const edge = run(withBall(noBricks(), { x: 0.59, y: 0.3 }), 600).f.balls[0];
check('hit near the paddle edge, it goes off at a steep angle that way', edge !== undefined && edge.vx > 0 && Math.atan2(edge.vx, -edge.vy) > MAX_BOUNCE * 0.6);
const missed = run(withBall(noBricks(), { x: 0.1, y: 0.3 }), 1200);
check('past the paddle it is missed', missed.seen.missed === 1 && missed.f.balls.length === 0);
const walled = run(withBall(noBricks(), { x: 0.1, y: 0.3 }), 1200, { wall: true, solo: true });
check('a wall sends it back', walled.seen.missed === 0 && walled.f.balls.length === 1);

console.log('\nacross the net (§6)');
const up = run(withBall(noBricks(), { x: 0.3, y: 0.1, vx: 0.1, vy: -0.5, owner: ME }), 500);
const crossed = up.seen.passed[0];
check('a ball leaving the top crosses, mirrored and going down their screen', crossed !== undefined && up.f.balls.length === 0 && Math.abs(crossed.x - (1 - 0.3 - 0.1 * 0.2)) < 0.03 && crossed.vy > 0 && crossed.vx < 0, crossed);
const alone = run(withBall(noBricks(), { x: 0.3, y: 0.1, vy: -0.5 }), 500, { solo: true });
check('alone, the top is a wall', alone.seen.passed.length === 0 && (alone.f.balls[0]?.vy ?? -1) > 0);
const back = receive(noBricks(), { id: 'x', x: 0.7, vx: -0.2, vy: 0.5, owner: THEM, silver: false, rocket: false });
check('a ball from the other phone comes in at the top', back.balls.length === 1 && (back.balls[0]?.y ?? 1) < 0.05 && receive(back, { id: 'x', x: 0.7, vx: -0.2, vy: 0.5, owner: THEM, silver: false, rocket: false }).balls.length === 1);
const full = receive(freshField(), { id: 'y', x: 0.55, vx: 0, vy: 0.5, owner: THEM, silver: false, rocket: false });
const ranIn = run(full, 300);
check('it hits this screen’s bricks from behind: one wall across both screens', ranIn.f.bricks.filter((k) => !k.alive).length === 1 && ranIn.seen.passed.length === 1);
const silverIn = run(receive(freshField(), { id: 'z', x: 0.55, vx: 0, vy: 0.5, owner: THEM, silver: true, rocket: false }), 500);
check('a silver ball from the other phone goes through this screen’s bricks too', silverIn.f.bricks.filter((k) => !k.alive).length === ROWS && (silverIn.f.balls[0]?.y ?? 0) > brickRect({ row: ROWS - 1, col: 0 }).y1);
check('a ball lost with others left on the screen costs no life', !costsALife(1, 2) && !costsALife(1, 1) && !costsALife(0, 0));
check('the last ball lost costs one life', costsALife(1, 0) && costsALife(2, 0));

console.log('\nbricks (§2, §2.3)');
const one = { ...freshField(), bricks: freshBricks().map((k) => ({ ...k, alive: k.row === 3 && k.col === 4 })) };
const r = brickRect({ row: 3, col: 4 });
const broke = run(withBall(one, { x: (r.x0 + r.x1) / 2, y: 0.25, vy: -0.55, owner: THEM }), 600);
check('a brick a ball touches breaks', !broke.f.bricks.some((k) => k.alive && !k.special));
check('and the ball bounces back', (broke.f.balls[0]?.vy ?? -1) > 0 || broke.seen.missed + broke.f.balls.length >= 1);
const wallOf = { ...freshField(), bricks: freshBricks().map((k) => ({ ...k, special: false, alive: k.col === 5 })) };
const silver = run(silverFor(withBall(wallOf, { x: 0.55, y: 0.25, vy: -0.55, owner: THEM }), THEM), 800);
check('a silver ball breaks every brick on its way and goes through', !silver.f.bricks.some((k) => k.alive) && silver.seen.passed.length === 1);
check('silver is only for the earner', silverFor(withBall(noBricks(), { owner: ME }), THEM).balls[0]?.silver === false);
const sp = { ...freshField(), bricks: freshBricks().map((k) => ({ ...k, alive: k.special && k.col === 2 })) };
const spr = brickRect({ row: 1, col: 2 });
const gift = run(withBall(sp, { x: (spr.x0 + spr.x1) / 2, y: 0.2, vy: -0.55, owner: THEM }), 400);
check('a bonus brick does not break, bounces the ball and pays its owner', gift.seen.specials.join() === THEM && gift.f.bricks.some((k) => k.special && k.alive) && (gift.f.balls[0]?.vy ?? -1) > 0);
const silverGift = run(silverFor(withBall(sp, { x: (spr.x0 + spr.x1) / 2, y: 0.2, vy: -0.55, owner: THEM }), THEM), 400);
check('a silver ball goes through a bonus brick, still paid, without bouncing', silverGift.seen.specials.join() === THEM && silverGift.seen.passed.length === 1);
check(`then rests for ${SPECIAL_REST_MS / 1000} s`, (gift.f.bricks.find((k) => k.special && k.alive)?.restUntil ?? 0) > 0);
const empty = { ...freshField(), bricks: freshBricks().map((k) => ({ ...k, alive: k.special })) };
const waiting = run(empty, REFILL_MS - 200);
check('a screen with no bricks left fills up again after 3 s', waiting.f.bricks.filter((k) => k.alive).length === 2 && run(waiting.f, 400, {}, REFILL_MS - 200).f.bricks.every((k) => k.alive));

console.log('\nserves and bonuses (§2.2)');
const served = serve(noBricks(), 0.4, ME, 0);
check('a serve leaves my paddle going up, my ball', served.balls.length === 1 && served.balls[0]?.owner === ME && (served.balls[0]?.vy ?? 1) < 0 && (served.balls[0]?.y ?? 0) < PADDLE_Y);
check('two serves are two balls with their own ids', serve(served, 0.4, ME, 0).balls.map((x) => x.id).join() === 'me-0,me-1');
const armed = run(withBall(noBricks(), { x: 0.5, y: 0.3 }), 600, { rocketArmed: true });
check('an armed rocket goes to the next ball my paddle hits', armed.seen.rocketUsed && armed.f.balls[0]?.rocket === true);
// A rocket coming down the other screen loops at its middle and carries on the way it was going.
const rocket = withBall(noBricks(), { x: 0.5, y: 0.1, vx: 0.2, vy: 0.5, rocket: true });
let f = rocket;
let looped = false;
let lo = Infinity;
let hi = -Infinity;
for (let t = 0; t < 1200; t += 1000 / 60) {
  f = step(f, { ...base, paddleX: 0.05 }, 1 / 60, t).field;
  const bb = f.balls[0];
  if (bb?.loop) looped = true;
  if (bb?.loop) {
    lo = Math.min(lo, bb.y);
    hi = Math.max(hi, bb.y);
  }
}
check('a rocket flies a full loop in the middle of the screen', looped && hi - lo > 0.14 && lo < FIELD_H / 2 && hi > FIELD_H / 2 - 0.05, [lo, hi]);
check('and carries on afterwards, no longer a rocket', f.balls.length === 0 || (f.balls[0]?.rocket === false && f.balls[0]?.loop === null));

console.log('\nlost balls go home (§2)');
check('the other\'s ball I miss goes back to them', returnsOf(['b'], 'a', false).join() === 'b');
check('mine just goes', returnsOf(['a'], 'a', false).length === 0);
check('when it costs me a life, my serve replaces it', returnsOf(['b'], 'a', true).length === 0 && returnsOf(['b', 'b'], 'a', true).join() === 'b' && returnsOf(['a', 'b'], 'a', true).join() === 'b');

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall ${checks} passed`);
