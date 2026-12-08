import { TALE_COUNTDOWN_MS, TALE_PICK_MS, TALE_SUDDEN_DEATHS, TALE_TURNS, type ServerMessage, type TaleState } from '../shared/protocol';
import { revealLength } from '../shared/taleClash';
import { BOTS, nextDeadline, onPick, onPlayerGone, startTaleClash, tick, toState, type Ctx, type TaleClash } from './taleClash';

/** Tale Clash's referee. Spec: docs/specs/games/tale-clash.md §2, §6–§8 */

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
const C = 'p-c';

function harness(random = 0.1) {
  let clock = 1_000_000;
  let seq = 0;
  let stored: TaleClash | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as TaleClash) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as TaleClash;
    },
    setAlarm: async () => {},
    random: () => random,
  };
  const s = () => stored as TaleClash;
  /** Run the clock to the current deadline and tick. */
  const toDeadline = async () => {
    clock = nextDeadline(s());
    await tick(ctx);
  };
  return { ctx, sent, s, toDeadline, advance: (ms: number) => void (clock += ms), now: () => clock };
}

async function playing(ids: string[], options: unknown = {}, random = 0.1) {
  const h = harness(random);
  await startTaleClash(h.ctx, 1, ids, options);
  h.advance(TALE_COUNTDOWN_MS);
  return h;
}

console.log('\nstarting (§2, §3)');
const lone = harness();
check('one player cannot start', !(await startTaleClash(lone.ctx, 1, [A], {})));
check('solo test adds two bots', (await startTaleClash(lone.ctx, 1, [A], {}, true)) && lone.s().solo && BOTS.every((b) => lone.s().seats.includes(b)));
const h = await playing([A, B, C]);
check(`${TALE_TURNS} turns, everyone at 0, picks open after the countdown`, h.s().turns === TALE_TURNS && h.s().points[A] === 0 && h.s().turn === 1 && h.s().phase === 'picking');
check('survival needs three', (await playing([A, B], { mode: 'survival' })).s().mode === 'classic' && (await playing([A, B, C], { mode: 'survival' })).s().mode === 'survival');

console.log('\nsecret picks (§6, §8)');
await onPick(h.ctx, A, 1, 1, 'fairy');
const wire = toState(h.s()) as TaleState & { picks?: unknown };
check('the wire says who has picked, never what', wire.picked.join() === A && wire.picks === undefined && !JSON.stringify(h.sent.at(-1)).includes('fairy'));
await onPick(h.ctx, A, 1, 1, 'troll');
check('a later pick replaces the first', h.s().picks[A] === 'troll' && h.s().picked.length === 1);
await onPick(h.ctx, B, 1, 2, 'fairy');
await onPick(h.ctx, B, 1, 1, 'unicorn');
await onPick(h.ctx, 'stranger', 1, 1, 'fairy');
check('another turn, an unknown hero, a stranger: ignored', !(B in h.s().picks) && !('stranger' in h.s().picks));
const early = harness();
await startTaleClash(early.ctx, 1, [A, B], {});
await onPick(early.ctx, A, 1, 1, 'fairy');
check('nothing is taken during the countdown', !(A in early.s().picks));

console.log('\nthe reveal (§2)');
await onPick(h.ctx, B, 1, 1, 'knight');
await onPick(h.ctx, C, 1, 1, 'fairy');
check('everyone in: the turn closes at once', h.s().phase === 'reveal');
check('troll beats knight, knight beats fairy, troll beats fairy', h.s().points[A] === 2 && h.s().points[B] === 1 && h.s().points[C] === 0, h.s().points);
check('the reveal carries every pick', h.s().last?.picks[C] === 'fairy');
check('and lasts as long as its attacks take, starting now', h.s().last?.at === h.now() && h.s().deadline === h.now() + revealLength(h.s().last?.attacks.length ?? 0) && h.s().last?.attacks.length === 3);
await h.toDeadline();
check('then the next turn', h.s().phase === 'picking' && h.s().turn === 2 && h.s().picked.length === 0);
await onPick(h.ctx, A, 1, 2, 'dragon');
await h.toDeadline();
check('at the deadline, whoever did not pick sits it out', h.s().phase === 'reveal' && !(B in (h.s().last?.picks ?? {})) && h.s().last?.gained[A] === 0);

console.log('\nthe end (§2)');
const end = await playing([A, B]);
for (let t = 1; t <= TALE_TURNS; t++) {
  await onPick(end.ctx, A, 1, t, 'fairy');
  await onPick(end.ctx, B, 1, t, 'dragon');
  await end.toDeadline();
}
check('most points after the last turn wins', end.s().phase === 'done' && end.s().winner === A && end.s().points[A] === TALE_TURNS);
const tie = await playing([A, B]);
for (let t = 1; t <= TALE_TURNS; t++) await tie.toDeadline(), await tie.toDeadline();
check('a tie at the top plays a sudden death between the tied', tie.s().phase === 'picking' && tie.s().suddenDeath === 1 && tie.s().contenders.length === 2);
for (let i = 0; i < TALE_SUDDEN_DEATHS; i++) await tie.toDeadline(), await tie.toDeadline();
check(`still tied after ${TALE_SUDDEN_DEATHS}, they share it`, tie.s().phase === 'done' && tie.s().winner === null && tie.s().winners.length === 2);

console.log('\nsurvival (§3)');
const sv = await playing([A, B, C], { mode: 'survival' });
await onPick(sv.ctx, A, 1, 1, 'fairy');
await onPick(sv.ctx, B, 1, 1, 'dragon');
await onPick(sv.ctx, C, 1, 1, 'fairy');
check('the fewest beaten are out', sv.s().last?.out.join() === B);
await sv.toDeadline();
check('and play no more', sv.s().contenders.join() === [A, C].join());
await onPick(sv.ctx, A, 1, 2, 'troll');
await onPick(sv.ctx, C, 1, 2, 'fairy');
await sv.toDeadline();
check('last one standing wins', sv.s().phase === 'done' && sv.s().winner === A);

console.log('\nleaving (§7)');
const gone = await playing([A, B]);
await onPlayerGone(gone.ctx, B);
check('down to one, they win', gone.s().phase === 'done' && gone.s().winner === A);
const three = await playing([A, B, C]);
await onPick(three.ctx, A, 1, 1, 'fairy');
await onPick(three.ctx, B, 1, 1, 'dragon');
await onPlayerGone(three.ctx, C);
check('the last one missing leaves: the turn closes', three.s().phase === 'reveal' && three.s().contenders.length === 2);

console.log('\nsolo test (§7)');
const solo = harness(0.5);
await startTaleClash(solo.ctx, 1, [A], {}, true);
solo.advance(TALE_COUNTDOWN_MS);
await onPick(solo.ctx, A, 1, 1, 'fairy');
check('the bots pick when I do', solo.s().phase === 'reveal' && BOTS.every((b) => b in (solo.s().last?.picks ?? {})));
check('and nobody is ranked', (await (async () => { for (let i = 0; i < 40 && solo.s().phase !== 'done'; i++) await solo.toDeadline(); return solo.s().winner === null; })()));
void TALE_PICK_MS;

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
