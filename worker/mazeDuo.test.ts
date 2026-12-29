import { MAZE_COUNTDOWN_MS, MAZE_GONE_MS, MAZE_LAST_MS, MAZE_ROUND_MS, type MazeDuo, type MazeSide, type ServerMessage } from '../shared/protocol';
import {
  BULK, CELLS, EXIT, FIRST_BONUS, GIRTH, LIGHT, MONSTER_HP, PACE, SIDE, START, STRIKE_FIRST_MS, STRIKE_MS, cellAt, clear, crews, facing, haunted, mazeOf, middle, normaliseSetup, shows, steps, walk, wayLeft, waysFrom, whereIs,
  type Kind, type Spot,
} from '../shared/mazeDuo';
import { nextDeadline, onAt, onHit, onLight, onPresence, onSeen, show, startMaze, tick, victors, type Ctx, type Maze } from './mazeDuo';

/** Maze Duo: the maze, what is in it, and the referee. Spec: docs/specs/games/maze-duo.md §2, §6–§8 */

let checks = 0;
let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}
const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);

console.log('\nthe maze (§2.1)\n');
const many = Array.from({ length: 200 }, (_, i) => mazeOf(1 + i * 7919));
const all = (ok: (m: (typeof many)[number]) => boolean): boolean => many.every(ok);
const cellsOf = (m: (typeof many)[number], ...kinds: Kind[]): Set<number> => new Set(m.things.filter((t) => kinds.includes(t.kind)).map(cellAt));
check('the same for one seed', JSON.stringify(mazeOf(5)) === JSON.stringify(mazeOf(5)) && JSON.stringify(mazeOf(5)) !== JSON.stringify(mazeOf(6)));
check('every wall is the same from both sides', all((m) => Array.from({ length: CELLS }, (_, c) => c).every((c) => waysFrom(m.grid, c).every((n) => n >= 0 && waysFrom(m.grid, n).includes(c)))));
check('the exit can be reached without a trap', all((m) => steps(m.grid, START, cellsOf(m, 'spikes', 'trap'))[EXIT]! > 0));
check('no trapdoor bars the way to anything', all((m) => {
  const shut = cellsOf(m, 'trap');
  return steps(m.grid, START, shut).every((far, c) => far >= 0 || shut.has(c));
}));
check('a monster on the shortest way out', all((m) => {
  const shut = cellsOf(m, 'spikes', 'trap');
  const [from, to] = [steps(m.grid, START, shut), steps(m.grid, EXIT, shut)];
  return [...cellsOf(m, 'monster')].some((c) => from[c]! >= 0 && from[c]! + to[c]! === from[EXIT]);
}));
check('nothing at the start, nor at the exit', all((m) => m.things.every((t) => cellAt(t) !== EXIT && steps(m.grid, START)[cellAt(t)]! > 1)));
check('one thing a cell, ghosts aside', all((m) => new Set(m.things.filter((t) => !t.to).map(cellAt)).size === m.things.filter((t) => !t.to).length));
check('the exit is no way through', all((m) => waysFrom(m.grid, EXIT).length === 1));
check('a ghost haunts one straight corridor', all((m) => m.things.filter((t) => t.to).every((t) => clear(m.grid, t, t.to!) && (t.x === t.to!.x || t.y === t.to!.y))));
const ghost = many[0]!.things.find((t) => t.to)!;
check('from end to end, and back', apart(whereIs(ghost, 0), ghost) === 0 && Array.from({ length: 300 }, (_, i) => apart(whereIs(ghost, i * 100), ghost.to!)).some((d) => d < 0.1) && Array.from({ length: 300 }, (_, i) => apart(whereIs(ghost, i * 100), whereIs(ghost, i * 100 + 100))).every((d) => d < 0.12));

