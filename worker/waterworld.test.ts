import { WATER_COUNTDOWN_MS, WATER_SYNC_MS, type ServerMessage } from '../shared/protocol';
import { WATER_LIVES, WATER_ROUND_MS, type SeaChart, type SeaChunk } from '../shared/waterworld';
import { newWatch, nextDeadline, onAt, onDrown, onLook, onMap, onPlayerGone, onTake, startWaterworld, tick, type Ctx, type Waterworld } from './waterworld';

/** Waterworld's referee. Spec: docs/specs/games/waterworld.md §6–§8 */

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
  let stored: Waterworld | null = null;
  let present = ['a', 'b'];
  let up = true;
  const chart: SeaChart = { islets: 0, pearls: 0, chests: 0, far: 0, lights: [[100, 0]], tiles: [[0, 0, 3]], ends: 0 };
  const changed: SeaChunk[] = [];
  const treasure = new Map<string, 0 | 1>([['2,0', 0], ['3,0', 1]]);
  const drowned: unknown[] = [];
  const sent: ServerMessage[] = [];
  const told: [string, ServerMessage][] = [];
  const asked: unknown[] = [];
  const ok = <T,>(v: T): Promise<T> => (up ? Promise.resolve(v) : Promise.reject(new Error('down')));
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    sendTo: (id, m) => void told.push([id, m]),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Waterworld) : null),
    save: async (s) => void (stored = JSON.parse(JSON.stringify(s)) as Waterworld),
    setAlarm: async () => {},
    connected: async () => present,
    maker: async (id) => (id === 'a' ? { avatar: '🦊', name: 'Vix' } : null),
    sea: () => ({
      chart: () => ok(chart),
      look: (l) => { asked.push(l); return ok(changed); },
      take: (x, y) => { const k = treasure.get(`${x},${y}`); treasure.delete(`${x},${y}`); return ok(k ?? null); },
      drown: (x, y, maker) => { drowned.push([x, y, maker]); return ok(maker ? [x, y, maker.avatar, maker.name] : [x, y]); },
    }),
    watch: newWatch(),
  };
  return { ctx, sent, told, asked, drowned, changed, s: () => stored as Waterworld, at: (t: number) => void (clock = (stored as Waterworld).startsAt + t), gone: (id: string) => void (present = present.filter((p) => p !== id)), down: () => void (up = false) };
}
const start = async (h: ReturnType<typeof harness>, o: unknown = { start: 'home' }, ids = ['a', 'b']) => startWaterworld(h.ctx, 1, ids, false, o);

console.log('\nstarting (§2)');
let h = harness();
await start(h);
check('five lives, a countdown, 90 s', h.s().lives.a === WATER_LIVES && h.s().endsAt - h.s().startsAt === WATER_ROUND_MS && h.s().startsAt === 1_000_000 + WATER_COUNTDOWN_MS);
check('from home when asked', h.s().start.join() === '0,0');
await start(h, { start: 'auto' });
check('from the emptiest waters otherwise', h.s().start.join() === '100,0');
await start(h, { start: [100, 0] });
check('from a lighthouse', h.s().start.join() === '100,0');
await start(h, { start: [55, 5] });
check('never from a place that is not one', h.s().start.join() === '100,0');
h.down();
await start(h, { start: 'auto' });
check('from home if the sea cannot be reached', h.s().start.join() === '0,0' && h.s().phase === 'playing');

console.log('\nswimming (§8)');
h = harness();
await start(h);
h.at(-10);
await onAt(h.ctx, 'a', 1, 0, 0);
check('nobody moves before the start', !h.sent.some((m) => m.t === 'water-at'));
h.at(500);
await onAt(h.ctx, 'a', 1, 3, 0);
await onAt(h.ctx, 'a', 1, 60, 0);
check('a move is relayed, a leap is not', h.sent.filter((m) => m.t === 'water-at').length === 1);
await onTake(h.ctx, 'a', 1, 2, 0);
await onTake(h.ctx, 'a', 1, 3, 0);
check('a pearl and a chest are counted', h.s().pearls.a === 1 && h.s().chests.a === 1);
await onTake(h.ctx, 'b', 1, 2, 0);
check('from nowhere near, nothing', h.s().pearls.b === 0 && h.told.length === 0);
await onAt(h.ctx, 'b', 1, 2, 0);
await onTake(h.ctx, 'b', 1, 2, 0);
check('too late: only that player is told', h.s().pearls.b === 0 && h.told.some(([id, m]) => id === 'b' && m.t === 'water-taken' && m.d.kind === null));

