import { DurableObject } from 'cloudflare:workers';
import { weekEnd, type Maker, type Store } from '../shared/worlds';
import type { Floor, Pose, TowerChart } from '../shared/fossils';
import type { Islet, SeaChart, SeaChunk } from '../shared/waterworld';
import { cleanList, crowdOf, LIVE_TTL_MS, tally, type Live } from './boardsCore';
import * as sea from './sea';
import * as tower from './tower';

/**
 * Boards: the one object every room shares, for what spans rooms. Spec:
 * docs/specs/games/orbit-hop.md §3.1
 *
 * Two things per game, keyed by its slug so other games can use it too:
 * - **live** — where each room's players are right now (one number each), held
 *   in memory only and forgotten after `LIVE_TTL_MS` without news: a room that
 *   stops reporting drops out by itself;
 * - **milestones** — how many players have reached each level, ever. Durable,
 *   and anonymous: there are no accounts, so a count, never a name.
 *
 * That is the object named `global`. The worlds every room shares are more
 * objects of this class, one per game and per week (`world` below), which empty
 * themselves a day after their week.
 */

export type Synced = { crowd: [number, number][]; milestones: [number, number][] };

export class Boards extends DurableObject {
  #live = new Map<string, Live>();

  get #store(): Store {
    return { get: (key) => this.ctx.storage.get(key), put: (key, value) => this.ctx.storage.put(key, value) };
  }

  /** This world's seed, drawn the first time it is asked for. It never leaves the server. */
  async #seed(week: number): Promise<number> {
    const known = await this.ctx.storage.get<number>('seed');
    if (known !== undefined) return known;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] as number;
    await this.ctx.storage.put('seed', seed);
    await this.ctx.storage.setAlarm(weekEnd(week) + 86_400_000);
    return seed;
  }

  /** A world's week is long over. */
  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  async seaChart(week: number): Promise<SeaChart> {
    return sea.chart(this.#store, weekEnd(week));
  }
  async seaLook(week: number, asked: [number, number, number?][]): Promise<SeaChunk[]> {
    return sea.look(this.#store, await this.#seed(week), asked);
  }
  async seaTake(week: number, x: number, y: number): Promise<0 | 1 | null> {
    return sea.take(this.#store, await this.#seed(week), x, y);
  }
  async seaDrown(week: number, x: number, y: number, maker: Maker): Promise<Islet | null> {
    await this.#seed(week);
    return sea.drown(this.#store, x, y, maker);
  }

  async towerChart(week: number): Promise<TowerChart> {
    return tower.towerChart(this.#store, weekEnd(week));
  }
  async towerLook(week: number, asked: [number, number?][]): Promise<Floor[]> {
    return tower.lookFloors(this.#store, await this.#seed(week), asked);
  }
  async towerSet(week: number, x: number, y: number, pose: Pose, maker: Maker): Promise<Floor | null> {
    return tower.setStone(this.#store, await this.#seed(week), x, y, pose, maker);
  }
  async towerUse(week: number, n: number, id: number, maker: Maker): Promise<Floor | null> {
    return tower.useStone(this.#store, await this.#seed(week), n, id, maker);
  }
  async towerOpen(week: number, n: number): Promise<number> {
    await this.#seed(week);
    return tower.openFloor(this.#store, n);
  }

  /**
   * A room's news, every couple of seconds while it plays: its players' places
   * and the levels they have just reached. The answer is everyone else's places
   * and the milestone tally.
   */
  async sync(game: string, room: string, rawPlaces: unknown, rawReached: unknown): Promise<Synced> {
    const now = Date.now();
    const live = this.#live.get(game) ?? new Map();
    this.#live.set(game, live);
    for (const [r, { at }] of live) if (now - at > LIVE_TTL_MS) live.delete(r);
    live.set(room, { places: cleanList(rawPlaces, 16), at: now });
    const key = `milestones:${game}`;
    let milestones = (await this.ctx.storage.get<Record<number, number>>(key)) ?? {};
    const reached = cleanList(rawReached, 64);
    if (reached.length > 0) {
      milestones = tally(milestones, reached);
      await this.ctx.storage.put(key, milestones);
    }
    return {
      crowd: crowdOf(live, room, now),
      milestones: Object.entries(milestones).map(([l, n]) => [Number(l), n] as [number, number]).sort((a, b) => a[0] - b[0]),
    };
  }
}