console.log('\nwalking (§2)\n');
check('never through a wall, however pushed', many.slice(0, 40).every((m, k) => {
  let p: Spot = middle(START);
  const monsters = m.things.filter((t) => t.kind === 'monster');
  for (let i = 0; i < 1500; i++) {
    const a = Math.sin(i * 0.013 * (k + 1)) * 7 + i * 0.004;
    const q = walk(m.grid, p, Math.sin(a) * 0.17, -Math.cos(a) * 0.17, monsters);
    const [fx, fy] = [q.x % 1, q.y % 1];
    const cell = cellAt(q);
    const free = (dx: number, dy: number): boolean => waysFrom(m.grid, cell).includes(cell + dx + dy * SIDE);
    if (!clear(m.grid, p, q) || (fx < GIRTH - 1e-6 && !free(-1, 0)) || (fx > 1 - GIRTH + 1e-6 && !free(1, 0)) || (fy < GIRTH - 1e-6 && !free(0, -1)) || (fy > 1 - GIRTH + 1e-6 && !free(0, 1)) || monsters.some((t) => apart(t, q) < BULK - 0.03)) return false;
    p = q;
  }
  return true;
}));
const m0 = many[0]!;
const open = waysFrom(m0.grid, START)[0]!;
check('the start looks down its corridor', cellAt({ x: middle(START).x + Math.sin(facing(m0.grid, START)), y: middle(START).y - Math.cos(facing(m0.grid, START)) }) === open);
check('the way left is counted in cells', wayLeft(m0.grid, middle(EXIT)) === 0 && wayLeft(m0.grid, middle(START)) === steps(m0.grid, START)[EXIT]);

console.log('\nthe light (§2.2)\n');
const hall = many.flatMap((m) => m.things.filter((t) => t.to && apart(t, t.to) >= 3).map((t) => ({ grid: m.grid, a: t as Spot, b: { x: t.x + Math.sign(t.to!.x - t.x) * 3, y: t.y + Math.sign(t.to!.y - t.y) * 3 } })))[0]!;
check('nothing shows far off in the dark', !shows(hall.grid, hall.a, hall.b, null));
check('it does by the light', shows(hall.grid, hall.a, hall.b, { ...hall.b, up: false }) && LIGHT > 3);
check('not while that is in the sky', !shows(hall.grid, hall.a, hall.b, { ...hall.b, up: true }));
const shut = Array.from({ length: CELLS - 1 }, (_, c) => c).find((c) => c % SIDE < SIDE - 1 && !waysFrom(m0.grid, c).includes(c + 1))!;
check('nor through a wall', !shows(m0.grid, middle(shut), middle(shut + 1), { ...middle(shut), up: false }));

console.log('\nduos (§2)\n');
check('Lost first, Master once swapped', JSON.stringify(crews(['a', 'b', 'c', 'd'], { turn: 0, swapped: false })) === '[["a","b"],["d","c"]]' && JSON.stringify(crews(['a', 'b'], { turn: 0, swapped: true })) === '[["b","a"]]');
check('wild options are the first', JSON.stringify(normaliseSetup({ turn: -2, swapped: 'yes' })) === '{"turn":0,"swapped":false}' && normaliseSetup(null).turn === 0 && normaliseSetup({ swapped: true }).swapped);
check('a ghost takes half and leaves one', [0, 1, 2, 3, 8, 9].map(haunted).join() === '0,1,1,2,4,5');
const duo = (score: number, outAt: number | null, way = 0, left = false): MazeDuo => ({ ids: ['x', 'y'], score, outAt, way, left });
check('most coins among those out', victors([duo(9, null, 1), duo(3, 100), duo(5, 200)]).join() === '2');
check('equal: the first out', victors([duo(5, 200), duo(5, 100)]).join() === '1');
check('nobody out: the nearest, or both', victors([duo(5, null, 4), duo(0, null, 2)]).join() === '1' && victors([duo(5, null, 2), duo(0, null, 2)]).join() === '0,1');
check('those who left win nothing', victors([duo(9, 50, 0, true), duo(0, null, 8)]).join() === '1');
check('one duo alone has to get out', victors([duo(5, null, 3)]).length === 0 && victors([duo(0, 10)]).join() === '0');