console.log('\ndrowning (§2)');
h.at(6000);
await onAt(h.ctx, 'a', 1, 20, 0);
await onDrown(h.ctx, 'a', 1, 20.4, 0, [4, 1]);
check('a life, an islet, how far', h.s().lives.a === WATER_LIVES - 1 && h.s().islets.a === 1 && h.s().far.a === 20 && JSON.stringify(h.drowned[0]) === JSON.stringify([20, 0, { avatar: '🦊', name: 'Vix' }]));
check('the next life starts from the last land stood on', h.s().back.a!.join() === '4,1' && h.s().back.b!.join() === '0,0');
await onDrown(h.ctx, 'a', 1, 400, 0, [300, 0]);
check('a lie about where: back to the last place known', h.s().far.a === 20 && JSON.stringify((h.drowned[1] as unknown[]).slice(0, 2)) === '[4,1]' && h.s().back.a!.join() === '4,1');
for (let i = 2; i < WATER_LIVES; i++) await onDrown(h.ctx, 'a', 1, 1, 0, [0, 0]);
check('out of lives, the round goes on for the other', h.s().lives.a === 0 && h.s().phase === 'playing');
await onDrown(h.ctx, 'a', 1, 1, 0, [0, 0]);
check('no life past the last', h.s().lives.a === 0 && h.drowned.length === WATER_LIVES);
for (let i = 0; i < WATER_LIVES; i++) await onDrown(h.ctx, 'b', 1, 1, 0, [0, 0]);
check('everybody out: the round ends, the richest wins', h.s().phase === 'done' && h.s().winner === 'a');

console.log('\nthe other rooms (§6)');
h = harness();
await start(h);
await onLook(h.ctx, 'a', 1, [[0, 0], [1, 0, 4], ['x', 1], [2]]);
check('junk in a look is dropped', JSON.stringify(h.asked[0]) === '[[0,0],[1,0,4]]');
h.changed.push({ cx: 0, cy: 0, v: 7, islets: [], lights: [], loot: [] });
h.at(WATER_SYNC_MS);
await tick(h.ctx);
check('what changed in view is sent to the room', h.sent.some((m) => m.t === 'water-chunks' && m.d.chunks[0]!.v === 7) && h.s().syncAt === h.s().startsAt + 2 * WATER_SYNC_MS);
h.at(2 * WATER_SYNC_MS);
await tick(h.ctx);
check('asked next with the version sent', JSON.stringify(h.asked[2]) === '[[0,0,7],[1,0,0]]', h.asked[2]);
await onMap(h.ctx, 'a');
check('the lobby gets the chart', h.told.some(([id, m]) => id === 'a' && m.t === 'water-map' && m.d.chart?.lights.length === 1));

console.log('\nending (§7)');
h.gone('b');
await onPlayerGone(h.ctx);
check('a player gone does not end it for the rest', h.s().phase === 'playing');
for (let i = 0; i < WATER_LIVES; i++) await onDrown(h.ctx, 'a', 1, 1, 0, [0, 0]);
check('nor hold it once the rest are out', h.s().phase === 'done');
h = harness();
await start(h, { mode: 'far', start: 'home' });
h.at(5000);
await onAt(h.ctx, 'b', 1, 15, 0);
await onDrown(h.ctx, 'b', 1, 15, 0, [0, 0]);
h.at(WATER_ROUND_MS);
await tick(h.ctx);
check('on the clock; in `far` the furthest wins', h.s().phase === 'done' && h.s().winner === 'b' && nextDeadline(h.s()) === Infinity);
h = harness();
await start(h);
h.down();
h.at(100);
await onDrown(h.ctx, 'a', 1, 1, 0, [0, 0]);
check('without the sea a life is still lost, and no islet left', h.s().lives.a === WATER_LIVES - 1 && h.s().islets.a === 0);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
