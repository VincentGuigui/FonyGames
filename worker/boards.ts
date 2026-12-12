import { DurableObject } from 'cloudflare:workers';
import { cleanList, crowdOf, LIVE_TTL_MS, tally, type Live } from './boardsCore';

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
 */

export type Synced = { crowd: [number, number][]; milestones: [number, number][] };

export class Boards extends DurableObject {
  #live = new Map<string, Live>();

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
