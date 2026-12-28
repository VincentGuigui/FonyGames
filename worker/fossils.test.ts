import { FOSSIL_SYNC_MS, type ServerMessage } from '../shared/protocol';
import { FLOOR_H, FOSSIL_LIVES, FOSSIL_ROUND_MS, TOWER_W, type Floor } from '../shared/fossils';
import { newWatch, nextDeadline, onAt, onLook, onMap, onPlayerGone, onSet, onUse, startFossils, tick, type Ctx, type Fossils } from './fossils';

/** Jump on Me's referee. Spec: docs/specs/games/jump-on-me.md §6–§8 */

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

function harness(top = 0) {
  let clock = 1_000_000;
  let seq = 0;
  let stored: Fossils | null = null;
  let present = ['a', 'b'];
  let up = true;
  const sent: ServerMessage[] = [];
  const told: [string, ServerMessage][] = [];
  const calls: unknown[][] = [];
  const floor: Floor = { n: top, v: 3, ledges: [], stones: [] };
  const ok = <T,>(v: T, ...call: unknown[]): Promise<T> => { calls.push(call); return up ? Promise.resolve(v) : Promise.reject(new Error('down')); };
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    sendTo: (id, m) => void told.push([id, m]),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Fossils) : null),
    save: async (s) => void (stored = JSON.parse(JSON.stringify(s)) as Fossils),
    setAlarm: async () => {},
    connected: async () => present,
    maker: async (id) => (id === 'a' ? { avatar: '🦊', name: 'Vix' } : null),
    tower: () => ({
      chart: () => ok({ top, stones: 4, ends: 0 }, 'chart'),
      look: (l) => ok([floor], 'look', l),
      set: (x, y, pose, maker) => ok(floor, 'set', x, y, pose, maker?.name ?? null),
      use: (n, id, maker) => ok(floor, 'use', n, id, maker?.name ?? null),
      open: (n) => ok(n, 'open', n),
    }),
    watch: newWatch(),
  };
  return { ctx, sent, told, calls, s: () => stored as Fossils, at: (t: number) => void (clock = (stored as Fossils).startsAt + t), gone: (id: string) => void (present = present.filter((p) => p !== id)), down: () => void (up = false) };
}
const last = (h: ReturnType<typeof harness>, name: string): unknown[] | undefined => h.calls.filter((c) => c[0] === name).at(-1);

console.log('\nstarting (§2.1)');
let h = harness(2);
await startFossils(h.ctx, 1, ['a', 'b'], false);
check('from the highest floor open, for 60 s', h.s().floor === 2 && h.s().heights.a === 2 * FLOOR_H && h.s().endsAt - h.s().startsAt === FOSSIL_ROUND_MS && h.s().lives.a === FOSSIL_LIVES);
h = harness(2);
h.down();
await startFossils(h.ctx, 1, ['a', 'b'], false);
check('from the ground if the tower cannot be reached', h.s().floor === 0);

console.log('\nclimbing (§8)');
h = harness();
await startFossils(h.ctx, 1, ['a', 'b'], false);
h.at(1000);
await onAt(h.ctx, 'a', 1, 5, 12);
await onAt(h.ctx, 'a', 1, 5, 80);
await onAt(h.ctx, 'a', 1, TOWER_W + 1, 12);
check('a climb is relayed, a leap or a wall crossed is not', h.sent.filter((m) => m.t === 'fossil-at').length === 1 && h.s().heights.a === 12);
h.at(2000);
await onAt(h.ctx, 'b', 1, 5, 13);
h.at(4000);
await onAt(h.ctx, 'a', 1, 5, FLOOR_H + 1);
await onAt(h.ctx, 'a', 1, 5, FLOOR_H + 2);
check('the first on the next floor opens it, once', h.calls.filter((c) => c[0] === 'open').length === 1 && last(h, 'open')?.[1] === 1);

console.log('\nturning to stone (§2)');
await onSet(h.ctx, 'a', 1, 5.04, FLOOR_H + 3, 'spring');
check('a life, a fossil, signed', h.s().lives.a === FOSSIL_LIVES - 1 && h.s().stones.a === 1 && JSON.stringify(last(h, 'set')) === JSON.stringify(['set', 5, FLOOR_H + 3, 'spring', 'Vix']), last(h, 'set'));
check('the best height held in memory is kept', h.s().heights.a === FLOOR_H + 3, h.s().heights);
check('the room sees the floor', h.sent.some((m) => m.t === 'fossil-floors'));
await onSet(h.ctx, 'a', 1, 5, 50, 'step');
check('set where one cannot be: a life, no fossil', h.s().lives.a === FOSSIL_LIVES - 2 && h.s().stones.a === 1);
await onSet(h.ctx, 'a', 1, 5, 2, 'statue');
check('no such pose, no such life', h.s().lives.a === FOSSIL_LIVES - 2);
await onUse(h.ctx, 'b', 1, 0, 7, false);
check('a springboard costs nothing', h.s().lives.b === FOSSIL_LIVES && JSON.stringify(last(h, 'use')) === '["use",0,7,null]');
await onUse(h.ctx, 'a', 1, 5, 8, true);
check('a trap floors away catches nobody', h.s().lives.a === FOSSIL_LIVES - 2);
await onUse(h.ctx, 'b', 1, 0, 8, true);
check('a trap costs a life', h.s().lives.b === FOSSIL_LIVES - 1 && last(h, 'use')?.[2] === 8);

console.log('\nthe other rooms (§6)');
await onLook(h.ctx, 'a', 1, [0, 1, -1, 'x', 99]);
check('junk in a look is dropped', JSON.stringify(last(h, 'look')) === '["look",[[0],[1]]]');
h.at(FOSSIL_SYNC_MS);
await tick(h.ctx);
check('asked again with the version sent', JSON.stringify(last(h, 'look')) === '["look",[[0,3]]]', last(h, 'look'));
await onMap(h.ctx, 'b');
check('the lobby gets the chart', h.told.some(([id, m]) => id === 'b' && m.t === 'fossil-map' && m.d.chart?.stones === 4));

console.log('\nending (§7)');
h.gone('b');
await onPlayerGone(h.ctx);
check('a player gone does not end it for the rest', h.s().phase === 'playing');
while ((h.s().lives.a ?? 0) > 0) await onSet(h.ctx, 'a', 1, 5, 2, 'step');
check('nor hold it once the rest are out; the highest wins', h.s().phase === 'done' && h.s().winner === 'a');
h = harness();
await startFossils(h.ctx, 1, ['a', 'b'], false);
h.at(1000);
await onAt(h.ctx, 'b', 1, 5, 10);
h.at(2000);
await onAt(h.ctx, 'a', 1, 5, 10);
h.at(3000);
await onAt(h.ctx, 'a', 1, 5, 12);
h.at(FOSSIL_ROUND_MS);
await tick(h.ctx);
check('on the clock, with the last heights counted', h.s().phase === 'done' && h.s().winner === 'a' && h.s().heights.a === 12 && nextDeadline(h.s()) === Infinity);
h = harness();
await startFossils(h.ctx, 1, ['a', 'b'], false);
h.at(1000);
await onAt(h.ctx, 'b', 1, 5, 10);
h.at(2000);
await onAt(h.ctx, 'a', 1, 5, 10);
h.at(FOSSIL_ROUND_MS);
await tick(h.ctx);
check('equal heights: the first there', h.s().winner === 'b');

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
