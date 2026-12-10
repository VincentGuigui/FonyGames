import { BEACH_COUNTDOWN_MS, BEACH_HOLD_MS, BEACH_ROUND_MS, type ServerMessage } from '../shared/protocol';
import { applyDig, buildSand, uncovered } from '../shared/beachHunt';
import { nextDeadline, onAct, onDig, sandOf, startBeachHunt, tick, toDig, type BeachHunt, type Ctx } from './beachHunt';

/** Beach Hunt's referee. Spec: docs/specs/games/beach-hunt.md §6–§8 */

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
  let stored: BeachHunt | null = null;
  let batches: number[][][] = [];
  let cache: { roundId: number; dug: number; sand: number[] } | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as BeachHunt) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as BeachHunt;
    },
    setAlarm: async () => {},
    random: () => 0.31,
    putDigs: async (_n, d) => void batches.push(d),
    allDigs: async () => batches.flat(),
    clearDigs: async () => void (batches = []),
    cache: { get: () => cache, set: (v) => void (cache = v) },
  };
  return { ctx, sent, s: () => stored as BeachHunt, advance: (ms: number) => void (clock += ms), now: () => clock, dropCache: () => void (cache = null) };
}

async function playing(ids = [A, B]) {
  const h = harness();
  await startBeachHunt(h.ctx, 1, ids);
  h.advance(BEACH_COUNTDOWN_MS);
  return h;
}

console.log('\nstarting (§2)');
const h = await playing();
check('one seed, everyone at 0, 60 s after the countdown', h.s().bags[A] === 0 && h.s().endsAt - h.s().startsAt === BEACH_ROUND_MS && nextDeadline(h.s()) === h.s().endsAt);
check('one player can play alone', await startBeachHunt(harness().ctx, 1, [A]));

console.log('\ndigs (§6)');
const jewel = h.s().objects.find((o) => o.kind === 'jewel')!;
const dig = (i: number) => [jewel.x, jewel.y, 0, i % 2 ? 1 : -1, 1];
await onDig(h.ctx, A, 1, [dig(0), dig(1)]);
check('a batch is applied and relayed, numbered, with who dug it', h.s().dug === 2 && h.sent.some((m) => m.t === 'beach-dug' && m.d.from === 0 && m.d.digs.length === 2 && m.d.by === A));
await onDig(h.ctx, A, 1, [[Number.NaN, 0, 0, 0, 1], 'junk']);
await onDig(h.ctx, 'stranger', 1, [dig(0)]);
check('junk and strangers dig nothing', h.s().dug === 2);
const replay = buildSand(h.s().seed);
for (const d of [dig(0), dig(1)]) applyDig(replay, toDig(d));
h.dropCache();
check('the sand rebuilt from the stored digs is the sand every phone replays', JSON.stringify(await sandOf(h.ctx, h.s())) === JSON.stringify(replay));

console.log('\nactions (§2.3, §8)');
await onAct(h.ctx, A, 1, jewel.id, 'bag', 'hand');
check('nothing can be bagged while it is buried', h.s().bags[A] === 0);
for (let i = 2; i < 60 && !uncovered(await sandOf(h.ctx, h.s()), h.s().objects.find((o) => o.id === jewel.id)!); i++) await onDig(h.ctx, B, 1, [dig(i)]);
await onAct(h.ctx, B, 1, jewel.id, 'grab', 'hand');
await onAct(h.ctx, A, 1, jewel.id, 'bag', 'hand');
await onAct(h.ctx, A, 1, jewel.id, 'hit', 'hammer');
check('in someone\'s hand, nobody else can touch it', h.s().bags[A] === 0 && h.s().objects.find((o) => o.id === jewel.id)?.state === 'whole' && h.s().objects.find((o) => o.id === jewel.id)?.heldBy === B);
await onAct(h.ctx, B, 1, jewel.id, 'drop', 'hand');
check('dropped back on the sand, it is anyone\'s again', h.s().objects.find((o) => o.id === jewel.id)?.heldBy === null);
await onAct(h.ctx, B, 1, jewel.id, 'grab', 'hand');
h.advance(BEACH_HOLD_MS);
await onAct(h.ctx, A, 1, jewel.id, 'bag', 'hand');
check('dug out, the hand bags it: 30 — a hold left too long lapses', h.s().bags[A] === 30 && h.s().objects.find((o) => o.id === jewel.id)?.by === A);
await onAct(h.ctx, B, 1, jewel.id, 'bag', 'hand');
check('then it is gone for everyone', h.s().bags[B] === 0);
await onAct(h.ctx, A, 1, jewel.id, 'eat', 'hand');
await onAct(h.ctx, A, 1, 999, 'bag', 'hand');
check('unknown actions and objects do nothing', h.s().bags[A] === 30);

console.log('\nthe end (§2)');
h.advance(BEACH_ROUND_MS);
await onDig(h.ctx, A, 1, [dig(0)]);
const dugAtEnd = h.s().dug;
await tick(h.ctx);
check('the biggest bag wins', h.s().phase === 'done' && h.s().winner === A);
check('no dig after the whistle', h.s().dug === dugAtEnd);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
