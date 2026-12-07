import { POPCORN_COUNTDOWN_MS, POPCORN_KERNELS, POPCORN_POP_MS, type ServerMessage } from '../shared/protocol';
import { buildPan, poppedBy } from '../shared/popcorn';
import { nextDeadline, onCount, startPopcorn, tick, type Ctx, type Popcorn } from './popcorn';

/** Popcorn's referee. Spec: docs/specs/games/popcorn.md §6–§8 */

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
  let stored: Popcorn | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Popcorn) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as Popcorn;
    },
    setAlarm: async () => {},
    random: () => 0.37,
  };
  return { ctx, sent, advance: (ms: number) => void (clock += ms), state: () => stored as Popcorn, now: () => clock };
}

console.log('\nstarting (§2)');
const h0 = harness();
check('one player can play, alone', (await startPopcorn(h0.ctx, 1, [A])) && h0.state().solo);
const h = harness();
await startPopcorn(h.ctx, 1, [A, B]);
check('a seed, a start after the countdown, everyone at 0', h.state().startsAt === h.now() + POPCORN_COUNTDOWN_MS && h.state().counts[A] === 0 && h.state().counts[B] === 0);
check('it ends once the last popcorn is gone', h.state().endsAt > h.state().startsAt + Math.max(...buildPan(h.state().seed).map((k) => k.at)) && nextDeadline(h.state()) === h.state().endsAt);

console.log('\ncounts (§6, §8)');
const pan = buildPan(h.state().seed);
h.advance(POPCORN_COUNTDOWN_MS + 20_000);
const most = poppedBy(pan, 20_000);
await onCount(h.ctx, A, 1, 3);
check('a count is kept', h.state().counts[A] === 3);
await onCount(h.ctx, A, 1, 2);
check('it never goes down', h.state().counts[A] === 3);
await onCount(h.ctx, B, 1, POPCORN_KERNELS);
check(`no more than had popped by then (${most})`, h.state().counts[B] === most);
await onCount(h.ctx, 'stranger', 1, 5);
await onCount(h.ctx, A, 9, 50);
await onCount(h.ctx, A, 1, Number.NaN);
check('strangers, stale rounds and junk are ignored', !('stranger' in h.state().counts) && h.state().counts[A] === 3);

console.log('\nthe end (§2)');
check('nothing ends early', !(await tick(h.ctx)) && h.state().phase === 'playing');
h.advance(h.state().endsAt - h.now());
await tick(h.ctx);
check('most caught wins', h.state().phase === 'done' && h.state().winner === B);
const t = harness();
await startPopcorn(t.ctx, 1, [A, B]);
t.advance(POPCORN_COUNTDOWN_MS + POPCORN_POP_MS);
await onCount(t.ctx, A, 1, 4);
await onCount(t.ctx, B, 1, 4);
t.advance(t.state().endsAt - t.now());
await tick(t.ctx);
check('a tie at the top has no single winner', t.state().phase === 'done' && t.state().winner === null);
await onCount(t.ctx, A, 1, 9);
check('nothing counts once it is over', t.state().counts[A] === 4);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
