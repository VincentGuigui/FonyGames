import { BEACH_COLS, BEACH_ROWS, type BeachObject } from './protocol';
import { COUNTS, GOLD_COINS, HAMMER_TAPS, SCREW_TURNS, act, applyDig, buildObjects, buildSand, detect, heightAt, revealGold, uncovered } from './beachHunt';

/** Beach Hunt's beach and rules engine. Module: shared/beachHunt.ts · spec §2 */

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

console.log('\nthe beach (§2.1)');
const sand = buildSand(42);
check(`${BEACH_COLS} × ${BEACH_ROWS} cells`, sand.length === BEACH_COLS * BEACH_ROWS);
check('the same seed builds the same beach', JSON.stringify(buildSand(42)) === JSON.stringify(sand) && JSON.stringify(buildSand(43)) !== JSON.stringify(sand));
check('mounds and hollows', Math.max(...sand) - Math.min(...sand) > 0.1);
const objects = buildObjects(42, sand);
check('every object, as many as the spec says', objects.length === Object.values(COUNTS).reduce((a, b) => a + b, 0));
check('all buried at the start; the gold chest hidden', objects.every((o) => !uncovered(sand, o)) && objects.find((o) => o.kind === 'goldChest')?.state === 'hidden');

console.log('\ndigging (§2)');
const s = [...sand];
const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
const before = heightAt(s, 0.5, 0.5);
applyDig(s, { x: 0.5, y: 0.5, dx: 1, dy: 0, shovel: true });
check('the sand under a dig goes down', heightAt(s, 0.5, 0.5) < before);
check('and lands along the swipe', heightAt(s, 0.63, 0.5) > heightAt(sand, 0.63, 0.5));
check('none is lost', Math.abs(total(s) - total(sand)) < 1e-6, total(s) - total(sand));
const h = [...sand];
applyDig(h, { x: 0.5, y: 0.5, dx: 1, dy: 0, shovel: false });
check('the hand digs less than the shovel', before - heightAt(h, 0.5, 0.5) < before - heightAt(s, 0.5, 0.5));
const jewel = objects.find((o) => o.kind === 'jewel') as BeachObject;
const hole = [...sand];
for (let i = 0; i < 40 && !uncovered(hole, jewel); i++) applyDig(hole, { x: jewel.x, y: jewel.y, dx: 0, dy: i % 2 ? 1 : -1, shovel: true });
check('dig deep enough and the object is out', uncovered(hole, jewel));

console.log('\nthe detector (§2)');
check('it beeps nearer metal harder', detect(sand, objects, jewel.x, jewel.y) > detect(sand, objects, jewel.x > 0.5 ? 0 : 1, jewel.y > 0.5 ? 0 : 1));
const ball = objects.find((o) => o.kind === 'ball') as BeachObject;
const onlyBall = [ball];
check('and says nothing of a ball', detect(sand, onlyBall, ball.x, ball.y) === 0);

