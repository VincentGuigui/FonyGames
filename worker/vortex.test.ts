import { VORTEX_CAP_MS, VORTEX_CLAIM_SPEED, VORTEX_COUNTDOWN_MS, VORTEX_RACE_LENGTH, collapseAt, type ServerMessage } from '../shared/protocol';
import { onFinish, onPlayerGone, onPos, reach, startVortex, tick, toState, type Ctx, type Vortex } from './vortex';

/** Vortex's referee. Spec: docs/specs/games/vortex.md §6–§8 */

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
const C = 'p-c';

function harness() {
  let clock = 5_000_000;
  let seq = 0;
  let stored: Vortex | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as Vortex) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as Vortex;
    },
    setAlarm: async () => {},
    random: () => 0.42,
  };
  return { ctx, sent, advance: (ms: number) => void (clock += ms), state: () => stored as Vortex };
}

async function running(ids = [A, B], options: object = {}, solo = false) {
  const h = harness();
  await startVortex(h.ctx, 1, ids, options, solo);
  h.advance(VORTEX_COUNTDOWN_MS);
  await tick(h.ctx);
  return h;
}

async function starting(): Promise<void> {
  console.log('\nstarting (§2)');
  const h = harness();
  check('a room of one can start: it plays alone', (await startVortex(h.ctx, 1, [A], {})) && h.state().solo);
  check('nobody, it cannot', !(await startVortex(h.ctx, 1, [], {})));
  const r = await running([A, B, C]);
  const s = toState(r.state());
  check('a race unless asked otherwise, 3 km long', s.mode === 'race' && s.length === VORTEX_RACE_LENGTH);
  check('every pod at the mouth, spread round the wall', Object.values(s.pods).every((p) => p.s === 0) && new Set(Object.values(s.pods).map((p) => p.theta.toFixed(2))).size === 3);
  check('running after the countdown', s.phase === 'running');
}

async function bounding(): Promise<void> {
  console.log('\nwhat a position is believed (§8)');
  const h = await running();
  h.advance(1000);
  await onPos(h.ctx, A, 1, 50, 0.5, 45, false);
  check('an honest second of flight is taken', h.state().pods[A]?.s === 50);
  h.advance(1000);
  await onPos(h.ctx, A, 1, 900, 0.5, 45, false);
  check('a jump further than top speed allows is cut to the bound', Math.abs((h.state().pods[A]?.s ?? 0) - reach(50, 1000)) < 1e-9, h.state().pods[A]?.s);
  const was = h.state().pods[A]?.s ?? 0;
  h.advance(250);
  await onPos(h.ctx, A, 1, 10, 0.5, 45, false);
  check('never backwards', h.state().pods[A]?.s === was);
  await onPos(h.ctx, A, 1, Number.NaN, 0.5, 45, false);
  check('junk is ignored', h.state().pods[A]?.s === was);
  await onPos(h.ctx, A, 2, 999, 0, 0, false);
  check('a stale round changes nothing', h.state().pods[A]?.s === was);
  h.advance(60_000);
  await onPos(h.ctx, A, 1, 99_999, 0, 60, false);
  check('nobody reaches the core by a position report', (h.state().pods[A]?.s ?? 0) < VORTEX_RACE_LENGTH);
  h.advance(250);
  const before = h.sent.length;
  await onPos(h.ctx, B, 1, 5, 0, 10, false);
  await onPos(h.ctx, B, 1, 6, 0, 10, false);
  check('the field is rebroadcast at most every 200 ms', h.sent.length - before === 1, h.sent.length - before);
}

async function racing(): Promise<void> {
  console.log('\nthe race (§2)');
  const h = await running([A, B, C]);
  h.advance(10_000);
  await onFinish(h.ctx, A, 1);
  check('a finish too soon for top speed is refused', h.state().pods[A]?.finishedMs === null);
  const fly = async (id: string, total: number) => {
    for (let t = 0; t < total; t += 1000) {
      h.advance(1000);
      await onPos(h.ctx, id, 1, ((t + 1000) / total) * (VORTEX_RACE_LENGTH - 1), 0, 60, false);
    }
  };
  await fly(A, 50_000);
  await onFinish(h.ctx, A, 1);
  check('a finish within reach is taken, and wins', h.state().pods[A]?.finishedMs !== null && h.state().winner === A);
  await onPlayerGone(h.ctx, C);
  check('one gone, the race goes on', h.state().phase === 'running');
  await fly(B, 50_000);
  await onFinish(h.ctx, B, 1);
  check('the last one home ends it, placed by arrival', h.state().phase === 'done' && h.state().order.join() === [A, B, C].join(), h.state().order);
  const cap = await running([A, B]);
  cap.advance(2000);
  await onPos(cap.ctx, B, 1, 80, 0, 40, false);
  cap.advance(VORTEX_CAP_MS);
  await tick(cap.ctx);
  check('at the cap, the furthest wins', cap.state().phase === 'done' && cap.state().winner === B);
  const lone = await running([A], {}, true);
  lone.advance(VORTEX_CAP_MS);
  await tick(lone.ctx);
  check('alone, nobody is a winner', lone.state().phase === 'done' && lone.state().winner === null);
  check('the claim speed allows a boost with every bonus on top', VORTEX_CLAIM_SPEED > 2 * 40 * 1.08 * 1.1);
}

async function collapsing(): Promise<void> {
  console.log('\nthe collapse (§3)');
  const h = await running([A, B, C], { mode: 'collapse' });
  check('collapse is the mode asked for', h.state().mode === 'collapse');
  h.advance(10_000);
  await onPos(h.ctx, A, 1, collapseAt(10_000) + 200, 0, 50, false);
  await onPos(h.ctx, B, 1, collapseAt(10_000) - 50, 0, 20, false);
  check('a pod behind the wall is out', h.state().pods[B]?.out === true && h.state().pods[A]?.out === false);
  h.advance(5_000);
  await tick(h.ctx);
  check('a pod gone quiet stays where it was, and the wall takes it there', h.state().pods[C]?.out === true, h.state().pods[C]);
  check('the last pod flying wins', h.state().phase === 'done' && h.state().winner === A);

  // The collapse has a finish line too: the first pod through it wins.
  const f = await running([A, B], { mode: 'collapse' });
  check('a collapse tunnel is as long as a race', f.state().length === VORTEX_RACE_LENGTH);
  for (let t = 0; t < 52_000; t += 1000) {
    f.advance(1000);
    await onPos(f.ctx, A, 1, ((t + 1000) / 52_000) * (VORTEX_RACE_LENGTH - 1), 0, 70, false);
    await onPos(f.ctx, B, 1, ((t + 1000) / 52_000) * (VORTEX_RACE_LENGTH - 400), 0, 60, false);
  }
  await onFinish(f.ctx, A, 1);
  check('the first through the line wins and ends it', f.state().phase === 'done' && f.state().winner === A && f.state().pods[A]?.finishedMs !== null);
}

await starting();
await bounding();
await racing();
await collapsing();

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
