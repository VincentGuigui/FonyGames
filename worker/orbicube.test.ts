import { ORBI_COUNTDOWN_MS, type ServerMessage } from '../shared/protocol';
import { ORBI_ROUND_MS, mixOf, puzzle } from '../shared/orbicube';
import { nextDeadline, onEnd, onReset, onTurn, onUndo, startOrbicube, tick, type Ctx, type Orbicube } from './orbicube';

/** Orbicube's referee. Spec: docs/specs/games/orbicube.md §6–§8 */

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

function harness() {
  let clock = 1_000_000;
  let seq = 0;
  let stored: Orbicube | null = null;
  let present = ['a', 'b', 'c'];
  const sent: ServerMessage[] = [];
  const n: Record<string, number> = {};
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Orbicube) : null),
    save: async (s) => void (stored = JSON.parse(JSON.stringify(s)) as Orbicube),
    setAlarm: async () => {},
    random: () => 0.42,
    connected: async () => present,
  };
  const s = (): Orbicube => stored as Orbicube;
  const go = (id: string, ring: number, quarters: number, roundId = 1) => onTurn(ctx, id, roundId, (n[id] = (n[id] ?? 0) + 1), s().boards[s().mode === 'coop' ? 0 : s().seats.indexOf(id)]!.solved, ring, quarters);
  /** Undo the mix, whoever may turn each ring. */
  const solve = async (who: (ring: number) => string) => {
    const at = s().boards[s().mode === 'coop' ? 0 : s().seats.indexOf(who(0))]!.solved;
    for (const t of [...mixOf(s().seed, at)].reverse()) await go(who(t.ring), t.ring, 4 - t.quarters);
  };
  const end = async () => { clock = nextDeadline(s()); await tick(ctx); };
  return { ctx, sent, s, go, solve, end, at: (t: number) => void (clock = s().startsAt + t), gone: (id: string) => void (present = present.filter((p) => p !== id)) };
}

console.log('\nstarting (§2, §3)');
const h = harness();
check('coop needs two', !(await startOrbicube(h.ctx, 1, ['a'], false, { mode: 'coop' })));
check('race starts with one', await startOrbicube(harness().ctx, 1, ['a']));
await startOrbicube(h.ctx, 1, ['a', 'b']);
check('the same first puzzle for all, five minutes', h.s().boards[0]!.cells === h.s().boards[1]!.cells && h.s().startsAt - 1_000_000 === ORBI_COUNTDOWN_MS && h.s().endsAt! - h.s().startsAt === ORBI_ROUND_MS);
await h.go('a', 0, 1);
check('nothing turns in the countdown', h.s().boards[0]!.turns === 0);

console.log('\nrace (§2, §6)');
h.at(1000);
await h.go('a', 0, 1);
check('my turn is mine alone', h.s().boards[0]!.turns === 1 && h.s().boards[1]!.turns === 0);
await onTurn(h.ctx, 'a', 1, 2, 0, 0, 1);
check('the same turn sent again counts once', h.s().boards[0]!.turns === 1);
const calm = JSON.stringify(h.s().boards);
await onTurn(h.ctx, 'a', 1, 50, 7, 0, 1);
check('a turn on another puzzle changes nothing, but is answered', JSON.stringify(h.s().boards) === calm && h.s().acks[0] === 50);
await onTurn(h.ctx, 'a', 1, 51, 0, 12, 1);
await onTurn(h.ctx, 'a', 1, 51, 0, 1, 9);
await onTurn(h.ctx, 'x', 1, 1, 0, 1, 1);
await onTurn(h.ctx, 'a', 8, 51, 0, 1, 1);
check('junk and strangers are ignored', JSON.stringify(h.s().boards) === calm);
await onReset(h.ctx, 'a', 1, 60, 0);
check('starting over puts the puzzle back', h.s().boards[0]!.cells === puzzle(h.s().seed, 0) && h.s().boards[0]!.turns === 0);
await h.solve(() => 'b');
check('solved: on to the next', h.s().boards[1]!.solved === 1 && h.s().boards[1]!.spent === 2 && h.s().boards[0]!.solved === 0);
h.at(ORBI_ROUND_MS - 50);
check('not over before the clock', !(await tick(h.ctx)));
await h.end();
check('most solved wins', h.s().phase === 'done' && h.s().winner === 'b');

const tie = harness();
await startOrbicube(tie.ctx, 1, ['a', 'b']);
tie.at(1000);
await tie.go('a', 0, 1);
await tie.go('a', 0, 3);
await tie.solve(() => 'a');
await tie.solve(() => 'b');
await tie.end();
check('equal, the fewest turns', tie.s().winner === 'b', tie.s().boards.map((b) => b.spent));
const none = harness();
await startOrbicube(none.ctx, 1, ['a', 'b']);
await none.end();
check('nothing solved: nobody wins', none.s().phase === 'done' && none.s().winner === null);

console.log('\nwithout a time limit (§3)');
const free = harness();
await startOrbicube(free.ctx, 1, ['a', 'b'], false, { mode: 'race', endless: true });
free.at(3_600_000);
check('no clock ends it', free.s().endsAt === null && nextDeadline(free.s()) === Infinity && !(await tick(free.ctx)));
await free.solve(() => 'a');
await onEnd(free.ctx, 7);
check('turns still count an hour on, and another round’s end is ignored', free.s().boards[0]!.solved === 1 && free.s().phase === 'playing');
await onEnd(free.ctx, 1);
check('ended by the host: most solved wins', free.s().phase === 'done' && free.s().winner === 'a');
const timed = harness();
await startOrbicube(timed.ctx, 1, ['a', 'b']);
await onEnd(timed.ctx, 1);
check('a timed round cannot be cut short', timed.s().phase === 'playing');

console.log('\ncoop (§3, §8)');
const c = harness();
await startOrbicube(c.ctx, 1, ['a', 'b', 'c'], false, { mode: 'coop' });
c.at(1000);
await c.go('a', 3, 1);
check('another’s ring is refused, and answered', c.s().boards[0]!.turns === 0 && c.s().acks[0] === 1);
await c.solve((ring) => ['a', 'b', 'c'][Math.floor(ring / 3)]!);
check('one board, solved together', c.s().boards.length === 1 && c.s().boards[0]!.solved === 1);
check('the last turn is told, for the others to see', c.s().last !== null && c.s().last!.ring >= 0);
await c.go('a', 0, 1);
await onUndo(c.ctx, 'b', 1, 90, 1);
check('another’s turn cannot be undone', c.s().boards[0]!.made.length === 1);
await onUndo(c.ctx, 'a', 1, 90, 1);
check('mine can, and the others see it turn back', c.s().boards[0]!.made === '' && c.s().boards[0]!.cells === puzzle(c.s().seed, 1) && c.s().last!.quarters === 3);
await onUndo(c.ctx, 'a', 1, 91, 1);
check('with nothing left to undo, nothing moves', c.s().last!.n === 90 && c.s().acks[0] === 91);
c.gone('b');
await onTurn(c.ctx, 'a', 1, 92, 1, 3, 1);
check('a player gone frees their rings', c.s().boards[0]!.turns === 2);
await c.end();
check('no single winner, the room’s best kept', c.s().winner === null && c.s().best === 1);
await startOrbicube(c.ctx, 2, ['a', 'c'], false, { mode: 'coop' });
check('and carried to the next round', c.s().best === 1 && c.s().boards[0]!.solved === 0);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
