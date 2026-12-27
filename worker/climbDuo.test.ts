import { CLIMB_COUNTDOWN_MS, CLIMB_GONE_MS, CLIMB_ROUND_MS, type ServerMessage } from '../shared/protocol';
import {
  COLS, DOWN_MS, FLAG, HALF, KINDS, SWAP_MS, WARN_MS, blockAt, cellsOf, duosOf, emptyBoard, fits, heightOf, kindAt, landing, merged, normaliseTurn, settle, spawn, stuck, surface, sweep, turned, walk, without,
  type Board, type Climber, type Piece,
} from '../shared/climbDuo';
import { builderOf, climberOf, nextDeadline, onFree, onPiece, onPresence, onStep, startClimb, tick, type Climb, type Ctx } from './climbDuo';

/** Climb Duo: the board, the climber and the referee. Spec: docs/specs/games/climb-duo.md §2, §6–§8 */

let checks = 0;
let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}
/** A board from its top row down, `#` for a block. */
const board = (...rows: string[]): Board => {
  const b = emptyBoard();
  rows.reverse().forEach((r, y) => (b[y] = r.replaceAll('#', '1').replaceAll('.', '0')));
  return b;
};
const same = (a: Climber | null, x: number, y: number): boolean => a !== null && a.x === x && a.y === y;
const [I, O] = [0, 1];

console.log('\npieces (§2)\n');
check('each kind once in every seven', [0, 1, 5].every((bag) => new Set(Array.from({ length: KINDS }, (_, i) => kindAt(42, bag * KINDS + i))).size === KINDS));
check('in an order that depends on the seed', JSON.stringify(Array.from({ length: 14 }, (_, i) => kindAt(1, i))) !== JSON.stringify(Array.from({ length: 14 }, (_, i) => kindAt(2, i))));
check('four blocks whichever way it is turned', Array.from({ length: KINDS * 4 }, (_, i) => cellsOf(i % KINDS, { x: 0, y: 0, r: i >> 2 })).every((c) => new Set(c.map(String)).size === 4));
check('every one starts free and above the flag', Array.from({ length: KINDS }, (_, n) => spawn(3, n)).every((p) => cellsOf(kindAt(3, p.n), p).every(([, y]) => y >= FLAG) && fits(emptyBoard(), cellsOf(kindAt(3, p.n), p))));
const wall: Piece = { n: 0, x: -2, y: 5, r: 1 };
check('a turn against the wall is nudged in', cellsOf(I, wall).every(([x]) => x === 0) && turned(emptyBoard(), I, wall) !== null);

console.log('\nthe climber (§2.1)\n');
const stairs = board('...#....', '..##....', '.###...#');
check('steps up one', same(walk(stairs, [], { x: 0, y: 0 }, 1), 1, 1) && same(walk(stairs, [], { x: 1, y: 1 }, 1), 2, 2));
check('but not two', same(walk(stairs, [], { x: 4, y: 0 }, -1), 4, 0));
check('and falls any height', same(walk(stairs, [], { x: 3, y: 3 }, 1), 4, 0));
check('needs room above their head', same(walk(board('#.......', '.#......'), [], { x: 0, y: 0 }, 1), 0, 0));
check('and above the step', same(walk(board('.#......', '.#......'), [], { x: 0, y: 0 }, 1), 0, 0));
check('stays between the walls', same(walk(stairs, [], { x: 0, y: 0 }, -1), 0, 0));

console.log('\na piece on the climber (§2.2)\n');
const flatI: Piece = { n: 0, x: 0, y: 6, r: 0 };
const upI: Piece = { n: 0, x: 0, y: 6, r: 1 };
const col = cellsOf(I, upI)[0]![0];
const none = emptyBoard();
check('one block: hops on top', same(sweep(none, I, flatI, landing(none, I, flatI), { x: 1, y: 0 }), 1, 1));
check('two: squashed', sweep(none, O, { n: 0, x: 0, y: 6, r: 0 }, { n: 0, x: 0, y: 0, r: 0 }, { x: 1, y: 0 }) === null);
check('four: squashed', sweep(none, I, upI, landing(none, I, upI), { x: col, y: 0 }) === null);
check('beside: nothing', same(sweep(none, I, upI, landing(none, I, upI), { x: col + 1, y: 0 }), col + 1, 0));
check('rides one on the way down', same(sweep(none, I, { ...flatI, y: 2 }, { ...flatI, y: 1 }, { x: 1, y: 5 }), 1, 4));
check('no room to hop: squashed', sweep(board('..#.....', '........', '........'), I, { n: 0, x: 3, y: -2, r: 0 }, { n: 0, x: 0, y: -2, r: 0 }, { x: 2, y: 0 }) !== null && sweep(board('..#.....', '........'), I, { n: 0, x: 3, y: -2, r: 0 }, { n: 0, x: 0, y: -2, r: 0 }, { x: 2, y: 0 }) === null);

