import { CHAIN_BEAT_MS, CHAIN_COUNTDOWN_MS, CHAIN_IDLE_MS, CHAIN_SAVE_MS, type ServerMessage } from '../shared/protocol';
import {
  CABLE_MAX, COINS_A_WEIGHT, CRUISE, DT, FLIGHT_FLOOR, FLIGHT_MIN, HZ, JUMP, arrived, bendOf, coinRest, flyerOf, heldBy, looksOf, takeOff, lineUp, lose, mapOf, newBody, placeOf, reach, step, wayThrough, weightOf,
  type Bonus, type Chain, type Map2, type Stick,
} from '../shared/chained';
import { newLive, onBeat, onBoom, onEmpty, onPresence, onStick, startChained, tick, type Chained, type Ctx } from './chained';

/** Chained Coop: the physics, the maps and the referee. Spec: docs/specs/games/chained-coop.md §2, §6 */

let checks = 0;
let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}
const st = (x: -1 | 0 | 1, up = false): Stick => ({ x, up });
const flat: Map2 = { platforms: [{ x: 0, y: 3, w: 60 }], coins: [], prizes: [], exit: 999 };
const run = (map: Map2, c: Chain, sticks: Stick[], secs: number): string[] => {
  const seen: string[] = [];
  for (let i = 0; i < secs * HZ; i++) seen.push(...step(map, c, sticks).map((e) => e.what));
  return seen;
};

console.log('\nweight and traction (§2.1)\n');
const pulled = (coins: number[], sticks: Stick[]): number => {
  const c: Chain = { tick: 0, bodies: coins.map((k, i) => ({ ...newBody(30 + i * 3, 3, 0), coins: k })) };
  run(flat, c, sticks, 3);
  const x = c.bodies[0]!.x;
  run(flat, c, sticks, 1);
  return c.bodies[0]!.x - x;
};
check('ten coins weigh one more player', weightOf([{ ...newBody(0, 0), coins: COINS_A_WEIGHT }], 0) === 2);
check('equals pulling against each other stay put', Math.abs(pulled([0, 0], [st(-1), st(1)])) < 0.1);
check('21 coins drag three with none', pulled([21, 0, 0, 0], [st(-1), st(1), st(1), st(1)]) < -0.1);
check('19 do not: those three win', pulled([19, 0, 0, 0], [st(-1), st(1), st(1), st(1)]) > 0);
check('Strength counts for all the others and one more', weightOf([{ ...newBody(0, 0), bonus: 'strength' }, { ...newBody(0, 0), coins: 10 }, newBody(0, 0)], 0) === 4);
check('two of them are equals', weightOf([{ ...newBody(0, 0), bonus: 'strength' }, { ...newBody(0, 0), bonus: 'strength' }], 0) === 2);

