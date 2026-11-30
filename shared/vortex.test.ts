import { VORTEX_COLLAPSE_LENGTH, VORTEX_RACE_LENGTH, collapseAt } from './protocol';
import { angleGap, buildTunnel, crossed, hits, irisSpan, lengthFor, normaliseVortexMode, wrapAngle, type Obstacle } from './vortex';

/** Vortex's tunnel. Module: shared/vortex.ts · spec §2.5 */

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

console.log('\nthe tunnel (§2.5)');
const t = buildTunnel(42, VORTEX_RACE_LENGTH);
check('the same seed builds the same tunnel', JSON.stringify(t) === JSON.stringify(buildTunnel(42, VORTEX_RACE_LENGTH)));
check('another seed builds another', JSON.stringify(t) !== JSON.stringify(buildTunnel(43, VORTEX_RACE_LENGTH)));
check('obstacles come in order down the tunnel', t.obstacles.every((o, i) => i === 0 || (t.obstacles[i - 1] as Obstacle).s <= o.s));
check('the launch is clear', t.obstacles.every((o) => o.s >= 100));
check('nothing past the core', t.obstacles.every((o) => o.s < t.length));
const kinds = new Set(Array.from({ length: 20 }, (_, i) => buildTunnel(i * 7919 + 1, VORTEX_RACE_LENGTH)).flatMap((x) => x.obstacles.map((o) => o.kind)));
check('every kind of obstacle turns up', ['ring', 'fin', 'block', 'iris', 'orb'].every((k) => kinds.has(k as Obstacle['kind'])), [...kinds]);
check('crossed is half-open: passed, not reached', crossed(t, 0, (t.obstacles[0] as Obstacle).s).length >= 1 && crossed(t, (t.obstacles[0] as Obstacle).s, (t.obstacles[0] as Obstacle).s).length === 0);

console.log('\nno wall is ever whole (§2.5)');
// At every obstacle's s, some angle is open — on foot, with no jump.
let closed = 0;
for (let seed = 1; seed < 60; seed++) {
  const tt = buildTunnel(seed, VORTEX_RACE_LENGTH);
  const groups = new Map<number, Obstacle[]>();
  for (const o of tt.obstacles) if (o.kind !== 'ring' && o.kind !== 'orb') groups.set(o.s, [...(groups.get(o.s) ?? []), o]);
  for (const [, os] of groups) {
    const open = Array.from({ length: 72 }, (_, k) => (k / 72) * Math.PI * 2).some((a) => os.every((o) => !hits(o, a, 0) && !hits(o, a, 1000)));
    if (!open) closed++;
  }
}
check('every wall leaves a way round it', closed === 0, closed);

console.log('\nhits (§2.3)');
const ring: Obstacle = { kind: 'ring', s: 10, theta: 1, span: 0, phase: 0 };
check('a ring is met near its angle', hits(ring, 1.2, 0) && !hits(ring, 1.6, 0));
const block: Obstacle = { kind: 'block', s: 10, theta: 0, span: Math.PI / 2, phase: 0 };
check('a half-wall covers its half', hits(block, 1.4, 0) && !hits(block, Math.PI, 0));
const iris: Obstacle = { kind: 'iris', s: 10, theta: 0, span: 2, phase: 0 };
const spans = Array.from({ length: 20 }, (_, i) => irisSpan(iris, i * 100));
check('an iris breathes between 35 % and 100 % of its span', Math.min(...spans) < 0.4 * 2 && Math.max(...spans) > 0.95 * 2 && Math.min(...spans) >= 0.35 * 2 - 1e-9);
check('angles wrap', Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-9 || Math.abs(wrapAngle(Math.PI * 3) + Math.PI) < 1e-9);
check('the gap between two angles is the short way round', Math.abs(angleGap(0.1, Math.PI * 2 - 0.1) - 0.2) < 1e-9);

console.log('\nmodes (§3)');
check('nothing chosen is a race', normaliseVortexMode(undefined) === 'race' && normaliseVortexMode({ mode: 'x' }) === 'race');
check('collapse is kept', normaliseVortexMode({ mode: 'collapse' }) === 'collapse');
check('a race is 3 km, a collapse longer than anyone flies', lengthFor('race') === 3000 && lengthFor('collapse') === VORTEX_COLLAPSE_LENGTH);
check('the collapse starts behind the start and speeds up', collapseAt(0) < 0 && collapseAt(20_000) - collapseAt(10_000) > collapseAt(10_000) - collapseAt(0));
check('it cannot outrun a pod at cruise for the first minute', collapseAt(60_000) < 40 * 60);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall ${checks} passed`);