console.log('\nstuck, rows and pairs (§2.3, §2.4, §4)\n');
check('a deep well is', stuck(board('#.######', '#.######'), { x: 1, y: 0 }));
check('under a lid too', stuck(board('########', '........', '........').map((r, y) => (y === 2 ? '1'.repeat(COLS) : r)), { x: 1, y: 0 }));
check('open ground is not', !stuck(none, { x: 1, y: 0 }) && !stuck(stairs, { x: 0, y: 0 }));
const fell = without(board('.#......', '########', '#.......'), [1], { x: 3, y: 2 });
check('a row gone brings the climber down with the rest', fell.board[1] === '01000000' && fell.climber.y === 1);
check('out of a block that came down on them', same(surface(board('.#......', '.#......'), { x: 1, y: 0 }), 1, 2));
check('blocks above the flag are cut', heightOf(merged(none, I, { n: 0, x: 0, y: FLAG - 2, r: 1 }).board) === FLAG);
check('a full row is seen', JSON.stringify(merged(board('####....'), I, { n: 0, x: 4, y: -2, r: 0 }).full) === '[0]');
for (const n of [2, 4, 6, 8]) {
  const ids = Array.from({ length: n }, (_, i) => i);
  const seen = new Set(Array.from({ length: n - 1 }, (_, turn) => duosOf(ids, turn)).flat().map((p) => [...p].sort().join()));
  check(`${n} players: everybody paired, and with everybody in turn`, duosOf(ids, 0)[0]!.join() === '0,1' && ids.every((_, turn) => new Set(duosOf(ids, turn).flat()).size === n) && seen.size === (n * (n - 1)) / 2, [...seen]);
}
check('a wild turn is the first', normaliseTurn({ turn: -3 }) === 0 && normaliseTurn(null) === 0 && normaliseTurn({ turn: 4 }) === 4);

console.log('\nthe referee (§6–§8)\n');
type World = { ctx: Ctx; sent: ServerMessage[]; pass: (ms: number) => Promise<void>; here: string[]; s: () => Climb };
function world(ids: string[]): World {
  let now = 1_000_000;
  let stored: string | null = null;
  let r = 7;
  const w = { here: [...ids] };
  const sent: ServerMessage[] = [];
  const keep = (m: ServerMessage): void => void sent.push(JSON.parse(JSON.stringify(m)) as ServerMessage);
  const ctx: Ctx = {
    now: () => now, random: () => (r = (r * 16807) % 2147483647) / 2147483647, nextSeq: () => 1, broadcast: keep, send: (_, m) => keep(m),
    load: async () => (stored === null ? null : (JSON.parse(stored) as Climb)), save: async (s) => void (stored = JSON.stringify(s)),
    setAlarm: async () => {}, connected: async () => w.here, live: { s: null },
  };
  return {
    ctx, sent, s: () => ctx.live.s!,
    get here() { return w.here; }, set here(v) { w.here = v; },
    pass: async (ms) => { for (const end = now + ms; now < end;) { now = Math.min(end, Math.max(now + 1, nextDeadline(ctx.live.s!))); await tick(ctx); } },
  };
}
const whys = (w: World): string[] => w.sent.flatMap((m) => (m.t === 'climb-board' ? m.d.why.map((q) => `${m.d.duo}${q.what}`) : []));
const drop = async (w: World, i: number, x: number, r = 0): Promise<void> => {
  const d = w.s().duos[i]!;
  const p = landing(d.board, kindAt(w.s().seed, d.piece.n), { ...d.piece, x, r });
  await onPiece(w.ctx, builderOf(d), { roundId: 1, rev: d.rev, ...p, lock: true });
};
/** A duo whose next piece is of that kind. */
const deal = (w: World, i: number, kind: number): void => {
  let n = 0;
  while (kindAt(w.s().seed, n) !== kind) n++;
  w.s().duos[i]!.piece = spawn(w.s().seed, n);
};
const fresh = async (ids = ['a', 'b', 'c', 'd']): Promise<World> => {
  const w = world(ids);
  await startClimb(w.ctx, 1, ids, false, { turn: 0 });
  await w.pass(CLIMB_COUNTDOWN_MS);
  return w;
};
check('an odd number does not start, unless testing', !(await startClimb(world([]).ctx, 1, ['a', 'b', 'c'], false, null)) && !(await startClimb(world([]).ctx, 1, ['a'], false, null)) && (await startClimb(world([]).ctx, 1, ['a'], true, null)));

