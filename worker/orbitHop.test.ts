import { ORBIT_COUNTDOWN_MS, ORBIT_ROUND_MS, ORBIT_SYNC_MS, type ServerMessage } from '../shared/protocol';
import { INFINITE_SEED, MIN_HOP_MS, PORTAL_HOPS } from '../shared/orbitHop';
import { nextDeadline, onBall, onEnd, onHeight, toState, startOrbitHop, tick, type Ctx, type OrbitHop } from './orbitHop';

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
  const synced: { places: number[]; reached: number[] }[] = [];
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
    sync: async (places: number[], reached: number[]) => {
      synced.push({ places, reached });
      return { crowd: [[3, 120]], milestones: [[50, 7]] };
    },
  };
  return { ctx, sent, synced, s: () => stored as OrbitHop, advance: (ms: number) => void (clock += ms), now: () => clock };
}

console.log('\nstarting (§2)');
const h = harness();
await startOrbitHop(h.ctx, 1, [A, B]);
check('Normal: a random seed, 3 min after the countdown, everyone on planet 0', h.s().heights[A] === 0 && (h.s().endsAt ?? 0) - h.s().startsAt === ORBIT_ROUND_MS && h.s().mode === 'classic' && h.s().startsAt === h.now() + ORBIT_COUNTDOWN_MS && nextDeadline(h.s()) === h.s().endsAt);
check('one player can play alone', await startOrbitHop(harness().ctx, 1, [A]));

console.log('\nheights (§6, §8)');
h.advance(ORBIT_COUNTDOWN_MS + 3000);
await onHeight(h.ctx, A, 1, 4);
check('a height is kept, with when it was reached', h.s().heights[A] === 4 && h.s().reachedAt[A] === 3000);
await onHeight(h.ctx, A, 1, 2);
check('it never goes down', h.s().heights[A] === 4);
await onHeight(h.ctx, B, 1, 500);
check(`never faster than a planet every ${MIN_HOP_MS} ms, plus one portal`, h.s().heights[B] === Math.floor(3000 / MIN_HOP_MS) + PORTAL_HOPS);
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

console.log('\ninfinite (§3)');
const inf = harness();
await startOrbitHop(inf.ctx, 1, [A, B], false, { mode: 'infinite' });
check('the fixed seed, every time, and no clock — only a sync due', inf.s().mode === 'infinite' && inf.s().seed === INFINITE_SEED && inf.s().endsAt === null && nextDeadline(inf.s()) === inf.s().syncAt);
inf.advance(ORBIT_COUNTDOWN_MS + 10 * 60_000);
check('it never ends by itself', !(await tick(inf.ctx)) && inf.s().phase === 'playing');
await onHeight(inf.ctx, A, 1, 400);
check('heights still count, past the classic chain', inf.s().heights[A] === 400);
await onHeight(inf.ctx, B, 1, 120);
await onHeight(inf.ctx, B, 1, 140);
await onBall(inf.ctx, B, 1, { mode: 'orbit', planet: 140, theta: 0, dir: 1, at: 0 });
inf.sent.length = 0;
inf.advance(ORBIT_SYNC_MS);
await tick(inf.ctx);
const sync = inf.synced.at(-1);
check('a sync sends where everyone is, and each milestone crossed once', JSON.stringify(sync?.places) === JSON.stringify([0, 140]) && JSON.stringify([...(sync?.reached ?? [])].sort((x, y) => x - y)) === JSON.stringify([50, 50, 100, 100, 150, 200, 250, 300, 350, 400]));
const crowd = inf.sent.find((m) => m.t === 'orbit-crowd');
check('and relays the crowd and the tally to the room', crowd?.t === 'orbit-crowd' && crowd.d.crowd[0]?.[1] === 120 && crowd.d.milestones[0]?.[1] === 7);
check('the next sync is due shortly, and nothing internal goes on the wire', (inf.s().syncAt ?? 0) > inf.now() && !('places' in toState(inf.s())) && !('reached' in toState(inf.s())));
inf.advance(ORBIT_SYNC_MS);
await tick(inf.ctx);
check('a milestone is sent once', inf.synced.at(-1)?.reached.length === 0 && inf.synced.length >= 2);
await onEnd(inf.ctx, 1);
check('the host ends it, and the highest wins', inf.s().phase === 'done' && inf.s().winner === A);
const early = harness();
await startOrbitHop(early.ctx, 1, [A, B], false, { mode: 'infinite' });
await onEnd(early.ctx, 1);
check('not during the countdown', early.s().phase === 'playing');
const norm = harness();
await startOrbitHop(norm.ctx, 1, [A, B], false, { mode: 'nonsense' });
norm.advance(ORBIT_COUNTDOWN_MS + 1000);
await onEnd(norm.ctx, 1);
check('junk is Normal, and Normal cannot be ended early', norm.s().mode === 'classic' && norm.s().phase === 'playing');

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