console.log('\nthe rules engine (§2.3)');
const fresh = (kind: BeachObject['kind'], state = 'whole'): BeachObject => ({ id: 1, kind, x: 0.5, y: 0.5, r: 0.05, depth: 0.4, state, hits: 0, turns: 0, coins: kind === 'goldChest' ? GOLD_COINS : 0, scattered: [], by: null, heldBy: null, heldAt: 0 });
check('a whole jewel is 30 in the bag', act(fresh('jewel'), 'bag', 'hand', 'a').gain === 30);
const j = fresh('jewel');
act(j, 'hit', 'hammer', 'a');
check('the hammer breaks it: 10', j.state === 'broken' && act(j, 'bag', 'hand', 'a').gain === 10);
const bl = fresh('ball', 'full');
check('a ball by hand is 10', act({ ...bl }, 'bag', 'hand', 'a').gain === 10);
const handled = fresh('ball', 'full');
for (const action of ['touch', 'hit', 'turn', 'bag'] as const) act({ ...handled }, action, 'hand', 'a');
act(handled, 'touch', 'hand', 'a');
act(handled, 'hit', 'hand', 'a');
check('the hand never deflates it', handled.state === 'full');
act(bl, 'touch', 'shovel', 'a');
check('touched by the shovel it goes flat: 1', bl.state === 'flat' && act(bl, 'bag', 'hand', 'a').gain === 1);
const mc = fresh('metalChest', 'closed');
for (let i = 0; i < HAMMER_TAPS - 1; i++) act(mc, 'hit', 'hammer', 'a');
check(`the metal chest holds for ${HAMMER_TAPS - 1} taps`, mc.state === 'closed');
check(`and opens on the ${HAMMER_TAPS}th`, act(mc, 'hit', 'hammer', 'a').event === 'open' && mc.state === 'open');
const mc2 = fresh('metalChest', 'closed');
for (let i = 0; i < SCREW_TURNS; i++) act(mc2, 'turn', 'screwdriver', 'a');
check(`or on ${SCREW_TURNS} screwdriver turns`, mc2.state === 'open');
check('the hand reads the map in it', act(mc, 'read', 'hand', 'a').event === 'map');
const jc = fresh('jewelChest', 'closed');
for (let i = 0; i < SCREW_TURNS; i++) act(jc, 'turn', 'screwdriver', 'a');
const jc2 = { ...jc };
check('an opened jewel chest gives a whole jewel', act(jc2, 'bag', 'hand', 'a').gain === 30);
act(jc, 'turn', 'screwdriver', 'a');
check('one turn too many breaks it', jc.state === 'broken' && act(jc, 'bag', 'hand', 'a').gain === 10);
const gc = fresh('goldChest', 'closed');
for (let i = 0; i < SCREW_TURNS; i++) act(gc, 'turn', 'screwdriver', 'a');
check('the gold chest opens on the screwdriver', gc.state === 'open' && gc.coins === GOLD_COINS);
check('the hand takes 4 coins, the shovel 8', act(gc, 'bag', 'hand', 'a').gain === 4 && act(gc, 'touch', 'shovel', 'a').gain === 8 && gc.coins === GOLD_COINS - 12);
const gb = fresh('goldChest', 'closed');
act(gb, 'hit', 'hammer', 'a', undefined, 7);
check('the hammer breaks it and the coins scatter', gb.state === 'broken' && gb.scattered.length === GOLD_COINS && gb.scattered.some(([x, y]) => Math.hypot(x - 0.5, y - 0.5) > 0.1));
const [cx, cy] = gb.scattered[0] as [number, number];
check('a touch over scattered coins takes those under it', act(gb, 'touch', 'hand', 'a', { x: cx, y: cy }).gain >= 1);
check('a tool with no rule does nothing', act(fresh('screw'), 'hit', 'hammer', 'a').event === 'none');
check('a bagged object is gone from the beach', (() => { const sc = fresh('screw'); act(sc, 'bag', 'hand', 'a'); return sc.by === 'a' && !uncovered([0], sc); })());

console.log('\nthe map (§2.2)');
const gold = objects.find((o) => o.kind === 'goldChest') as BeachObject;
const copy = objects.map((o) => ({ ...o }));
revealGold(sand, copy);
const shown = copy.find((o) => o.kind === 'goldChest') as BeachObject;
check('read once, the gold chest is there, under the sand as it is', shown.state === 'closed' && shown.depth < heightAt(sand, gold.x, gold.y) && !uncovered(sand, shown));
check('right under the map\'s cross, the wooden chest with the gold coins in it', shown.x === gold.x && shown.y === gold.y && shown.coins === GOLD_COINS);
{
  // Dig down to it, then open it: the coins are there to take.
  const dug = sand.map((h) => Math.min(h, shown.depth));
  check('dug out, it can be reached', uncovered(dug, shown));
  for (let i = 0; i < SCREW_TURNS; i++) act(shown, 'turn', 'screwdriver', 'a');
  check('and opened, it gives its coins', shown.state === 'open' && act(shown, 'bag', 'hand', 'a').gain === 4);
}

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
