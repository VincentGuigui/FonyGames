import { gravityBodies, type GravityFlight, type GravityShooterState } from '../../../../shared/protocol';
import { simulateShot, type Seat, type Vec } from '../../../../shared/gravityFlight';

/**
 * The missiles in the air when both players fire at once. Spec: docs/specs/games/gravity-shooter.md §3.1
 *
 * The referee says when each left, when it ends and how; the path is flown again here from the
 * same numbers. A missile ends once: on its own time, or when the referee's word that it is
 * over comes first.
 */
export type Flying = { id: number; seat: Seat; path: Vec[]; firedAt: number; endsAt: number; end: GravityFlight['end'] };

/** How far ahead of its time the referee's word may end a missile here: two clocks never agree. */
const EARLY_MS = 400;

const SEATS: Seat[] = [0, 1];

export class Sky {
  #flying: [Flying | null, Flying | null] = [null, null];
  /** The last missile that ended, by seat. */
  #over: [number, number] = [0, 0];
  #landed: Flying[] = [];

  clear(): void {
    this.#flying = [null, null];
    this.#over = [0, 0];
    this.#landed = [];
  }

  apply(state: GravityShooterState, now: number): void {
    for (const seat of SEATS) {
      const told = state.volley?.flights[seat] ?? null;
      const mine = this.#flying[seat];
      if (mine && mine.id !== told?.id) {
        if (mine.endsAt <= now + EARLY_MS) this.#landed.push(mine);
        this.#over[seat] = mine.id;
        this.#flying[seat] = null;
      }
      if (!told || told.id <= this.#over[seat]) continue;
      const { id, firedAt, endsAt, end } = told;
      const path = this.#flying[seat]?.path ?? simulateShot(gravityBodies(state.starRadius, state.planets), seat, told.angle, told.strength).path;
      this.#flying[seat] = { id, seat, path, firedAt, endsAt, end };
    }
  }

  /** Those that ended since the last call. */
  landed(now: number): Flying[] {
    for (const seat of SEATS) {
      const f = this.#flying[seat];
      if (!f || f.endsAt > now) continue;
      this.#landed.push(f);
      this.#over[seat] = f.id;
      this.#flying[seat] = null;
    }
    return this.#landed.splice(0);
  }

  of(seat: Seat): Flying | null {
    return this.#flying[seat];
  }

  get clearSky(): boolean {
    return !this.#flying[0] && !this.#flying[1];
  }
}