let w = await fresh();
let d = w.s().duos[0]!;
await onStep(w.ctx, 'a', 1, 1, -1);
await onStep(w.ctx, 'b', 9, 1, -1);
check('the builder does not walk, nor another round', d.climber.x === COLS - 1);
await onStep(w.ctx, 'b', 1, 1, -1);
await onStep(w.ctx, 'b', 1, 1, -1);
check('the climber does, each step once', d.climber.x === COLS - 2 && d.k === 1);
await onPiece(w.ctx, 'b', { roundId: 1, rev: d.rev, ...d.piece, y: 9, lock: false });
check('and does not move the piece', d.piece.y > 9);
await onPiece(w.ctx, 'a', { roundId: 1, rev: d.rev, ...d.piece, y: 9, lock: true });
check('a piece cannot settle in mid-air', heightOf(d.board) === 0 && d.piece.n === 0);

w = await fresh();
d = w.s().duos[0]!;
deal(w, 0, O);
d.board = board('..####..', '..####..', '######..');
d.climber = { x: 0, y: 1 };
const nWas = d.piece.n;
await drop(w, 0, 0);
check('squashed: the piece and the row are destroyed', d.piece.n === nWas + 1 && d.board[1] === '00111100' && d.board[2] === '00000000' && d.downUntil > 0, d);
await onStep(w.ctx, 'b', 1, 5, 1);
check('no moving meanwhile', d.climber.x === 0);
await w.pass(DOWN_MS - 1);
check('for one second', d.downUntil > 0);
await w.pass(1);
check('then back in the same place', d.downUntil === 0 && same(d.climber, 0, 1), d.climber);
await onFree(w.ctx, 'b', 1);
check('only the builder frees', d.downUntil === 0);
await onFree(w.ctx, 'a', 1);
check('at the price of a row', d.downUntil > 0 && heightOf(d.board) === 1);

w = await fresh();
d = w.s().duos[0]!;
const e = w.s().duos[1]!;
e.board = board('#.......', '#.......', '#.......', '#.......');
deal(w, 0, O);
d.board = board('######..');
d.climber = { x: 0, y: 1 };
await drop(w, 0, 6);
check('one line costs its duo a row, and nobody else', heightOf(d.board) === 1 && same(d.climber, 0, 0) && e.hits.length === 0, d);
deal(w, 0, O);
d.board = board('######..', '######..');
await drop(w, 0, 6);
check('two at once warn the others of as many', heightOf(d.board) === 0 && e.hits.length === 1 && e.hits[0]!.rows.length === 2 && heightOf(e.board) === 4);
await w.pass(WARN_MS);
check('and take them a second later', heightOf(e.board) === 2 && whys(w).includes('1attack'));

w = await fresh();
d = w.s().duos[0]!;
d.board = emptyBoard().map((_, y) => (y < HALF ? '10000000' : '00000000')) as Board;
d.board[HALF - 2] = '11000000';
for (let y = 0; y < HALF - 2; y++) d.board[y] = '11000000';
d.climber = { x: 1, y: HALF - 1 };
await onStep(w.ctx, 'b', 1, 1, -1);
check('halfway up they swap', d.swapped && builderOf(d) === 'b' && climberOf(d) === 'a' && whys(w).includes('0swap'), d);
await onStep(w.ctx, 'a', 1, 2, 1);
check('and wait for the turn to end', same(d.climber, 0, HALF));
await w.pass(SWAP_MS);
await onStep(w.ctx, 'b', 1, 3, 1);
check('the first climber climbs no more', same(d.climber, 0, HALF));
for (let y = HALF; y < FLAG; y++) d.board[y] = y === FLAG - 1 ? '01000000' : '11000000';
d.climber = { x: 0, y: FLAG - 1 };
await onStep(w.ctx, 'a', 1, 4, 1);
check('level with the flag wins', w.s().phase === 'done' && w.s().winners.join() === '0');

w = await fresh();
w.here = ['a', 'b', 'c'];
await onPresence(w.ctx);
await w.pass(CLIMB_GONE_MS / 2);
w.here = ['a', 'b', 'c', 'd'];
await onPresence(w.ctx);
await w.pass(CLIMB_GONE_MS);
check('back in time, the duo plays on', !w.s().duos[1]!.out);
w.here = ['a', 'b', 'c'];
await onPresence(w.ctx);
await w.pass(CLIMB_GONE_MS);
check('too late, it is out and the others go on', w.s().duos[1]!.out && w.s().phase === 'playing');
w.ctx.live.s = null;
await tick(w.ctx);
check('a room put to sleep goes on from its last write', w.ctx.live.s !== null);
w = await fresh();
w.s().duos[1]!.best = 3;
await w.pass(CLIMB_ROUND_MS);
check('out of time, the highest wins', w.s().phase === 'done' && w.s().winners.join() === '1');

