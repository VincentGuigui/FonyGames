import { GRAVITY, JUMP, LEDGE_THICK, TALL, FLOOR_H, FOSSIL_LIVES, SET_UNDER, SPRING_USES, TOWER_W, climb, floorOf, footOf, taken, trapAllowed, type Climber, type Floor, type Stone } from '../shared/fossils';
import { type Store } from '../shared/worlds';
import { COIL_MAX, COIL_MIN, COIL_REST, COIL_W, NEUTRAL, coilFrame, coilTall } from '../www/src/games/jump-on-me/coil';
import { STONES_MAX, ledgesOf, lookFloors, openFloor, setStone, towerChart, useStone } from './tower';

/** Jump on Me's tower and climber. Spec: docs/specs/games/jump-on-me.md §2 */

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
const memory = (): Store => {
  const m = new Map<string, string>();
  return { get: async <T,>(k: string) => (m.has(k) ? (JSON.parse(m.get(k) as string) as T) : undefined), put: async (k, v) => void m.set(k, JSON.stringify(v)) };
};
const SEED = 77;
const fox = { avatar: '🦊', name: 'Vix' };
const DT = 1 / 60;
const bare: Floor = { n: 0, v: 0, ledges: [], stones: [] };
const stone = (over: Partial<Stone> = {}): Stone => ({ id: 1, x: 5, y: 3, pose: 'step', left: 1, ...over });
/** Up from the ground to the top of a jump, from the last thing landed on. */
function apex(c: Climber, tx: number, floors: Floor[]): Climber {
  let now = c;
  while (now.vy > 0) now = climb(now, tx, DT, floors).c;
  return now;
}

console.log('\nthe floors (§2.1)');
check('fewer ledges the higher, never none', ledgesOf(SEED, 0).length === 6 && ledgesOf(SEED, 3).length === 3 && ledgesOf(SEED, 30).length === 2);
check('inside the tower and their floor', [0, 1, 5, 9].every((n) => ledgesOf(SEED, n).every(([x, y]) => x > 1 && x < TOWER_W - 1 && floorOf(y) === n)));

console.log('\nclimbing (§2)');
const up = apex({ x: 5, y: 0, vy: 14.4 }, 5, [bare]);
check('a jump is some 4 units high', up.y > 3.7 && up.y < 4.2, up);
let c = up;
let landed = null as ReturnType<typeof climb>['landing'];
while (!landed) ({ c, landing: landed } = climb(c, 5, DT, [bare]));
check('back on the ground, and up again by itself', c.y === 0 && c.vy > 0);
const land = (s: Stone) => { let k: Climber = { x: 5, y: 4, vy: 0 }; let l = null as ReturnType<typeof climb>['landing']; while (!l) ({ c: k, landing: l } = climb(k, 5, DT, [{ ...bare, stones: [s] }])); return { k, l }; };
check('stands on a fossil', land(stone()).k.y === 3);
check('bounces high off a springboard', land(stone({ pose: 'spring' })).k.vy > 20);
check('tells which trap it met', (() => { const { l } = land(stone({ pose: 'trap', id: 9 })); return l?.on === 'stone' && l.stone.id === 9; })());
check('goes up through one', apex({ x: 5, y: 0, vy: 14.4 }, 5, [{ ...bare, stones: [stone({ y: 2 })] }]).y > 3.7);
const roof: Floor = { ...bare, ledges: [[5, 4]] };
const under = apex({ x: 5, y: 0, vy: 14.4 }, 5, [roof]);
check('a ledge stops one coming up under it', Math.abs(under.y + TALL - (4 - LEDGE_THICK)) < 1e-6, under);
check('and is a wall from the side', apex({ x: 1, y: 0, vy: 14.4 }, 5, [roof]).x <= 3.36);
check('but is stood on from above', (() => { let k: Climber = { x: 5, y: 5, vy: 0 }; let l = null as ReturnType<typeof climb>['landing']; while (!l) ({ c: k, landing: l } = climb(k, 5, DT, [roof])); return k.y === 4 && l.on === 'ledge'; })());
check('the foot of a floor lets one through', climb({ x: 5, y: FLOOR_H - 0.1, vy: 14 }, 5, DT, [bare]).c.y > FLOOR_H);
check('misses one aside', land(stone({ x: 8 })).k.y === 0);
check('kept between the walls', climb({ x: 0.6, y: 5, vy: 1 }, -40, DT, []).c.x === 0.5);

console.log('\nturning to stone (§2)');
const s = memory();
const one = await setStone(s, SEED, 5, 3.3, 'step', fox);
check('a signed step', one?.stones.length === 1 && one.stones[0]!.avatar === '🦊' && one.stones[0]!.name === 'Vix' && one.v === 1);
check('bare under a dealt name', (await setStone(s, SEED, 2, 3.3, 'step', null))?.stones[1]?.avatar === undefined);
check('never across another', (await setStone(s, SEED, 5.5, 3.5, 'step', fox)) === null);
check('whole between the walls', (await setStone(memory(), SEED, TOWER_W - 0.5, 2, 'step', null))?.stones[0]?.x === TOWER_W - 1.1);
check('nor in the ground, nor on a floor not open', (await setStone(s, SEED, 5, 0.2, 'step', fox)) === null && (await setStone(s, SEED, 5, 70, 'step', fox)) === null);
check('a trap too many is a step', (await setStone(s, SEED, 8, 3.3, 'trap', fox))?.stones[2]?.pose === 'step');
check('one in five may be a trap, beside something safe', trapAllowed({ ledges: [], stones: [1, 2, 3, 4].map((id) => stone({ id })) }, 3.5) && !trapAllowed({ ledges: [], stones: [1, 2, 3, 4].map((id) => stone({ id })) }, 9) && !trapAllowed({ ledges: [], stones: [1, 2, 3].map((id) => stone({ id })) }, 3));

