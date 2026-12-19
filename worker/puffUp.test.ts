import { PUFF_COUNTDOWN_MS, PUFF_ROUND_MS, type ServerMessage } from '../shared/protocol';
import { BALLOONS, FASTEST, MAX_BONUS, buildBalloons, pointsAt } from '../shared/puffUp';
import { nextDeadline, onResult, startPuffUp, tick, toState, type Ctx, type PuffUp } from './puffUp';

/** Puff Up's referee. Spec: docs/specs/games/puff-up.md §6–§8 */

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
  let stored: PuffUp | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as PuffUp) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as PuffUp;
    },
    setAlarm: async () => {},
    random: () => 0.42,
  };
  return { ctx, sent, s: () => stored as PuffUp, advance: (ms: number) => void (clock += ms), now: () => clock };
}

console.log('\nstarting (§2)');
const h = harness();
await startPuffUp(h.ctx, 1, [A, B]);
check('a seed, 60 s after the countdown, nothing played', (h.s().endsAt - h.s().startsAt) === PUFF_ROUND_MS && h.s().startsAt === h.now() + PUFF_COUNTDOWN_MS && h.s().results[A]?.length === 0 && nextDeadline(h.s()) === h.s().endsAt);
check('nothing internal on the wire', !('lastAt' in toState(h.s())));
const balloons = buildBalloons(h.s().seed);
const b0 = balloons[0]!;

console.log('\nresults (§2, §8)');
await onResult(h.ctx, A, 1, 0, 10);
check('nothing before the start', h.s().results[A]?.length === 0);
h.advance(PUFF_COUNTDOWN_MS + 5000);
const safe = b0.burst - 1;
await onResult(h.ctx, A, 1, 0, safe + 0.5);
check('tied at its maximum: the referee scores it, bonus included', h.s().results[A]?.[0] === pointsAt(b0.kind, safe + 0.5) + MAX_BONUS);
await onResult(h.ctx, A, 1, 0, 5);
await onResult(h.ctx, A, 1, 5, 5);
check('in order only: a repeat or a skip is ignored', h.s().results[A]?.length === 1);
h.advance(10_000);
await onResult(h.ctx, A, 1, 1, 100);
check('past the burst: it burst', h.s().results[A]?.[1] === -1);
h.advance(100);
const b2 = balloons[2]!;
await onResult(h.ctx, A, 1, 2, b2.burst - 1);
const capped = ((100 + 200) * FASTEST) / 1000;
check(`no fuller than ${FASTEST} levels a second since the last result allow`, h.s().results[A]?.[2] === pointsAt(b2.kind, Math.min(b2.burst - 1, capped)), h.s().results[A]);
await onResult(h.ctx, 'stranger', 1, 0, 10);
await onResult(h.ctx, B, 9, 0, 10);
await onResult(h.ctx, B, 1, 0, Number.NaN);
check('strangers, stale rounds and junk are ignored', !('stranger' in h.s().results) && h.s().results[B]?.length === 0);

console.log('\nthe end (§2)');
const t = harness();
await startPuffUp(t.ctx, 1, [A, B]);
t.advance(PUFF_COUNTDOWN_MS);
const bb = buildBalloons(t.s().seed);
for (let i = 0; i < BALLOONS; i++) {
  t.advance(4000);
  await onResult(t.ctx, A, 1, i, bb[i]!.burst - 1);
  await onResult(t.ctx, B, 1, i, 100);
}
check('everyone through: it ends at once, the higher total wins', t.s().phase === 'done' && t.s().winner === A);
const c = harness();
await startPuffUp(c.ctx, 1, [A, B]);
check('nothing ends early', !(await tick(c.ctx)));
c.advance(PUFF_COUNTDOWN_MS + PUFF_ROUND_MS);
await tick(c.ctx);
check('the clock ends it; level at the top, no winner', c.s().phase === 'done' && c.s().winner === null);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