console.log('\nfalling and hanging (§2.1, §2.2)\n');
const ledge: Map2 = { ...flat, platforms: [{ x: 0, y: 3, w: 20 }] };
const drop = (coins: number[], sticks: Stick[] = [], secs = 6, bonus: (Bonus | null)[] = []): Chain => {
  const c: Chain = { tick: 0, bodies: coins.map((k, i) => ({ ...newBody(i === 0 ? 20.8 : 20 - i * 1.5, 3, i === 0 ? -1 : 0), coins: k, bonus: bonus[i] ?? null })) };
  run(ledge, c, sticks, secs);
  return c;
};
const one = drop([0, 0]);
check('one holds an equal', one.bodies[1]!.on === 0 && heldBy(one, 0) === 1, one.bodies);
check('and was pulled a step by the fall', one.bodies[1]!.x > 18.7);
check('two hold a faller with 5 coins', drop([5, 0, 0]).bodies[1]!.on === 0);
check('but go down with one with 15', drop([15, 0, 0]).bodies.every((b) => b.y < -3));
check('Strength holds the richest', drop([90, 0], [], 6, [null, 'strength']).bodies[1]!.on === 0);
const up = drop([0, 0], [st(-1, true)], 3);
check('holding up climbs the cable back', up.bodies[0]!.y >= 3, up.bodies);
check('a doubled one too', drop([0, 0], [st(-1, true)], 4, ['elastic']).bodies[0]!.y >= 3);
const swing = drop([0, 0], [st(1)], 1);
check('the cable never stretches past 25 %', Math.hypot(swing.bodies[0]!.x - swing.bodies[1]!.x, swing.bodies[0]!.y - swing.bodies[1]!.y) < CABLE_MAX * 1.1);
const far: Chain = { tick: 0, bodies: [{ ...newBody(21, 0), on: -1 }, newBody(18, 3, 0)] };
check('the cable bends over the edge', bendOf(ledge, 0, far.bodies[0]!, far.bodies[1]!)?.x === 20);
check('Elastic doubles it', reach([{ ...newBody(0, 0), bonus: 'elastic' }, newBody(0, 0)], 0) === CABLE_MAX * 2);
const kite = drop([0, 0], [], 4, [null, 'balloon']);
check('a balloon keeps one from falling', kite.bodies[0]!.y > -3 && heldBy(kite, 0) === 1, kite.bodies);
const three: Chain = { tick: 0, bodies: [newBody(20.8, 3), { ...newBody(21, 5), bonus: 'balloon' }, newBody(21.5, 3)] };
run({ ...flat, platforms: [] }, three, [], 4);
check('but not two', three.bodies.every((b) => b.y < 0), three.bodies);

const sink = (secs: number, x: number, down: boolean): number => {
  const c: Chain = { tick: 0, bodies: [{ ...newBody(x, 6), bonus: 'balloon' }] };
  run(ledge, c, [{ x: 0, up: false, down }], secs);
  return c.bodies[0]!.y;
};
check('a balloon floats, and comes down to the ground when asked', sink(3, 10, false) > 5 && Math.abs(sink(3, 10, true) - 3) < 0.2, [sink(3, 10, false), sink(3, 10, true)]);
check('and into a pit, not out of sight', Math.abs(sink(4, 30, true) + 1.5) < 0.2, sink(4, 30, true));

console.log('\nlooks and flights (§2.1, §2.5)\n');
const looks = [0, 10, 30, 200].map((k) => looksOf([{ ...newBody(0, 0), coins: k }], 0));
check('the heavier the bigger, up to twice', looks[0] === 1 && looks[1]! > 1.3 && looks[2] === 2 && looks[3] === 2, looks);
let flights = 0;
let wrong = 0;
let longest = 0;
for (let seed = 1; seed <= 60; seed++) {
  const map = mapOf(seed);
  for (const prize of map.prizes.filter((p) => p.bonus === 'jetpack')) for (const [n, who] of [[1, 0], [3, 1], [8, 3]] as const) {
    flights++;
    const c: Chain = { tick: 0, bodies: Array.from({ length: n }, (_, i) => ({ ...newBody(prize.x + (who - i) * 2, prize.y - 0.4), coins: i * 40 })) };
    const from = c.bodies[who]!.x;
    if (!takeOff(map, c.bodies, who)) { wrong++; continue; }
    const to = map.platforms[c.bodies[who]!.to]!;
    let cruising = 0;
    while (flyerOf(c.bodies) >= 0 && c.tick < 20 * HZ) {
      step(map, c, c.bodies.map(() => st(-1, true)));
      const lead = c.bodies[who]!;
      if (lead.to < 0 || c.tick < 1.5 * HZ || lead.vx < 12.9 || lead.y < CRUISE - 0.7) continue;
      cruising++;
      const down = 10 - (lead.y + 0.45 - FLIGHT_FLOOR);
      if (down < 2 || down > 4) wrong++;
      if (c.bodies.some((b, i) => i !== who && b.x >= lead.x)) wrong++;
      if (c.bodies.some((b, i) => i > 0 && Math.hypot(b.x - c.bodies[i - 1]!.x, b.y - c.bodies[i - 1]!.y) > 2.3)) wrong++;
    }
    longest = Math.max(longest, c.tick / HZ);
    if (cruising < 10 || !to.rest || to.period || !c.bodies.every((b) => b.on >= 0 && map.platforms[b.on] === to) || c.bodies[who]!.x - from < FLIGHT_MIN || c.bodies[who]!.bonus !== null) wrong++;
  }
}
check('every jetpack flies high, the others behind, and lands all on one still platform a screen away', flights > 100 && wrong === 0, { flights, wrong });
check('in a few seconds', longest < 7, longest);
console.log(`  (${flights} flights, the longest ${longest.toFixed(1)} s)`);