console.log('\nwearing out (§2)');
const w = memory();
await setStone(w, SEED, 5, 3.3, 'spring', fox);
let f = null as Floor | null;
for (let i = 0; i < SPRING_USES; i++) f = await useStone(w, SEED, 0, 1, null);
check('a springboard crumbles after its uses', f?.stones.length === 0);
check('a step does not', (await useStone(s, SEED, 0, 1, null)) === null);
const t = memory();
await t.put('floor:0', { v: 4, next: 6, stones: [stone({ id: 5, pose: 'trap', name: 'Old', avatar: '🐙' })] });
f = await useStone(t, SEED, 0, 5, fox);
check('a trap turns into whoever it caught, a step', f?.stones.length === 1 && f.stones[0]!.pose === 'step' && f.stones[0]!.name === 'Vix' && f.stones[0]!.id === 6);
check('and catches once', (await useStone(t, SEED, 0, 5, fox)) === null);
const full = memory();
await full.put('floor:0', { v: 1, next: 100, stones: Array.from({ length: STONES_MAX }, (_, i) => stone({ id: i + 1, x: 1, y: 40 })) });
let spot = 3;
while (taken({ ledges: ledgesOf(SEED, 0), stones: [] }, 8, spot)) spot++;
f = await setStone(full, SEED, 8, spot, 'step', null);
check('on a full floor the oldest crumbles', f?.stones.length === STONES_MAX && f.stones[0]!.id === 2);

console.log('\nthe next floor (§2.1)');
check('opens to whoever reaches it, one at a time', (await openFloor(s, 2)) === 0 && (await openFloor(s, 1)) === 1 && (await openFloor(s, 1)) === 1);
const chart = await towerChart(s, 9);
check('the lobby knows how it stands', chart.top === 1 && chart.stones === 3 && chart.ends === 9, chart);
check('a floor already had is not sent again', (await lookFloors(s, SEED, [[0, 3], [1, 0]])).length === 0 && (await lookFloors(s, SEED, [[0], [1]])).length === 2);

console.log('\na bare floor can be climbed (§2)');
// Every jump from every place that can be stood on: until the next floor is in reach, turn to stone at the highest of them.
const AIMS = [0.5, 2.2, 3.9, 5.6, 7.3, 9, 10.7, 13.5];
const livesFor = async (seed: number, n: number): Promise<number> => {
  const store = memory();
  await store.put('tower', { top: n, stones: 0 });
  const foot = footOf(n);
  for (let lives = 0; lives < 60; lives++) {
    const floors = await lookFloors(store, seed, [[n]]);
    const open: [number, number][] = AIMS.map((x) => [x, foot]);
    const seen = new Set<string>();
    let best = { x: 5, y: 0 };
    for (let from = open.pop(); from; from = open.pop()) {
      for (const first of AIMS) for (const then of AIMS) {
        let k: Climber = { x: from[0], y: from[1], vy: 14.4 };
        for (let i = 0; i < 90; i++) {
          const r = climb(k, k.vy > 5 ? first : then, DT, floors);
          k = r.c;
          if (k.y >= foot + FLOOR_H) return lives;
          if (k.y > best.y && !taken(floors[0]!, k.x, k.y - SET_UNDER)) best = { x: k.x, y: k.y };
          if (!r.landing) continue;
          const key = `${k.y.toFixed(1)}@${Math.round(k.x)}`;
          if (!seen.has(key) && k.y > foot) open.push([k.x, k.y]);
          seen.add(key);
          break;
        }
      }
    }
    await setStone(store, seed, best.x, best.y - SET_UNDER, 'step', null);
  }
  return 60;
};
const runs = [];
for (const n of [0, 3, 6]) for (const seed of [0, 1, 2, 4]) runs.push(await livesFor(seed, n));
check('by one person, in a handful of rounds, whatever its ledges', Math.max(...runs) <= 3 * FOSSIL_LIVES, runs);
console.log(`  (lives: ${runs.join(' ')}; ${FOSSIL_LIVES} a round)`);

console.log('\nthe spring (§4)');
check('squashed by a landing, flung open, then at rest', coilTall(30) === COIL_MIN && coilTall(200) === COIL_MAX && coilTall(900) === COIL_REST && coilTall(-5) === COIL_REST);
check('drawn with the nearest of the ten', coilFrame(COIL_MIN) === 0 && coilFrame(COIL_MAX) === 9 && coilFrame(COIL_REST) === NEUTRAL);
/** The head's height through a jump, as `head` in render.ts draws it: every turn it takes, in ms. */
const turns: number[] = [];
const headAt = (ms: number): number => JUMP * (ms / 1000) - (GRAVITY / 2) * (ms / 1000) ** 2 + (coilTall(ms) * 0.6) / COIL_W;
for (let ms = 40; ms < 1100; ms += 5) if ((headAt(ms) - headAt(ms - 5)) * (headAt(ms + 5) - headAt(ms)) < 0) turns.push(ms);
check('the head goes up once and comes down once', turns.length === 1, turns);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
