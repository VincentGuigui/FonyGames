import { BAZAR_COUNTDOWN_MS, type ServerMessage } from '../shared/protocol';
import { BAZAR_ROUND_MS, buildDeal } from '../shared/colorBazar';
import { nextDeadline, onTap, startColorBazar, tick, type ColorBazar, type Ctx } from './colorBazar';

/** Color Bazar's referee. Spec: docs/specs/games/color-bazar.md §6–§8 */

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

function harness() {
  let clock = 1_000_000;
  let seq = 0;
  let stored: ColorBazar | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as ColorBazar) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as ColorBazar;
    },
    setAlarm: async () => {},
    random: () => 0.42,
  };
  const s = (): ColorBazar => stored as ColorBazar;
  return { ctx, sent, s, at: (t: number) => void (clock = s().startsAt + t) };
}

/** Every square of the round, with the phone it is on. */
const squares = (s: ColorBazar) =>
  buildDeal(s.seed, s.seats.length).flatMap((pairs, seat) => pairs.flatMap((p, index) => ([0, 1] as const).map((side) => ({ phone: s.seats[seat]!, index, side, at: p.at, until: p.until, colour: p.colours[side] }))));

console.log('\nstarting (§2)');
const h = harness();
check('one player is not enough', !(await startColorBazar(h.ctx, 1, [A])));
check('two are', await startColorBazar(h.ctx, 1, [A, B]));
check('a colour each, a minute after the countdown', h.s().colours.length === 2 && h.s().startsAt - 1_000_000 === BAZAR_COUNTDOWN_MS && h.s().endsAt - h.s().startsAt === BAZAR_ROUND_MS);

console.log('\ntaking squares (§2, §8)');
const all = squares(h.s());
const [mine, theirs] = h.s().colours as [number, number];
const far = all.find((q) => q.colour === mine && q.phone === B)!;
h.at(far.at - 1000);
await onTap(h.ctx, B, 1, far.index, far.side);
check('not before it shows', h.s().scores[A] === 0);
h.at(far.at + 300);
await onTap(h.ctx, A, 1, far.index, far.side === 0 ? 1 : 0);
const stray = h.s().scores[A]! + h.s().scores[B]!;
await onTap(h.ctx, B, 1, far.index, far.side);
check('my colour, on their phone: my point', h.s().scores[A]! >= 1 && stray <= 1, h.s().scores);
const before = JSON.stringify(h.s().scores);
await onTap(h.ctx, B, 1, far.index, far.side);
check('a square is taken once', JSON.stringify(h.s().scores) === before);
const decoy = all.find((q) => q.colour !== mine && q.colour !== theirs && q.at > far.until)!;
h.at(decoy.at + 100);
await onTap(h.ctx, decoy.phone, 1, decoy.index, decoy.side);
check('a decoy scores for nobody', JSON.stringify(h.s().scores) === before);
const late = all.find((q) => q.colour === theirs && q.at > decoy.until)!;
h.at(late.until + 1000);
await onTap(h.ctx, late.phone, 1, late.index, late.side);
check('nor does one gone dark', JSON.stringify(h.s().scores) === before);
await onTap(h.ctx, 'stranger', 1, 0, 0);
await onTap(h.ctx, A, 1, 999, 0);
await onTap(h.ctx, A, 1, 'x', 2);
await onTap(h.ctx, A, 9, 0, 0);
check('junk and strangers change nothing', JSON.stringify(h.s().scores) === before);

console.log('\nthe end (§2)');
h.at(BAZAR_ROUND_MS - 100);
check('not before the clock', !(await tick(h.ctx)));
{
  const t = harness();
  await startColorBazar(t.ctx, 1, [A, B]);
  for (const q of squares(t.s()).filter((x) => x.colour === t.s().colours[1])) {
    t.at(q.at + 200);
    await onTap(t.ctx, q.phone, 1, q.index, q.side);
  }
  t.at(nextDeadline(t.s()) - t.s().startsAt);
  await tick(t.ctx);
  check('most points wins', t.s().phase === 'done' && t.s().winner === B && t.s().scores[B]! > 10, t.s().scores);
}
{
  const t = harness();
  await startColorBazar(t.ctx, 1, [A, B]);
  t.at(BAZAR_ROUND_MS + 1000);
  await tick(t.ctx);
  check('equal at the top: a draw', t.s().phase === 'done' && t.s().winner === null);
}

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