console.log('\nmoving about (§2.3)\n');
const hop = (coins: number): number => {
  const c: Chain = { tick: 0, bodies: [{ ...newBody(10, 3, 0), coins }] };
  let top = 0;
  for (let i = 0; i < 40; i++) {
    step(flat, c, [st(0, i === 0)]);
    top = Math.max(top, c.bodies[0]!.y - 3);
  }
  return top;
};
check('a jump is 3 cells, whatever one carries', Math.abs(hop(0) - (JUMP * JUMP) / 80) < 0.15 && hop(0) === hop(80), [hop(0), hop(80)]);
const pile: Chain = { tick: 0, bodies: [newBody(10, 3, 0), newBody(10, 5)] };
run(flat, pile, [], 1);
check('one stands on another', pile.bodies[1]!.on === -2 && Math.abs(pile.bodies[1]!.y - 3.9) < 1e-6, pile.bodies);
const crowd: Chain = { tick: 0, bodies: [0, 1, 2, 3, 4, 5].map((i) => newBody(10 + i * 0.2, 3 + i)) };
let highest = 0;
for (let i = 0; i < 30 * HZ; i++) {
  step(flat, crowd, crowd.bodies.map((_, k) => st(((i >> 5) + k) % 3 === 0 ? 1 : -1, true)));
  highest = Math.max(highest, ...crowd.bodies.map((b) => b.y));
}
check('a crowd of jumpers never takes off', highest < 16, highest);
const pad: Chain = { tick: 0, bodies: [newBody(10, 5)] };
check('a spring throws', run({ ...flat, platforms: [{ x: 0, y: 3, w: 60, spring: 10 }] }, pad, [], 0.5).includes('spring'));
const thorn: Chain = { tick: 0, bodies: [newBody(10, 5)] };
check('spikes bite once a second', run({ ...flat, platforms: [{ x: 0, y: 3, w: 60, spikes: [9, 11] }] }, thorn, [], 0.9).filter((e) => e === 'spike').length === 1);
const ride: Chain = { tick: 0, bodies: [newBody(2, 3, 0)] };
const lift: Map2 = { ...flat, platforms: [{ x: 0, y: 3, w: 4, dx: 5, dy: 3, period: 240 }] };
run(lift, ride, [], 2);
check('a moving platform carries', ride.bodies[0]!.on === 0 && Math.abs(ride.bodies[0]!.x - placeOf(lift.platforms[0]!, ride.tick).x - 2) < 0.5, ride.bodies);

console.log('\nthe maps (§2.6)\n');
const ways = Array.from({ length: 40 }, (_, i) => wayThrough(mapOf(i * 7919 + 1)));
check('each of 40 has a way through for one alone with nothing', ways.every((w) => w !== null), ways);
check('the same seed is the same map', JSON.stringify(mapOf(5)) === JSON.stringify(mapOf(5)) && JSON.stringify(mapOf(5)) !== JSON.stringify(mapOf(6)));
const kinds = Array.from({ length: 10 }, (_, i) => mapOf(i + 1));
check('with moving platforms, spikes, springs and every bonus', kinds.every((m) => m.platforms.some((p) => p.dx) && m.platforms.some((p) => p.dy) && m.platforms.some((p) => p.spikes)) && kinds.some((m) => m.platforms.some((p) => p.spring)) && new Set(kinds.flatMap((m) => m.prizes.map((p) => p.bonus))).size === 5);
check('thrown coins always land on something still', kinds.every((m) => Array.from({ length: 80 }, (_, i) => coinRest(m, i * 2.5, 9)).every((c) => m.platforms.some((p) => !p.period && c.x >= p.x && c.x <= p.x + p.w && Math.abs(c.y - p.y - 0.55) < 1e-9))));

