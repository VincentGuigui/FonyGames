import { BREATH_CELLS, CHUNK, HALF_SEA, HOME_RADIUS, ISLET_RADIUS, chunkOf, landsOf, normaliseWaterOptions, shore, swim } from '../shared/waterworld';
import { weekEnd, weekOf, type Store } from '../shared/worlds';
import { chart, drown, emptiest, look, lootIn, take } from './sea';

/** Waterworld's sea. Spec: docs/specs/games/waterworld.md §2 */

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
const SEED = 1234;
const fox = { avatar: '🦊', name: 'Vix' };

console.log('\nthe week (§2.1)');
const monday = Date.UTC(2026, 11, 28);
check('turns on Monday 00:00 UTC', weekOf(monday) === weekOf(monday - 1) + 1 && weekOf(monday + 6 * 86_400_000) === weekOf(monday));
check('and ends as the next begins', weekEnd(weekOf(monday)) === monday + 7 * 86_400_000);

console.log('\ntreasures (§2.1)');
const chunks = Array.from({ length: 40 }, (_, i) => Array.from({ length: 40 }, (_, j) => lootIn(SEED, i - 20, j - 20))).flat();
const chests = chunks.filter((c) => c.some((l) => l[2] === 1)).length;
check('the same for a seed, not for another', JSON.stringify(lootIn(SEED, 3, -4)) === JSON.stringify(lootIn(SEED, 3, -4)) && JSON.stringify(lootIn(SEED, 3, -4)) !== JSON.stringify(lootIn(SEED + 1, 3, -4)));
check('a chest in about one chunk of four, pearls in all', chests > 320 && chests < 480 && chunks.filter((c) => c.length >= 2).length > 1550, chests);
check('none on the home island', chunks.flat().every(([x, y]) => Math.hypot(x, y) > HOME_RADIUS + 1));
check('each in its own chunk', lootIn(SEED, -7, 9).every(([x, y]) => chunkOf(x) === -7 && chunkOf(y) === 9));

console.log('\ntaking (§2)');
const s = memory();
const [px, py] = lootIn(SEED, 1, 1).find((l) => l[2] === 0)!;
check('a pearl goes once', (await take(s, SEED, px, py)) === 0 && (await take(s, SEED, px, py)) === null);
check('and is no longer shown', !(await look(s, SEED, [[1, 1]]))[0]!.loot.some((l) => l[0] === px && l[1] === py));
const [hx, hy] = chunks.flat().find((l) => l[2] === 1)!;
check('a chest leaves a lighthouse', (await take(s, SEED, hx, hy)) === 1 && (await look(s, SEED, [[chunkOf(hx), chunkOf(hy)]]))[0]!.lights.length === 1);
check('nothing where there is nothing', (await take(s, SEED, px + 1, py)) !== 0 && (await take(s, SEED, 0.5, 2)) === null && (await take(s, SEED, HALF_SEA * 2, 0)) === null);

console.log('\ndrowning (§2, §7)');
const sea = memory();
const first = await drown(sea, 20, 0, fox);
check('a body becomes a signed islet', JSON.stringify(first) === JSON.stringify([20, 0, '🦊', 'Vix']));
check('unsigned under a dealt name', (await drown(sea, 0, 20, null))?.length === 2);
check('none on land, nor against a shore', (await drown(sea, 2, 2, fox)) === null && (await drown(sea, 21, 0, fox)) === null);
check('none out of a breath’s reach of land', (await drown(sea, 90, 0, fox)) === null && (await drown(sea, 20 + BREATH_CELLS, 0, fox)) !== null);
check('across a chunk’s edge too', (await drown(sea, -20, 0, fox)) !== null && (await drown(sea, -40, 0, fox)) !== null);

console.log('\nlooking and the chart (§6)');
const at = (await look(sea, SEED, [[0, 0]]))[0]!;
check('a chunk already had is not sent again', (await look(sea, SEED, [[0, 0, at.v]])).length === 0 && (await look(sea, SEED, [[0, 0, at.v - 1]])).length === 1);
check('an untouched chunk is sent once, at version 0', (await look(sea, SEED, [[50, 50]]))[0]!.v === 0 && (await look(sea, SEED, [[50, 50, 0]])).length === 0);
const c = await chart(sea, 5);
check('the chart counts islets and the furthest', c.islets === 5 && c.far === 40 && c.tiles.reduce((n, t) => n + t[2], 0) === 5, c);
check('the emptiest start: home on Monday, a far lighthouse later', emptiest({ lights: [], tiles: [] }).join() === '0,0' && emptiest({ lights: [[300, 0]], tiles: [[0, 0, 9]] }).join() === '300,0');
check('options are cleaned', JSON.stringify(normaliseWaterOptions({ mode: 'x', start: ['a', 1] })) === JSON.stringify({ mode: 'hunt', start: 'auto' }) && normaliseWaterOptions({ start: [3, 4] }).start.toString() === '3,4');

console.log('\nswimming (§2)');
const lands = landsOf([{ islets: [[20, 0]], lights: [] }]);
let w = { x: 0, y: 0, breath: 1, dry: true };
let t = 0;
while (w.breath > 0 && t < 60) { w = swim(w, 1, 0, 1 / 60, lands); t += 1 / 60; }
check('one breath reaches the next islet and beyond, then ends', w.x > 20 + BREATH_CELLS && w.x < 24 + BREATH_CELLS, w);
check('a full breath swims its cells', Math.abs(w.x - (20 + ISLET_RADIUS) - BREATH_CELLS) < 0.5);
check('the shore is land', shore(20, 1, lands) < 0 && shore(20, 4, lands) > 0 && CHUNK > BREATH_CELLS);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
