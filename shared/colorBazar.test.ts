import { BAZAR_ROUND_MS, COLOURS, DARK_MIN_MS, buildDeal, coloursOf, showing } from './colorBazar';

/** Color Bazar's deal. Module: shared/colorBazar.ts · spec §2 */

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

const tables = Array.from({ length: 160 }, (_, i) => ({ seed: i * 7919, n: 1 + (i % 8) }));

console.log('\ncolours (§2)');
check('as many colours as the biggest table', COLOURS.length === 8 && new Set(COLOURS.map((c) => c.hex)).size === 8);
check('everyone has their own', tables.every(({ seed, n }) => new Set(coloursOf(seed, n)).size === n));

console.log('\nthe deal (§2)');
check('the same for a seed', JSON.stringify(buildDeal(5, 4)) === JSON.stringify(buildDeal(5, 4)) && JSON.stringify(buildDeal(5, 4)) !== JSON.stringify(buildDeal(6, 4)));
check('two different colours, always', tables.every(({ seed, n }) => buildDeal(seed, n).flat().every((p) => p.colours[0] !== p.colours[1])));
check('pairs never overlap, and all fit in the round', tables.every(({ seed, n }) => buildDeal(seed, n).every((pairs) => pairs.length > 10 && pairs.every((p, i) => p.until <= BAZAR_ROUND_MS && (i === 0 || p.at - pairs[i - 1]!.until >= DARK_MIN_MS - 1)))));
const spread = tables.map(({ seed, n }) => {
  const count = new Map<number, number>();
  for (const c of buildDeal(seed, n).flatMap((ps) => ps.flatMap((p) => p.colours))) count.set(c, (count.get(c) ?? 0) + 1);
  return { n, colours: count.size, gap: Math.max(...count.values()) - Math.min(...count.values()) };
});
check('every colour shows as often as the others, give or take one', spread.every((s) => s.gap <= 1), spread.filter((s) => s.gap > 1));
check('four colours at least, decoys included', spread.every((s) => s.colours === Math.max(4, s.n)));
const first = buildDeal(5, 4)[0]!;
check('dark, then the first pair, then dark', showing(first, first[0]!.at - 1) === -1 && showing(first, first[0]!.at) === 0 && showing(first, first[0]!.until) === -1);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