/** Players who run on, wait for the one behind, jump at the edges and climb back when they hang. */
function bot(map: Map2, c: Chain, i: number): Stick {
  const b = c.bodies[i]!;
  const holder = heldBy(c, i);
  if (holder >= 0) return st(c.bodies[holder]!.x > b.x ? 1 : -1, true);
  const way = map.platforms.map((p, k) => ({ p, k })).filter((q) => !q.p.loft);
  const behind = c.bodies[i + 1];
  let here = way.findIndex((q) => q.k === b.on);
  if (here < 0) here = way.reduce((best, q, k) => (placeOf(q.p, c.tick).x <= b.x + 0.4 ? k : best), 0);
  const { p } = way[here]!;
  const at = placeOf(p, c.tick);
  const next = way[here + 1];
  if (c.bodies.some((_, j) => heldBy(c, j) >= 0) && b.on !== -1) return st(Math.abs(b.x - at.x) < p.w - 1.5 && b.x < at.x + p.w / 2 ? 0 : -1);
  if (b.on === -1) {
    const spiked = p.spikes && b.x < at.x + p.spikes[1] + 0.6 && b.x > at.x + p.spikes[0] - 1.2;
    return st(b.x > at.x + 0.9 && b.x < at.x + p.w - 0.9 && b.vy < 2 && b.y > at.y && !spiked ? 0 : 1);
  }
  if (!next) return st(b.x > map.exit + 1 + (c.bodies.length - 1 - i) * 0.7 ? 0 : 1);
  const slow = behind !== undefined && b.x - behind.x > 2.25;
  if (p.spikes) {
    const d = at.x + p.spikes[0] - b.x;
    if (d > 0.3 && d < 1) return st(1, !slow || d < 0.7);
  }
  const edge = at.x + p.w - b.x;
  if (edge < 0.7) {
    const n = placeOf(next.p, c.tick + 25);
    const go = n.x - (at.x + p.w) < 2.9 && n.y - at.y < 2.5 && n.y - at.y > -4 && !(behind && b.x - behind.x > 2.2);
    return st(go ? 1 : 0, go);
  }
  return st(slow ? 0 : 1);
}
const times: string[] = [];
let all = true;
for (const n of [1, 2, 4, 8]) for (const seed of [1, 2, 3]) {
  const map = mapOf(seed);
  const c: Chain = { tick: 0, bodies: Array.from({ length: n }, () => newBody(0, 0)) };
  lineUp(map, c.bodies, 0);
  let haven = 0;
  while (c.tick < 400 * HZ && !arrived(map, c)) for (const e of step(map, c, c.bodies.map((_, i) => bot(map, c, i)))) {
    if (e.what === 'rest') haven = Math.max(haven, e.at);
    if (e.what === 'lost') lineUp(map, c.bodies, haven);
  }
  all &&= arrived(map, c);
  times.push(`${n}p ${(c.tick / HZ).toFixed(0)}s`);
}
check('teams of 1, 2, 4 and 8 simulated players all reach the exit', all, times);
console.log(`  (${times.join(' · ')})`);

