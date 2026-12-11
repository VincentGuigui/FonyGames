import { ORBIT_COUNTDOWN_MS, ORBIT_ROUND_MS, type ServerMessage } from '../shared/protocol';
import { MIN_HOP_MS } from '../shared/orbitHop';
import { nextDeadline, onBall, onHeight, startOrbitHop, tick, type Ctx, type OrbitHop } from './orbitHop';

/** Orbit Hop's referee. Spec: docs/specs/games/orbit-hop.md §6–§8 */

let failures = 0;
let checks = 0;
function check(label: string, cond: boolean, extra?: unknown): void {
  checks++;
  if (cond) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

const A = 'p-a';
const B = 'p-b';

function harness() {
  let clock = 1_000_000;
  let seq = 0;
  let stored: OrbitHop | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as OrbitHop) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as OrbitHop;
    },
    setAlarm: async () => {},
    random: () => 0.42,
  };
  return { ctx, sent, s: () => stored as OrbitHop, advance: (ms: number) => void (clock += ms), now: () => clock };
}

console.log('\nstarting (§2)');
const h = harness();
await startOrbitHop(h.ctx, 1, [A, B]);
check('a seed, 2 min after the countdown, everyone on planet 0', h.s().heights[A] === 0 && h.s().endsAt - h.s().startsAt === ORBIT_ROUND_MS && h.s().startsAt === h.now() + ORBIT_COUNTDOWN_MS && nextDeadline(h.s()) === h.s().endsAt);
check('one player can play alone', await startOrbitHop(harness().ctx, 1, [A]));

console.log('\nheights (§6, §8)');
h.advance(ORBIT_COUNTDOWN_MS + 3000);
await onHeight(h.ctx, A, 1, 4);
check('a height is kept, with when it was reached', h.s().heights[A] === 4 && h.s().reachedAt[A] === 3000);
await onHeight(h.ctx, A, 1, 2);
check('it never goes down', h.s().heights[A] === 4);
await onHeight(h.ctx, B, 1, 500);
check(`never faster than a planet every ${MIN_HOP_MS} ms`, h.s().heights[B] === Math.floor(3000 / MIN_HOP_MS));
await onHeight(h.ctx, 'stranger', 1, 3);
await onHeight(h.ctx, A, 9, 9);
await onHeight(h.ctx, A, 1, Number.NaN);
check('strangers, stale rounds and junk are ignored', !('stranger' in h.s().heights) && h.s().heights[A] === 4);

console.log('\nballs (§6)');
const ball = { mode: 'orbit', planet: 2, theta: 1, dir: -1, at: 3000 };
h.sent.length = 0;
await onBall(h.ctx, A, 1, ball);
const relayed = h.sent[0];
check('a ball is relayed to the room, with who it is', relayed?.t === 'orbit-ball' && relayed.d.id === A && JSON.stringify(relayed.d.ball) === JSON.stringify(ball));
h.sent.length = 0;
await onBall(h.ctx, A, 1, { mode: 'orbit', planet: -1 });
await onBall(h.ctx, 'stranger', 1, ball);
await onBall(h.ctx, A, 9, ball);
check('junk, strangers and stale rounds are not', h.sent.length === 0);

console.log('\nthe end (§2)');
check('nothing ends early', !(await tick(h.ctx)));
h.advance(ORBIT_ROUND_MS);
await onHeight(h.ctx, A, 1, 30);
check('no height after the whistle', h.s().heights[A] === 4);
await tick(h.ctx);
check('the highest wins', h.s().phase === 'done' && h.s().winner === B);
const t = harness();
await startOrbitHop(t.ctx, 1, [A, B]);
t.advance(ORBIT_COUNTDOWN_MS + 5000);
await onHeight(t.ctx, B, 1, 6);
t.advance(1000);
await onHeight(t.ctx, A, 1, 6);
t.advance(ORBIT_ROUND_MS);
await tick(t.ctx);
check('level, the one who got there first', t.s().winner === B);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