console.log('\nthe referee (§6–§8)\n');
type Sent = { to: string; m: ServerMessage };
type World = { ctx: Ctx; sent: Sent[]; pass: (ms: number) => Promise<void>; here: string[]; s: () => Maze; at: (id: string, p: Spot) => Promise<void>; go: (id: string, to: Spot) => Promise<void>; last: (to: string) => { side: MazeSide; things: { id: number; kind: Kind }[]; why: { what: string; id: number }[] } };
function world(ids: string[]): World {
  let now = 1_000_000;
  let stored: string | null = null;
  const sent: Sent[] = [];
  const keep = (to: string, m: ServerMessage): void => void sent.push({ to, m: JSON.parse(JSON.stringify(m)) as ServerMessage });
  const w = { here: [...ids] };
  const ctx: Ctx = {
    now: () => now, random: () => 0.37, nextSeq: () => sent.length + 1, broadcast: (m) => keep('*', m), send: keep,
    load: async () => (stored === null ? null : (JSON.parse(stored) as Maze)),
    save: async (s) => void (stored = JSON.stringify(s)),
    setAlarm: async () => {}, connected: async () => w.here, live: { s: null, things: [] },
  };
  const s = (): Maze => ctx.live.s!;
  const seat = (id: string) => s().sides[s().duos.findIndex((d) => d.ids.includes(id))]!;
  const at = (id: string, p: Spot): Promise<void> => onAt(ctx, id, { roundId: 1, back: seat(id).back, x: p.x, y: p.y, a: 1 });
  const pass = async (ms: number): Promise<void> => {
    now += ms;
    await tick(ctx);
  };
  return {
    ...w, ctx, sent, s, at, pass,
    get here() { return w.here; },
    set here(v) { w.here = v; },
    /** On foot from cell to cell, at an honest pace. */
    async go(id, to) {
      const v = seat(id);
      const { back } = v;
      while (apart(v.at, to) > 0.01 && v.back === back && s().phase === 'playing' && s().duos.find((d) => d.ids.includes(id))!.outAt === null) {
        const far = steps(s().grid, cellAt(to));
        const here = cellAt(v.at);
        const next = here === cellAt(to) ? to : middle(waysFrom(s().grid, here).find((n) => far[n] === far[here]! - 1)!);
        const d = apart(v.at, next);
        const k = Math.min(1, (PACE / 8) / (d || 1));
        const p = { x: v.at.x + (next.x - v.at.x) * k, y: v.at.y + (next.y - v.at.y) * k };
        await pass(125);
        await at(id, p);
        if (v.back !== back) throw new Error('refused on foot');
      }
    },
    last: (to) => [...sent].reverse().find((q) => q.to === to && q.m.t === 'maze-duo')!.m.d as never,
  };
}
async function begun(ids: string[], options: unknown = {}): Promise<World> {
  const w = world(ids);
  if (!(await startMaze(w.ctx, 1, ids, false, options))) throw new Error('not started');
  await onPresence(w.ctx);
  await w.pass(MAZE_COUNTDOWN_MS + 1);
  return w;
}
/** Set Lost down somewhere, as if they had walked. */
const drop = (w: World, i: number, p: Spot): void => void (w.s().sides[i]!.at = { ...p, a: 0 });
const thing = (w: World, kind: Kind, k = 0) => w.ctx.live.things.filter((t) => t.kind === kind)[k]!;

