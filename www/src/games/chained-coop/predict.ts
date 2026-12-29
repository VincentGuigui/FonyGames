import type { ChainBodies, ChainState } from '../../../../shared/protocol';
import { DT, HZ, STILL, step, type Body, type Chain, type Happening, type Map2, type Stick } from '../../../../shared/chained';

/**
 * The round as this phone runs it: the referee's own physics, a little ahead of
 * the referee, so that one's stick answers at once. Whatever the referee says is
 * put back in place and run again up to now; what that moves is slid, not jumped.
 * Spec: docs/specs/games/chained-coop.md §6
 */

export type Seen = Body & { px: number; py: number };
export type Prediction = {
  /** The tick on screen, with its fraction. */
  readonly tick: number;
  hear(m: ChainBodies): void;
  /** My stick from now on; the tick to tell the referee, or null when nothing changed. */
  steer(s: Stick): number | null;
  /** Up to `now`, server time; what happened on the way. */
  frame(now: number, startsAt: number, dt: number): Happening[];
  bodies(): Seen[];
};

/** A phone that hears nothing runs on this far, then waits. */
const ALONE = HZ;
const MOST_AHEAD = HZ / 2;

export function predict(map: Map2, first: ChainState, me: number): Prediction {
  const copy = (b: readonly Body[]): Body[] => b.map((o) => ({ ...o }));
  let chain: Chain = { tick: first.tick, bodies: copy(first.bodies) };
  let before = copy(first.bodies);
  let heard = first.tick;
  let others: Stick[] = first.ids.map(() => STILL);
  /** My stick by tick, oldest first. */
  let log: (Stick & { tick: number })[] = [{ ...STILL, tick: 0 }];
  const slide = first.ids.map(() => ({ x: 0, y: 0 }));
  /** How far ahead of the referee's clock, so that my stick gets there in time. */
  let lead = 6;
  let answered = -1;
  let part = 0;

  const mine = (tick: number): Stick => {
    let s: Stick = STILL;
    for (const l of log) if (l.tick <= tick) s = l;
    return s;
  };
  const once = (): Happening[] => {
    before = copy(chain.bodies);
    return step(map, chain, others.map((s, i) => (i === me ? mine(chain.tick) : s)));
  };
  const at = (i: number): { x: number; y: number } => {
    const [a, b] = [before[i]!, chain.bodies[i]!];
    // One who came back somewhere else did not travel there.
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 2) return { x: b.x, y: b.y };
    return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
  };

  return {
    get tick() { return chain.tick - 1 + part; },
    hear(m) {
      if (m.tick < heard) return;
      heard = m.tick;
      const was = chain.bodies.map((_, i) => at(i));
      const upTo = Math.max(m.tick, Math.min(chain.tick, m.tick + ALONE));
      others = m.sticks.map(([x, y]) => ({ x: x as Stick['x'], up: y === 1, down: y === -1 }));
      const own = m.sticks[me];
      if (own && own[2] !== answered) {
        answered = own[2];
        if (own[3] < 2) lead = Math.min(MOST_AHEAD - 4, lead + (4 - own[3]) * 0.6);
        else if (own[3] > 9) lead = Math.max(2, lead - 1);
      }
      chain = { tick: m.tick, bodies: copy(m.bodies) };
      before = copy(m.bodies);
      while (chain.tick < upTo) once();
      while (log.length > 1 && log[1]!.tick <= m.tick) log.shift();
      slide.forEach((o, i) => {
        const now = at(i);
        o.x += was[i]!.x - now.x;
        o.y += was[i]!.y - now.y;
        if (Math.hypot(o.x, o.y) > 3) o.x = o.y = 0;
      });
    },
    steer(s) {
      const last = log.at(-1)!;
      if (last.x === s.x && last.up === s.up && !last.down === !s.down) return null;
      log = [...log.filter((l) => l.tick < chain.tick), { ...s, tick: chain.tick }];
      return chain.tick;
    },
    frame(now, startsAt, dt) {
      const due = (now - startsAt) / 1000 / DT + lead;
      const out: Happening[] = [];
      const goal = Math.min(Math.floor(due) + 1, heard + ALONE);
      if (now < startsAt) part = 1;
      else {
        for (let n = 0; chain.tick < goal && n < 40; n++) out.push(...once());
        part = chain.tick === Math.floor(due) + 1 ? due - Math.floor(due) : 1;
      }
      const fade = Math.exp(-dt * 10);
      for (const o of slide) {
        o.x *= fade;
        o.y *= fade;
      }
      return out;
    },
    bodies: () => chain.bodies.map((b, i) => {
      const p = at(i);
      return { ...b, px: p.x + slide[i]!.x, py: p.y + slide[i]!.y };
    }),
  };
}
