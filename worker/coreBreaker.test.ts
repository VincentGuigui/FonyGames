import { CORE_COUNTDOWN_MS, CORE_ROUND_MS, type ServerMessage } from '../shared/protocol';
import { AVALANCHE_BALLS, CORE_HITS, CORE_HITS_EACH, MAG, REBUILD_MS, RELOAD_MS, SHOT_GAP_MS, brokenAt, buildArena, isBroken } from '../shared/coreBreaker';
import { nextDeadline, onBrick, onHit, onShot, startCoreBreaker, tick, toState, type CoreBreaker, type Ctx } from './coreBreaker';

/** Core Breaker's referee. Spec: docs/specs/games/core-breaker.md §6–§8 */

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

const A = 'p-a';
const B = 'p-b';

function harness(random = 0.42) {
  let clock = 1_000_000;
  let seq = 0;
  let stored: CoreBreaker | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as CoreBreaker) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as CoreBreaker;
    },
    setAlarm: async () => {},
    random: () => random,
  };
  return { ctx, sent, s: () => stored as CoreBreaker, advance: (ms: number) => void (clock += ms), now: () => clock - (stored?.startsAt ?? 0) };
}

console.log('\nstarting (§2)');
const h = harness();
await startCoreBreaker(h.ctx, 1, [A, B]);
check('a seed, the seats, 3 min after the countdown, nothing broken', h.s().endsAt - h.s().startsAt === CORE_ROUND_MS && h.s().seats.join() === [A, B].join() && h.s().gone.flat().every((b) => b === 0) && nextDeadline(h.s()) === h.s().endsAt && !h.s().solo);
check('the phones never see the referee\'s own book', !('flights' in toState(h.s())) && !('lastShot' in toState(h.s())) && !('ammo' in toState(h.s())));
const arena = buildArena(h.s().seed);

console.log('\nshots (§2, §8)');
await onShot(h.ctx, A, 1, 1.2);
check('nothing before the start', !h.sent.some((m) => m.t === 'core-shot'));
h.advance(CORE_COUNTDOWN_MS + 1000);
await onShot(h.ctx, A, 1, 1.2);
const shot = h.sent.find((m) => m.t === 'core-shot');
check('a shot is relayed, with its round time', shot?.t === 'core-shot' && shot.d.id === A && shot.d.at === 1000 && !shot.d.triple);
await onShot(h.ctx, A, 1, 1.2);
check('not twice in a row too fast', h.sent.filter((m) => m.t === 'core-shot').length === 1);
for (let i = 0; i < 12; i++) {
  h.advance(SHOT_GAP_MS);
  await onShot(h.ctx, A, 1, 1.2);
}
const fired = h.sent.filter((m) => m.t === 'core-shot').length;
check('a full stack fires at once, then waits for the reload', fired >= MAG && fired < 12, fired);
h.advance(RELOAD_MS * 2);
await onShot(h.ctx, A, 1, 1.2);
check('a reloaded ball fires', h.sent.filter((m) => m.t === 'core-shot').length === fired + 1);

console.log('\nbricks (§2)');
const steel = arena.flatMap((r, k) => r.kinds.map((kind, slot) => ({ k, slot, kind }))).find((b) => b.kind === 'steel')!;
const brick = arena.flatMap((r, k) => r.kinds.map((kind, slot) => ({ k, slot, kind }))).find((b) => b.kind === 'brick')!;
const gold = arena.flatMap((r, k) => r.kinds.map((kind, slot) => ({ k, slot, kind }))).find((b) => b.kind === 'gold')!;
await onBrick(h.ctx, A, 1, steel.k, steel.slot);
check('steel never breaks', !isBroken(brokenAt(h.s().gone, h.now()), steel.k, steel.slot));
await onBrick(h.ctx, A, 1, brick.k, brick.slot);
check('a brick breaks for everyone', isBroken(brokenAt(h.s().gone, h.now()), brick.k, brick.slot));
await onBrick(h.ctx, B, 1, 99, 0);
await onBrick(h.ctx, B, 1, 0, 99);
await onBrick(h.ctx, 'stranger', 1, gold.k, gold.slot);
check('junk and strangers change nothing', !isBroken(brokenAt(h.s().gone, h.now()), gold.k, gold.slot) && h.s().draw === null);
await onBrick(h.ctx, B, 1, gold.k, gold.slot);
check('a gold brick breaks and gives its breaker a bonus', isBroken(brokenAt(h.s().gone, h.now()), gold.k, gold.slot) && h.s().draw?.id === B && h.s().draw?.n === 1);
await onBrick(h.ctx, A, 1, gold.k, gold.slot);
check('first report wins: a broken gold pays once', h.s().draw?.n === 1);
{
  const t = harness();
  await startCoreBreaker(t.ctx, 1, [A]);
  t.advance(CORE_COUNTDOWN_MS + 10);
  const ring = buildArena(t.s().seed)[0]!.kinds.map((kind, slot) => ({ slot, kind })).filter((b) => b.kind !== 'steel');
  await onBrick(t.ctx, A, 1, 0, ring[0]!.slot);
  t.advance(60_000);
  check('a broken brick stays broken while its ring stands', isBroken(brokenAt(t.s().gone, t.now()), 0, ring[0]!.slot));
  for (const b of ring.slice(1)) await onBrick(t.ctx, A, 1, 0, b.slot);
  t.advance(REBUILD_MS - 100);
  check('the last one fells the ring', ring.every((b) => isBroken(brokenAt(t.s().gone, t.now()), 0, b.slot)));
  t.advance(200);
  check('which then comes back whole', ring.every((b) => !isBroken(brokenAt(t.s().gone, t.now()), 0, b.slot)));
}

