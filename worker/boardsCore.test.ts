import { LIVE_TTL_MS, cleanList, crowdOf, tally, type Live } from './boardsCore';

/** Boards' arithmetic. Module: worker/boardsCore.ts · spec orbit-hop.md §3.1 */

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

console.log('\nthe live crowd');
const live: Live = new Map([
  ['AAA', { places: [3, 3, 7], at: 1000 }],
  ['BBB', { places: [3, 12], at: 1500 }],
  ['OLD', { places: [3], at: 1000 - LIVE_TTL_MS - 1 }],
]);
check('every room counted, planet by planet, but my own', JSON.stringify(crowdOf(live, 'BBB', 1000)) === JSON.stringify([[3, 2], [7, 1]]));
check('a room that has gone quiet drops out', JSON.stringify(crowdOf(live, 'none', 1000)) === JSON.stringify([[3, 3], [7, 1], [12, 1]]));

console.log('\nmilestones');
check('each level reached adds one', JSON.stringify(tally({ 50: 2 }, [50, 100, 50])) === JSON.stringify({ 50: 4, 100: 1 }));
check('junk on the wire is dropped', JSON.stringify(cleanList([1, -1, 2.5, 'x', 4], 10)) === JSON.stringify([1, 4]) && cleanList('no', 3).length === 0 && cleanList([1, 2, 3], 2).length === 2);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
