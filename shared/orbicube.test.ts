import { FIGURE, SOLVED, SPOTS, firstBoard, groupsDone, isSolved, mayTurn, mixOf, nextTurn, normaliseOrbiMode, play, type Board, puzzle, turn, turnsIn } from './orbicube';

/** Orbicube's figure and rules. Module: shared/orbicube.ts · spec §2–§3 */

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
const count = (c: string): string => [0, 1, 2, 3, 4, 5].map((k) => [...c].filter((x) => x === `${k}`).length).join();

console.log('\nthe figure (§2)');
check('54 places, six groups of nine', SPOTS.length === 54 && count(SOLVED) === '9,9,9,9,9,9');
check('nine rings of twelve, three in a row in each group crossed', FIGURE.length === 9 && FIGURE.every((r) => {
  const groups = r.beads.map((i) => SPOTS[i]!.group);
  return r.beads.length === 12 && new Set(groups).size === 4 && groups.filter((g, i) => g !== groups[(i + 1) % 12]).length === 4;
}));
check('every place is on two rings, of two families', SPOTS.every((_, i) => {
  const on = FIGURE.filter((r) => r.beads.includes(i));
  return on.length === 2 && on[0]!.family !== on[1]!.family;
}));

console.log('\nturns (§2)');
check('only the ring held moves', FIGURE.every((r, k) => [...turn(SOLVED, k, 1)].every((c, i) => c === SOLVED[i] || r.beads.includes(i))));
check('four quarters come back, and a quarter undoes three', turn(turn(turn(SOLVED, 4, 1), 4, 1), 4, 2) === SOLVED && turn(turn(SOLVED, 4, 1), 4, 3) === SOLVED);
check('one ring turned spoils exactly the four groups it crosses', groupsDone(turn(SOLVED, 0, 1)).filter((d) => !d).length === 4);
check('one colour a group is not enough: each in its own', isSolved(SOLVED) && !isSolved([0, 1, 2].reduce((c, r) => turn(c, r, 1), SOLVED)));

console.log('\npuzzles (§2)');
const seeds = Array.from({ length: 200 }, (_, i) => i * 7919 + 3);
check('two turns first, one more every second puzzle', [0, 1, 2, 3, 4, 5].map((i) => mixOf(9, i).length).join() === '2,2,3,3,4,4');
check('two puzzles as hard are not the same', seeds.every((s) => puzzle(s, 0) !== puzzle(s, 1)));
check('never twice running in one family', seeds.every((s) => mixOf(s, 12).every((t, i, a) => i === 0 || Math.floor(t.ring / 3) !== Math.floor(a[i - 1]!.ring / 3))));
check('the same for a seed, never handed out solved', puzzle(9, 3) === puzzle(9, 3) && seeds.every((s) => [0, 1, 2, 3].every((i) => !isSolved(puzzle(s, i)))));
check('the first is never one turn from solved', seeds.slice(0, 40).every((s) => FIGURE.every((_, r) => [1, 2, 3].every((q) => !isSolved(turn(puzzle(s, 0), r, q))))));

console.log('\nplaying (§2)');
let b = firstBoard(9);
const undo = (i: number) => [...mixOf(9, i)].reverse().map((t) => ({ ring: t.ring, quarters: 4 - t.quarters }));
b = play(9, b, undo(0)[0]!);
check('a turn is counted', b.solved === 0 && b.turns === 1);
b = play(9, b, 'reset');
check('starting over clears the turns', b.cells === puzzle(9, 0) && b.turns === 0);
{
  const at = play(9, play(9, b, { ring: 8, quarters: 3 }), { ring: 8, quarters: 1 });
  const once = play(9, at, 'undo');
  check('undo takes back one turn at a time, and still counts it', once.cells === turn(b.cells, 8, 3) && once.turns === at.turns && play(9, once, 'undo').cells === b.cells);
  check('nothing to undo at the start', play(9, b, 'undo') === b);
}
for (const t of undo(0)) b = play(9, b, t);
check('solved: the next puzzle, the turns banked', b.solved === 1 && b.turns === 0 && b.spent === 2 && b.cells === puzzle(9, 1), b);

console.log('\nhints (§2)');
const boardAt = (seed: number, i: number): Board => ({ ...firstBoard(seed), solved: i, cells: puzzle(seed, i) });
/** Turns the hints take from here to solved. */
const follow = (seed: number, from: Board): number => {
  let at = from;
  for (let k = 1; k <= 40; k++) {
    at = play(seed, at, nextTurn(seed, at));
    if (at.solved > from.solved) return k;
  }
  return Infinity;
};
let slowest = 0;
const timed = (seed: number, from: Board): number => {
  const t = performance.now();
  nextTurn(seed, from);
  slowest = Math.max(slowest, performance.now() - t);
  return follow(seed, from);
};
nextTurn(1, boardAt(1, 0));
check('hints solve a puzzle in no more turns than announced', [0, 1, 2, 4, 6, 8].every((i) => seeds.slice(0, 5).every((s) => timed(s, boardAt(s, i)) <= turnsIn(i))));
check('and after a wrong turn, in one more at most', seeds.slice(0, 5).every((s) => follow(s, play(s, boardAt(s, 4), { ring: 4, quarters: 1 })) <= turnsIn(4) + 1));
check('far from solved, they still lead there', seeds.slice(0, 2).every((s) => timed(s, play(s, play(s, boardAt(s, 14), { ring: 1, quarters: 1 }), { ring: 5, quarters: 2 })) <= turnsIn(14) + 2));
console.log(`       slowest hint ${Math.round(slowest)} ms`);

console.log('\ncoop (§3)');
const seats = ['a', 'b', 'c', 'd'];
check('my family, not another', mayTurn(seats, seats, 'a', 0) && !mayTurn(seats, seats, 'a', 1));
check('a fourth player shares the first family', mayTurn(seats, seats, 'd', 0));
check('with two, the third is anyone’s', mayTurn(['a', 'b'], ['a', 'b'], 'a', 2) && mayTurn(['a', 'b'], ['a', 'b'], 'b', 2));
check('a player gone frees theirs, a shared one stays', mayTurn(seats, ['a', 'c', 'd'], 'c', 1) && !mayTurn(seats, ['b', 'c', 'd'], 'b', 0));
check('modes', normaliseOrbiMode({ mode: 'coop' }) === 'coop' && normaliseOrbiMode({ mode: 'x' }) === 'race' && normaliseOrbiMode(null) === 'race');

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