console.log('\nthe referee (§6–§8)\n');
type World = { ctx: Ctx; sent: ServerMessage[]; at: (ms: number) => void; stored: () => Chained | null; here: string[]; on: () => boolean; pass: (ms: number) => Promise<void> };
function world(ids: string[]): World {
  let now = 1_000_000;
  let stored: string | null = null;
  let on = false;
  const sent: ServerMessage[] = [];
  const w = { here: [...ids] };
  let r = 7;
  const ctx: Ctx = {
    now: () => now,
    random: () => (r = (r * 16807) % 2147483647) / 2147483647,
    nextSeq: () => 1,
    broadcast: (m) => void sent.push(JSON.parse(JSON.stringify(m)) as ServerMessage),
    load: async () => (stored === null ? null : (JSON.parse(stored) as Chained)),
    save: async (s) => void (stored = JSON.stringify(s)),
    setAlarm: async () => {},
    connected: async () => w.here,
    run: (v) => void (on = v),
    live: newLive(),
  };
  return {
    ctx, sent, at: (ms) => void (now += ms), stored: () => (stored === null ? null : (JSON.parse(stored) as Chained)),
    get here() { return w.here; }, set here(v) { w.here = v; },
    on: () => on,
    pass: async (ms) => { for (let t = 0; t < ms; t += CHAIN_BEAT_MS) { now += CHAIN_BEAT_MS; await onBeat(ctx); } },
  };
}
const of = <T extends ServerMessage['t']>(w: World, t: T): Extract<ServerMessage, { t: T }>[] => w.sent.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);

const w = world(['a', 'b', 'c']);
check('one alone is not enough, unless testing', !(await startChained(world(['a']).ctx, 1, ['a'], false)) && (await startChained(world(['a']).ctx, 1, ['a'], true)));
await startChained(w.ctx, 1, ['a', 'b', 'c'], false);
const s = w.ctx.live.s!;
onStick(w.ctx, 'a', 1, 0, 1, false);
await w.pass(CHAIN_COUNTDOWN_MS);
check('nobody moves before the start', s.tick <= 4 && of(w, 'chain-bodies').length <= 1, s.tick);
await w.pass(1000);
check('then the world runs at its own pace', Math.abs(s.tick * DT - 1) < 0.15, s.tick);
const x0 = s.bodies[0]!.x;
onStick(w.ctx, 'a', 1, s.tick + 6, 1, false);
await w.pass(500);
check('a stick moves its player', s.bodies[0]!.x > x0 + 1, [x0, s.bodies[0]!.x]);
check('and the phone hears how early it came', of(w, 'chain-bodies').at(-1)!.d.sticks[0]![3] === 6);
onStick(w.ctx, 'a', 1, s.tick, 0, false);
onStick(w.ctx, 'z', 1, s.tick, 1, true);
onStick(w.ctx, 'a', 9, s.tick, 1, true);
await w.pass(300);
check('a stranger and another round do nothing', !w.ctx.live.sticks.some((k) => k.x !== 0 || k.up));

s.bodies[1]!.coins = 9;
onEmpty(w.ctx, 'b', 1);
await w.pass(70);
const thrown = of(w, 'chain-things').at(-1)!.d.loose[0]!;
check('emptying throws one coin, 2 or 3 cells off', s.bodies[1]!.coins === 8 && Math.abs(thrown.x - thrown.fx) >= 1.5 && Math.abs(thrown.x - thrown.fx) <= 3.05, thrown);
Object.assign(s.bodies[2]!, { x: thrown.x, y: thrown.y - 0.55 });
await w.pass(700);
check('and another player picks it up', s.bodies[2]!.coins === 1 && s.loose.length === 0, s.loose);
lineUp(w.ctx.live.map!, s.bodies, 0);
onBoom(w.ctx, 'b', 1);
check('the big button costs half, and brings one back by the others', s.bodies[1]!.coins === 4 && s.loose.length === 4 && s.bodies[1]!.on >= 0);
onBoom(w.ctx, 'b', 1);
check('not twice in a row', s.bodies[1]!.coins === 4);
w.at(2000);
s.startsAt += 2000;
for (const i of [0, 2]) Object.assign(s.bodies[i]!, { on: -1, y: 9 });
onBoom(w.ctx, 'b', 1);
check('and does nothing with nobody to come back to', s.bodies[1]!.coins === 4 && w.ctx.live.things!.boom.at(-1)![1] === false);
check('losses are rounded up', lose(1, 0.25) === 1 && lose(0, 0.5) === 0 && lose(9, 0.25) === 3);