console.log('\nsimulated duos (§2)\n');
/** Everywhere the climber can walk to. */
function reach(b: Board, c: Climber): Map<string, Climber[]> {
  const from = new Map<string, Climber[]>([[`${c.x},${c.y}`, []]]);
  const open = [c];
  for (let at = open.shift(); at; at = open.shift()) for (const dir of [-1, 1] as const) {
    const to = walk(b, [], at, dir);
    if (!from.has(`${to.x},${to.y}`)) {
      from.set(`${to.x},${to.y}`, [...from.get(`${at.x},${at.y}`)!, { x: dir, y: 0 }]);
      open.push(to);
    }
  }
  return from;
}
const topOf = (b: Board, c: Climber): number => Math.max(...[...reach(b, c).keys()].map((k) => Number(k.split(',')[1])));
/** A builder who looks one piece ahead, with `slips` pieces in ten dropped anywhere. */
async function play(seed: number, slips: number): Promise<{ pieces: number; squashed: number; freed: number; done: boolean }> {
  const g = await fresh(['a', 'b']);
  g.s().seed = seed;
  g.s().duos[0]!.piece = spawn(seed, 0);
  let k = 0;
  let r = seed;
  const rnd = (): number => (r = (r * 16807) % 2147483647) / 2147483647;
  let freed = 0;
  let turns = 0;
  for (; turns < 400 && g.s().phase === 'playing'; turns++) {
    const q = g.s().duos[0]!;
    if (stuck(q.board, q.climber)) {
      freed++;
      await onFree(g.ctx, builderOf(q), 1);
      await g.pass(DOWN_MS);
    }
    const kind = kindAt(seed, q.piece.n);
    const spots: { x: number; r: number; worth: number }[] = [];
    for (let turn = 0; turn < 4; turn++) for (let x = -2; x < COLS; x++) {
      const p = { ...q.piece, x, r: turn };
      if (!fits(q.board, cellsOf(kind, p))) continue;
      const to = landing(q.board, kind, p);
      const met = sweep(q.board, kind, p, to, q.climber);
      const { board: b, full } = merged(q.board, kind, to);
      const nb = without(b, full, met ?? q.climber);
      const c = settle(nb.board, [], nb.climber);
      const holes = nb.board.reduce((sum, _, y) => sum + Array.from({ length: COLS }, (_u, cx) => Number(!blockAt(nb.board, cx, y) && blockAt(nb.board, cx, y + 1))).reduce((a, v) => a + v, 0), 0);
      spots.push({ x, r: turn, worth: met ? topOf(nb.board, c) * 10 - Math.max(0, heightOf(nb.board) - topOf(nb.board, c) - 1) * 2 - holes - full.length * 4 + rnd() : -999 });
    }
    const pick = rnd() * 10 < slips ? spots[Math.floor(rnd() * spots.length)]! : spots.reduce((a, b) => (b.worth > a.worth ? b : a));
    await drop(g, 0, pick.x, pick.r);
    await g.pass(DOWN_MS);
    if (g.s().phase !== 'playing') break;
    const paths = reach(q.board, q.climber);
    const [, steps] = [...paths.entries()].reduce((a, b) => (Number(b[0].split(',')[1]) > Number(a[0].split(',')[1]) ? b : a));
    for (const st of steps) await onStep(g.ctx, climberOf(q), 1, ++k, st.x);
    if (q.swapUntil > g.ctx.now()) await g.pass(SWAP_MS);
  }
  return { pieces: g.s().duos[0]!.piece.n, squashed: whys(g).filter((x) => x === '0squash').length, freed, done: g.s().phase === 'done' && g.s().winners.length === 1 && g.s().duos[0]!.best >= FLAG };
}
for (const slips of [0, 3]) {
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => play(i * 7919 + 11, slips)));
  check(`12 duos ${slips ? 'that drop three pieces in ten anywhere' : 'that aim well'} reach the flag`, all.every((a) => a.done), all);
  const mid = all.map((a) => a.pieces).sort((a, b) => a - b);
  console.log(`  (pieces ${mid[0]}–${mid[11]}, middle ${mid[6]}; squashed ${all.reduce((n, a) => n + a.squashed, 0)}, freed ${all.reduce((n, a) => n + a.freed, 0)})`);
}

console.log(failures === 0 ? `\nall passed (${checks} checks)` : '');
if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