console.log('\nbonuses (§2.1)');
{
  const t = harness(0);
  await startCoreBreaker(t.ctx, 1, [A]);
  t.advance(CORE_COUNTDOWN_MS + 10);
  const g = buildArena(t.s().seed).flatMap((r, k) => r.kinds.map((kind, slot) => ({ k, slot, kind }))).find((b) => b.kind === 'gold')!;
  await onBrick(t.ctx, A, 1, g.k, g.slot);
  check('triple waits for the next shot', t.s().bonus[A]?.triple === true);
  await onShot(t.ctx, A, 1, 0);
  const s = t.sent.filter((m) => m.t === 'core-shot').at(-1);
  check('which fires three, and spends it', s?.t === 'core-shot' && s.d.triple && t.s().bonus[A]?.triple === false);
}

{
  const t = harness(0.9);
  await startCoreBreaker(t.ctx, 1, [A]);
  t.advance(CORE_COUNTDOWN_MS + 10);
  const all = buildArena(t.s().seed).flatMap((r, k) => r.kinds.map((kind, slot) => ({ k, slot, kind }))).filter((b) => b.kind !== 'steel');
  for (const b of all) await onBrick(t.ctx, A, 1, b.k, b.slot);
  t.sent.length = 0;
  for (let i = 0; i < 20; i++) {
    t.advance(SHOT_GAP_MS);
    await onShot(t.ctx, A, 1, 0);
  }
  check('nothing breakable left: as many balls as you like', t.sent.filter((m) => m.t === 'core-shot').length === 20);
}

console.log('\navalanche (§3)');
{
  const t = harness(0);
  await startCoreBreaker(t.ctx, 1, [A, B], false, { mode: 'avalanche' });
  check('each player gets their balls', t.s().mode === 'avalanche' && t.s().left[A] === AVALANCHE_BALLS && t.s().left[B] === AVALANCHE_BALLS);
  check('no gold brick, so no bonus', !buildArena(t.s().seed, false).some((r) => r.kinds.includes('gold')));
  t.advance(CORE_COUNTDOWN_MS + 10);
  t.sent.length = 0;
  for (let i = 0; i < AVALANCHE_BALLS + 3; i++) {
    t.advance(SHOT_GAP_MS);
    await onShot(t.ctx, A, 1, 0);
  }
  check('as many at once as you like, but none ever comes back', t.sent.filter((m) => m.t === 'core-shot').length === AVALANCHE_BALLS && t.s().left[A] === 0);
  t.advance(60_000);
  await onHit(t.ctx, A, 1);
  check('a ball fired a minute ago still counts on the core', t.s().hits[A] === 1);
  const classic = harness();
  await startCoreBreaker(classic.ctx, 1, [A], false, { mode: 'nonsense' });
  check('anything else is classic', classic.s().mode === 'classic');
}

console.log('\nthe core (§2)');
await onHit(h.ctx, B, 1);
check('no ball in flight, no hit', h.s().hits[B] === 0);
h.advance(SHOT_GAP_MS);
await onShot(h.ctx, B, 1, 0);
await onHit(h.ctx, B, 1);
await onHit(h.ctx, B, 1);
check('one hit per ball', h.s().hits[B] === 1);
{
  const t = harness();
  await startCoreBreaker(t.ctx, 1, [A, B]);
  t.advance(CORE_COUNTDOWN_MS);
  let early: number | null = null;
  for (let i = 0; i < t.s().target; i++) {
    if (i === Math.ceil(t.s().target / 2) - 1) early = t.s().rageAt;
    const who = i % 3 === 2 ? B : A;
    t.advance(RELOAD_MS);
    await onShot(t.ctx, who, 1, 0);
    await onHit(t.ctx, who, 1);
  }
  check(`two players: the core takes ${CORE_HITS + CORE_HITS_EACH}`, t.s().target === CORE_HITS + CORE_HITS_EACH);
  check('at half its hits, and not before, the core fights back', early === null && t.s().rageAt !== null && t.s().rageAt! > 0);
  check('at that many hits the core breaks; whoever hit last wins', t.s().phase === 'done' && t.s().brokeAt !== null && t.s().winner === A, t.s().hits);
}
{
  const t = harness();
  await startCoreBreaker(t.ctx, 1, [A]);
  check('alone: solo, and the core takes ' + CORE_HITS, t.s().solo && t.s().target === CORE_HITS);
  t.advance(CORE_COUNTDOWN_MS + CORE_ROUND_MS);
  await tick(t.ctx);
  check('the clock ends a solo round with no winner', t.s().phase === 'done' && t.s().winner === null && t.s().brokeAt === null);
}
{
  const t = harness();
  await startCoreBreaker(t.ctx, 1, [A, B]);
  t.advance(CORE_COUNTDOWN_MS + 10);
  await onShot(t.ctx, A, 1, 0);
  await onHit(t.ctx, A, 1);
  t.advance(CORE_ROUND_MS);
  await tick(t.ctx);
  check('at the clock, the most hits wins', t.s().winner === A && t.s().phase === 'done');
  await onHit(t.ctx, B, 1);
  check('nothing counts after the end', t.s().hits[B] === 0);
}
{
  const t = harness();
  await startCoreBreaker(t.ctx, 1, [A, B]);
  t.advance(CORE_COUNTDOWN_MS + CORE_ROUND_MS);
  await tick(t.ctx);
  check('equal at the top: a draw', t.s().winner === null);
}

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