s.loose = [];
s.taken = w.ctx.live.map!.coins.map((_, i) => i);
s.bodies.forEach((b, i) => Object.assign(b, { x: 11.2, y: -4.9 - i * 0.1, vy: -5, on: -1, coins: 8 }));
await w.pass(140);
check('when all fall, all come back and each loses a quarter', s.bodies.every((b) => b.coins === 6 && b.y >= 2.9) && of(w, 'chain-things').some((m) => m.d.fell), s.bodies);

const packs = Array.from({ length: 9 }, (_, i) => mapOf(i + 1)).map((m) => m.prizes.findIndex((p) => p.bonus === 'jetpack'));
const jet = world(['a', 'b']);
await startChained(jet.ctx, 1, ['a', 'b'], false);
const [js, jm] = [jet.ctx.live.s!, jet.ctx.live.map!];
jm.prizes = [{ x: 6, y: 3.5, bonus: 'jetpack' }, { x: 20, y: CRUISE, bonus: 'strength' }];
js.bodies[1]!.x = 6;
await jet.pass(CHAIN_COUNTDOWN_MS + 1000);
check('the referee flies both off, and nothing is picked on the way', packs.some((k) => k >= 0) && js.bodies.every((b) => b.x > 8 && b.on === -1) && flyerOf(js.bodies) >= 0 && js.prizes.length === 1, js.bodies);
onBoom(jet.ctx, 'a', 1);
check('no coming back among the others in flight', jet.ctx.live.things!.boom.at(-1)![1] === false);
await jet.pass(5000);
check('and lands them where the fallen come back', flyerOf(js.bodies) < 0 && js.haven > 0 && js.bodies.every((b) => b.on >= 0), js.bodies);

w.here = ['a', 'b'];
await onPresence(w.ctx);
check('a phone gone weighs next to nothing, and is not waited for', s.bodies[2]!.away && weightOf(s.bodies, 2) < 0.5);
w.here = ['a', 'b', 'c'];
await onPresence(w.ctx);
check('and plays on when it is back', !s.bodies[2]!.away);

w.at(CHAIN_SAVE_MS);
s.startsAt += CHAIN_SAVE_MS;
await tick(w.ctx);
const kept = w.stored()!;
check('the round is written down as it goes', kept.tick === s.tick);
const again = world(['a', 'b', 'c']);
await again.ctx.save(kept);
again.at(60_000);
await tick(again.ctx);
await again.pass(200);
check('a room that slept picks it up where it was', again.on() && again.ctx.live.s!.tick > kept.tick && again.ctx.live.s!.tick < kept.tick + 30, again.ctx.live.s!.tick);

const { exit, platforms } = w.ctx.live.map!;
s.bodies.forEach((b, i) => Object.assign(b, { x: exit + 1 + i, y: platforms.at(-1)!.y, vx: 0, vy: 0, on: platforms.length - 1 }));
s.bodies[2]!.x = exit - 1;
await w.pass(140);
check('the exit waits for everybody', s.phase === 'playing');
s.bodies[2]!.x = exit + 1;
await w.pass(140);
check('then the round is over, once', (s.phase as string) === 'done' && !w.on() && of(w, 'chained').filter((m) => m.d.phase === 'done').length === 1 && w.stored()!.phase === 'done');

const idle = world(['a', 'b']);
await startChained(idle.ctx, 1, ['a', 'b'], false);
idle.at(CHAIN_COUNTDOWN_MS + CHAIN_IDLE_MS + 1000);
await tick(idle.ctx);
check('a round nobody plays ends by itself', idle.ctx.live.s!.phase === 'done' && !idle.on());

console.log(failures === 0 ? `\nall passed (${checks} checks)` : '');
if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
