import type { ClientMessage, MazeSide, MazeState } from '../../../../shared/protocol';
import { REACH, clear, type Lamp, type Spot, type Thing } from '../../../../shared/mazeDuo';

/** One duo's maze as this phone knows it, kept out of the renders. */
export type World = {
  roundId: number;
  duo: number;
  side: MazeSide;
  things: Thing[];
  lamp: Lamp;
  /** When the lamp was last set down. */
  landedAt: number;
  /** Lost as Master was last told, twice a second. */
  lost: Spot & { a: number };
  hurt: { id: number; at: number } | null;
};

export type Play = {
  state: MazeState;
  world: { current: World | null };
  avatar: string;
  now: () => number;
  send: (msg: ClientMessage) => void;
  /** The round is on, and this duo still in the maze. */
  going: boolean;
};

export const HURT_MS = 220;
/** What the referee is told at most this often: positions and the lamp; taps. */
export const TELL_MS = 125;
const TAPS_MS = 200;

/** The monster that can be hit now, if any. */
export const foeOf = (w: World, grid: MazeState['grid'], at: Spot): Thing | undefined =>
  w.things.find((t) => t.kind === 'monster' && !w.side.gone.includes(t.id) && Math.hypot(t.x - at.x, t.y - at.y) <= REACH && clear(grid, at, t));

/** Taps on a monster, told a few at a time. */
export function tapping(send: (id: number, n: number) => void): (id: number) => void {
  let waiting: { id: number; n: number } | null = null;
  return (id) => {
    if (waiting?.id === id) {
      waiting.n++;
      return;
    }
    const mine = { id, n: 1 };
    waiting = mine;
    setTimeout(() => {
      if (waiting === mine) waiting = null;
      send(mine.id, mine.n);
    }, TAPS_MS);
  };
}