{
  const w = world(['a', 'b', 'c']);
  check('an odd number does not start', !(await startMaze(w.ctx, 1, ['a', 'b', 'c'], false, {})) && (await startMaze(w.ctx, 1, ['a'], true, {})));
}
{
  const w = await begun(['a', 'b']);
  check('Lost has the whole maze, Master nothing yet', w.last('a').things.length === w.ctx.live.things.length && w.last('b').things.length === 0);
  check('and the seed is told to nobody', !JSON.stringify(w.sent).includes('seed'));
  const coin = thing(w, 'coin');
  await onSeen(w.ctx, 'b', { roundId: 1, ids: [coin.id] });
  check('Master cannot say what is seen', w.s().sides[0]!.met.length === 0);
  drop(w, 0, coin);
  onSeen(w.ctx, 'a', { roundId: 1, ids: [coin.id, 999] });
  check('what Lost sees, Master gets on the map', w.last('b').things.map((t) => t.id).join() === String(coin.id));
  await w.at('a', coin);
  check('a coin is picked up once', w.s().sides[0]!.coins === 1 && w.last('b').side.gone.includes(coin.id));
  await w.pass(200);
  await w.at('a', coin);
  check('and only once', w.s().sides[0]!.coins === 1);
  onLight(w.ctx, 'a', { roundId: 1, x: 3.2, y: 3.8, up: false });
  check('Lost has no hand on the light', apart(w.s().sides[0]!.light, middle(START)) === 1);
  onLight(w.ctx, 'b', { roundId: 1, x: 3.2, y: 3.8, up: true });
  const { up } = w.s().sides[0]!.light;
  onLight(w.ctx, 'b', { roundId: 1, x: 3.2, y: 3.8, up: false });
  const lit = w.sent.filter((q) => q.m.t === 'maze-lit');
  check('Master carries it, then sets it in the middle of a cell', up && lit.length === 2 && lit.every((q) => q.to === 'a') && JSON.stringify(w.s().sides[0]!.light) === '{"x":3.5,"y":3.5,"up":false}');
  onLight(w.ctx, 'b', { roundId: 1, x: NaN, y: 40, up: false });
  check('never out of the maze', w.s().sides[0]!.light.x === 3.5);
}
{
  const w = await begun(['a', 'b']);
  const v = w.s().sides[0]!;
  const spikes = thing(w, 'spikes');
  v.coins = 2;
  drop(w, 0, spikes);
  await w.at('a', spikes);
  check('spikes cost a coin', v.coins === 1 && v.back === 0 && w.last('b').things.some((t) => t.id === spikes.id));
  await w.pass(500);
  await w.at('a', spikes);
  check('and nothing more for a moment', v.coins === 1);
  v.coins = 0;
  await w.pass(1200);
  await w.at('a', spikes);
  check('with none left, back to the start', v.back === 1 && cellAt(v.at) === START && w.last('a').why.some((q) => q.what === 'back'));
  await onAt(w.ctx, 'a', { roundId: 1, back: 0, x: spikes.x, y: spikes.y, a: 0 });
  check('what was sent before that is void', cellAt(v.at) === START && v.back === 1);
  await w.pass(2000);
  v.coins = 4;
  const trap = thing(w, 'trap');
  drop(w, 0, trap);
  await w.at('a', trap);
  check('a trapdoor sends back, coins kept', v.coins === 4 && v.back === 2 && cellAt(v.at) === START);
  await w.pass(2000);
  const g = thing(w, 'ghost');
  const there = whereIs(g, w.ctx.now() - w.s().startsAt);
  v.coins = 9;
  drop(w, 0, there);
  await w.at('a', there);
  check('a ghost takes half', v.coins === 5 && v.back === 2);
}
{
  const w = await begun(['a', 'b']);
  const v = w.s().sides[0]!;
  const monster = thing(w, 'monster');
  const beside = middle(waysFrom(w.s().grid, cellAt(monster)).find((c) => !w.ctx.live.things.some((t) => cellAt(t) === c))!);
  v.coins = 2;
  onHit(w.ctx, 'a', { roundId: 1, id: monster.id, n: 3 });
  check('no hitting a monster from afar', v.hp[monster.id] === undefined);
  drop(w, 0, beside);
  await w.at('a', beside);
  check('nothing at first', v.coins === 2 && v.met.includes(monster.id));
  await w.pass(STRIKE_FIRST_MS);
  await w.at('a', beside);
  await w.pass(STRIKE_MS - 100);
  await w.at('a', beside);
  const once = v.coins;
  await w.pass(100);
  await w.at('a', beside);
  check('then it hits every two seconds', once === 1 && v.coins === 0, [once, v.coins]);
  onHit(w.ctx, 'a', { roundId: 1, id: monster.id, n: 4 });
  onHit(w.ctx, 'b', { roundId: 1, id: monster.id, n: 5 });
  check('both hurt it', v.hp[monster.id] === MONSTER_HP - 9 && w.last('b').side.hp[monster.id] === 1);
  await w.at('a', { ...monster });
  check('nobody walks through it', cellAt(v.at) === cellAt(beside) && w.last('a').why[0]?.what === 'snap');
  onHit(w.ctx, 'b', { roundId: 1, id: monster.id, n: 1 });
  check('beaten, it is gone', v.gone.includes(monster.id) && w.last('b').why[0]?.what === 'dead');
  await w.pass(3000);
  await w.at('a', beside);
  check('and hits no more', !w.last('a').why.some((q) => q.what === 'strike') && cellAt(v.at) === cellAt(beside));
  const other = thing(w, 'monster', 1);
  drop(w, 0, middle(waysFrom(w.s().grid, cellAt(other))[0]!));
  onSeen(w.ctx, 'a', { roundId: 1, ids: [other.id] });
  onHit(w.ctx, 'a', { roundId: 1, id: other.id, n: 50 });
  await w.pass(100);
  onHit(w.ctx, 'a', { roundId: 1, id: other.id, n: 50 });
  check('twelve taps a second at most', v.gone.includes(other.id) && v.taps[0]!.n < 4);
}
{
  const w = await begun(['a', 'b']);
  const v = w.s().sides[0]!;
  await w.at('a', middle(EXIT));
  check('no leap to the exit', cellAt(v.at) === START && v.back === 1 && w.s().duos[0]!.outAt === null);
  const { grid } = w.s();
  const walled = [START + 1, START - SIDE].find((c) => !waysFrom(grid, START).includes(c));
  await w.pass(3000);
  if (walled !== undefined) await w.at('a', middle(walled));
  check('nor through a wall', cellAt(v.at) === START);
  const told = w.sent.filter((q) => q.m.t === 'maze-lost').length;
  for (let i = 0; i < 40; i++) {
    await w.pass(125);
    await w.at('a', middle(START));
  }
  const now = w.sent.filter((q) => q.m.t === 'maze-lost');
  check('Master hears where Lost is twice a second', now.length - told === 10 && now.every((q) => q.to === 'b'), now.length - told);
}
{
  const w = await begun(['a', 'b', 'c', 'd']);
  w.ctx.live.things.length = 0;
  w.s().sides[0]!.coins = 3;
  w.s().sides[1]!.coins = 9;
  await w.go('a', middle(EXIT));
  const [one, two] = w.s().duos;
  check('walked to the exit', one!.outAt !== null && one!.score === 3 + FIRST_BONUS, one);
  check('which leaves the others half a minute', w.s().endsAt - w.ctx.now() === MAZE_LAST_MS && w.s().phase === 'playing');
  drop(w, 1, middle(waysFrom(w.s().grid, EXIT)[0]!));
  await w.go('d', middle(EXIT));
  check('all out ends it, and coins win', w.s().phase === 'done' && two!.score === 9 && w.s().winners.join() === '1', w.s().winners);
  check('the round is written down', (await w.ctx.load())?.phase === 'done');
}
{
  const w = await begun(['a', 'b', 'c', 'd'], { swapped: true });
  check('swapped, the other is lost', w.s().duos[0]!.ids.join() === 'b,a');
  w.here = ['a', 'b', 'c', 'e'];
  await onPresence(w.ctx);
  await show(w.ctx, 'e');
  check('a newcomer watches the first duo, as Master does', w.last('e').things.length === 0 && w.s().watchers.join() === 'e');
  await w.pass(MAZE_GONE_MS + 1);
  check('a duo short of a player for ten seconds is out', w.s().duos[1]!.left && w.s().phase === 'playing');
  w.ctx.live.s = null;
  await w.pass(5001);
  check('taken up again after a sleep', w.s().phase === 'playing' && w.ctx.live.things.length > 0);
  await w.pass(MAZE_ROUND_MS);
  check('five minutes at most', w.s().phase === 'done' && w.s().winners.join() === '0' && nextDeadline(w.s()) === Infinity);
}

console.log(`\n${checks - failures}/${checks} checks passed\n`);
if (failures > 0) throw new Error(`${failures} failed`);
