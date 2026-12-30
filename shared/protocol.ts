import { PLAYERS } from './players';
import type { FighterAction, FighterBeat, FighterSeat } from './tapFighter';
import type { Ball as OrbitBall } from './orbitHop';
import type { Body as ChainBody, Spot as ChainSpot } from './chained';
import type { Board as ClimbBoard, Climber, Piece as ClimbPiece } from './climbDuo';
import type { Grid as MazeGrid, Lamp as MazeLamp, Spot as MazeSpot, Thing as MazeThing } from './mazeDuo';
import type { Floor as FossilFloor, Pose as FossilPose, TowerChart } from './fossils';
import type { Islet, SeaChart, SeaChunk, WaterMode } from './waterworld';
import type { Board as OrbiBoard, OrbiMode } from './orbicube';

/**
 * The wire protocol, shared verbatim by the browser and the Durable Object.
 * Envelope shape is specified in docs/multiplayer.md §4.
 *
 * DOM-free — the Worker has no DOM. Its only import is `./players`, which is itself
 * a zero-import leaf: the per-game player limits live there rather than here so a
 * game's `card.ts` can read them without dragging the whole wire protocol into the
 * hub's bundle (docs/design/illustrations.md §3). Nothing else may be added.
 */

export type PlayerId = string;

export type Player = {
  id: PlayerId;
  name: string;
  /** Single emoji. */
  avatar: string;
  /** False while they are dropped but still inside the reconnect grace period. */
  connected: boolean;
  /**
   * Marked by the player themselves in the lobby. It stays true across rounds, so a
   * replay does not ask everyone to press Ready again; a newly joined seat starts false.
   * The host's own flag is never checked — see `#onStart`'s gate in worker/Room.ts.
   */
  ready: boolean;
};

export type RoomSnapshot = {
  code: string;
  players: Player[];
  hostId: PlayerId | null;
  /**
   * What the host has picked in the lobby — a game's own options panel — so the
   * other players see the choice before Start rather than the panel's defaults.
   * Opaque to the room: each game sanitises it when it reads it.
   */
  options?: unknown;
};

/** The most a host's lobby options may weigh on the wire, as JSON. A panel is a
 *  handful of small values; anything bigger is not one. */
export const LOBBY_OPTIONS_MAX_CHARS = 512;

export type TttState = {
  roundId: number;
  phase: 'choosing' | 'playing' | 'over';
  symbols: Record<PlayerId, 'x' | 'o'>;
  meta: Array<'x' | 'o' | 'draw' | null>;
  small: Array<'x' | 'o' | null>;
  selectedMeta: number | null;
  chooser: PlayerId | null;
  turn: PlayerId | null;
  miniWinner: 'x' | 'o' | 'draw' | null;
  winner: PlayerId | null;
  draw: boolean;
  startsAt: number;
  zoomAt: number;
  reopened: number[];
  reopenedAt: number;
  endsAt: number;
};

export type TapFighterState = {
  roundId: number;
  matchRound: number;
  phase: 'planning' | 'fighting' | 'round-over' | 'match-over';
  seats: Record<FighterSeat, PlayerId>;
  ready: Record<FighterSeat, boolean>;
  actions: Record<FighterSeat, FighterAction[]> | null;
  beats: FighterBeat[];
  roundWins: Record<FighterSeat, number>;
  startsAt: number;
  endsAt: number;
  roundWinner: FighterSeat | null;
  matchWinner: FighterSeat | null;
  draw: boolean;
  solo: boolean;
};

/** Why the server closed or refused a connection. */
export type ErrorCode =
  | 'bad-room-code'
  | 'room-full'
  | 'rate-limited'
  | 'bad-message'
  | 'forbidden-origin';

/* ------------------------------------------------------------------ */
/* client -> server                                                     */
/* ------------------------------------------------------------------ */

export type ClientMessage =
  /** First message on every connection. `resume` re-claims a previous seat. */
  | { t: 'join'; d: { name?: string; avatar?: string; resume?: PlayerId } }
  | { t: 'set-profile'; d: { name?: string; avatar?: string } }
  /**
   * The lobby's ready toggle — a non-host player marking (or unmarking)
   * themselves ready. `#onStart` refuses to begin a round until every
   * connected non-host player has sent `ready: true`.
   */
  | { t: 'set-ready'; d: { ready: boolean } }
  /** Host only: the lobby options panel's current value, shown to everyone. */
  | { t: 'lobby-options'; d: { options: unknown } }
  /** Round-trip used to estimate the client's offset from server time. */
  | { t: 'ping'; d: { at: number } }
  /**
   * Host only. Begins a round. `mode` selects the game.
   *
   * `drag` is Cat and Mouse's drag mode and is **orthogonal to `mode`** — it is a
   * host setting, not a game mode, and `hoard` or `blackout` would each want the
   * same choice (cat-and-mouse.md §6). Ignored by every other game.
   */
  | {
      t: 'start';
      d: {
        mode: string;
        drag?: 'direct' | 'capped';
        /**
         * Neon Fall's seat picks: who is the glider, who is the protector.
         * Orthogonal to `mode`, same reasoning as `drag` above. Ignored by every
         * other game; falls back to array order if missing or malformed
         * (`assignRoles` in worker/neonFall.ts).
         */
        roles?: { glider: PlayerId; protector: PlayerId };
        /** Tic-Tac-Tic-Tac-Toe's fixed symbol assignment and first chooser. */
        symbols?: { x: PlayerId; o: PlayerId; chooser: PlayerId };
        /**
         * Math-o-matic's calculus toggles — which operations, how wide the
         * operands, how many operators. Host settings rather than a mode, the
         * same reasoning as `drag` above (math-o-matic.md §3), and sanitised by
         * `normaliseOptions` in shared/mathQuestion.ts rather than trusted.
         */
        math?: { ops?: string[]; digits?: number[]; operators?: number[] };
        /** Blink Tapper's light count and duration — options, not a mode
         *  (blink-tapper.md §3), sanitised by `normaliseBlinkOptions`. */
        blink?: { lights?: number; duration?: number };
        /** Double Fusion's mode and, for a race, the target tile's exponent
         *  (double-fusion.md §3), sanitised by `normaliseMergeOptions`. */
        merge?: { mode?: string; target?: number; aggressive?: boolean; baby?: boolean; series?: string };
        /** Tentacules' mode (tentacules.md §3), sanitised by `normaliseTentMode`. */
        tentacules?: { mode?: string };
        /** Orbit Hop's mode (orbit-hop.md §3), sanitised by `normaliseOrbitMode`. */
        orbit?: { mode?: string };
        /** Core Breaker's mode (core-breaker.md §3), sanitised by `normaliseCoreMode`. */
        core?: { mode?: string };
        /** Gravity Shooter's mode (gravity-shooter.md §3), sanitised by `normaliseGravityMode`. */
        gravity?: { mode?: string };
        /** Orbicube's mode and whether it has no time limit (orbicube.md §3), sanitised by
         *  `normaliseOrbiMode` and `normaliseOrbiEndless`. */
        orbi?: { mode?: string; endless?: boolean };
        /** Waterworld's mode and start (waterworld.md §2), sanitised by `normaliseWaterOptions`. */
        water?: { mode?: string; start?: string | [number, number] };
        /** Climb Duo's pairing (climb-duo.md §4), sanitised by `normaliseTurn`. */
        climb?: { turn?: number };
        /** Maze Duo's pairing and who is lost (maze-duo.md §4), sanitised by `normaliseSetup`. */
        maze?: { turn?: number; swapped?: boolean };
        /**
         * Solo test mode — start with one player, for looking at a game rather than
         * playing it. Set by a browser that has signed into the admin centre; the
         * two rules it relaxes are listed on `enoughToStart` in shared/players.ts.
         */
        solo?: boolean;
      };
    }
  /** Finger down, at the client's clock-corrected server time. */
  | { t: 'tap'; d: { at: number; roundId: number } }
  /** This phone felt a knock. The SERVER pairs two of these into a contact. */
  | { t: 'bump'; d: { at: number; roundId: number } }
  /** Touch fallback for a player without motion: pass to a chosen player. */
  | { t: 'pass'; d: { to: PlayerId; roundId: number } }
  /**
   * Steady Hand: my worst wobble this tick, and whether the phone is still held up.
   * A summary rather than a stream — the raw accelerometer never leaves the phone.
   */
  | { t: 'wobble'; d: { w: number; held: boolean; roundId: number } }
  /**
   * Shake Rush: how many shakes I felt since my last frame.
   *
   * An increment, never a position — the server owns where anyone is
   * (shake-rush.md §8), and a client that sends an absurd `n` is clipped to what
   * the elapsed time could physically hold rather than believed.
   */
  | { t: 'shake'; d: { n: number; roundId: number } }
  /**
   * Ghost Hunt: I locked target `index`, `ms` after it appeared.
   *
   * One message per find — the aim itself never crosses the wire (ghost-hunt.md
   * §6), so the server checks the only thing it can see, which is the clock.
   */
  | { t: 'found'; d: { roundId: number; index: number; ms: number } }
  /**
   * Spill: flick water off your screen. `angle` is radians clockwise from
   * screen-up; `speed` is in **screen heights per second**, so the server never
   * has to know how big anyone's phone is. `dropId` re-flings a caught drop.
   */
  | { t: 'fling'; d: { angle: number; speed: number; roundId: number; dropId?: string } }
  /** Spill: grab an incoming drop during its approach window. */
  | { t: 'catch'; d: { dropId: string; roundId: number } }
  /** Goat Siege: lob a goat at a neighbour's patch. */
  | { t: 'lob'; d: { to: PlayerId; roundId: number } }
  /** Goat Siege: tap an incoming goat to shoo it. */
  | { t: 'shoo'; d: { goatId: string; roundId: number } }
  /**
   * Sling Puck: a puck left my half through the gap, described **in my own
   * frame** — x across my board 0..1, velocity in board-heights per second. The
   * server rotates it for the receiver, so no client needs to know which way
   * round the other phone is lying (spec §5).
   */
  | { t: 'cross'; d: { roundId: number; x: number; vx: number; vy: number } }
  /**
   * Cat and Mouse: where my icon is **now**, in board units (spec §5).
   *
   * The only input this game has, and it is the same message in both drag modes:
   * the client moves its own icon and reports the result, so `capped`'s walk and
   * `direct`'s finger-tracking are one wire format. The server clamps to the
   * floor and, in `capped`, truncates anything faster than the speed it knows
   * about (spec §9).
   *
   * Sent only while a finger is down. A still icon sends nothing, which is what
   * keeps the traffic near the floor rather than the worst case (spec §4).
   */
  | { t: 'move'; d: { roundId: number; x: number; y: number } }
  /**
   * Grid Attack: a finger landed on a cell.
   *
   * `side` rather than an owner id, because that is what the player did: they hit a cell on
   * their own half or on the other one. The referee resolves it against the seating, so a
   * phone cannot tap on somebody else's behalf by naming them.
   */
  | { t: 'grid-tap'; d: { roundId: number; cell: number; side: 'mine' | 'theirs' } }
  /** Grid Attack: this phone is fullscreen, sideways and looking at the board. */
  | { t: 'grid-ready'; d: { roundId: number } }
  /**
   * Squash Mosquitoes: a finger landed on grid cell `position`.
   *
   * A cell, not a pattern index — the client reports the physical fact, and the
   * referee is the only thing that knows whether a mosquito of ITS OWN was
   * there for this player (spec §6).
   */
  | { t: 'squash-tap'; d: { roundId: number; position: number } }
  /**
   * Neon Fall: the glider's calibrated, filtered tilt (or tap-zone) intent,
   * −1..1. A velocity, not a position — the referee integrates it into an
   * actual lane every tick, at a speed only it knows, so a modified client
   * can ask to drift but never claim to already be somewhere safe (spec §8).
   */
  | { t: 'neon-steer'; d: { roundId: number; steer: number } }
  /** Neon Fall: the protector fired lane `lane`'s trigger. */
  | { t: 'neon-shoot'; d: { roundId: number; lane: number } }
  /**
   * Tap Tap Music: a finger landed on grid cell `cell`.
   *
   * A cell, not "the lit one" — the referee is the only thing that knows
   * whether this was this player's own lit cell (spec §8), the same
   * reasoning Squash Mosquitoes' `squash-tap` already established.
   */
  | { t: 'taptap-tap'; d: { roundId: number; cell: number } }
  /**
   * 100 Taps: a finger landed on grid cell `cell`.
   *
   * Same shape as `taptap-tap` — the referee is the only thing that knows
   * whether `cell` is the exact next number in this player's own count
   * (spec §8), even though the number printed on it is visible to everyone.
   */
  | { t: 'taps100-tap'; d: { roundId: number; cell: number } }
  /**
   * UFO Hunt: I fired at my own current aim, in degrees, against wave `roundId`
   * is currently on. The referee, not this message, decides what the shot was
   * worth: it recomputes the saucer's true position from the same deterministic
   * roam the client rendered with and scores the angle between (spec §8).
   */
  | { t: 'ufo-shoot'; d: { roundId: number; aimAz: number; aimEl: number } }
  /**
   * UFO Hunt: the missile launch, only sendable once `missileCharge` (spec §2.6)
   * has reached `UFOHUNT_MISSILE_CHARGE_GOAL` — the referee, not the button's own
   * disabled state, is what actually enforces that (spec §8). Same shape as
   * `ufo-shoot`: still an aimed shot, just a much heavier one.
   */
  | { t: 'ufo-missile'; d: { roundId: number; aimAz: number; aimEl: number } }
  /** Tic-Tac-Tic-Tac-Toe: choose the next unresolved meta board. */
  | { t: 'tttt-select'; d: { roundId: number; metaCell: number } }
  /** Tic-Tac-Tic-Tac-Toe: play a move in the selected small board. */
  | { t: 'tttt-tap'; d: { roundId: number; smallCell: number } }
  | { t: 'fighter-lock'; d: { roundId: number; actions: FighterAction[]; seat?: FighterSeat } }
  /**
   * Aliens love cows: my cow now wants barn `barn` (0..ABDUCT_BARN_COUNT-1).
   * Sendable any number of times while `phase` is `'waiting'` or `'countdown'`;
   * the referee only ever keeps the latest one it received before the reveal
   * (spec §8).
   */
  | { t: 'abduct-pick'; d: { roundId: number; round: number; barn: number } }
  /**
   * Tiles Surfer: my own current run, sent at a 100-point checkpoint or the
   * instant my own lives reach 0 — never per tap (spec §6, §8). Deliberately
   * the one message in this whole file the referee does not validate against
   * anything of its own: there is no tap, no lane, no tile on the wire at all
   * for it to check this against.
   */
  | {
      t: 'tiles-report';
      d: { roundId: number; score: number; lives: number; perfects: number; longestStreak: number; avgReactionMs: number };
    }
  /**
   * Gravity Shooter: this turn's shot, and its own claimed outcome. The
   * referee trusts `hit` as reported — it holds everything a verification
   * would need (the planets it rolled itself, plus `angle`/`strength`) but
   * deliberately does not re-derive it, by direct instruction (spec §8).
   */
  /** Gravity Shooter: the shot just fired. `flightMs` is how long the shooter's
   *  own phone will spend animating it — the referee holds the next shot clock
   *  back by that much so the opponent's turn does not start while someone
   *  else's missile is still on screen (issue #34); it is clamped to
   *  `GRAVITY_MAX_FLIGHT_MS`, so claiming a long flight buys no extra time. */
  | { t: 'gravity-shot'; d: { roundId: number; angle: number; strength: number; hit: boolean; self: boolean; flightMs: number } }
  /** Gravity Shooter: where my missile points while I aim, a few times a second, for the other to watch. */
  | { t: 'gravity-aim'; d: { roundId: number; angle: number } }
  /**
   * Color Match: this phone's pick for the level in flight (spec §6). A
   * colour, never a score — the referee computes what it is worth, because a
   * claimed score is the one thing a payload must never carry. Since issue
   * #40 brightness is a ring on the wheel, not a second field alongside it.
   */
  | { t: 'color-pick'; d: { roundId: number; level: number; rgb: [number, number, number]; at: number } }
  /** Lock this level's pick. When everyone playing has, the level scores at
   *  once instead of waiting out the clock (spec §6, issue #45's own idea,
   *  reused here). */
  | { t: 'color-confirm'; d: { roundId: number; level: number } }
  /**
   * Math-o-matic: which of the four buttons this phone tapped.
   *
   * An **index**, never a value, so a client cannot answer a question it was
   * not shown, and the first tap for a question is the answer — a second one
   * is ignored rather than replacing it (math-o-matic.md §8).
   */
  | { t: 'math-answer'; d: { roundId: number; index: number; choice: number } }
  /**
   * Tilt Race: how far round the circuit this phone has got.
   *
   * An **arc length**, not a position (spec §6): a rival's exact `(x, y, heading)`
   * is of no use to anybody, because nobody collides with anybody. One number is
   * what the progress rail needs and a fraction of the bytes.
   */
  | { t: 'tilt-move'; d: { roundId: number; s: number; lap: number; at: number } }
  /** Tilt Race: crossed the finish line. */
  | { t: 'tilt-finish'; d: { roundId: number; at: number } }
  /**
   * Scream Meter: a heartbeat, twice a second — "still here, still sampling".
   *
   * Its only job is anti-cheat: a score that arrives with no heartbeats through
   * the window was not measured (scream-meter.md §8). `round` is which of the
   * ten this heartbeat belongs to, so a straggler from a round that already
   * closed cannot count toward the next one's total.
   */
  | { t: 'scream-alive'; d: { roundId: number; round: number; at: number } }
  /**
   * Scream Meter: this phone's own result for ONE round, sent once at its close.
   *
   * Three numbers and a flag, and **no audio** — nothing else ever leaves the
   * phone (§10). `floor` and `peak` travel beside `score` so an implausible
   * combination is visible rather than merely unlikely (§8). Ten of these make
   * a match; `round` says which.
   */
  | { t: 'scream-score'; d: { roundId: number; round: number; score: number; peak: number; floor: number; partial: boolean } }
  /**
   * Scream Meter: this phone's live level, purely for the other players' side
   * meters (spec §4) — **never scored**, unlike `scream-score` above.
   *
   * Sent every `SCREAM_LEVEL_MS` through the window, already normalised 0..1
   * against this phone's own floor: the referee relays a shape, not a raw
   * dBFS a room's own noise makes meaningless out of context (spec §5).
   */
  | { t: 'scream-level'; d: { roundId: number; round: number; level: number } }
  /**
   * Together in the Dark: the current player's one action for their turn.
   *
   * `turn` is the turn index, so a double-tap cannot spend two turns
   * (together-in-the-dark.md §8), and `action` is the whole choice the game
   * turns on: a step buys progress but blind, a light buys knowledge but no
   * progress — and it is the TEAM's turn either way.
   */
  | { t: 'dark-act'; d: { roundId: number; turn: number; action: 'walk' | 'light'; dir: string } }
  /**
   * Color Hunt: what this phone's magnifier last read (spec §6). Three
   * integers — **no pixel is ever on the wire**, which is the whole of that
   * game's privacy claim (spec §10).
   */
  | { t: 'hunt-find'; d: { roundId: number; round: number; rgb: [number, number, number]; at: number } }
  /** Lock this round's pick. When everyone playing has, the round scores at
   *  once instead of waiting out the clock (spec §2.2). */
  | { t: 'hunt-confirm'; d: { roundId: number; round: number } }
  /**
   * Asteroid Race: how far I have got and what it has cost me, on a 1 s tick
   * plus immediately on a life change or a finish (spec §6). Nothing about the
   * flight itself is here — no position, no steer, no missile, no boost —
   * because nobody else can see my ship, so the room has nothing to draw with
   * them (spec §2.2). `at` is this phone's own estimate of server time, used
   * to record WHEN a crossing happened, never to decide that it did.
   */
  | { t: 'asteroid-report'; d: { roundId: number; distance: number; lives: number; hits: number; at: number } }
  /**
   * Crowd Race: this phone's own position, ~4×/s (spec §6). Nothing about the
   * crowd is here — every obstacle is simulated privately on each phone, the
   * same reason Asteroid Race's field never crosses the wire (spec §2.2) — so
   * the only thing worth reporting is where the *player* actually is, which is
   * what lets the room draw everyone else's avatar.
   */
  | { t: 'crowd-move'; d: { roundId: number; x: number; y: number; at: number } }
  /** Rhino Spin: the phone's running spin count (spec §6). */
  | { t: 'rhino-spins'; d: { roundId: number; spins: number; at: number } }
  /** One finished long-jump attempt: the top speed reached and the ground
   *  covered, and nothing about how either was arrived at (maximum-jump.md §6). */
  | { t: 'jump-result'; d: { roundId: number; attempt: number; speed: number; distance: number } }
  /** Blink Tapper: this phone's whole round, sent once when it ends (spec §6). */
  | { t: 'blink-final'; d: { roundId: number; hits: number; misses: number; points: number } }
  /** Double Fusion: this phone's board, throttled, and once more when it ends (spec §6).
   *  `fusions` counts its merges that made `MERGE_MALUS_FROM` or more — in an
   *  aggressive race each new one unlocks a malus (spec §3.1). */
  | { t: 'merge-board'; d: { roundId: number; board: number[]; score: number; moves: number; over: boolean; level?: number; fusions?: number; round?: number } }
  /** Double Fusion, aggressive race: send one of this player's unlocked maluses
   *  (its `MergeStock.id`) to a rival, dropped on their thumbnail (spec §3.1). */
  | { t: 'merge-malus'; d: { roundId: number; id: number; to: PlayerId } }
  /** Tentacules: only what is done is sent — a grab, a let-go, a reset (spec §6). */
  | { t: 'tentacules-grab'; d: { roundId: number; arm: number; peg: number } }
  /** Vortex: where my pod is, four times a second (vortex.md §6). */
  | { t: 'vortex-pos'; d: { roundId: number; s: number; theta: number; v: number; flip: boolean } }
  /** Vortex: my pod went through the core. */
  | { t: 'vortex-finish'; d: { roundId: number } }
  /** Brick Pong: a ball left the top of my screen, already in the other phone's frame (brick-pong.md §6). */
  | { t: 'pong-pass'; d: { roundId: number; ball: PongBall } }
  /** Brick Pong: a ball of `owner`'s hit a bonus brick on my screen. */
  | { t: 'pong-special'; d: { roundId: number; owner: PlayerId } }
  /** Brick Pong: a ball got past my paddle. */
  | { t: 'pong-miss'; d: { roundId: number } }
  /** Brick Pong: a ball of `owner`'s got past my paddle; it goes back to them. */
  | { t: 'pong-lost'; d: { roundId: number; owner: PlayerId } }
  /** Beach Hunt: swipe segments dug since the last batch, `[x, y, dx, dy, shovel ? 1 : 0]` each (beach-hunt.md §6). */
  | { t: 'beach-dig'; d: { roundId: number; digs: number[][] } }
  /** Beach Hunt: a tool's action on an object (or `grab` / `drop` with the hand), and where for a sweep over scattered coins. */
  | { t: 'beach-act'; d: { roundId: number; id: number; action: string; tool: string; x?: number; y?: number } }
  /** Tale Clash: my hero for this turn; a later one replaces it (tale-clash.md §6). */
  | { t: 'tale-pick'; d: { roundId: number; turn: number; hero: string } }
  /** Orbit Hop: my height after a catch (orbit-hop.md §6). */
  | { t: 'orbit-height'; d: { roundId: number; height: number } }
  /** Orbit Hop: my ball after a launch, a catch or a loss, for the others to draw. */
  | { t: 'orbit-ball'; d: { roundId: number; ball: OrbitBall } }
  /** Puff Up: I let go of balloon `index` (or it burst) at `size` (puff-up.md §6). */
  | { t: 'puff-result'; d: { roundId: number; index: number; size: number } }
  /** Core Breaker: I fired at `aim` (core-breaker.md §6). */
  | { t: 'core-shot'; d: { roundId: number; aim: number } }
  /** Core Breaker: my ball broke this brick. */
  | { t: 'core-brick'; d: { roundId: number; ring: number; slot: number } }
  /** Core Breaker: my ball touched the core. */
  | { t: 'core-hit'; d: { roundId: number } }
  /** Color Bazar: on this phone, square `side` of pair `index` was tapped (color-bazar.md §6). */
  | { t: 'bazar-tap'; d: { roundId: number; index: number; side: 0 | 1 } }
  /** Orbicube: my `n`th move, a ring turned clockwise on puzzle `puzzle` (orbicube.md §6). */
  | { t: 'orbi-turn'; d: { roundId: number; n: number; puzzle: number; ring: number; quarters: number } }
  /** Orbicube: my `n`th move, starting that puzzle over. */
  | { t: 'orbi-reset'; d: { roundId: number; n: number; puzzle: number } }
  /** Orbicube: my `n`th move, taking back the last turn made on that puzzle. */
  | { t: 'orbi-undo'; d: { roundId: number; n: number; puzzle: number } }
  /** Orbicube: the host ends a round without a time limit. */
  | { t: 'orbi-end'; d: { roundId: number } }
  /** Waterworld: the lobby asks for the week's chart (waterworld.md §6). */
  | { t: 'water-map'; d: Record<string, never> }
  /** Waterworld: the chunks in my view, with the version I have of each. */
  | { t: 'water-look'; d: { roundId: number; chunks: [cx: number, cy: number, v?: number][] } }
  /** Waterworld: where I am, relayed to the room. */
  | { t: 'water-at'; d: { roundId: number; x: number; y: number } }
  /** Waterworld: I touch the treasure at this cell. */
  | { t: 'water-take'; d: { roundId: number; x: number; y: number } }
  /** Waterworld: I drown here, having last stood on land at `back`. */
  | { t: 'water-drown'; d: { roundId: number; x: number; y: number; back: [x: number, y: number] } }
  /** Jump on Me: the lobby asks how the week's tower stands (jump-on-me.md §6). */
  /** Chained Coop: my stick from `tick` on. */
  | { t: 'chain-stick'; d: { roundId: number; tick: number; x: number; up: boolean; down?: boolean } }
  | { t: 'chain-empty'; d: { roundId: number } }
  | { t: 'chain-boom'; d: { roundId: number } }
  /** Climb Duo: where my piece is, or settles; my `k`th step; and my partner set free. */
  | { t: 'climb-piece'; d: { roundId: number; n: number; rev: number; x: number; y: number; r: number; lock: boolean } }
  | { t: 'climb-step'; d: { roundId: number; k: number; dir: number } }
  | { t: 'climb-free'; d: { roundId: number } }
  /** Maze Duo: where I am and look, after `back` returns; my light; my taps on a monster; what I now see. */
  | { t: 'maze-at'; d: { roundId: number; back: number; x: number; y: number; a: number } }
  | { t: 'maze-light'; d: { roundId: number; x: number; y: number; up: boolean } }
  | { t: 'maze-hit'; d: { roundId: number; id: number; n: number } }
  | { t: 'maze-seen'; d: { roundId: number; ids: number[] } }
  | { t: 'fossil-map'; d: Record<string, never> }
  /** Jump on Me: the floors coming into my view. */
  | { t: 'fossil-look'; d: { roundId: number; floors: number[] } }
  /** Jump on Me: where I am, relayed to the room. */
  | { t: 'fossil-at'; d: { roundId: number; x: number; y: number } }
  /** Jump on Me: I turn to stone, its top here. */
  | { t: 'fossil-set'; d: { roundId: number; x: number; y: number; pose: FossilPose } }
  /** Jump on Me: I bounced off this springboard, or this trap caught me. */
  | { t: 'fossil-use'; d: { roundId: number; floor: number; stone: number; caught: boolean } }
  /** Popcorn: how many I have caught so far (popcorn.md §6). */
  | { t: 'popcorn-count'; d: { roundId: number; caught: number } }
  | { t: 'tentacules-let-go'; d: { roundId: number; arms: number[] } }
  | { t: 'tentacules-reset'; d: { roundId: number } }
  | { t: 'switch-game'; d: { game: string; bring: boolean } };

/* ------------------------------------------------------------------ */
/* server -> client                                                     */
/* ------------------------------------------------------------------ */

/** One player's outcome in a duel. */
export type Reaction = {
  playerId: PlayerId;
  /** Milliseconds after the signal. Null when they false-started or never tapped. */
  ms: number | null;
  falseStart: boolean;
};

export type RoundResult = {
  roundId: number;
  /** Fastest valid reaction first; false starts and no-shows last. */
  ranking: Reaction[];
  winnerId: PlayerId | null;
  /** Points in the current match, keyed by player id. */
  scores: Record<PlayerId, number>;
  /**
   * Who reached `DUEL_MATCH_TARGET` with this round, or null while the match runs.
   *
   * The scores in this same frame still show the winning tally, but the server has already
   * cleared what it stores — so the next round starts a new match, and this is how the
   * screen knows to say so.
   */
  matchWinnerId: PlayerId | null;
  /** True when nobody produced a valid tap. */
  noContest: boolean;
};

/**
 * Pass the Bomb: the match a round belongs to.
 *
 * A round is one bomb, from the first holder to the boom that ends it. A **match** is the
 * thing people actually sit down to play, and how many rounds that takes has two shapes
 * because two players and six players are not the same game:
 *
 * | | |
 * | --- | --- |
 * | **Two players** (`rounds: 3`) | A boom leaves nobody to pass to, so a round is one explosion. Three of those, tallied, decide it — odd, so it cannot end tied |
 * | **Three or more** (`rounds: 1`) | The round runs the classic way, players out one at a time — for the rest of the MATCH, not just that round — until one is left. One of those is the whole match |
 *
 * Carried from round to round by the referee and sent whole on every frame, so a phone that
 * joins late, reloads, or misses a frame draws the same standings as everyone else.
 */
export type BombMatch = {
  /** Which round is being played, 1-based. */
  round: number;
  /** How many rounds the match runs to — 3 for two players, 1 for three or more. */
  rounds: number;
  /** Rounds won per player — the survivor of each round takes one. */
  wins: Record<PlayerId, number>;
  /** Who took the match, once `done`. Null for a draw, or nobody at all. */
  champion: PlayerId | null;
  /** No further round will be played on these standings. */
  done: boolean;
};

/**
 * Grid Attack: one cell of somebody's four-by-four.
 *
 * Deliberately NOT carrying how far anybody has got with their taps. Tap progress is
 * private to the finger making it: the whole game is that a cell gives its owner no warning
 * until it is armed, and two taps' worth of "somebody is working on this one" would hand
 * the defender the second they need. The tapper sees their own progress locally, and the
 * referee is the only thing that counts.
 */
export type GridCell = {
  /** Burst and gone. A hole in the grid, and it never comes back. */
  gone: boolean;
  /**
   * Server time this cell blows, or 0 when nothing is happening to it.
   *
   * The only thing a phone needs to draw the pulse: the animation is a function of how
   * much of `GRID_FUSE_MS` is left, so a phone that missed a frame catches up correctly
   * rather than starting its own two seconds late.
   */
  burstAt: number;
};

/** Grid Attack: the whole board, which is small enough to send whole on every change. */
export type GridState = {
  roundId: number;
  /** Sixteen cells per player, row-major. */
  grids: Record<PlayerId, GridCell[]>;
  lives: Record<PlayerId, number>;
  /**
   * Who has said they are fullscreen and sideways.
   *
   * The round does not run until both have, because the first two seconds of a game you
   * cannot see yet are two seconds of being attacked. `startsAt` is the moment the wait
   * ended — 0 while it is still on.
   */
  ready: Record<PlayerId, boolean>;
  startsAt: number;
  /** The safety cap, as every other game has. */
  endsAt: number;
  winner: PlayerId | null;
  phase: 'waiting' | 'running' | 'done';
};

/**
 * Squash Mosquitoes: one player's own board — private, and never sent to anyone
 * else (spec §6, §9).
 *
 * Both arrays hold **pattern indices**, not grid positions: the position a given
 * index lives at is the same for every player (`SquashState.pattern`), so there is
 * nothing to gain by repeating it per board.
 */
export type SquashBoard = {
  /** Spawned and not yet squashed — draw a mosquito at `pattern[i]` for each. */
  active: number[];
  /** Squashed. Never removed — draw the blood mark at `pattern[i]` for each. */
  squashed: number[];
};

/**
 * Squash Mosquitoes: the shared, public half of the round.
 *
 * `scores` is a squashed **count**, not a board — the one number every other
 * player's screen is allowed to see (spec §6). Your own board arrives separately,
 * as `squash-board`, and only to you.
 */
export type SquashState = {
  roundId: number;
  startsAt: number;
  /** The safety cap, as every other game has. */
  endsAt: number;
  /** The 66 grid positions, in spawn order. Identical for every player. */
  pattern: number[];
  scores: Record<PlayerId, number>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/** Neon Fall: a shot in flight, up one lane. Resolved server-side at `resolvesAt`. */
export type NeonBolt = {
  lane: number;
  /** Server time it reaches the glider's lane — sent the instant it is fired, so
   *  both screens can telegraph it for its full flight (spec §4). */
  resolvesAt: number;
};

/**
 * Neon Fall: the whole round, small enough to send whole every tick (same call as
 * `GridState`/`SquashState`). `lane` and `y` are the referee's own simulation, never
 * a client-reported position (spec §8) — the glider's phone only ever sends a steer
 * intent (`neon-steer`).
 */
export type NeonFallState = {
  roundId: number;
  startsAt: number;
  /** The safety cap — a defensive backstop; the fall is bounded by construction. */
  endsAt: number;
  gliderId: PlayerId;
  protectorId: PlayerId;
  /** 0..4, continuous — a lane centre is an integer, but the glider can sit between them. */
  lane: number;
  /** 0 (top) .. 1 (floor). Reaching 1 is how the glider wins. */
  y: number;
  lives: number;
  /** Server time the glider stops blinking and becomes hittable again. 0 when not bouncing. */
  bounceUntil: number;
  /** One entry per lane (spec §2.2): the server time it next becomes available
   *  to fire, 0 (or already past) meaning ready now. No shared ammo pool. */
  laneReadyAt: number[];
  bolts: NeonBolt[];
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/**
 * Tap Tap Music: the shared, public half of the round.
 *
 * Same split as `SquashState`/`SquashBoard`: `order` and `remaining` are
 * public — a shuffle everyone raced through, and a count, never which
 * cells — and each player's own cleared history arrives separately as
 * `taptap-progress`, to that player alone (spec §6).
 */
export type TapTapState = {
  roundId: number;
  startsAt: number;
  /** The safety cap — a defensive backstop for a round nobody finishes. */
  endsAt: number;
  /** The 100 grid cells, in lit-up order. Identical for every player. */
  order: number[];
  /** Cells not yet cleared, per player — 100 minus their own cleared count. */
  remaining: Record<PlayerId, number>;
  /** Server time each player finished, or null while still racing. */
  finishedAt: Record<PlayerId, number | null>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/**
 * The next `TAPTAP_WINDOW_SIZE` cells a player may correctly tap right now —
 * the earliest entries of `order` this player has not yet cleared, in order.
 *
 * Pure and shared between the referee (which decides whether a tap is
 * correct) and the client (which draws these as lit): both must compute the
 * identical window from the same two public/private facts — `order` and
 * this player's own `cleared` history — or a tap that looks correct on
 * screen could be refused by the referee, and vice versa.
 */
export function taptapWindow(order: readonly number[], cleared: readonly number[]): number[] {
  const done = new Set(cleared);
  const win: number[] = [];
  for (const cell of order) {
    if (done.has(cell)) continue;
    win.push(cell);
    if (win.length >= TAPTAP_WINDOW_SIZE) break;
  }
  return win;
}

/**
 * 100 Taps: the shared, public half of the round.
 *
 * Same shape as `TapTapState`, and reused on purpose (docs/specs/games/100-taps.md
 * §2.1): one shared `order`, dealt once, everyone's own progress a private cleared
 * count. What differs is what `order` MEANS here — cell `order[k]` carries the
 * printed number `k + 1` — and that nothing about it needs to stay implicit: every
 * number is already visible on screen, so there is no "lit window" to compute or
 * share, only which cells are gone.
 */
export type Taps100State = {
  roundId: number;
  startsAt: number;
  /** The safety cap — a defensive backstop for a round nobody finishes. */
  endsAt: number;
  /** Cell `order[k]` shows the printed number `k + 1`. Identical for every player. */
  order: number[];
  /** Cells not yet cleared, per player — 100 minus their own cleared count. */
  remaining: Record<PlayerId, number>;
  /** Server time each player finished, or null while still racing. */
  finishedAt: Record<PlayerId, number | null>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/**
 * UFO Hunt: one saucer, everyone's shared target (docs/specs/games/ufo-hunt.md §2).
 *
 * `homeAz`/`homeEl` plus `spawnedAt` are everything a client needs to compute the
 * saucer's own current position for itself — the same pure roam function the
 * referee uses to score a shot (spec §2.2, §8), so nothing about "where the
 * saucer actually is right now" is ever sent frame by frame.
 */
export type UfoWave = {
  /** 0 for the first saucer, incrementing on every kill — also what sets `maxHealth`. */
  index: number;
  /** Which of `UFOHUNT_KIND_COUNT` visual variants this saucer is. Decorative only. */
  kind: number;
  maxHealth: number;
  health: number;
  /** Degrees, relative to each player's OWN calibrated forward — Ghost Hunt's own convention. */
  homeAz: number;
  homeEl: number;
  /** Server time this wave spawned — the clock the roam is measured from. */
  spawnedAt: number;
};

/**
 * UFO Hunt: the shared, public round. Everyone shoots at the SAME saucer, so
 * unlike `Taps100State`/`TapTapState` above there is no private half to split off —
 * `scores` is the whole game (spec §6).
 */
export type UfoHuntState = {
  roundId: number;
  startsAt: number;
  /** The safety cap — a defensive backstop for a round nobody finishes. */
  endsAt: number;
  wave: UfoWave;
  /** Running sum of each player's own shot damage. The score. */
  scores: Record<PlayerId, number>;
  /**
   * Each player's own missile charge, 0…`UFOHUNT_MISSILE_CHARGE_GOAL` — one full
   * charge per landed ordinary shot (spec §2.6), reset to 0 the instant a missile
   * fires. Server-owned, same as `scores`: the missile button's own fill is read
   * straight off this rather than the client counting its own hits, so a
   * modified client cannot fire early.
   */
  missileCharge: Record<PlayerId, number>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/**
 * Aliens love cows: one barn's own state this round. `destroyed` turns true the
 * instant its round resolves — the UFO's own target, cows caught there or
 * not (spec §2.1) — and stays that way for the rest of the match. The match
 * itself never lets every barn go: the moment only one is left standing, the
 * UFO flees instead of drawing a round from it (spec §2, §8).
 */
export type AbductBarn = {
  destroyed: boolean;
};

/**
 * Aliens love cows: the whole match, fully public. Unlike every other game with a
 * "who picked what" mechanic, there is no private half at all here — a
 * player's own barn pick is something everyone else is explicitly meant to
 * see live (spec §6), so this is the entire wire protocol for the game.
 */
export type AbductState = {
  roundId: number;
  /** The match's own round counter, not the room's `roundId` — no fixed cap
   *  any more (spec §2): rounds repeat until one cow is left standing. */
  round: number;
  /**
   * `waiting` — barns open, tap one any time. `countdown` — everyone has a
   * barn (by choice or by the deadline's own random assignment) and the
   * final "3, 2, 1" is playing before the UFO commits. `revealing` — the
   * outcome is already decided; only the choreography is left to play.
   * `fleeing` — only one barn is left standing, so the UFO gives up and
   * leaves rather than force everyone onto the one barn left to dodge to
   * (spec §2, §7); the match ends the moment it is gone.
   */
  phase: 'waiting' | 'countdown' | 'revealing' | 'fleeing' | 'done';
  /** Server time the current phase ends. */
  deadlineAt: number;
  /**
   * Always ABDUCT_BARN_COUNT entries. A destroyed barn stays destroyed for the
   * rest of the match (spec §2.1) — this does NOT reset between rounds, and
   * never reaches every barn destroyed: the UFO flees once only one is left.
   */
  barns: AbductBarn[];
  /** Every connected, still-in player's current barn, or null before their
   *  first tap this round. */
  picks: Record<PlayerId, number | null>;
  /** The UFO's drawn target this round — null until that round's reveal. */
  target: number | null;
  /** This round's victims — [] until reveal, holds until the next round resets it. */
  abducted: PlayerId[];
  /** Every player ever abducted, across the whole match — permanently out
   *  (spec §2.2): once here, always here. */
  out: PlayerId[];
  /** +1 per round a player was connected, still in, and not abducted. */
  scores: Record<PlayerId, number>;
  /** Set only once `phase` is `'done'` — the sole player left in, or null if
   *  the last two went together, or the UFO fled instead (spec §7). */
  winner: PlayerId | null;
};

/**
 * Tiles Surfer: one player's own last-reported run (spec §6). Everything here
 * is exactly what a `tiles-report` claims — the referee stores it, clamped to
 * sane ranges, and never checks it against anything of its own (spec §8: this
 * game has no anti-cheat, by direct instruction).
 */
export type TilesSurferRun = {
  score: number;
  lives: number;
  perfects: number;
  longestStreak: number;
  /** Mean offset (ms) across every non-miss tap — a genuine reaction-time
   *  number, reported as-is rather than derived, since the referee never
   *  sees the raw per-tap history this would otherwise come from. */
  avgReactionMs: number;
};

/**
 * Tiles Surfer: the whole match, fully public — every player's own board runs
 * entirely on their own phone (spec §2), so there is nothing here that is
 * private to begin with, the same shape Aliens Love Cows' own state already
 * is for the same reason.
 */
/**
 * Color Match: one level of the ladder (spec §6).
 *
 * The **target is on the wire in the clear**, which is not an oversight: the
 * game does not exist unless the colour is shown, so hiding it from the
 * payload would only hide it from the honest players. Spec §8 states the
 * position in full.
 *
 * Every phase boundary is an absolute server time rather than a duration, so a
 * phone that stutters catches up instead of drifting a level behind the room —
 * Tap Duel's `fireAt` and Tiles Surfer's spawn schedule make the same choice.
 */
export type ColorMatchState = {
  roundId: number;
  /** 1-based, and unbounded: the ladder's last rung is a formula (spec §2.3). */
  level: number;
  /** The colour to match. */
  target: [number, number, number];
  phase: 'pick' | 'reveal' | 'done';
  /** When picks close, when the reveal starts, when the level ends. */
  picksDueAt: number;
  revealAt: number;
  endsAt: number;
  /** Running totals, every player who has played a level. */
  totals: Record<PlayerId, number>;
  /**
   * Last scored level only — what everyone picked and what it was worth.
   * Empty during `pick`.
   *
   * Three numbers, not one (issue #38): `accuracy` is how close the colour
   * was, 0-100; `reactionMs` is how long that answer took from the level
   * opening; `score` is what actually went on the total, the accuracy bent by
   * the reaction bonus (`colorPoints`). The phone shows all three because the
   * player cannot otherwise tell a slow bullseye from a fast near-miss.
   */
  picks: Record<PlayerId, { rgb: [number, number, number]; accuracy: number; reactionMs: number; score: number }>;
  /** Consecutive levels nobody scored on. At `COLOR_BARREN_ROUNDS` the run ends. */
  barren: number;
  /** Who has locked this level's pick, so the phone can show "3 of 5 in" and
   *  grey out its own button — carries no colour, so it is safe on the wire
   *  even mid-`pick` while `picks` itself stays hidden. */
  confirmed: PlayerId[];
  winner: PlayerId | null;
};

/**
 * Math-o-matic, as every phone needs it. Spec: docs/specs/games/math-o-matic.md §6
 *
 * One frame per question and one per reveal, and the difference between them is
 * the whole anti-cheat story: during `ask` there is nothing on the wire that
 * marks which of the four answers is right (§8). `correct` appears only once
 * the question has closed.
 */
export type MathState = {
  roundId: number;
  /** 0-based question number within the round. Rises to `MATH_QUESTION_CAP`. */
  index: number;
  /** The expression as the player reads it, e.g. `12 + 3 × 4`. */
  text: string;
  /** The four answers, in the order to draw them. */
  answers: number[];
  phase: 'ask' | 'reveal' | 'done';
  /** Absolute server times: when answers close, and when the next question comes. */
  closesAt: number;
  nextAt: number;
  /** Lives left, every player who started the round. Zero means out. */
  lives: Record<PlayerId, number>;
  /** Correct answers so far — the brag, and the tie-break (§2). */
  scores: Record<PlayerId, number>;
  /**
   * Which answer each player tapped. **Empty during `ask`**: a phone that could
   * read the room's taps could read the answer off whichever button the good
   * player picked.
   */
  taps: Record<PlayerId, number>;
  /** Index into `answers`. Null during `ask`, filled at the reveal. */
  correct: number | null;
  /** Players who lost their last life on THIS question, for the reveal. */
  out: PlayerId[];
  winner: PlayerId | null;
  /** A round that ended level at the top, so nobody takes it (§2). */
  draw: boolean;
};

/**
 * Tilt Race, as every phone needs it. Spec: docs/specs/games/tilt-race.md §6
 *
 * The **circuit is on the wire once**, at start, as the referee's own seed plus
 * the rolled centreline. Every phone then drives it locally at 60 fps and
 * reports one arc length four times a second — so a continuous game stays
 * inside the cheap profile in docs/multiplayer.md.
 */
export type TiltState = {
  roundId: number;
  /** The seed the circuit was rolled from. Sent for the record; the points are
   *  sent too, so a phone never has to reproduce the roller exactly. */
  seed: number;
  /** The centreline, in world units. Closed: the last point joins the first. */
  track: { x: number; y: number }[];
  /** One lap, in world units — what a reported `s` is measured against. */
  lapLength: number;
  /** The grid cells the circuit was grown from, for drawing the ground. */
  cells: { x: number; y: number }[];
  phase: 'countdown' | 'running' | 'done';
  /** Absolute server times: when the lights go green, and the run cap. */
  startsAt: number;
  endsAt: number;
  laps: number;
  /** Everyone's progress: arc length round the current lap, and laps done. */
  field: Record<PlayerId, { s: number; lap: number; finished: boolean; left: boolean }>;
  /** Finishing order, filled as phones cross the line. */
  order: PlayerId[];
  winner: PlayerId | null;
};

/**
 * Scream Meter, as every phone needs it. Spec: docs/specs/games/scream-meter.md §6
 *
 * A match is `SCREAM_ROUNDS` of these ten-second windows back to back, each its
 * own prompt, each adding to a running `totals`. `winner`/`draw` describe the
 * whole match, not the round in flight — they are null/false until `phase`
 * reaches `'done'` on the tenth round, the same shape Color Match's ladder uses
 * for its own `totals` versus its per-level `picks`.
 */
export type ScreamState = {
  roundId: number;
  /** 1-based. `rounds` travels alongside it so the phone never has to know
   *  `SCREAM_ROUNDS` on its own — the same reason Tilt Race sends `laps`. */
  round: number;
  rounds: number;
  /** Which vowel or pitch the room was told to scream this round. Never scored (§3). */
  prompt: string;
  /** `'reveal'` sits between one round's close and the next round's countdown —
   *  long enough to read that round's scores before the prompt changes. */
  phase: 'countdown' | 'window' | 'reveal' | 'done';
  /** Absolute server times: when THIS round's screaming starts, and when it closes. */
  startsAt: number;
  endsAt: number;
  /**
   * Who has reported in, this round. During the window this is the row of
   * avatars lighting up — presence only, no numbers, which is what it is
   * still for even now that a live level exists (`levels` below): a phone
   * having REPORTED is a different fact from how loud it currently is.
   */
  reported: PlayerId[];
  /**
   * Every connected player's live loudness this round, 0..1, already relative
   * to their own floor — purely visual, sampled and relayed every
   * `SCREAM_LEVEL_MS` while `phase` is `'window'`, and empty otherwise. This is
   * the one number in the whole message that is never scored and never kept
   * past the round it was drawn for (spec §4, §10).
   */
  levels: Record<PlayerId, number>;
  /** Filled once this round's window closes: each phone's own result. Empty
   *  during `'countdown'`/`'window'`. */
  scores: Record<PlayerId, { score: number; peak: number; partial: boolean }>;
  /** Running sum of `scores.score` across every round completed so far,
   *  including this one once it is in `scores`. */
  totals: Record<PlayerId, number>;
  /** The MATCH winner — null until the tenth round's `'done'`. */
  winner: PlayerId | null;
  /** Everybody tied on total, or nobody ever scored: a legitimate outcome (§7). */
  draw: boolean;
};

/**
 * Together in the Dark, as every phone is *allowed* to know it.
 * Spec: docs/specs/games/together-in-the-dark.md §6
 *
 * **This is the one game in the catalogue whose state is deliberately
 * incomplete.** Every other game can broadcast everything it has — Gravity
 * Shooter ships its entire board, because the board was never secret. Here the
 * hidden information *is* the game, so a modified client handed the full grid
 * would just read the fog and the game would evaporate.
 *
 * So the map is never on the wire. What travels is `lit` (this turn's revealed
 * cells), `seen` (the dim terrain memory), and `escape` only once somebody has
 * actually seen it. Sending the visible subset is cheap and keeps the secret
 * server-side, and it is much easier to get right from the start than to
 * retrofit.
 */
export type DarkState = {
  roundId: number;
  cols: number;
  rows: number;
  /** 0-based turn index. `dark-act` must carry the matching one. */
  turn: number;
  /** Whose turn it is. Turn order is join order (§2). */
  who: PlayerId | null;
  /** Absolute server time the turn is resolved on, one way or another. */
  turnEndsAt: number;
  /** Where the character is. Public — everyone is guiding the same one. */
  at: { x: number; y: number };
  /** Revealed THIS turn, and what each cell held. Goes dark again next turn. */
  lit: { x: number; y: number; kind: string }[];
  /**
   * The dim terrain memory.
   *
   * Terrain is remembered; **monsters never are** (§2.2). Without any memory
   * the team just screenshots the screen and a player who looks away loses
   * everything the room has learned; with monster memory the danger becomes a
   * solved map. Stale monster information that quietly became a lie is the
   * right kind of cruelty.
   */
  seen: { x: number; y: number; kind: string }[];
  /** Only once it has been seen (§12 Q5 asks whether it should be from the
   *  start; this is the tenser answer). */
  escape: { x: number; y: number } | null;
  lives: number;
  /** Turns taken. The record to beat, shown on the results screen (§2). */
  turns: number;
  /** Three lines of what just happened — the shared memory the arguing runs
   *  on, and cheap (§4). */
  log: string[];
  phase: 'playing' | 'done';
  /** Co-op: the room wins or loses together, so this is a flag not a player. */
  won: boolean;
};

/**
 * Color Hunt: one round of the hunt (spec §6).
 *
 * Shorter than Color Match's by one phase — there is no reveal, by design
 * (spec §2): the next target replaces this one the instant scoring completes,
 * because the momentum is the thing this game has that Color Match does not.
 */
export type ColorHuntState = {
  roundId: number;
  round: number;
  target: [number, number, number];
  /** `red` … `magenta` — the phone writes the word on the band, because a word
   *  reads across a room faster than a swatch (spec §4). */
  name: string;
  phase: 'hunt' | 'done';
  dueAt: number;
  endsAt: number;
  totals: Record<PlayerId, number>;
  /** Last scored round only. Empty until the first one is scored. */
  finds: Record<PlayerId, { rgb: [number, number, number]; score: number }>;
  barren: number;
  /** Who has locked this round's pick, so the phone can show "3 of 5 in" and
   *  grey out its own button. */
  confirmed: PlayerId[];
  winner: PlayerId | null;
};

export type TilesSurferState = {
  roundId: number;
  startsAt: number;
  /** The safety cap — a defensive backstop for a run nobody's own lives end (spec §7). */
  endsAt: number;
  /** Each player's own last-reported run. Absent until their first report. */
  scores: Record<PlayerId, TilesSurferRun>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/**
 * Asteroid Race: one player's own run down the field (spec §6).
 *
 * Everything here is what an `asteroid-report` claimed, clamped on arrival to
 * what the clock actually allows (`reachableBy` in worker/asteroidRace.ts) —
 * the referee owns the ranking and the finish, never the flight, because the
 * flight happens on a phone nobody else is looking at (spec §2.2, §8).
 */
export type AsteroidRun = {
  /** Ship lengths down the track. Never decreases within a round. */
  distance: number;
  lives: number;
  /** Rocks clipped so far — shown, never scored (spec §2). */
  hits: number;
  /** Server time they crossed the line, or null. */
  finishedAt: number | null;
  /** No report for `ASTEROID_AWAY_MS`: their ship is frozen on the ladder
   *  until one arrives (spec §7). Recomputed by the referee's own tick. */
  away: boolean;
};

/**
 * Asteroid Race: the whole race, fully public — every run is its own phone's
 * business (spec §2.2), so there is nothing here that is private to begin
 * with, the same shape Tiles Surfer's own state already is for the same
 * reason.
 */
export type AsteroidRaceState = {
  roundId: number;
  startsAt: number;
  /** The 120 s cap. Reaching it hands the race to whoever is furthest (spec §7). */
  endsAt: number;
  /** Each player's own last-reported run. Present for everyone from the start,
   *  at zero, so the ladder has a full field to draw before anybody moves. */
  runs: Record<PlayerId, AsteroidRun>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/** Crowd Race: one player's own last-reported position on the street. */
export type CrowdWalker = {
  x: number;
  /** Up the street, world units. Never decreases within a round (spec §2). */
  y: number;
  /** Server time they crossed `CROWD_COURSE_LENGTH`, or null. */
  finishedAt: number | null;
  /** No report for `CROWD_AWAY_MS`: their avatar freezes where it was until
   *  one arrives (spec §7), the same rule Asteroid Race's own ladder uses. */
  away: boolean;
};

/**
 * Crowd Race: the whole race, fully public — a player's own position is
 * exactly what "you can see each other" (spec §1) needs the room to relay.
 * The crowd itself is never here: every obstacle, bounce and cascade is
 * simulated privately on each phone from `roundId` alone (spec §2.2), so
 * there is nothing about the street for this type to carry.
 */
export type CrowdRaceState = {
  roundId: number;
  startsAt: number;
  /** The safety cap (spec §7). Reaching it hands the race to whoever is furthest. */
  endsAt: number;
  walkers: Record<PlayerId, CrowdWalker>;
  winner: PlayerId | null;
  phase: 'running' | 'done';
};

/** Gravity Shooter: one of the two planets between the ships (spec §2.1).
 *  Rolled once by the referee at round start and never touched again. */
export type GravityPlanet = {
  /** World-normalized coordinates, shared by both viewers and the referee —
   *  the per-seat flip (spec §2.2) happens only at render time. */
  x: number;
  y: number;
  /** World-normalized radius, mapped from the spec's 20-100px range. */
  r: number;
  /** Which of the ~3 planet PNGs to draw. Decorative only. */
  art: number;
};

/** Gravity Shooter: the last shot fired, for the non-shooting client's own
 *  cosmetic replay (spec §2.3) — `hit` is trusted as reported (spec §8),
 *  never re-derived from this replay. `shooter` is a seat, not a player id
 *  (see `GravityShooterState.turn`) — solo mode puts the same player id in
 *  both `seats`, so only the seat says which ship actually fired. */
export type GravityShot = {
  shooter: 0 | 1;
  angle: number;
  strength: number;
  hit: boolean;
  /** The missile came back and struck its own shooter, who pays for it. */
  self?: boolean;
  /** Nobody aimed this one: the referee's own marker for a turn whose shot
   *  clock ran out (spec §2.4). A receiving phone animates no flight for it and
   *  draws the blast on the shooter's own ship instead. An explicit flag rather
   *  than "strength is 0", which since issue #36 is a real, aimable shot — the
   *  weakest one on the ramp. */
  timedOut: boolean;
};

/**
 * Gravity Shooter: the whole match, fully public — both ships and both
 * planets are always visible to both players, so there is nothing here
 * private to begin with (spec §6).
 */
export type GravityShooterState = {
  roundId: number;
  startsAt: number;
  /**
   * Which player's ship sits at which end of the shared canonical board
   * (spec §2.2) — `seats[0]` at world `y = 1`, `seats[1]` at world `y = 0`.
   * Fixed for the whole match, so both clients' render-time flip and every
   * shot's own simulation agree on the same two fixed points without this
   * having to be re-derived from object key order or anything else implicit.
   *
   * In solo mode (`solo: true`) both entries are the same player id — the
   * one connected player takes both seats in turn — which is exactly why
   * every other per-side field below (`health`, `turn`, `GravityShot.shooter`,
   * `winner`) is keyed by SEAT rather than by this id: a player id cannot
   * tell the two ships apart when there is only one of it.
   */
  seats: [PlayerId, PlayerId];
  /**
   * Rolled at round start and re-rolled every `GRAVITY_SHOTS_PER_MAP` resolved
   * shots (spec §2.1) — so the board both players are aiming at changes once
   * each of them has had a turn on it, never mid-exchange. The re-roll rides
   * the same frame that reports the shot which triggered it, which is why a
   * client replaying `lastShot` has to simulate against the planets it was
   * already showing rather than these (`game.ts`'s own `apply`).
   */
  planets: GravityPlanetTrio;
  /**
   * The star's own radius. It always sits dead centre (`gravityStar`), so its
   * position never has to cross the wire — only how big it is this time, which
   * is re-rolled with the planets (spec §2.1).
   */
  starRadius: number;
  /** Resolved shots so far, timeouts included — what the planet re-roll counts. */
  shots: number;
  /** 0-`GRAVITY_MAX_HEALTH`, one per seat. A hit's own damage scales with how
   *  long the missile was in flight (`gravityHitDamage`); the match ends the
   *  instant either reaches 0. */
  health: [number, number];
  turn: 0 | 1;
  /** Deadline for the current turn's `gravity-shot` — a silent shooter is
   *  resolved as a miss here rather than stalling the match (spec §2.4). */
  resolvesAt: number;
  lastShot: GravityShot | null;
  winner: 0 | 1 | null;
  phase: 'running' | 'done';
  /** One connected player takes both seats, alternating turns on one phone
   *  (`docs/specs/backoffice.md` §6) — same idiom as Tap Fighter's own. With both
   *  firing at once, seat 0 is theirs and the other ship plays by itself. */
  solo: boolean;
  /** Both players firing at once (spec §3.1); null turn by turn. `turn`, `resolvesAt`,
   *  `shots` and `lastShot` mean nothing while it is there. */
  volley: GravityVolley | null;
};

/** One missile in the air. The phones fly it themselves from `firedAt`. */
export type GravityFlight = {
  id: number;
  angle: number;
  strength: number;
  firedAt: number;
  /** Known the moment it leaves, and brought forward if the other's missile crosses it. */
  endsAt: number;
  end: 'hit' | 'self' | 'planet' | 'lost' | 'crash';
};

export type GravityVolley = {
  /** By seat: at most one each. */
  flights: [GravityFlight | null, GravityFlight | null];
  /** When a seat that has not fired has its missile go off in its own hands. */
  fuse: [number | null, number | null];
  /** How many times that happened. */
  fizzles: [number, number];
  /** A ship was struck: nobody fires until the sky is clear and the planets have changed. */
  moving: boolean;
  /** Missiles so far, which numbers them. */
  fired: number;
};

/** Spill: one projectile, described once and animated locally from then on. */
export type SpillDrop = {
  dropId: string;
  /** Seat index it left. */
  from: number;
  /** Seat index it is heading for; null when the flick missed the table. */
  to: number | null;
  /**
   * The screen angle it was flicked at, clamped and echoed back. The thrower
   * animates it leaving along this; the target animates it arriving from their
   * own bearing to `from`, which is what makes the aiming legible in both
   * directions.
   */
  angle: number;
  /** 1 for a normal drop, doubling with every catch. */
  size: number;
  launchedAt: number;
  /** Server time it clears the thrower's screen — also their launch lock. */
  leavesAt: number;
  /** Server time it lands. Everything is animated against this. */
  arrivesAt: number;
};

/** Spill: the whole round, as a client needs it after a join or a refresh. */
export type SpillState = {
  roundId: number;
  /** Server time play actually begins — the rules panel owns the time before. */
  startsAt: number;
  /** Player at each seat; the index **is** the physical position. */
  seats: PlayerId[];
  levels: Record<PlayerId, number>;
  /** Players who reached SPILL_LOSE_LEVEL and are now spectating. */
  out: PlayerId[];
  air: SpillDrop[];
  phase: 'running' | 'done';
};

/**
 * Goat Siege: one goat, described once and animated locally from then on.
 *
 * The whole flight is a deterministic arc, so a single message covers it — no
 * position streaming. `lane` is where it crosses the fence (0..1 across the
 * patch) and `seed` fixes the split direction, so every phone draws the same
 * thing without any of them deciding it (spec §5).
 */
export type Goat = {
  goatId: string;
  /** Whose patch it is falling into. */
  victim: PlayerId;
  /** Who lobbed it; null for a kid, which comes from a split, not a player. */
  from: PlayerId | null;
  kind: 'adult' | 'kid';
  lane: number;
  launchedAt: number;
  arrivesAt: number;
  seed: number;
};

export type GoatState = {
  roundId: number;
  /** Server time play actually begins — the rules panel owns the time before. */
  startsAt: number;
  players: PlayerId[];
  cabbages: Record<PlayerId, number>;
  out: PlayerId[];
  air: Goat[];
  phase: 'running' | 'done';
};

/**
 * Sling Puck: the round as the server sees it — which is only the **counts**.
 *
 * There is deliberately no puck geometry here. Each phone simulates its own half
 * and nobody else can see it, so positions are private to a client and the only
 * shared fact is how many pucks are on each side (spec §4).
 */
export type SlingState = {
  roundId: number;
  /** Server time play actually begins — the rules panel owns the time before. */
  startsAt: number;
  /** Exactly two, in seat order. */
  players: PlayerId[];
  pucks: Record<PlayerId, number>;
  phase: 'running' | 'done';
};

/**
 * Cat and Mouse: one player on the floor.
 *
 * Position is in the isotropic board units of spec §5 — `x` 0..1, `y`
 * 0..`1 / CM_BOARD_ASPECT` — so every phone agrees where everyone is regardless
 * of its own shape.
 */
export type CatMouseActor = {
  playerId: PlayerId;
  x: number;
  y: number;
  /** Mice only. The cat has no lives; it cannot be caught. */
  lives: number;
  /**
   * Server time this mouse becomes catchable again, or 0.
   *
   * Sent rather than derived because the client draws the untouchable outline
   * from it (spec §7) and the server is the only thing that knows the deadline.
   */
  graceUntil: number;
  out: boolean;
};

export type CatMouseState = {
  roundId: number;
  /** Server time play begins. The rules panel owns the window before it. */
  startsAt: number;
  /** Whose turn it is to be the cat. Exactly one per round. */
  catId: PlayerId;
  /** Host's choice, echoed so every client renders and predicts the same game. */
  drag: 'direct' | 'capped';
  actors: CatMouseActor[];
  endsAt: number;
  phase: 'running' | 'done';
};

export type ServerMessage =
  /** Sent once, immediately after a successful join. */
  | {
      t: 'welcome';
      s: number;
      d: { you: PlayerId; serverTime: number; room: RoomSnapshot };
    }
  /** Any change to the player list or the host. */
  | { t: 'presence'; s: number; d: RoomSnapshot }
  | { t: 'pong'; d: { at: number; serverTime: number } }
  /**
   * A duel has begun. `fireAt` is server time — render it with client.now().
   * `startsAt` is when the rules panel clears; `fireAt` is always after it, so
   * the signal can never fire behind a covered screen. Sent explicitly rather
   * than derived, because `fireAt` carries a random spread on top.
   *
   * `target` is where the thing to tap appears, as fractions of the viewport.
   * The **server** picks it, so it is the same spot on every screen — a target
   * drawn somewhere different for each player would hand the round to whoever
   * got the luckiest placement.
   */
  | {
      t: 'arm';
      s: number;
      d: {
        roundId: number;
        fireAt: number;
        startsAt: number;
        target: { x: number; y: number };
        /**
         * How fast the target drifts this round — see `driftSpeed`.
         *
         * Sent rather than derived, even though every phone could compute it from the
         * scores it has: a phone that joined mid-match has not seen those results, and a
         * target moving at a different speed on one screen hands that player either an
         * easier round or an impossible one. Everything about this target is on the wire
         * for exactly that reason (spec §4).
         */
        speed: number;
      };
    }
  /** Only the offender is told, and only they see it. */
  | { t: 'false-start'; d: { roundId: number } }
  | { t: 'result'; s: number; d: RoundResult }
  /** Pass the Bomb: the bomb is now here. Late frames with a lower `s` are dropped. */
  | {
      t: 'bomb';
      s: number;
      d: { roundId: number; holder: PlayerId; alive: PlayerId[]; match: BombMatch };
    }
  /** Pass the Bomb: the fuse expired on `victim`. */
  | {
      t: 'boom';
      s: number;
      d: {
        roundId: number;
        victim: PlayerId;
        alive: PlayerId[];
        /**
         * Whether that was the end of the round.
         *
         * The referee's call, not the phone's: "a boom that leaves one player or none" is
         * right for the elimination rounds and wrong for the other two ways a round ends
         * — a two-player round finishes after one boom with nobody left to pass to, and
         * the safety cap finishes one with a whole circle left.
         */
        over: boolean;
        match: BombMatch;
      };
    }
  /** Grid Attack: the board, whole. Late frames with a lower `s` are dropped. */
  | { t: 'grid'; s: number; d: GridState }
  /** Squash Mosquitoes: the shared state — pattern, everyone's count, phase, winner. */
  | { t: 'squash'; s: number; d: SquashState }
  /**
   * Squash Mosquitoes: sent to **one player only** — their own board.
   *
   * Never broadcast. Everyone else's screen only ever learns this player's
   * squashed *count*, carried in `squash` instead (spec §6, §9).
   */
  | { t: 'squash-board'; s: number; d: { roundId: number; board: SquashBoard } }
  /** Neon Fall: the whole round, every tick. Late frames with a lower `s` are dropped. */
  | { t: 'neon'; s: number; d: NeonFallState }
  /** Tap Tap Music: the shared state — order, everyone's remaining count, phase, winner. */
  | { t: 'taptap'; s: number; d: TapTapState }
  /** 100 Taps: the shared state — the number-to-cell layout, remaining counts, phase, winner. */
  | { t: 'taps100'; s: number; d: Taps100State }
  /** UFO Hunt: the shared saucer and everyone's score. */
  | { t: 'ufo-hunt'; s: number; d: UfoHuntState }
  | { t: 'tttt'; s: number; d: TttState }
  | { t: 'fighter'; s: number; d: TapFighterState }
  /** Aliens love cows: the whole match — fully public, spec §6. */
  | { t: 'abduct'; s: number; d: AbductState }
  /** Tiles Surfer: everyone's last-reported numbers, fully public — spec §6. */
  | { t: 'tiles'; s: number; d: TilesSurferState }
  /** Gravity Shooter: the whole match — planets, health, turn, phase, winner. */
  | { t: 'gravity'; s: number; d: GravityShooterState }
  /** Asteroid Race: everyone's last-reported run, fully public — spec §6. */
  | { t: 'asteroid'; s: number; d: AsteroidRaceState }
  /** Color Match: the level in flight, and what the last one was worth. */
  | { t: 'color-match'; s: number; d: ColorMatchState }
  | { t: 'math'; s: number; d: MathState }
  | { t: 'tilt'; s: number; d: TiltState }
  | { t: 'scream'; s: number; d: ScreamState }
  | { t: 'dark'; s: number; d: DarkState }
  /** Crowd Race: every player's own last-reported position, plus the race's
   *  own phase and winner. The crowd is never here (spec §2.2, §6). */
  | { t: 'crowd'; s: number; d: CrowdRaceState }
  /** Color Hunt: the target in flight, and what the last one was worth. */
  | { t: 'color-hunt'; s: number; d: ColorHuntState }
  | { t: 'rhino-spin'; s: number; d: RhinoSpinState }
  | { t: 'maximum-jump'; s: number; d: MaximumJumpState }
  | { t: 'blink-tapper'; s: number; d: BlinkTapperState }
  | { t: 'double-fusion'; s: number; d: MergeRushState }
  | { t: 'tentacules'; s: number; d: TentaculesState }
  | { t: 'vortex'; s: number; d: VortexState }
  | { t: 'brick-pong'; s: number; d: PongState }
  | { t: 'brick-pong-ball'; s: number; d: { roundId: number; to: PlayerId; ball: PongBall } }
  /** Relayed: `to` serves a ball again, one of theirs the other lost. */
  | { t: 'brick-pong-serve'; s: number; d: { roundId: number; to: PlayerId } }
  | { t: 'popcorn'; s: number; d: PopcornState }
  | { t: 'puff-up'; s: number; d: PuffState }
  | { t: 'core-breaker'; s: number; d: CoreState }
  | { t: 'color-bazar'; s: number; d: BazarState }
  | { t: 'orbicube'; s: number; d: OrbiState }
  | { t: 'waterworld'; s: number; d: WaterState }
  /** Waterworld: the week's chart, or null if the sea cannot be reached. */
  | { t: 'water-map'; s: number; d: { chart: SeaChart | null } }
  /** Waterworld: these chunks, whole, in place of what the phone had. */
  | { t: 'water-chunks'; s: number; d: { roundId: number; chunks: SeaChunk[] } }
  | { t: 'water-at'; s: number; d: { roundId: number; id: PlayerId; x: number; y: number } }
  /** Waterworld: a treasure is gone; `by` is null when another room had it first. A chest (1) leaves a lighthouse. */
  | { t: 'water-taken'; s: number; d: { roundId: number; x: number; y: number; kind: 0 | 1 | null; by: PlayerId | null } }
  | { t: 'water-islet'; s: number; d: { roundId: number; islet: Islet; by: PlayerId } }
  | { t: 'chained'; s: number; d: ChainState }
  | { t: 'chain-bodies'; s: number; d: ChainBodies }
  | { t: 'chain-things'; s: number; d: ChainThings }
  | { t: 'climb'; s: number; d: ClimbState }
  | { t: 'climb-now'; s: number; d: { roundId: number; duo: number; piece: ClimbPiece; rev: number; climber: Climber; k: number } }
  | { t: 'climb-board'; s: number; d: { roundId: number; duo: number; side: ClimbSide; why: ClimbWhy[] } }
  | { t: 'maze'; s: number; d: MazeState }
  /** Maze Duo, to one duo: what changed. `things` is all of them for Lost, and for Master those met. */
  | { t: 'maze-duo'; s: number; d: { roundId: number; duo: number; side: MazeSide; things: MazeThing[]; why: MazeWhy[] } }
  | { t: 'maze-lit'; s: number; d: { roundId: number; duo: number; light: MazeLamp } }
  | { t: 'maze-lost'; s: number; d: { roundId: number; duo: number; x: number; y: number; a: number } }
  | { t: 'fossils'; s: number; d: FossilState }
  /** Jump on Me: the week's tower, or null if it cannot be reached. */
  | { t: 'fossil-map'; s: number; d: { chart: TowerChart | null } }
  /** Jump on Me: these floors, whole, in place of what the phone had. */
  | { t: 'fossil-floors'; s: number; d: { roundId: number; floors: FossilFloor[] } }
  | { t: 'fossil-at'; s: number; d: { roundId: number; id: PlayerId; x: number; y: number } }
  /** A shot, relayed for every phone to draw: fired by `id` at round time `at`. */
  | { t: 'core-shot'; s: number; d: CoreShot }
  /** Gravity Shooter: the shooter's missile, turning as they aim — relayed, never stored. */
  | { t: 'gravity-aim'; s: number; d: { roundId: number; id: PlayerId; angle: number } }
  | { t: 'orbit-hop'; s: number; d: OrbitState }
  /** A player's ball, relayed as they sent it: the phones fly it on from there. */
  | { t: 'orbit-ball'; s: number; d: { roundId: number; id: PlayerId; ball: OrbitBall } }
  /** Infinite: how many players from other rooms are on each planet, and how many have ever reached each milestone. */
  | { t: 'orbit-crowd'; s: number; d: { roundId: number; crowd: [number, number][]; milestones: [number, number][] } }
  | { t: 'tale-clash'; s: number; d: TaleState }
  | { t: 'beach-hunt'; s: number; d: BeachState }
  /** Every dig the referee has applied, in order: `from` is the first's number. */
  | { t: 'beach-dug'; s: number; d: { roundId: number; from: number; digs: number[][]; by: PlayerId } }
  /** The sand as the referee has it, for a phone that joins mid-round: `seq` digs in. */
  | { t: 'beach-sand'; s: number; d: { roundId: number; seq: number; sand: number[] } }
  /** One player's action result, for the effects (a crack, a map read only they see). */
  | { t: 'beach-event'; s: number; d: { roundId: number; id: number; event: string; by: PlayerId; gain: number } }
  | { t: 'room-redirect'; s: number; d: { code: string; game: string } }
  /**
   * Tap Tap Music: sent to **one player only** — their own cleared
   * cells, in the order they actually tapped them (spec §2, §6).
   *
   * A shrink from the last one sent IS the "you missed" signal — there is
   * no separate message for it, the same way Squash Mosquitoes has none for
   * a mosquito that was already squashed. `taptapWindow(order, cleared)`
   * derives the up-to-`TAPTAP_WINDOW_SIZE` lit cells from this and the
   * public `order` — nothing here says which cells are lit, only which are
   * already gone.
   */
  | { t: 'taptap-progress'; s: number; d: { roundId: number; cleared: number[] } }
  /**
   * 100 Taps: sent to **one player only** — their own cleared cells, in the
   * order they actually tapped them (spec §2, §6). Same shape as
   * `taptap-progress`; a shrink is the "you missed" signal here too.
   */
  | { t: 'taps100-progress'; s: number; d: { roundId: number; cleared: number[] } }
  /** Tic-Tac-Tic-Tac-Toe: the authoritative nested-board state. */
  | { t: 'tttt'; s: number; d: TttState }
  /** Pass the Bomb: too many bumps too fast — this player's bumps are muted briefly. */
  | { t: 'calm-down'; d: { untilServerTime: number } }
  /** Steady Hand: the state of the room. `w` is everyone's last wobble, for the meters. */
  | {
      t: 'steady';
      s: number;
      d: {
        roundId: number;
        tolerance: number;
        startsAt: number;
        endsAt: number;
        alive: PlayerId[];
        lives: Record<PlayerId, number>;
        w: Record<PlayerId, number>;
      };
    }
  /** Steady Hand: somebody flinched and spent a life. */
  | {
      t: 'steady-hit';
      s: number;
      d: { roundId: number; victim: PlayerId; lives: number; graceUntil: number };
    }
  /** Steady Hand: somebody spent their last life, or put the phone down. */
  | {
      t: 'steady-out';
      s: number;
      d: { roundId: number; victim: PlayerId; reason: 'moved' | 'parked' | 'left'; alive: PlayerId[] };
    }
  /** Steady Hand: round over. `times` is survival in ms, per player. */
  | {
      t: 'steady-end';
      s: number;
      d: { roundId: number; winner: PlayerId | null; times: Record<PlayerId, number> };
    }
  /** Ghost Hunt: the shared sequence, and how far down it everyone has got. */
  | {
      t: 'hunt';
      s: number;
      d: {
        roundId: number;
        /**
         * The ghosts, in order, in DEGREES — and relative to each player's OWN
         * forward, not to north. Everyone hunts the same sequence, so it is a fair
         * race, but each reads it against their own calibration (ghost-hunt.md §3).
         *
         * The whole sequence rather than just the live one, because progress is
         * PER PLAYER: a fast player must not yank the ghost off somebody else's
         * screen mid-sweep, and two people finding the same ghost both score
         * (spec §7).
         */
        targets: { azimuth: number; elevation: number }[];
        /** Which target each player is on. A `found` for any other index is stale. */
        index: Record<PlayerId, number>;
        endsAt: number;
        /** How many ghosts each player has caught. */
        scores: Record<PlayerId, number>;
        /**
         * Time spent searching, per player, in ms.
         *
         * Cumulative across their finds and measured by the server, so it cannot be
         * beaten by a client with a generous clock. Not the score itself — it is what the
         * score is computed FROM, and what the end screen turns into an average.
         */
        totals: Record<PlayerId, number>;
        /**
         * The score: `HUNT_POINTS_PER_FIND` a ghost, less the seconds each one took.
         *
         * Summed by the referee rather than derived here from `scores` and `totals`,
         * because the per-find floor is not something a total can be un-mixed back into.
         */
        points: Record<PlayerId, number>;
      };
    }
  /**
   * Ghost Hunt: round over, with everyone's find times.
   *
   * `fastest` and `slowest` are per player and in ms, `0` for anyone who caught nothing.
   * The average is not sent — it is `totals / scores`, and a number the receiver can
   * divide for itself is a number that cannot disagree with the two it came from.
   */
  | {
      t: 'hunt-end';
      s: number;
      d: {
        roundId: number;
        scores: Record<PlayerId, number>;
        totals: Record<PlayerId, number>;
        points: Record<PlayerId, number>;
        fastest: Record<PlayerId, number>;
        slowest: Record<PlayerId, number>;
      };
    }
  /** Shake Rush: where everyone is on the track, and who has finished. */
  | {
      t: 'rush';
      s: number;
      d: {
        roundId: number;
        endsAt: number;
        /** Shakes travelled, per player. `RUSH_DISTANCE` is the line. */
        at: Record<PlayerId, number>;
        /** Finish order so far, first to last. */
        finished: PlayerId[];
        /** Players whose phone has stopped reporting — their runner is frozen. */
        away: PlayerId[];
      };
    }
  /** Shake Rush: round over. `order` is the finish order, then the furthest of the rest. */
  | {
      t: 'rush-end';
      s: number;
      d: { roundId: number; order: PlayerId[]; at: Record<PlayerId, number> };
    }
  /** Spill: full state. Sent at round start and after any resync. */
  | { t: 'spill'; s: number; d: SpillState }
  /**
   * Spill: something is in the air. Carries `levels` because flinging is the
   * one thing that empties your phone — without it your own counter would sit
   * unchanged until the drop landed a second and a half later.
   *
   * `replaces` is the id of the caught drop this one was thrown *from*, so the
   * thrower knows the payload has left their hands. Without it the client keeps
   * a phantom hold forever and every later flick is rejected server-side.
   */
  | {
      t: 'drop';
      s: number;
      d: SpillDrop & { levels: Record<PlayerId, number>; replaces?: string };
    }
  /** Spill: `by` grabbed it mid-approach; it is now theirs to re-fling. */
  | { t: 'caught'; s: number; d: { dropId: string; by: PlayerId; size: number; soaksAt: number } }
  /** Spill: it landed. `on` is null when the flick missed the table entirely. */
  | {
      t: 'land';
      s: number;
      d: {
        dropId: string;
        on: PlayerId | null;
        size: number;
        levels: Record<PlayerId, number>;
        out: PlayerId[];
      };
    }
  /** Spill: round over. `winnerId` emptied their phone, or was last standing. */
  | {
      t: 'spill-over';
      s: number;
      d: { roundId: number; winnerId: PlayerId | null; levels: Record<PlayerId, number> };
    }
  /** Goat Siege: full state. Sent at round start and after any resync. */
  | { t: 'siege'; s: number; d: GoatState }
  /** Goat Siege: a goat is in the air. */
  | { t: 'goat'; s: number; d: Goat }
  /** Goat Siege: shooed — it becomes these kids, which must each be tapped. */
  | { t: 'split'; s: number; d: { goatId: string; by: PlayerId; kids: Goat[] } }
  /** Goat Siege: a goat landed and ate. */
  | { t: 'chomp'; s: number; d: { goatId: string; victim: PlayerId; cabbages: Record<PlayerId, number>; out: PlayerId[] } }
  /** Goat Siege: round over. */
  | {
      t: 'siege-over';
      s: number;
      d: { roundId: number; winnerId: PlayerId | null; cabbages: Record<PlayerId, number> };
    }
  /** Sling Puck: full state. Sent at round start and after any resync. */
  | { t: 'sling'; s: number; d: SlingState }
  /**
   * Sling Puck: a puck arrived. **Already rotated into the receiver's frame**,
   * so `x` and the velocity can be handed straight to the local simulation.
   *
   * `at` is the server time it crossed; the receiver advances it by the time
   * since, so a puck does not visibly stall for the length of the trip. `pucks`
   * rides along because a crossing is the only thing that changes the score.
   */
  | {
      t: 'puck';
      s: number;
      d: {
        from: PlayerId;
        to: PlayerId;
        x: number;
        vx: number;
        vy: number;
        at: number;
        pucks: Record<PlayerId, number>;
      };
    }
  /** Sling Puck: round over. `winnerId` cleared their side, or had fewest at the cap. */
  | {
      t: 'sling-over';
      s: number;
      d: { roundId: number; winnerId: PlayerId | null; pucks: Record<PlayerId, number> };
    }
  /** Cat and Mouse: full state. Sent at round start and after any resync. */
  | { t: 'cm'; s: number; d: CatMouseState }
  /**
   * Cat and Mouse: one tick of positions (spec §4).
   *
   * Deliberately not the whole state — this goes out `CM_TICK_HZ` times a second
   * and lives and grace change only on a catch. `at` is the server time the tick
   * was taken, so clients interpolate against a real instant rather than against
   * their own arrival time.
   *
   * `pos` is keyed by player id, each `[x, y]` — a tuple rather than an object
   * because this is the one message whose size is multiplied by the tick rate.
   */
  | {
      t: 'cm-frame';
      s: number;
      d: { roundId: number; at: number; pos: Record<PlayerId, [number, number]> };
    }
  /** Cat and Mouse: the cat touched a mouse. Only the server decides this (spec §9). */
  | {
      t: 'cm-catch';
      s: number;
      d: {
        roundId: number;
        victim: PlayerId;
        lives: number;
        /** Server time the victim is catchable again. */
        graceUntil: number;
        out: boolean;
        /** Where the victim reappears — the centre of the floor (spec §6). */
        x: number;
        y: number;
      };
    }
  /** Cat and Mouse: round over. `catWins` when every mouse ran out of lives. */
  | {
      t: 'cm-over';
      s: number;
      d: {
        roundId: number;
        catWins: boolean;
        /** Mice still alive at the end. Empty when the cat won. */
        survivors: PlayerId[];
        /** How long the mice lasted, in ms — what the result screen shows. */
        lastedMs: number;
      };
    }
  | { t: 'error'; d: { code: ErrorCode; message: string } };

export const MAX_PLAYERS = 10;

/**
 * How long the rules panel holds the screen at the top of every round.
 *
 * The server knows about it rather than it being pure decoration: Tap Duel
 * pushes `fireAt` past it so the signal cannot land behind the panel, and Spill
 * and Goat Siege reject input until it has elapsed. A window the client alone
 * respected would just be a head start for anyone who skipped it.
 */
export const PREROUND_MS = 4_000;

/**
 * How long the rules panel holds the screen for round `roundId` of a room.
 *
 * **Only the first round gets one.** "Play again" means everybody has just read
 * the rules and played a round of the thing, so showing them again is four
 * seconds of being told what you already know — and it lands right when the room
 * is keenest to go again.
 *
 * The window collapses to zero rather than the panel merely being hidden: a
 * silent four-second wait on a live-looking board is worse than the panel it
 * replaced. Deciding it here, from a number the server owns, is what keeps the
 * client's panel and the server's input gate agreeing.
 */
export function preroundFor(roundId: number): number {
  return roundId <= 1 ? PREROUND_MS : 0;
}

/** Hard cap on an inbound frame; anything larger is dropped (docs/architecture.md §4). */
export const MAX_FRAME_BYTES = 8 * 1024;

/** Per-player inbound budget (docs/multiplayer.md §4). */
export const RATE_LIMIT_MSGS = 20;
export const RATE_LIMIT_WINDOW_MS = 1000;

/** How long a dropped player keeps their seat (docs/multiplayer.md §1). */
export const RECONNECT_GRACE_MS = 60_000;

/**
 * How long a dropped host keeps the host role before it passes to someone
 * else. Much shorter than the seat grace: a page refresh completes in ~1–2 s
 * and must not cost you the role, but a player who has genuinely walked off
 * must not block the room for a whole minute.
 */
export const HOST_GRACE_MS = 8_000;

/* ------------------------------------------------------------------ */
/* Tap Duel timing (docs/specs/games/tap-duel.md)                       */
/* ------------------------------------------------------------------ */

/** The signal fires somewhere in this window after the duel starts. */
export const FIRE_MIN_MS = 3_000;
export const FIRE_MAX_MS = 6_000;

/** No valid tap within this long after the signal → no contest. */
export const DUEL_TIMEOUT_MS = 5_000;

/**
 * Below this, it is not a human reflex — simple visual reaction is ~200 ms and
 * the record is around 100 ms. Anything faster is a scripted tap and is scored
 * as a false start (tap-duel.md §8).
 */
export const MIN_HUMAN_REACTION_MS = 80;

/** Tolerance for a client clock that runs slightly ahead of the server's. */
export const CLOCK_SKEW_TOLERANCE_MS = 250;

export const WIN_SCORE = 3;

/**
 * Where the target may appear, as fractions of the viewport.
 *
 * Inset from every edge so it is never half off-screen, and kept clear of the
 * top-right corner where the gear lives — a target under the menu button would
 * be a target you cannot tap without opening the menu.
 */
/**
 * Points that take the match. First there wins it.
 *
 * A duel is one tap, so a single round is a coin toss between two quick people; ten of
 * them is a contest. The rounds themselves are unchanged — this is the number that says
 * when to stop.
 */
export const DUEL_MATCH_TARGET = 10;

/**
 * How fast the target drifts, as a multiple of the base leg speed, given how many rounds
 * this match has already decided.
 *
 * **Slow at first and faster with every point scored.** The first duel of a match is
 * nearly a still target — a fair test of reaction and nothing else — and by the tenth the
 * thumb has to follow something that is genuinely moving. That ramp is the difficulty
 * curve of a match, and it costs nothing: the drift is a pure function of elapsed time
 * (`drift.ts`), so scaling the time scales the speed.
 *
 * Capped, because the walk is legs of a fixed length: past about twice speed the target
 * changes direction faster than a hand can react, which stops being harder and starts
 * being arbitrary.
 */
export const DRIFT_SPEED_START = 0.8;
export const DRIFT_SPEED_STEP = 0.15;
export const DRIFT_SPEED_MAX = 2.2;

export function driftSpeed(roundsDecided: number): number {
  const n = Number.isFinite(roundsDecided) && roundsDecided > 0 ? roundsDecided : 0;
  return Math.min(DRIFT_SPEED_MAX, DRIFT_SPEED_START + n * DRIFT_SPEED_STEP);
}

export const TARGET_MIN_X = 0.2;
export const TARGET_MAX_X = 0.8;
export const TARGET_MIN_Y = 0.3;
export const TARGET_MAX_Y = 0.78;

/** Pick a target position. Server-side, so every screen gets the same one. */
export function randomTarget(): { x: number; y: number } {
  return {
    x: TARGET_MIN_X + Math.random() * (TARGET_MAX_X - TARGET_MIN_X),
    y: TARGET_MIN_Y + Math.random() * (TARGET_MAX_Y - TARGET_MIN_Y),
  };
}

/* ------------------------------------------------------------------ */
/* Pass the Bomb (docs/specs/games/pass-the-bomb.md)                          */
/* ------------------------------------------------------------------ */

/** First fuse is drawn in this window; both bounds shrink after each boom. */
export const FUSE_MIN_MS = 8_000;
export const FUSE_MAX_MS = 25_000;
export const FUSE_SHRINK = 0.85;
export const FUSE_FLOOR_MIN_MS = 5_000;
export const FUSE_FLOOR_MAX_MS = 12_000;

/** Two bumps this close together, from different players, are one contact. */
export const BUMP_PAIR_WINDOW_MS = 250;

/** Per-player bump budget; exceeding it mutes their bumps briefly. */
export const BUMP_QUOTA = 6;
export const BUMP_QUOTA_WINDOW_MS = 10_000;
export const BUMP_MUTE_MS = 3_000;

/**
 * Two is a game.
 *
 * It was three, on the reasoning that two players is a duel rather than a party game. In
 * practice that is the number that stops a round happening at all: two phones on a table
 * is the commonest way this gets played, and refusing it sends people to another game.
 * With two, one boom ends the round — which is short, and short is fine.
 *
 * These per-game limits are **derived from `players.ts`**, which is the one place
 * they are written, so a card and its referee cannot promise different numbers.
 * Indexed reads rather than `export const [MIN, MAX] = …`: a destructured export
 * makes Rollup conservative about tree-shaking.
 */
export const BOMB_MIN_PLAYERS = PLAYERS['pass-the-bomb'][0];
export const BOMB_MAX_PLAYERS = PLAYERS['pass-the-bomb'][1];

/** A round is hard-capped, per the safety rules in the spec. */
export const BUMP_ROUND_CAP_MS = 5 * 60_000;

/**
 * A two-player match: three short rounds, one boom each.
 *
 * With two people the first boom is also the last — there is nobody left to pass to — so a
 * round is over in one explosion, and one explosion is not an evening. Three of them, tallied
 * like any other round, decide it. Odd, so the match cannot end in a tie.
 */
export const BOMB_DUEL_ROUNDS = 3;

/**
 * A three-or-more match: one round, played to a last player standing.
 *
 * With three or more, a boom eliminates for the rest of the MATCH, not just the round in
 * progress — so the round already runs to a single survivor, and that survivor is the match.
 * A second round would just be repeating a game that already answered the only question it
 * asks.
 */
export const BOMB_CLASSIC_ROUNDS = 1;

/* ------------------------------------------------------------------ */
/* Grid Attack (docs/specs/games/grid-attack.md)                        */
/* ------------------------------------------------------------------ */

/** Four by four, per player. Sixteen cells to defend and sixteen to break. */
export const GRID_SIZE = 4;
export const GRID_CELLS = GRID_SIZE * GRID_SIZE;

/** Lives, and therefore how many of your cells may burst before you lose. */
export const GRID_LIVES = 5;

/**
 * Taps to arm a cell, and to save one. The same number both ways on purpose: attack and
 * defence cost the same, so the race is about noticing rather than about button mashing.
 */
export const GRID_TAPS = 3;

/**
 * How long a run of taps may take before it is a new run.
 *
 * Without this the game breaks completely rather than subtly: tap progress that never
 * decays lets an attacker leave two taps on all sixteen cells at leisure and then finish
 * them in one sweep, arming the whole grid at once against a defender who cannot possibly
 * save sixteen cells in two seconds. Three taps has to mean three taps *quickly*, which is
 * also what it means when a person says it.
 */
export const GRID_TAP_WINDOW_MS = 1_200;

/** From armed to burst. The pulse accelerates across exactly this. */
export const GRID_FUSE_MS = 2_000;

/**
 * How long the referee waits for both phones to say they are looking at the board.
 *
 * A backstop, not the rule — the rule is that both tap the fullscreen button. This stops
 * one person who put their phone down from stranding the other in a lobby that has already
 * started.
 */
export const GRID_READY_WAIT_MS = 30_000;

/** A round is hard-capped, like every other. */
export const GRID_ROUND_CAP_MS = 5 * 60_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const GRID_MIN_PLAYERS = PLAYERS['grid-attack'][0];
export const GRID_MAX_PLAYERS = PLAYERS['grid-attack'][1];

/* ------------------------------------------------------------------ */
/* Spill (docs/specs/games/spill.md)                                    */
/* ------------------------------------------------------------------ */

/** Two is a duel; above four the ring gets too crowded to aim (spec §12). */
export const SPILL_MIN_PLAYERS = PLAYERS.spill[0];
export const SPILL_MAX_PLAYERS = PLAYERS.spill[1];

/** Start half full; reach the ceiling and you are out (spec §3). */
export const SPILL_START_LEVEL = 20;
export const SPILL_LOSE_LEVEL = 40;

/**
 * Flick speed is clamped rather than rejected: a fast screen and a cheat look
 * identical from here, and silently capping is better UX than an accusation
 * (spec §9). Units are screen heights per second.
 */
export const SPILL_SPEED_MIN = 0.5;
export const SPILL_SPEED_MAX = 6;

/** Bounds on how long a drop takes to clear the thrower's screen (spec §4). */
export const SPILL_LOCK_MIN_MS = 250;
export const SPILL_LOCK_MAX_MS = 1_200;

/** Time spent over the table, visible to nobody. */
export const SPILL_GAP_MS = 200;

/** How long a drop is visible to its target before it lands — the catch window. */
export const SPILL_APPROACH_MS = 900;

/** Hold a caught drop longer than this and it soaks in, doubled (spec §5). */
export const SPILL_HOLD_MS = 2_500;

/**
 * Aim tolerance as a fraction of the half-gap between seats (spec §2).
 *
 * Below 1 there is always a sliver you can miss through — and a miss now costs
 * you the throw, so that sliver is what makes aiming a skill rather than a
 * formality.
 *
 * It said 0.7 of the half-gap for a long time while `aimTolerance` actually
 * computed 0.7 of the *whole* gap: 1.40× the half-gap, so the windows overlapped
 * and `aimSeat` delivered 95% of every forward flick at a table of four. There
 * was nothing to aim at, and players did the rational thing and stopped aiming.
 * `spillGeometry.test.ts` now pins the window under the half-gap so this cannot
 * come back.
 */
export const SPILL_AIM_FRACTION = 0.9;

/** A round is capped like every other, so a stalemate cannot run forever. */
export const SPILL_ROUND_CAP_MS = 5 * 60_000;

/* ------------------------------------------------------------------ */
/* Goat Siege (docs/specs/games/goat-siege.md)                          */
/* ------------------------------------------------------------------ */

export const SIEGE_MIN_PLAYERS = PLAYERS['goat-siege'][0];
export const SIEGE_MAX_PLAYERS = PLAYERS['goat-siege'][1];

/** All provisional until a play test — spec §3. */
export const SIEGE_CABBAGES = 6;
export const SIEGE_ADULT_FLIGHT_MS = 2_500;
export const SIEGE_KID_FLIGHT_MS = 1_200;
export const SIEGE_KIDS_PER_SPLIT = 2;
export const SIEGE_LOB_COOLDOWN_MS = 1_500;

/** A round is capped like every other, so a stalemate cannot run forever. */
export const SIEGE_ROUND_CAP_MS = 5 * 60_000;

/* ------------------------------------------------------------------ */
/* Sling Puck (docs/specs/games/sling-puck.md)                          */
/* ------------------------------------------------------------------ */

/** Two phones nose to nose. Not a range — the board is the join between them. */
export const SLING_PLAYERS = PLAYERS['sling-puck'][0];

/** Starting pucks per side. Mirrors `SLING_PUCKS` in the client physics (spec §6). */
export const SLING_START_PUCKS = 5;

/**
 * Floor on how fast crossings may arrive from one player.
 *
 * Not a fairness rule — a good human throw takes over a second, so this never
 * touches real play. It is the cheap half of the anti-cheat in spec §10: it caps
 * how fast a modified client can empty its side, and it costs nothing.
 */
export const SLING_MIN_GAP_MS = 250;

/**
 * Crossings accepted back to back before the floor above starts to bite.
 *
 * A hard one-per-`SLING_MIN_GAP_MS` would assume "no human throws twice at
 * once". A human does not have to: one shot can knock a second puck through a
 * few frames later, and knocking pucks through is the whole point of the sling.
 */
export const SLING_CROSS_BURST = 3;

/** Plausible arrival speed. A forged crossing cannot spawn a puck faster than this. */
export const SLING_SPEED_MAX = 2.5;

/** A round is capped like every other, so a stalemate cannot run forever. */
export const SLING_ROUND_CAP_MS = 3 * 60_000;

/* ------------------------------------------------------------------ */
/* Cat and Mouse (docs/specs/games/cat-and-mouse.md)                    */
/* ------------------------------------------------------------------ */

export const CM_MIN_PLAYERS = PLAYERS['cat-and-mouse'][0];
export const CM_MAX_PLAYERS = PLAYERS['cat-and-mouse'][1];

/**
 * Floor width ÷ height. Portrait, because the phone is (spec §5).
 *
 * The floor is letterboxed into whatever screen it lands on, so this number —
 * not the screen's own ratio — is what makes a diagonal run straight on every
 * phone.
 */
export const CM_BOARD_ASPECT = 0.75;

/** Bottom edge in board units. `x` is 0..1; `y` is 0..this. */
export const CM_BOARD_H = 1 / CM_BOARD_ASPECT;

/**
 * Broadcast rate. One frame per tick regardless of how many fingers are moving,
 * which is what bounds the cost of the catalogue's first position-streaming game
 * (spec §4). Clients interpolate, so this is not the frame rate they see.
 */
export const CM_TICK_HZ = 15;
export const CM_TICK_MS = Math.round(1000 / CM_TICK_HZ);

/*
 * The tunables below are all provisional until a play test — spec §13. The two
 * that matter most are CM_CAT_COOLDOWN_MS (does it kill scribbling without making
 * the cat feel broken?) and CM_LIVES against CM_ROUND_CAP_MS, which may want
 * different values per drag mode.
 */

/** How near your own icon a touch counts as grabbing it, in board widths. */
export const CM_GRAB_SLOP = 0.09;

/**
 * `capped` only. Board widths per second.
 *
 * Raised from 0.55, which crossed the board in about one and four-fifths seconds and read
 * as a trudge rather than a chase — the mode is the default now, so this is the speed the
 * game has, not a speed one setting has. The cat's factor is untouched: the asymmetry was
 * never the problem, the pace was.
 */
export const CM_MOUSE_SPEED = 0.7;

/**
 * The cat's speed as a multiple of a mouse's.
 *
 * One base speed and a factor, rather than an absolute per role: the asymmetry
 * is the interesting number, and a single factor cannot drift out of step with
 * itself the way two absolutes can (spec §6).
 */
export const CM_CAT_SPEED_FACTOR = 1.2;

/** How close counts as a touch, in board widths. */
export const CM_CATCH_RADIUS = 0.055;

/** The anti-scribble lever. Applies to both drag modes (spec §6). */
export const CM_CAT_COOLDOWN_MS = 1_200;

/** A fresh mouse cannot be caught for this long, and can move the whole time. */
export const CM_GRACE_MS = 2_000;

export const CM_LIVES = 3;

export const CM_ROUND_CAP_MS = 75_000;

/**
 * `direct` only, and it is not a fairness rule.
 *
 * `direct` has no speed to clamp to — a real flick crosses the board in about
 * 150 ms, so a teleport and a fast thumb are indistinguishable (spec §9). This
 * sits far above any human flick: it never touches real play, and it stops a
 * client that simply writes coordinates.
 */
export const CM_SANITY_SPEED = 5;

/* ------------------------------------------------------------------ */
/* Squash Mosquitoes (docs/specs/games/squash-mosquitoes.md)            */
/* ------------------------------------------------------------------ */

/** The invisible grid every mosquito hides on. 117 possible spots. */
export const SQUASH_GRID_COLS = 9;
export const SQUASH_GRID_ROWS = 13;
export const SQUASH_GRID_CELLS = SQUASH_GRID_COLS * SQUASH_GRID_ROWS;

/** The pattern is this many of the grid's cells, no duplicates (spec §2). */
export const SQUASH_TOTAL = 66;

/** Mosquito **N** (1-indexed) in the pattern flies once N reaches this. */
export const SQUASH_STATIC_COUNT = 33;

/** The flying motion's hitbox fraction; visual size is rolled independently on each phone. */
export const SQUASH_FLY_SCALE = 1 / 2;

/** A round is capped like every other, so a swarm nobody can finish still ends. */
export const SQUASH_ROUND_CAP_MS = 3 * 60_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const SQUASH_MIN_PLAYERS = PLAYERS['squash-mosquitoes'][0];
export const SQUASH_MAX_PLAYERS = PLAYERS['squash-mosquitoes'][1];

/** Is pattern position `index` (0-based) one of the flying half? */
export function squashFlies(index: number): boolean {
  return index >= SQUASH_STATIC_COUNT;
}

const CLIENT_TYPES = new Set([
  'join',
  'set-profile',
  'set-ready',
  'lobby-options',
  'ping',
  'start',
  'tap',
  'bump',
  'pass',
  'wobble',
  'shake',
  'found',
  'fling',
  'catch',
  'lob',
  'shoo',
  'cross',
  'move',
  'grid-tap',
  'grid-ready',
  'squash-tap',
  'neon-steer',
  'neon-shoot',
  'taptap-tap',
  'taps100-tap',
  'ufo-shoot',
  'ufo-missile',
  'tttt-select',
  'tttt-tap',
  'fighter-lock',
  'abduct-pick',
  'tiles-report',
  'gravity-shot',
  'asteroid-report',
  'color-pick',
  'color-confirm',
  'hunt-find',
  'hunt-confirm',
  'math-answer',
  'tilt-move',
  'tilt-finish',
  'scream-alive',
  'scream-score',
  'scream-level',
  'dark-act',
  'crowd-move',
  'rhino-spins',
  'jump-result',
  'blink-final',
  'merge-board',
  'merge-malus',
  'tentacules-grab',
  'vortex-pos',
  'vortex-finish',
  'pong-pass',
  'pong-special',
  'pong-miss',
  'pong-lost',
  'popcorn-count',
  'puff-result',
  'core-shot',
  'gravity-aim',
  'core-brick',
  'core-hit',
  'bazar-tap',
  'orbi-turn',
  'orbi-reset',
  'orbi-undo',
  'orbi-end',
  'water-map',
  'water-look',
  'water-at',
  'water-take',
  'water-drown',
  'chain-stick',
  'chain-empty',
  'chain-boom',
  'climb-piece',
  'climb-step',
  'climb-free',
  'maze-at',
  'maze-light',
  'maze-hit',
  'maze-seen',
  'fossil-map',
  'fossil-look',
  'fossil-at',
  'fossil-set',
  'fossil-use',
  'orbit-height',
  'orbit-ball',
  'tale-pick',
  'beach-dig',
  'beach-act',
  'tentacules-let-go',
  'tentacules-reset',
  'switch-game',
]);

export function isClientMessage(value: unknown): value is ClientMessage {
  if (typeof value !== 'object' || value === null) return false;
  const t = (value as { t?: unknown }).t;
  return typeof t === 'string' && CLIENT_TYPES.has(t);
}

/* ------------------------------------------------------------------ */
/* Steady Hand (docs/specs/games/steady-hand.md)                       */
/* ------------------------------------------------------------------ */

/** How often a phone reports its wobble. 5 messages/s per player. */
export const STEADY_TICK_MS = 200;

/**
 * The tolerance, and how it closes in.
 *
 * It **must** tighten, or the round never ends: a phone that is not moving never
 * wobbles, so two careful players would stand there until the cap. Same
 * structural trick as the shrinking fuse in Pass the Bomb (spec §2.2).
 */
export const WOBBLE_START = 1.2;
export const WOBBLE_FLOOR = 0.25;
export const TIGHTEN_EVERY_MS = 10_000;
export const TIGHTEN_FACTOR = 0.8;

/**
 * Three lives, and a second of grace after each one is spent.
 *
 * The grace is not a kindness, it is required. Wobble arrives every
 * `STEADY_TICK_MS`, and the flinch that costs a life is still in progress on the
 * next tick — without it, one twitch spends all three lives in 600 ms and the
 * whole mode does nothing (spec §2.4).
 */
export const STEADY_LIVES = 3;
export const STEADY_GRACE_MS = 1_000;

/**
 * How far off vertical the phone may be before it counts as put down.
 *
 * Flat on a table wins the game trivially, so lying flat for
 * `STEADY_PARKED_MS` eliminates outright — bypassing lives, because lives
 * forgive a flinch and this is not a flinch (spec §2.3).
 */
export const STEADY_HOLD_CONE_DEG = 35;
export const STEADY_PARKED_MS = 1_000;

/** A settle window before anything counts, so nobody is out before they are ready. */
export const STEADY_SETTLE_MS = 3_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const STEADY_MIN_PLAYERS = PLAYERS['steady-hand'][0];
export const STEADY_MAX_PLAYERS = PLAYERS['steady-hand'][1];

/** Hard cap, per the safety rules in the spec. */
export const STEADY_CAP_MS = 2 * 60_000;

/* ------------------------------------------------------------------ */
/* Shake Rush (docs/specs/games/shake-rush.md)                         */
/* ------------------------------------------------------------------ */

/**
 * A shake is a **direction reversal**, not a magnitude, and the whole game rests
 * on that choice (spec §2.1).
 *
 * Summing acceleration rewards violence: the harder you swing, the bigger the
 * number, so the winning strategy becomes swinging a phone as hard as a human
 * can — which is how a phone leaves a hand and hits a wall. Counting reversals
 * makes a gentle fast shake beat a wild slow one, and it equalises phones, since
 * peak magnitude varies with mass and case while a count does not.
 */
export const SHAKE_THRESHOLD = 14;
export const SHAKE_REFRACTORY_MS = 90;

/** How often a phone reports its count. Batched, not one message per shake. */
export const RUSH_TICK_MS = 250;

/** The server's own broadcast tick, ~10 Hz. */
export const RUSH_BROADCAST_MS = 100;

/**
 * The ceiling on a believable rate, in shakes per second.
 *
 * This is the real anti-cheat (spec §8) — a batch is clipped to what the elapsed
 * time could physically hold, so reporting 500 shakes in one frame advances you
 * by the same amount as shaking hard. It doubles as the safety rule: there is no
 * reward for shaking harder than is sensible.
 */
export const SHAKE_RATE_CAP = 8;

/**
 * The finish line, in shakes.
 *
 * A hundred: roughly twenty seconds of honest shaking, and the length the tune is cut to
 * — the song runs twice through in a hundred and eight notes, so a runner crossing the
 * line is eight notes from the end and hears those played for them (spec §5b).
 */
export const RUSH_DISTANCE = 100;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const RUSH_MIN_PLAYERS = PLAYERS['shake-rush'][0];
export const RUSH_MAX_PLAYERS = PLAYERS['shake-rush'][1];

/** Hard cap. Nobody wants a shake-off that never ends. */
export const RUSH_CAP_MS = 90_000;

/** No frames for this long and a runner is marked `away` and frozen (spec §7). */
export const RUSH_AWAY_MS = 3 * RUSH_TICK_MS;

/* ------------------------------------------------------------------ */
/* Ghost Hunt (docs/specs/games/ghost-hunt.md)                         */
/* ------------------------------------------------------------------ */

/**
 * How wide the radar sees, how far a ghost roams, and how long you must hold it.
 *
 * The radar is a **window**, not a crosshair: a ghost whose direction is within
 * `RADAR_FOV_DEG` of your aim is drawn inside the radar disc, at its own place in
 * there, and the hunt is keeping it in that disc for `GHOST_HOLD_MS` (spec §2).
 *
 * `GHOST_ROAM_DEG` is deliberately **larger than the radar's radius**. That one
 * inequality is the whole game: a ghost roams further than the radar can hold, so
 * a phone parked on the direction where the ghost started loses it, and following
 * a slow drift for four seconds is the skill being asked for. Make the roam
 * smaller than the radius and pointing once and standing still wins.
 */
export const RADAR_FOV_DEG = 20;
export const GHOST_HOLD_MS = 4_000;
export const GHOST_ROAM_DEG = 26;

/** How long the roam takes to come back on itself, for a player's FIRST ghost. */
export const GHOST_ROAM_MS = 11_000;

/**
 * And how much quicker it drifts for each ghost that player has already caught.
 *
 * The hunt gets harder as you win it. A first ghost drifts at the pace above; a player on
 * their fifth is tracking one moving nearly twice as fast, so the four-second hold that was
 * a matter of standing reasonably still becomes a matter of following.
 *
 * **This deliberately breaks the rule that everyone's ghost moves identically.** That rule
 * existed for fairness — a race where one player's ghost bolted while another's sat still
 * is not a race — and the fairness is preserved in the form that matters: the speed is a
 * pure function of *your own count*, so two players on their third ghost get exactly the
 * same path, and nobody is ever handed a harder ghost than someone else who has done as
 * well. What it stops is a runaway leader, which a fixed-length hunt otherwise rewards
 * twice over.
 *
 * Capped, because the roam has to stay slower than a player can follow: past about double
 * the ghost crosses the radar faster than the hold takes, and the game stops being winnable
 * rather than becoming hard.
 */
export const GHOST_SPEEDUP_PER_FIND = 0.18;
export const GHOST_SPEED_MAX = 2;

/**
 * Consecutive targets are never near each other, so a find always costs a
 * movement. Without it the sequence can put two ghosts a few degrees apart and
 * the second is free.
 *
 * It has to clear `RADAR_FOV_DEG + GHOST_ROAM_DEG` (46°) with room to spare, or a
 * ghost could roam into the radar of a phone that has not moved since the last
 * find and hand out a free point.
 */
export const TARGET_MIN_SEPARATION_DEG = 60;

/** Nothing at your feet, nothing behind your head — and see the safety note, §9. */
export const ELEVATION_MIN_DEG = -40;
export const ELEVATION_MAX_DEG = 70;

/**
 * The hunt is a hundred seconds long, and that is the whole rule.
 *
 * It was a race to five catches, with the clock as a backstop. Back to a window, and this
 * time with a score that makes the last seconds worth something — which was the objection
 * to a window the first time round. Under a bare count the closing seconds are dead: you
 * cannot finish a four-second hold, so nothing you do in them can change the result. Under
 * `HUNT_POINTS_PER_FIND` a late catch is still worth most of a hundred, and the player who
 * keeps hunting to the buzzer beats the one who stops.
 */
export const HUNT_ROUND_MS = 100_000;

/**
 * What a ghost is worth: a hundred, less the seconds it took to find it.
 *
 * One number instead of two facing opposite ways. Scoring the *time* spent searching,
 * lowest wins, is honest and awkward everywhere it is shown: a panel that ranks
 * low-is-good bolds whoever has played least, and a player with no catches has spent no
 * time, so their zero reads like a win. Points only go up.
 *
 * **The value is chosen against `HUNT_ROUND_MS`, not picked for roundness.** A whole ghost
 * has to outweigh any time difference, or a player who caught fewer could still come first:
 * with the hunt capped at 100 s, no total can span more than 100 s, so 100 points a ghost
 * makes "more catches" beat "quicker catches" every time. `ghost-hunt/game.test.ts` pins
 * that inequality; if
 * the round ever grows past this, that test is the thing that fails.
 */
export const HUNT_POINTS_PER_FIND = 100;

/**
 * What the slowest possible catch is still worth.
 *
 * At the top of the round the arithmetic can reach zero — a ghost that took the entire 100 s
 * — and a catch worth nothing is indistinguishable from not catching it, which is wrong in
 * a game about catching them. The floor is small enough to keep a slow find clearly worse
 * and large enough to keep it clearly better than nothing.
 */
export const HUNT_POINTS_FLOOR = 5;

/**
 * The floor on a believable find, and the only thing the server can check.
 *
 * It cannot see where a phone is pointing, so a patched client could claim every
 * target instantly (spec §8). It can see the clock, and no honest find can beat
 * the hold.
 *
 * The floor sits just **under** `GHOST_HOLD_MS` rather than just over it. A ghost
 * can be inside the radar the moment it appears — the separation rule keeps its
 * *home* far away, but it roams — so the fastest honest find is the hold itself,
 * and a floor above it would reject the luckiest real player in the room.
 */
export const MIN_FIND_MS = GHOST_HOLD_MS - 200;

/** How often the room state goes out while a round runs. */
export const HUNT_TICK_MS = 500;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const HUNT_MIN_PLAYERS = PLAYERS['ghost-hunt'][0];
export const HUNT_MAX_PLAYERS = PLAYERS['ghost-hunt'][1];

/* ------------------------------------------------------------------ */
/* Neon Fall (docs/specs/games/neon-fall.md)                           */
/* ------------------------------------------------------------------ */

/** The five lanes the glider drifts across. Fixed by the pitch. */
export const NEON_LANES = 5;

/** The referee's own simulation tick — also the ≤ 20 Hz cap device-capabilities.md
 *  §4 puts on transmitting tilt, so a phone reporting at its limit still lines up
 *  with a broadcast. */
export const NEON_TICK_MS = 50;

/**
 * How fast the glider's lane position moves toward full steer, in lanes/second.
 *
 * A guess (spec §12): fast enough that tilting reads as smooth drifting, slow
 * enough that the five lanes stay legible rather than a blur. Needs a playtest.
 */
export const NEON_LANE_SPEED = 6;

/**
 * How strongly the glider is pulled toward the centre of whichever lane it is
 * currently closest to, in lanes/second per lane of offset — a spring, not a
 * fixed speed, so it settles into the lane rather than overshooting and
 * oscillating around it (spec §2.4). Overridden outright whenever `steer`
 * points toward a *different* lane past `NEON_STEER_DEADZONE`, which is what
 * lets a deliberate tilt actually cross a lane rather than being held back by
 * its own starting lane's pull. A guess (spec §12), needs a playtest.
 */
export const NEON_LANE_MAGNET_GAIN = 4;

/** Steer this small or smaller does not count as "pulling toward a different
 *  lane" (spec §2.4) — sensor noise near neutral must not cancel the magnet
 *  pull that centres an idle glider. */
export const NEON_STEER_DEADZONE = 0.15;

/**
 * Fall progress per second, 0 (top) .. 1 (floor). A guess (spec §12) tuned so a
 * hitless fall takes roughly 20 s — comfortably inside the round-length band in
 * AGENTS.md §4 even with a few bounces added on top.
 */
export const NEON_FALL_SPEED = 1 / 20;

export const NEON_LIVES = 3;

/** Every lane fires independently — no shared ammo pool (spec §2.2). A shot
 *  from lane N only ever waits on lane N's own cooldown. A guess (spec §12),
 *  "short" per the pitch, needs a playtest. */
export const NEON_LANE_COOLDOWN_MS = 1_000;

/** How many bolts may be in flight at once, across all five lanes combined —
 *  the real limiter now that each lane cools down on its own (spec §2.2):
 *  without it, five lanes firing on independent 1s cooldowns could keep the
 *  sky permanently full of bolts. */
export const NEON_MAX_BOLTS = 4;

/**
 * How long a fired bolt takes to reach the glider's lane.
 *
 * This is the real balance lever (spec §12): it is the glider's whole reaction
 * window to juke, telegraphed from the instant the bolt is fired. Too short and
 * dodging is unfair; too long and a protector who is paying attention cannot
 * land a shot. Raised from an initial 350 ms — that read as nearly instant, no
 * real dodge window at all. A guess even at this value, needs a playtest.
 */
export const NEON_BOLT_MS = 900;

export const NEON_BOUNCE_MS = 1_500;

/**
 * How long the glider's death explosion holds the screen before the results
 * panel replaces it (spec §4) — client-side only, timed from the instant a
 * phone first sees the fatal hit, the same way Pass the Bomb's own
 * `BOOM_MS` holds the round screen through its explosion.
 */
export const NEON_EXPLOSION_MS = 900;

/** How much fall progress a hit gives back — "a bit higher" per the pitch. A
 *  guess (spec §12). */
export const NEON_BOUNCE_RISE = 0.15;

/**
 * Defensive backstop, not the real ending. The fall is bounded by construction —
 * `NEON_LIVES` hits can only claw back `NEON_LIVES × NEON_BOUNCE_RISE` of
 * progress — so this only fires if the constants above are ever tuned into a
 * pathological corner. The glider survived to the cap, so the glider wins.
 */
export const NEON_ROUND_CAP_MS = 90_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const NEON_MIN_PLAYERS = PLAYERS['neon-fall'][0];
export const NEON_MAX_PLAYERS = PLAYERS['neon-fall'][1];

/* ------------------------------------------------------------------ */
/* Tap Tap Music (docs/specs/games/tap-tap-music.md)                    */
/* ------------------------------------------------------------------ */

/** The board: a 10×10 grid, a hundred cells, every one of them lit exactly once a round. */
export const TAPTAP_GRID_SIZE = 10;
export const TAPTAP_TOTAL = TAPTAP_GRID_SIZE * TAPTAP_GRID_SIZE;

/**
 * How many cells are live at once — tappable in any order, not just the
 * next one in `order`. `taptapWindow` below is what turns this number and
 * a player's own cleared history into the actual set of lit cells.
 */
export const TAPTAP_WINDOW_SIZE = 5;

/**
 * A wrong tap rewinds to the last completed multiple of this, not to zero.
 *
 * `TAPTAP_TOTAL` divides evenly by it on purpose — ten checkpoints, ten
 * cells apart, so the last one lands exactly on the 100th cell rather than
 * leaving an odd-sized final stretch (spec §2.2).
 */
export const TAPTAP_CHECKPOINT = 10;

/** Defensive backstop — ranked by cells remaining if nobody finishes in time. */
export const TAPTAP_ROUND_CAP_MS = 3 * 60_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const TAPTAP_MIN_PLAYERS = PLAYERS['tap-tap-music'][0];
export const TAPTAP_MAX_PLAYERS = PLAYERS['tap-tap-music'][1];

/* ------------------------------------------------------------------ */
/* 100 Taps (docs/specs/games/100-taps.md)                              */
/* ------------------------------------------------------------------ */

/**
 * The board: a hundred cells, every one of them numbered exactly once a round.
 *
 * Not a square grid — the physical layout (six cells, centred, top and bottom,
 * eight across for the eleven rows between) is a client-only presentation
 * concern, `TAPS100_ROW_COUNTS` in `www/src/games/hundred-taps/game.ts`. The
 * referee only ever deals with a flat `order` of `TAPS100_TOTAL` positions —
 * it does not know or care what shape they are drawn in.
 */
export const TAPS100_TOTAL = 100;

/**
 * A wrong tap rewinds to the last completed multiple of this, not to zero.
 * Same value, same reasoning as `TAPTAP_CHECKPOINT` (spec §2.2): it divides
 * `TAPS100_TOTAL` evenly, so the last checkpoint lands exactly on the 100th cell.
 */
export const TAPS100_CHECKPOINT = 10;

/** Defensive backstop — ranked by cells remaining if nobody finishes in time. */
export const TAPS100_ROUND_CAP_MS = 3 * 60_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const TAPS100_MIN_PLAYERS = PLAYERS['hundred-taps'][0];
export const TAPS100_MAX_PLAYERS = PLAYERS['hundred-taps'][1];

/* ------------------------------------------------------------------ */
/* UFO Hunt (docs/specs/games/ufo-hunt.md)                              */
/* ------------------------------------------------------------------ */

/**
 * How wide the scope sees, and how far the saucer roams.
 *
 * Unlike Ghost Hunt's radar, `UFOHUNT_SCOPE_DEG` is not just a visibility window —
 * it is also the denominator of the damage formula (`ufoImpact` below): a shot at
 * or beyond it scores zero, and everything inside interpolates linearly to a
 * dead-centre 10 (spec §2.2). `UFOHUNT_ROAM_DEG`/`_MS` are this game's own
 * constants, independently tunable from Ghost Hunt's `GHOST_ROAM_DEG`/`_MS` even
 * though the roam shape (`ufoPositionAt` below) is the same idea.
 */
export const UFOHUNT_SCOPE_DEG = 20;
export const UFOHUNT_ROAM_DEG = 18;
export const UFOHUNT_ROAM_MS = 9_000;

/** A first saucer's health, and how much tougher each one after it is. */
export const UFOHUNT_BASE_HEALTH = 50;
export const UFOHUNT_HEALTH_STEP = 50;

/**
 * How many visual variants a saucer's `kind` is drawn from. Decorative only —
 * `art/ufo.svg` recolours the same shape by a CSS variable keyed on it.
 */
export const UFOHUNT_KIND_COUNT = 4;

/** Nothing at your feet, nothing behind your head — same reasoning as Ghost Hunt's own (spec §9). */
export const UFOHUNT_ELEVATION_MIN_DEG = -30;
export const UFOHUNT_ELEVATION_MAX_DEG = 60;

/**
 * The missile: a heavier shot, earned rather than always available (spec §2.6).
 *
 * `UFOHUNT_MISSILE_CHARGE_GOAL` landed ordinary shots (`ufoImpact(offset) > 0`,
 * spec §2.2) fill it; firing consumes the whole charge regardless of whether the
 * missile itself lands. Unlike an ordinary shot, a missile that lands within
 * `UFOHUNT_SCOPE_DEG` does not interpolate by precision — it always removes
 * `UFOHUNT_MISSILE_DAMAGE_FRACTION` of the wave's own `maxHealth`, a flat
 * fraction of THIS saucer's toughness rather than a fixed number, so it stays
 * meaningful against a later, tougher wave instead of trailing off.
 */
export const UFOHUNT_MISSILE_CHARGE_GOAL = 10;
export const UFOHUNT_MISSILE_DAMAGE_FRACTION = 1 / 3;

/**
 * The floor between two shots from the same player — "the blaster recharges"
 * (spec §2, §8). The one rate-limit standing in for verifying a phone's real
 * orientation reading, which the referee has no way to do (spec §8).
 */
export const UFOHUNT_SHOT_COOLDOWN_MS = 200;

/** Defensive backstop — ranked by score if nobody's cleared enough waves by then. */
export const UFOHUNT_ROUND_CAP_MS = 120_000;

/** How often the room state goes out while a round runs. */
export const UFOHUNT_TICK_MS = 500;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const UFOHUNT_MIN_PLAYERS = PLAYERS['ufo-hunt'][0];
export const UFOHUNT_MAX_PLAYERS = PLAYERS['ufo-hunt'][1];

const UFO_DEG = Math.PI / 180;

/**
 * Fold an angle in degrees into −180…180.
 *
 * A byte-for-byte duplicate of `core/sensors/orientation.ts`'s own `wrapDeg`,
 * kept here instead of imported: that module reaches for `DeviceOrientationEvent`
 * and `window` at module scope, so importing even one pure function from it would
 * pull DOM types into a file that has to typecheck under `tsconfig.worker.json`
 * (no `dom` lib) as well as the browser's. Same reasoning as `worker/ghostHunt.ts`'s
 * own `separation()` — six lines of trigonometry is the cheaper duplication.
 */
function ufoWrapDeg(deg: number): number {
  const w = (((deg + 180) % 360) + 360) % 360;
  return w - 180;
}

/**
 * The angle between two directions on the sphere, in degrees. Spherical law of
 * cosines, same formula and same reasoning as `angleBetween` above.
 */
export function ufoAngleBetween(
  a: { azimuth: number; elevation: number },
  b: { azimuth: number; elevation: number },
): number {
  const e1 = a.elevation * UFO_DEG;
  const e2 = b.elevation * UFO_DEG;
  const dAz = ufoWrapDeg(a.azimuth - b.azimuth) * UFO_DEG;
  const cos = Math.sin(e1) * Math.sin(e2) + Math.cos(e1) * Math.cos(e2) * Math.cos(dAz);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / UFO_DEG;
}

/**
 * Where the saucer is, `ageMs` after this wave spawned.
 *
 * The same bounded-wander shape as Ghost Hunt's own `ghostAt` (`radar.ts`) — two
 * sine terms at incommensurable periods, phased by the wave's own `index` so
 * consecutive saucers never drift identically, azimuth corrected by
 * `cos(elevation)` so a degree of azimuth is not a smaller excursion up near the
 * top of the band. No `speed` term: unlike Ghost Hunt's ghost, nothing here
 * escalates the roam itself — only the health does (spec §2.1).
 *
 * A pure function of its inputs, exported from `shared/` rather than duplicated
 * into the worker and the client separately, because — unlike Ghost Hunt, which
 * never scores on aim at all — both sides here MUST agree on exactly where the
 * saucer is: the client renders it here, and the referee scores a shot against
 * this same position (spec §8). One shared copy is the only way they can't drift
 * apart from each other, the same job `taptapWindow` above already does for Tap
 * Tap Music's shared window.
 */
export function ufoPositionAt(
  homeAz: number,
  homeEl: number,
  index: number,
  ageMs: number,
): { azimuth: number; elevation: number } {
  const t = (ageMs / UFOHUNT_ROAM_MS) * 2 * Math.PI;
  const phase = index * 1.7;

  const u = Math.sin(t + phase);
  const v = Math.sin(t * 0.61 + phase * 2.3);

  const elevation = homeEl + v * UFOHUNT_ROAM_DEG * 0.6;
  const shrink = Math.max(0.25, Math.cos(elevation * UFO_DEG));

  return {
    azimuth: ufoWrapDeg(homeAz + (u * UFOHUNT_ROAM_DEG * 0.8) / shrink),
    elevation,
  };
}

/**
 * A shot's damage: `10` dead-centre, linear down to `0` at or beyond
 * `UFOHUNT_SCOPE_DEG` (spec §2.2). The one formula both the brief's "10 to 0",
 * "every perfect shot removes 10" and "out of scope shot is 0" all describe.
 */
export function ufoImpact(offsetDeg: number): number {
  return Math.min(10, Math.max(0, 10 * (1 - offsetDeg / UFOHUNT_SCOPE_DEG)));
}

/**
 * A missile's damage against a wave of `maxHealth`: 0 if the aim is beyond
 * `UFOHUNT_SCOPE_DEG` (same landing test as an ordinary shot), otherwise a flat
 * `UFOHUNT_MISSILE_DAMAGE_FRACTION` of that wave's own toughness regardless of
 * how close to dead-centre it landed — a missile does not reward precision the
 * way `ufoImpact` does, only landing it at all (spec §2.6).
 */
export function ufoMissileImpact(offsetDeg: number, maxHealth: number): number {
  return offsetDeg <= UFOHUNT_SCOPE_DEG ? maxHealth * UFOHUNT_MISSILE_DAMAGE_FRACTION : 0;
}

/* ------------------------------------------------------------------ */
/* Aliens love cows (docs/specs/games/aliens-love-cows.md)             */
/* ------------------------------------------------------------------ */

/** Barns across the middle of the screen, evenly spaced. */
export const ABDUCT_BARN_COUNT = 5;

/**
 * `waiting`'s own cap — the longest any barn stays open before the deadline
 * assigns a random one to anyone who never tapped (spec §2, §7). Ends early,
 * for everyone at once, the moment every connected, still-in player has a
 * barn of their own — the deadline is a ceiling, not a fixed wait.
 */
export const ABDUCT_WAIT_MS = 5_000;

/**
 * The final "3, 2, 1" once everyone has a barn (spec §2) — a beat of pure
 * tension before the UFO commits; nothing about the outcome changes here.
 */
export const ABDUCT_COUNTDOWN_MS = 3_000;

/**
 * How long the UFO's fly-in, light cone and abduction get to play out before the
 * next round's `waiting` phase opens. The referee has already decided everything
 * by the time this starts (spec §2, §8) — this window is pure presentation.
 *
 * Budgeted for the client's own choreography (spec §4): ~2 s hovering fast over
 * the whole row, ~0.7 s flying in to the target at low altitude, then however
 * long a staggered, one-by-one abduction of everyone caught there takes.
 */
export const ABDUCT_REVEAL_MS = 5_000;

/**
 * How long the UFO's own farewell gets to play before the match ends
 * (spec §2, §7) — triggered once only one barn is left standing, rather
 * than ever forcing everyone onto it.
 */
export const ABDUCT_FLEE_MS = 2_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const ABDUCT_MIN_PLAYERS = PLAYERS['aliens-love-cows'][0];
export const ABDUCT_MAX_PLAYERS = PLAYERS['aliens-love-cows'][1];

/* ------------------------------------------------------------------ */
/* Tiles Surfer (docs/specs/games/tiles-surfer.md)                      */
/* ------------------------------------------------------------------ */

/** Five lives, and how many lanes the board is split into. */
export const TILES_LIVES = 5;
export const TILES_TRACK_COUNT = 5;

/** Top-to-line time at the very start of a run (spec §2). */
export const TILES_INITIAL_FALL_MS = 2_000;

/**
 * The one thing that actually evolves: a multiplier on the base speed above,
 * not a duration (spec §2.3) — `fallMs = TILES_INITIAL_FALL_MS / speedMul`.
 * `SPEEDUP` on a landed tap, `MISS_MUL` (floored at the round's own starting
 * speed, never below it) on a miss.
 */
export const TILES_SPEEDUP_MUL = 1.02;
export const TILES_MISS_MUL = 0.8;

/** A tile is 1 lane-width wide, 2 lane-widths tall (spec §2.2, §4). */
export const TILES_HEIGHT_TRACKS = 2;

/** The line a tile has to be tapped against: half way down the screen, not a
 *  fixed pixel offset — it has to scale with the board (spec §2). */
export const TILES_LINE_FRACTION = 1 / 2;

/** A new tile every this many ms, regardless of the current fall speed
 *  (spec §12 — a stated default, not a number the brief itself gave). */
export const TILES_SPAWN_INTERVAL_MS = 600;

/** A `tiles-report` goes out every this many points, or the moment a
 *  player's own lives reach 0 (spec §6) — never per tap. */
export const TILES_REPORT_EVERY = 100;

/** Defensive backstop — ranked by score among whoever is still alive if
 *  nobody's own lives have run out by then (spec §7, §12). */
export const TILES_ROUND_CAP_MS = 5 * 60_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const TILES_MIN_PLAYERS = PLAYERS['tiles-surfer'][0];
export const TILES_MAX_PLAYERS = PLAYERS['tiles-surfer'][1];

/* ------------------------------------------------------------------ */
/* Gravity Shooter (docs/specs/games/gravity-shooter.md)                */
/* ------------------------------------------------------------------ */

/** A ship's health bar starts full (spec §2.4) — a percentage, not a life count. */
export const GRAVITY_MAX_HEALTH = 100;

/** Middle band a planet's own `y` is rolled into, so both sit between the
 *  two ships rather than crowding either one (spec §2.1). */
export const GRAVITY_PLANET_Y_MIN = 0.3;
export const GRAVITY_PLANET_Y_MAX = 0.7;
/** Edge margin a planet's own `x` is rolled into. */
export const GRAVITY_PLANET_X_MARGIN = 0.15;

/** The brief's 20-100px, mapped onto world-normalized radius via a fixed
 *  reference board width (spec §2.1) — mirrors Sling Puck's own board-unit
 *  normalization rather than assuming a screen size. */
export const GRAVITY_REFERENCE_BOARD_PX = 400;
export const GRAVITY_PLANET_R_MIN = 20 / GRAVITY_REFERENCE_BOARD_PX;
export const GRAVITY_PLANET_R_MAX = 100 / GRAVITY_REFERENCE_BOARD_PX;

/**
 * How different two planets' own radii must be, as a fraction of the larger
 * one (issue #16) — two near-identical planets read as one shape drawn twice,
 * not two different things to curve a shot around. With three planets the rule
 * applies down the whole chain: sorted big to small, each is at least this much
 * smaller than the one before it, so no two of the three are ever twins.
 */
export const GRAVITY_PLANET_MIN_SIZE_DIFF_RATIO = 0.3;

/**
 * How far apart any two planets' own SURFACES must land — centre distance
 * minus both radii — never their centres alone (issue #16): two big planets
 * can have far-apart centres and still touch. Same px-then-normalized shape
 * as the radius range above. With three planets it is every pair, including
 * the two that share a side.
 */
export const GRAVITY_PLANET_MIN_GAP_PX = 50;
export const GRAVITY_PLANET_MIN_GAP = GRAVITY_PLANET_MIN_GAP_PX / GRAVITY_REFERENCE_BOARD_PX;

/**
 * How far apart two planets' own centres must sit vertically (issue #16) —
 * otherwise they can land on the same horizontal band and read as one wide
 * obstacle rather than two separate things to route between.
 *
 * Required of the two planets that **share a side**, which is where that
 * failure actually looks like one shape: three rows this far apart do not fit
 * in the `[GRAVITY_PLANET_Y_MIN, GRAVITY_PLANET_Y_MAX]` band at all, and the
 * lone planet on the other half is already a whole board-width away from both
 * of them with the star in between.
 */
export const GRAVITY_PLANET_MIN_Y_DIFF_PX = 100;
export const GRAVITY_PLANET_MIN_Y_DIFF = GRAVITY_PLANET_MIN_Y_DIFF_PX / GRAVITY_REFERENCE_BOARD_PX;

/** How many pre-made planet PNGs `GravityPlanet.art` may index into. */
export const GRAVITY_PLANET_ART_COUNT = 3;

/**
 * How many planets a board carries, and how they are split across the centre
 * line: **three, two on one side and one on the other** (which side gets the
 * pair is a fair coin flip each roll). The asymmetry is the point — a board
 * with the same count either side has an obvious mirror-image shot down each
 * flank, while a 2/1 split makes the two halves genuinely different problems.
 *
 * A count rather than a bare tuple length so the rules below can be read
 * against it, and so the placement code says what it means.
 */
export const GRAVITY_PLANET_COUNT = 3;

/** The board's planets, exactly `GRAVITY_PLANET_COUNT` of them. */
export type GravityPlanetTrio = [GravityPlanet, GravityPlanet, GravityPlanet];

/**
 * How many resolved shots a set of planets lasts before the referee rolls a
 * fresh board (spec §2.1). Two means one shot apiece: the board changes only
 * once BOTH players have aimed at it, so nobody inherits a map their opponent
 * already had a free look at. Timeouts count — a turn that expired is still
 * that seat's shot spent.
 */
export const GRAVITY_SHOTS_PER_MAP = 2;

/**
 * The star's own radius range, same px-then-normalized shape as the planets'.
 * Deliberately narrower than theirs: the star is pinned to the middle of the
 * board and every planet owes it the same surface gap it owes the other planet,
 * so a star free to grow as large as a planet can would leave the two planets
 * nowhere legal to stand.
 */
export const GRAVITY_STAR_R_MIN_PX = 30;
export const GRAVITY_STAR_R_MAX_PX = 60;
export const GRAVITY_STAR_R_MIN = GRAVITY_STAR_R_MIN_PX / GRAVITY_REFERENCE_BOARD_PX;
export const GRAVITY_STAR_R_MAX = GRAVITY_STAR_R_MAX_PX / GRAVITY_REFERENCE_BOARD_PX;

/**
 * The star as a body the physics can use, at its own fixed home in the middle
 * of the board. It pulls and swallows exactly like a planet — same formula,
 * same absorption-at-its-own-radius rule — so every simulation just runs over
 * `gravityBodies()` and never special-cases it.
 */
export function gravityStar(radius: number): GravityPlanet {
  return { x: 0.5, y: 0.5, r: radius, art: 0 };
}

/** Everything that pulls, in one list: the star first, then every planet. */
export function gravityBodies(starRadius: number, planets: readonly GravityPlanet[]): GravityPlanet[] {
  return [gravityStar(starRadius), ...planets];
}

/**
 * How far a planet's own gravity is required to reach, as a multiple of its
 * own radius — the rule that rules out a "dead zone" a shot could cross
 * along the centre line without either planet mattering to it (follow-up
 * after issue #16). The gravity model (`GRAVITY_G * r² / max(dist², r²)`)
 * gives acceleration `G / k²` at distance `k * r` from ANY planet, regardless
 * of its own size — a size-invariant way to say "still significant here".
 * `k = 2` (a quarter of peak pull) is that follow-up's own untested pick
 * (spec §12). Since both ships sit on the board's own centre line (`x =
 * 0.5`, spec §2.2), requiring `|0.5 - planet.x| <= k * planet.r` for BOTH
 * planets independently is a complete fix, not a partial one: it puts each
 * planet's own influence zone in contact with the centre line, so their
 * union has no gap for a straight shot to slip through anywhere between them.
 */
export const GRAVITY_PLANET_INFLUENCE_RADIUS_FACTOR = 2;

/**
 * How far a ship sits from its own edge of the shared board (spec §2.2), in
 * world units — the one board-geometry fact both the client (drawing the
 * ship, aiming from it, simulating a shot's start/target point) and the
 * referee (issue #16's own map-fairness pre-check, `worker/gravityShooter.ts`)
 * need to agree on, so it lives here rather than with the client-only tuning
 * below.
 *
 * 0.08 was the original brief; issue #16 asked for a further 20px, and a
 * later report asked to bring the ships back in by that same 20px — this IS
 * the ship's real world position, not a cosmetic nudge layered on top of it,
 * so moving it here is what keeps the sprite, the hitbox, the aim origin and
 * `launchPosition` (and the referee's own fairness check) all agreeing on
 * where the ship actually is, rather than a rendering offset drifting away
 * from a hitbox that never moved.
 */
export const GRAVITY_SHIP_MARGIN = 0.08;

/**
 * A pull's own strength is normalized 0..1 client-side; the referee clamps
 * an incoming `gravity-shot` to this range before re-broadcasting it, so a
 * malformed payload cannot produce `NaN`/`Infinity` in a replay (spec §6).
 *
 * The gravity simulation's own FEEL — step size, pull strength, hit radius,
 * launch speed, simulation bounds — is NOT here. Same reasoning Sling Puck's
 * own physics gives for staying out of `shared/`
 * (`www/src/games/sling-puck/physics.ts`): the referee never needs to agree
 * with the client's copy bit-for-bit, since it never adjudicates a claimed
 * hit with it (spec §8) — so it lives with the two clients that do, in
 * `www/src/games/gravity-shooter/game.ts`. `worker/gravityShooter.ts` keeps
 * its own small, deliberately approximate copy for a different job (issue
 * #16): sanity-checking a freshly-rolled map before it ships, not deciding
 * any one shot.
 */
export const GRAVITY_MAX_STRENGTH = 1;

/**
 * The aim ramp, in the shooter's own local view units, measured from the
 * ship's nose (`launchPosition`): everything inside `GRAVITY_MIN_AIM_DISTANCE`
 * is the weakest shot there is — a pad the thumb can land on rather than a
 * hairline against the hull — and strength ramps from there out to
 * `GRAVITY_MAX_AIM_DISTANCE`, where it caps (issue #36).
 *
 * These live here, not with the client-only tuning, because the referee now
 * samples a board's shots in **finger space** rather than in angle/strength:
 * it measures how big a target the winning shots make for an actual thumb
 * (`GRAVITY_AIM_TOLERANCE`), and that measurement is meaningless unless it
 * uses the same ramp the thumb will. Same reasoning as `GRAVITY_SHIP_MARGIN`
 * above — the duplicated copy is exactly what let the referee's own model
 * drift from the client's once already.
 */
export const GRAVITY_MIN_AIM_DISTANCE = 0.08;
export const GRAVITY_MAX_AIM_DISTANCE = 0.42;

/**
 * How many of the referee's sampled shots have to land before a freshly rolled
 * board ships, for **each** seat (spec §2.1) — the accept condition.
 *
 * More than one, deliberately. The sampler's fan is spread evenly over the aim
 * disc, so the share of it that lands is an estimate of the share of the disc
 * that lands, and that is the thing a person actually needs: not "a winning
 * shot exists" but "there is enough of a window to aim at". One hit is
 * consistent with a hairline the grid fell on by luck.
 *
 * The number itself is picked from measurement, not taste — see the spec's
 * §2.1 for what each threshold does to the worst boards.
 */
export const GRAVITY_MIN_LANDING_SHOTS = 3;

/**
 * How long a player has to take their shot (spec §2.4). Dawdle past it and the
 * missile goes off in their own hands: the shooter's own health drops by
 * `GRAVITY_MIN_HIT_DAMAGE` and the turn passes. It is a shot clock now, not
 * just a backstop
 * against a phone that went quiet, which is why it is short enough to feel
 * like one. The last few seconds blink increasingly fast on the shooter's
 * own ship (`game.ts`'s own `GRAVITY_SHOT_BLINK_START_MS`) — a client-only
 * cosmetic, so that constant lives there rather than here.
 */
export const GRAVITY_SHOT_TIMEOUT_MS = 13_000;

/**
 * The longest flight a client may claim, in ms of wall-clock animation — the
 * shot clock above only starts once the missile it is waiting on has landed
 * (issue #34), and this is what stops a phone buying itself an unbounded turn
 * by reporting a flight that never ends.
 *
 * It is the missile's own maximum life seen at the client's playback rate:
 * `GRAVITY_ONSCREEN_LIFETIME_MS` (30s of simulated flight) at
 * `GRAVITY_PLAYBACK_RATE` (2x). Both of those are client-only tuning and stay
 * in `www/src/games/gravity-shooter/game.ts`; this is the one number the
 * referee needs, and that file's own test asserts the two still agree.
 */
export const GRAVITY_MAX_FLIGHT_MS = 15_000;

/**
 * The same flight duration decides damage, not just the shot clock (follow-up
 * after issue #34): a shot the shooter watched for longer had more room to
 * line up, so it lands harder. Below `GRAVITY_FAST_FLIGHT_MS` a hit still
 * deals the floor, `GRAVITY_MIN_HIT_DAMAGE` — a fast, straight shot is not
 * free of damage, just not rewarded for being quick — and at or beyond
 * `GRAVITY_SLOW_FLIGHT_MS` it deals the ceiling, `GRAVITY_MAX_HIT_DAMAGE`,
 * with no further reward for lingering past it.
 */
export const GRAVITY_FAST_FLIGHT_MS = 3_000;
export const GRAVITY_SLOW_FLIGHT_MS = 5_000;
export const GRAVITY_MIN_HIT_DAMAGE = GRAVITY_MAX_HEALTH / 6;
export const GRAVITY_MAX_HIT_DAMAGE = GRAVITY_MAX_HEALTH / 3;

/**
 * A landed hit's damage: `GRAVITY_MIN_HIT_DAMAGE` at or below
 * `GRAVITY_FAST_FLIGHT_MS`, `GRAVITY_MAX_HIT_DAMAGE` at or beyond
 * `GRAVITY_SLOW_FLIGHT_MS`, linear between. `flightMs` is the same
 * wall-clock duration `onGravityShot` already clamps to `GRAVITY_MAX_FLIGHT_MS`
 * before this runs, so a claimed flight cannot buy more damage than the shot
 * clock itself would allow the shooter to hold the turn for.
 */
export function gravityHitDamage(flightMs: number): number {
  const span = GRAVITY_SLOW_FLIGHT_MS - GRAVITY_FAST_FLIGHT_MS;
  const t = Math.max(0, Math.min(1, (flightMs - GRAVITY_FAST_FLIGHT_MS) / span));
  return GRAVITY_MIN_HIT_DAMAGE + t * (GRAVITY_MAX_HIT_DAMAGE - GRAVITY_MIN_HIT_DAMAGE);
}

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const GRAVITY_MIN_PLAYERS = PLAYERS['gravity-shooter'][0];
export const GRAVITY_MAX_PLAYERS = PLAYERS['gravity-shooter'][1];

/* ------------------------------------------------------------------ */
/* Asteroid Race (docs/specs/games/asteroid-race.md)                    */
/* ------------------------------------------------------------------ */

/**
 * Only the constants the REFEREE needs are here — the ones it clamps a report
 * with (`reachableBy`), plus the race's own length, lives and cap. Everything
 * about the field, the view and the missile is client-only tuning and lives in
 * `www/src/games/asteroid-race/game.ts`, the same split Gravity Shooter's own
 * physics already uses: the referee never simulates a flight (spec §2.2, §8),
 * so it has no use for a rock's radius or a fog distance and no need to agree
 * with the phone about either.
 *
 * Distances are in **ship lengths** throughout (spec §5b).
 */

/** The finish line. 60 s of clean cruising. */
export const ASTEROID_TRACK_LENGTH = 2400;

/** Forward speed with nothing pressed — the ship never throttles, it only
 *  steers (spec §2), so this and the boost below are the whole speed model. */
export const ASTEROID_CRUISE_SPEED = 40;

/** Boost: how much faster, for how long, and how long until the next one.
 *  The referee needs all three to know the fastest run physically available
 *  in a given elapsed time (spec §8) — it never sees a boost being used. */
export const ASTEROID_BOOST_MULTIPLIER = 1.8;
export const ASTEROID_BOOST_MS = 2_000;
export const ASTEROID_BOOST_COOLDOWN_MS = 9_000;

/** Clip a rock and you stand still this long, blinking (spec §2, the issue's
 *  own second). Also what each reported hit takes off `reachableBy`'s bound. */
export const ASTEROID_STUN_MS = 1_000;

export const ASTEROID_LIVES = 5;

/** The hard cap. Nobody wants a race that never ends (spec §7). */
export const ASTEROID_ROUND_CAP_MS = 120_000;

/** How often a phone reports, and how often the referee broadcasts the
 *  ladder. One second each way keeps 8 players inside Profile A (spec §6). */
export const ASTEROID_REPORT_MS = 1_000;

/**
 * How long a phone may go quiet before its run freezes on the ladder — and,
 * more load-bearing, the most flying any single report may claim (spec §8).
 * Without that second job a silent phone could bank a minute and spend it in
 * one frame, satisfying `reachableBy` and arriving from a standing start;
 * Shake Rush's own `RUSH_AWAY_MS` closes the identical hole.
 */
export const ASTEROID_AWAY_MS = 3_000;

/** Slack on `reachableBy`, in ship lengths — half a second of cruising, so a
 *  phone whose clock estimate is a little off is not quietly slowed. */
export const ASTEROID_CLAIM_SLACK = 20;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const ASTEROID_MIN_PLAYERS = PLAYERS['asteroid-race'][0];
export const ASTEROID_MAX_PLAYERS = PLAYERS['asteroid-race'][1];

/* ------------------------------------------------------------------ */
/* Color Match (docs/specs/games/color-match.md)                       */
/* ------------------------------------------------------------------ */

/* The action window is tiered by level and lives in `shared/color.ts`
   (`colorActionMs`), beside the ladder whose rungs decide where the tiers
   step — a copy here would be a second place for those boundaries to drift. */

/** The rest of a level, after picking closes. The referee sends every boundary
 *  as an absolute time, so these are durations it adds up rather than anything
 *  a phone counts down on its own. */
export const COLOR_SCORE_HOLD_MS = 2_000;
export const COLOR_SOLVE_MS = 1_000;
export const COLOR_REVEAL_HOLD_MS = 1_000;

/** Above this many colours in the rung's palette, the wheel stops drawing
 *  wedges and goes continuous (spec §4.2). A guess. */
export const COLOR_SECTOR_MAX = 64;

/** The safety cap. Ten minutes of a room that will not stop scoring is not a
 *  design element, it is a way out (spec §2.1). */
export const COLOR_RUN_CAP_MS = 600_000;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const COLOR_MATCH_MIN_PLAYERS = PLAYERS['color-match'][0];
export const COLOR_MATCH_MAX_PLAYERS = PLAYERS['color-match'][1];

/* ------------------------------------------------------------------ */
/* Color Hunt (docs/specs/games/color-hunt.md)                         */
/* ------------------------------------------------------------------ */

/** Fifteen seconds. Far longer than Color Match's own first tier, because
 *  finding a red thing means standing up and walking to it — and because a hunt
 *  is at most six rounds (spec §2.2), so the whole game is ~90 s of hunting
 *  even at this length. */
export const COLOR_HUNT_ACTION_MS = 15_000;

/** The issue's own 10x10 patch, and how often it is re-read. Sampling at frame
 *  rate makes the magnifier a strobe; averaging a few reads is what makes it
 *  settle enough to aim with (spec §5). */
export const COLOR_HUNT_SAMPLE = 10;
export const COLOR_HUNT_SAMPLE_HZ = 10;

/** The safety cap, and the reason §9's safety copy can promise a bound: nobody
 *  is walking around looking at a screen for longer than this. */
export const COLOR_HUNT_CAP_MS = 600_000;

export const COLOR_HUNT_MIN_PLAYERS = PLAYERS['color-hunt'][0];
export const COLOR_HUNT_MAX_PLAYERS = PLAYERS['color-hunt'][1];

/* ------------------------------------------------------------------ */
/* Math-o-matic (docs/specs/games/math-o-matic.md)                     */
/* ------------------------------------------------------------------ */

/**
 * How long a question stays open, and how it grows with the sum.
 *
 * Spec §12 Q4 asks how generous this should be and answers "8 s at one
 * operator, scaling with the operator count" — this is that, as a base plus a
 * per-extra-operator step. It is a **reading-speed** budget, not an arithmetic
 * one: too short and the game tests how fast you parse `4821 ÷ 3 + 917`, which
 * is not the game anybody signed up for.
 */
export const MATH_ANSWER_BASE_MS = 8_000;
export const MATH_ANSWER_PER_OPERATOR_MS = 4_000;

/** The reveal: long enough to see who fell for what, short enough that a room
 *  of eight is not waiting. */
export const MATH_REVEAL_MS = 3_000;

/** Lives each. Three, per the issue; `sudden-death` would be one. */
export const MATH_LIVES = 3;

/** A tap this far past the close still counts — the same grace Color Match
 *  gives a pick, for the same reason: a phone 300 ms away should lose its own
 *  lag, not its life (spec §6). */
export const MATH_TAP_GRACE_MS = 400;

/** The backstop for a room that never gets one wrong (spec §7). At the fastest
 *  question that is about seven minutes. */
export const MATH_QUESTION_CAP = 40;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const MATH_MIN_PLAYERS = PLAYERS['math-o-matic'][0];
export const MATH_MAX_PLAYERS = PLAYERS['math-o-matic'][1];

/** How long this question's answers stay open, from its operator count. */
export function mathAnswerMs(text: string): number {
  // U+2212, not the hyphen — `symbol()` in shared/mathQuestion.ts is what
  // prints it, and this has to match the same character.
  const operators = (text.match(/[+\u2212×÷]/g) ?? []).length;
  return MATH_ANSWER_BASE_MS + Math.max(0, operators - 1) * MATH_ANSWER_PER_OPERATOR_MS;
}

/* ------------------------------------------------------------------ */
/* Tilt Race (docs/specs/games/tilt-race.md)                           */
/* ------------------------------------------------------------------ */

/**
 * The speed curve, in world units per second (`TILE` is 100 of them).
 *
 * The issue gives 0 → 100 in 3 s, then 100 → 120 in another 3 s, without
 * units — spec §12 Q2 treats those as game units and derives the real world
 * speed from a target lap time, exactly as Gravity Shooter derives its launch
 * speed from a target flight duration rather than picking a number.
 *
 * So: the issue's "100" is `TILT_CRUISE_SPEED`, its "120" is
 * `TILT_TOP_SPEED`, and both are sized so a rolled circuit takes about
 * `TILT_TARGET_LAP_MS` at the top of the range. `shared/tiltTrack.test.ts`
 * asserts the circuit roller actually lands there.
 */
export const TILT_CRUISE_SPEED = 100;
/** Doubled from the issue's original 120 (maintainer request): a lap at full
 *  speed now runs faster than `TILT_TARGET_LAP_MS` was tuned for, and the
 *  tightest corners ask for more wrist than `TILT_CORNER_RATE` was judged
 *  against — both accepted along with the extra speed, not fixed here. */
export const TILT_TOP_SPEED = 240;

/** How long each half of the spool takes: 0 → cruise, then cruise → top. */
export const TILT_SPOOL_MS = 3_000;

/** What the lap length is chosen against (spec §1: ~100 s a round). */
export const TILT_TARGET_LAP_MS = 100_000;

/**
 * The turn rate the circuit actually demands, in radians per second.
 *
 * **Measured off the track, not chosen by feel.** A snaking circuit contains
 * corners of radius `TILE / 3` ≈ 33 world units (`TIGHTEST_CORNER` in
 * shared/tiltTrack.ts), and following a corner of radius `r` at speed `v` needs
 * `v / r` rad/s. At `TILT_TOP_SPEED` that is 3.6.
 *
 * Nothing enforces it any more — the heading is the phone's own rotation, 1:1,
 * so how fast the car turns is how fast the wrist turns (spec §2.1). It stays
 * because it is the number the skid below has to be judged against, and because
 * it is what says the circuit is drivable at all: 3.6 rad/s is 206°/s, well
 * inside a wrist.
 */
export const TILT_CORNER_RATE = 3.6;

/**
 * Above `TILT_CRUISE_SPEED` the car skids: its momentum lags its heading, and
 * the velocity keeps pointing where the car used to face (spec §2.2). This is
 * the lag's time constant — the single number that decides whether the top of
 * the speed range is exciting or infuriating (§12 Q3).
 *
 * **It can only be judged against a turn rate.** Holding a constant turn rate
 * `w` against a first-order lag of time constant `t` settles at a steady skid
 * of `w × t` radians, so the two multiply: at 320 ms a corner-rate turn would
 * settle at 1.15 rad — the car sliding 66° sideways, which is not a skid, it is
 * a spin.
 *
 * 110 ms puts a corner-rate turn at 0.4 rad, about 23°: enough to push a
 * careless driver into the outside rail, not enough to lose the car altogether.
 * `drive.test.ts` asserts the product rather than the constant, so changing
 * either one alone fails there. It is also now the *only* thing standing
 * between a violent wrist flick and an instant reversal, which is exactly the
 * physics it should be.
 */
export const TILT_SKID_TAU_MS = 110;

/** Reverse is slow and deliberate — it is a way out of a mistake, not a
 *  driving mode. */
export const TILT_REVERSE_SPEED = 45;

/**
 * The car's own footprint in world units — **the collision box is the drawn
 * body**, not a point at its centre.
 *
 * `art/car.png` is 225×512 nose-up, and `TrackCanvas` draws it
 * `TILT_CAR_LENGTH` long, so the box and the picture are the same rectangle
 * by construction: the renderer derives its pixel size from these rather than
 * carrying its own number, which is what stops the two drifting apart.
 * The width is that length at the sprite's real 225/512 aspect (≈ 30.8,
 * rounded to 31).
 *
 * For scale: the road is `TRACK_HALF_WIDTH * 2` = 72 units wide, so a car
 * square across it very nearly bridges both rails, and one running straight
 * leaves about 20 units either side.
 */
export const TILT_CAR_LENGTH = 70;
export const TILT_CAR_WIDTH = 31;

/**
 * The distance between the car's two points, world units.
 *
 * **The car is two points, not a box** (spec §2.3). A front point and a rear
 * point, this far apart, each carrying a disc of half the car's width — a
 * capsule `TILT_CAR_LENGTH` long and `TILT_CAR_WIDTH` wide, so the drawn body
 * and the tested body are still the same shape.
 *
 * Two points rather than four corners because a car does not pivot about its
 * middle. The rear wheels drive and the front wheels steer, so turning the
 * wheel swings the FRONT of the car about the back of it; rotating a box about
 * its centre instead swings the nose one way and the tail the other, which is
 * how a car is pushed sideways, not how it is driven. The two points are what
 * makes "which end hit the wall" a question with an answer, too — and the
 * answer decides whether a bump costs anything (§2.3).
 *
 * `LENGTH - WIDTH`, so the capsule's round ends land exactly at the drawn
 * body's nose and tail rather than adding half a width at each end.
 */
export const TILT_WHEELBASE = TILT_CAR_LENGTH - TILT_CAR_WIDTH;

/**
 * How hard the driven wheels keep pushing while the body is against a rail,
 * in world units per second squared.
 *
 * The car is rear-wheel drive: the engine pushes along the car's own heading
 * whatever the wall is doing, and the rail turns whatever part of that runs
 * along it into motion. That is what walks a scraping car forward instead of
 * pinning it — nose-on into a wall there is nothing along the rail to give
 * (and that is what reverse is for), but at any angle short of square the car
 * keeps crabbing along it.
 *
 * At a 45° scrape the push contributes `cos 45 × 240` ≈ 170 against a friction
 * of about 70 (`TILT_SCRAPE_DECEL` scaled by the angle), so a car that hits a
 * wall at an angle works its way along it and squares up rather than grinding
 * to a halt. The spool ceiling is what still keeps wall-riding honest: the
 * rail can return a car to its own speed curve, never past it.
 */
export const TILT_RAIL_DRIVE = 240;

/**
 * The speed the driven wheels can always hold against a scraping rail, world
 * units per second, at full nose-along-the-rail.
 *
 * `TILT_RAIL_DRIVE` and `TILT_SCRAPE_DECEL` are both accelerations, so on
 * their own one simply beats the other: the car either accelerates along the
 * wall forever or grinds to a dead stop. Simulation showed the second — a car
 * held at 1.2 rad against a rail decayed 34 → 0 and sat there, which is the
 * bug in #42 wearing a different hat. This is the equilibrium the pair are
 * missing, scaled by how much of the nose points along the rail.
 *
 * Under `TILT_REVERSE_SPEED` (45) on purpose: scraping along a wall is the
 * slowest way round a circuit, slower than backing out and taking the corner
 * again, so the wall is still the thing you want to be off. It is not zero,
 * because a car that stops dead against a rail and stays there is exactly
 * what this is fixing.
 */
export const TILT_RAIL_CRAWL = 35;

/**
 * How fast the drive tucks the car's far end against a rail it is scraping,
 * radians per second broadside (issue #42).
 *
 * A rear-wheel-drive car dragging its nose along a wall is rotated by the
 * wall's reaction at the nose, not by its own steering: the tail comes in and
 * the car ends up flush. Swinging the nose out instead — the obvious reading of
 * "push the car off the wall" — leaves it permanently angled and never sliding.
 *
 * Scaled by `sin` of the misalignment, so it is strongest broadside and stops
 * once the car runs true.
 */
export const TILT_REAR_TUCK = 2.4;

/**
 * How hard a rail keeps scrubbing while the car is still against it, in world
 * units per second squared.
 *
 * The impact itself costs only what the angle says — the across-the-rail part
 * of the momentum, absorbed by the wall (`drive.ts`'s own slide); this is the
 * part that runs for as long as contact lasts, which is what makes riding a
 * wall round a corner a losing line rather than a free guide.
 *
 * **This is the square-on figure, and it is now scaled by the angle** —
 * `TILT_SCRAPE_ALIGNED` below. Halved from the 180 it was: at 180 a rail was
 * still the dominant fact of any race that touched one, and the brief was to
 * make the wall cost less and reward squaring up to it.
 */
export const TILT_SCRAPE_DECEL = 90;

/**
 * What is left of the scrape when the car runs parallel to the rail, as a
 * fraction of `TILT_SCRAPE_DECEL`: the full figure is for a car dragged
 * sideways along a wall, and a car running true is barely touching it.
 *
 * `DECEL x (ALIGNED + (1 - ALIGNED) x |sin misalignment|)`, so squaring up is
 * worth doing. Not zero: at zero the outside wall becomes free banking to lean
 * on round every corner. A quarter is 22.5 u/s^2 against 90.
 */
export const TILT_SCRAPE_ALIGNED = 0.25;

/**
 * The most the rail may turn the car away from where the phone is pointing,
 * radians.
 *
 * The heading is the phone's, 1:1 (spec section 2.1), and this is the one
 * thing allowed to sit on top of it — so it is bounded, and it relaxes away
 * the moment the car is free (`TILT_ALIGN_RELAX_MS`). 0.7 rad (40 degrees) is
 * enough to square a car up with any wall it can realistically be pinned
 * against, and small enough that the wrist is still obviously driving: a
 * player who points 90 degrees into a wall gets a car 50 degrees off it, not a
 * car that has taken itself out of their hands.
 *
 * It bounds a GEOMETRIC result now, not an invented torque: the car turns
 * because one of its two points was pushed off a rail while the other stayed
 * (spec section 2.3). So the bound can stop the body turning as far as the
 * rail wants, and when it does the leftover overlap is taken out by shifting
 * the whole car instead — never left sitting inside a wall.
 */
export const TILT_ALIGN_MAX = 0.7;

/**
 * How quickly the rail's alignment offset bleeds back to zero once the car is
 * off the wall, milliseconds.
 *
 * Short, because this offset is a debt against the 1:1 promise: the car has to
 * come back under the wrist quickly enough that the player never has to think
 * about it. 260 ms is about two thirds gone in a quarter second.
 */
export const TILT_ALIGN_RELAX_MS = 260;

/** How square a hit has to be, as |cos| between the car's momentum and the
 *  rail's normal, before it is *called* head-on rather than a graze. The speed
 *  it costs is continuous in that angle either way (the slide keeps whatever
 *  was already running along the rail); this only decides which shake and
 *  which sound the renderer plays. */
export const TILT_HEAD_ON = 0.55;

/** Puffs in the car's smoke trail, and how long each one lasts (issue #44).
 *  Five over half a second is dense enough to read as a trail at speed and
 *  sparse enough that the car is never hidden by its own smoke. */
export const TILT_SMOKE_PUFFS = 5;
/** Cells across `art/smoke.png`. */
export const TILT_SMOKE_VARIANTS = 3;
export const TILT_SMOKE_LIFE_MS = 500;

/** How fast a puff falls behind, world units per second, and how much it
 *  spreads over its life. Drift is backwards along the heading it was laid at,
 *  so the car drives out of its own smoke. */
export const TILT_SMOKE_DRIFT = 40;
export const TILT_SMOKE_SPREAD = 0.8;

/** How often a phone reports its own progress. The issue says "every 0.25ms",
 *  which is 4000 messages a second and certainly a slip for 250 ms — the rate
 *  every other continuous game here uses (spec §6, §12 Q1). */
export const TILT_REPORT_MS = 250;

/** Laps in the baseline mode. `endurance` would be three (spec §3). */
export const TILT_LAPS = 1;

/** Nobody races forever: past this the placings are decided on progress. */
export const TILT_RUN_CAP_MS = 240_000;

/** The countdown before a race, so eight phones start together. */
export const TILT_COUNTDOWN_MS = 3_000;

/**
 * How much progress a phone may claim between two reports, as a multiple of
 * what the speed curve could actually have covered.
 *
 * Slack rather than an exact bound: a phone that stalled for a frame reports a
 * gap, and the honest reading of a late report is that the time passed
 * (spec §8). Asteroid Race makes the same trade with `ASTEROID_CLAIM_SLACK`.
 */
export const TILT_CLAIM_SLACK = 1.5;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const TILT_MIN_PLAYERS = PLAYERS['tilt-race'][0];
export const TILT_MAX_PLAYERS = PLAYERS['tilt-race'][1];

/**
 * The speed the car should be at, `ms` into a run, ignoring collisions.
 *
 * The issue's two-stage spool, as one function so the referee's claim bound
 * and the phone's own simulation cannot disagree about it.
 */
export function tiltSpeedAt(ms: number): number {
  if (ms <= 0) return 0;
  if (ms < TILT_SPOOL_MS) return (TILT_CRUISE_SPEED * ms) / TILT_SPOOL_MS;
  if (ms < TILT_SPOOL_MS * 2) {
    const t = (ms - TILT_SPOOL_MS) / TILT_SPOOL_MS;
    return TILT_CRUISE_SPEED + (TILT_TOP_SPEED - TILT_CRUISE_SPEED) * t;
  }
  return TILT_TOP_SPEED;
}

/* ------------------------------------------------------------------ */
/* Scream Meter (docs/specs/games/scream-meter.md)                     */
/* ------------------------------------------------------------------ */

/** Ten seconds of screaming, and not a millisecond more — the cap is a safety
 *  promise as much as a rule (spec §9). */
export const SCREAM_WINDOW_MS = 10_000;

/** "Get ready", so eight people start together rather than trickling in. */
export const SCREAM_COUNTDOWN_MS = 3_000;

/** The first second of the countdown measures the room's own noise floor, so
 *  two different microphones in one room are comparable (spec §5). */
export const SCREAM_FLOOR_MS = 1_000;

/**
 * The window that is actually scored: the loudest three seconds of the ten.
 *
 * The central number of the game (spec §12 Q1) and still a guess. Too short and
 * a bark wins; too long and it becomes a breath-holding contest. It is also the
 * main anti-cheat, because a tap on the microphone cannot be held for three
 * seconds (§8).
 */
export const SCREAM_SUSTAIN_MS = 3_000;

/** How often the phone reads its own microphone. ~30 Hz, per spec §5 — fast
 *  enough for a meter to look alive, slow enough to be free. */
export const SCREAM_SAMPLE_MS = 33;

/** How often a phone says it is still there. Twice a second (spec §6). */
export const SCREAM_ALIVE_MS = 500;

/**
 * How often a phone reports its own live level for the OTHER players' side
 * meters (spec §4). Four times a second — noticeably alive without being a
 * second stream of the anti-cheat heartbeat's own cadence, and it is purely
 * visual, so nothing downstream needs it any denser than a room can see.
 */
export const SCREAM_LEVEL_MS = 250;

/** A score is accepted this long after the close; past it the phone scores 0
 *  and the results say "no answer" rather than pretending (spec §6). */
export const SCREAM_REPORT_GRACE_MS = 2_000;

/**
 * How many rounds make a match (spec §2). Ten screams, one prompt each, is
 * long enough for a running total to mean something and short enough to stay
 * a party opener rather than the whole party — about two and a half minutes
 * at the window and countdown alone, before anyone actually screams for long.
 */
export const SCREAM_ROUNDS = 10;

/** How long a round's own scores sit on screen before the next prompt — long
 *  enough to read names and the running total, short enough that ten of them
 *  do not turn into a wait (spec §2). */
export const SCREAM_REVEAL_MS = 3_000;

/**
 * How few heartbeats make a score untrustworthy.
 *
 * A phone that sampled the whole window sends about twenty; one that sends a
 * score with none at all did not measure anything (spec §8). Set low
 * deliberately — this is a party game in one room, and the social check is
 * stronger than any server check, so the bar only has to catch a client that
 * did not even pretend.
 */
export const SCREAM_MIN_ALIVE = 3;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const SCREAM_MIN_PLAYERS = PLAYERS['scream-meter'][0];
export const SCREAM_MAX_PLAYERS = PLAYERS['scream-meter'][1];

/* ------------------------------------------------------------------ */
/* Together in the Dark (docs/specs/games/together-in-the-dark.md)     */
/* ------------------------------------------------------------------ */

/**
 * How long a player has to take their turn.
 *
 * The round-length risk lives here (spec §12 Q1): 8 s at 8 players is already
 * a 3-minute round even with a shortened path. 7 s is the compromise, and it
 * is the first thing to shorten if a real room drags.
 */
export const DARK_TURN_MS = 7_000;

/** Lives. Contact costs one and shoves the character back; it does not kill
 *  (spec §2.2) — instant death would make fifteen steps a minefield. */
export const DARK_LIVES = 3;

/** How many turns a woken monster takes to move one cell. Slow on purpose:
 *  at a third of the character's speed it can only truly seal a one-wide
 *  corridor, which is what the two-wide route rule is about. */
export const DARK_MONSTER_TURNS = 3;

/** How many of its own moves a monster spends at the cell it was heading for
 *  before giving up and going back to sleep (spec §2.2). Baiting one is a real
 *  play, not a permanent removal. */
export const DARK_MONSTER_PATIENCE = 2;

/** How many lines of turn log travel. Three is what fits above the controls. */
export const DARK_LOG_LINES = 3;

/** The safety cap. A co-op room that will not finish is not a design element. */
export const DARK_RUN_CAP_TURNS = 200;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const DARK_MIN_PLAYERS = PLAYERS['together-in-the-dark'][0];
export const DARK_MAX_PLAYERS = PLAYERS['together-in-the-dark'][1];

/* ------------------------------------------------------------------ */
/* Crowd Race (docs/specs/games/crowd-race.md)                         */
/* ------------------------------------------------------------------ */

/**
 * World units are pixels at a nominal viewport, the same convenience
 * Asteroid Race's "ship lengths" is — nothing here is a real physical unit,
 * only a scale every phone agrees on. **The street is fixed and fits on one
 * screen, top to bottom — there is no scroll.** `CROWD_SCREEN_HEIGHT` is that
 * one screen's own height, and everything else is sized against it.
 */
export const CROWD_SCREEN_HEIGHT = 600;

/** The street's fixed width. A player's own `x` is clamped to it (spec §2);
 *  the canvas scales this to whatever the real viewport is. */
export const CROWD_STREET_WIDTH = 300;

/**
 * The player's own walking speed, world units/s — and the pedestrian
 * obstacles' too (spec §2.2 treats them as the same crowd). The whole fixed
 * screen, `CROWD_SCREEN_HEIGHT`, every ten seconds.
 */
export const CROWD_WALK_SPEED = 60;

/** Twice a pedestrian's, the issue's own ratio. */
export const CROWD_BICYCLE_SPEED = CROWD_WALK_SPEED * 2;

/** The gap kept between the start and finish lines and the fixed screen's own
 *  bottom and top edges — "a small margin", room to read each line as
 *  a line rather than the screen's own boundary. */
export const CROWD_EDGE_MARGIN = 40;

/** Where a walker begins: a small margin up from world `y = 0`, the fixed
 *  screen's own bottom edge — which is also the wall a bounce can push a
 *  player back into, and never past (spec §2). */
export const CROWD_START_Y = CROWD_EDGE_MARGIN;

/** Crossing this world `y` — a small margin down from the top of the fixed
 *  screen — finishes the race. */
export const CROWD_FINISH_Y = CROWD_SCREEN_HEIGHT - CROWD_EDGE_MARGIN;

/**
 * The real distance from start to finish, once both margins are spent — what
 * an uninterrupted walk at `CROWD_WALK_SPEED` actually covers: well under
 * `CROWD_SCREEN_HEIGHT` / `CROWD_WALK_SPEED` = 10 s, short of AGENTS.md §4's
 * 30 s floor on its own — the crowd, not the geometry, is what makes a round
 * last (spec §2).
 */
export const CROWD_COURSE_LENGTH = CROWD_FINISH_Y - CROWD_START_Y;

/**
 * How far up from the start line the street is rolled with no obstacles at
 * all, so nobody is bounced before taking a single step — a small buffer now
 * that the whole course fits one fixed screen, not the "3 screen heights" a
 * scrolling street would have needed (spec §2.2).
 */
export const CROWD_START_CLEAR = CROWD_START_Y + 40;

/** Roughly how far apart, along the street, one dealt obstacle is from the
 *  next — a density the eye reads as "crowded" without every gap being
 *  identical (the actual gap is jittered per obstacle, §13). */
export const CROWD_OBSTACLE_SPACING = 90;

/**
 * Obstacles dealt across the street in every row — the lanes the crowd fills.
 *
 * The course holds five rows, so six lanes is six obstacles in every row and
 * five in every lane: thirty in total, up from twenty at four lanes — raised
 * alongside the halved body sizes below, so the street reads as dense as it
 * did before the shrink rather than emptying out. Four lanes of the old,
 * bigger bodies already left a fully open, straight column in roughly a third
 * of dealt streets; halving every body without raising the lane count would
 * have left one open in effectively every round (`street.test.ts`'s own
 * `noOpenColumn` pins the guarantee this and `closeStraightColumns` below
 * exist for — see docs/specs/games/crowd-race.md §2.2).
 *
 * The width divides into this many bands and each takes one obstacle, jittered
 * inside its own band, so a row is never dealt two bodies on top of each other.
 */
export const CROWD_LANES = 6;

/** Share of moving obstacles walking down-street (toward the player) rather
 *  than up it — the issue's own number. */
export const CROWD_DOWN_STREET_SHARE = 0.75;

/**
 * Ellipse hitbox half-axes, world units: `x` half-width, `y` half-height.
 * People (players and pedestrians) are taller than wide from above; a tree
 * is round; a bicycle is longer than a person but no wider (spec §2.1).
 *
 * Halved from the original 14/20/15/28/18 (issue follow-up): every sprite —
 * the player included, since the player uses these same constants — reads
 * smaller and the street reads roomier, which is exactly why `CROWD_LANES`
 * moved up alongside this change rather than on its own.
 */
export const CROWD_PERSON_RX = 7;
export const CROWD_PERSON_RY = 10;
export const CROWD_BICYCLE_RX = 7.5;
export const CROWD_BICYCLE_RY = 14;
export const CROWD_TREE_R = 9;

/**
 * The bounce's speed, world units/s, along the line between the two bodies'
 * centres — a predefined constant for now, the issue's own words (§12 Q2 asks
 * whether it should vary by what was hit).
 */
export const CROWD_BOUNCE_IMPULSE = 90;

/** How long a bounce overrides a body's own normal movement before it
 *  resumes walking (or, for an obstacle, its dealt course) under its own
 *  power again. Long enough to read as a shove, short enough that a single
 *  clip does not cost the whole race. */
export const CROWD_BOUNCE_MS = 350;

/** A bicycle you hit stops dead rather than bouncing — the issue's own rule —
 *  for this long before it resumes its dealt course. */
export const CROWD_BIKE_STUN_MS = 2000;

/** Nobody walks forever: past this the placings are decided on progress.
 *  A straight, uninterrupted walk is under 10 s now that the course fits one
 *  fixed screen (`CROWD_COURSE_LENGTH`); this leaves generous room for the
 *  crowd to actually slow that down without letting a round run long. */
export const CROWD_RUN_CAP_MS = 60_000;

/** How often a phone reports its own position (spec §6) — 4 Hz, since another
 *  player is scenery here, not something to collide with, and a quarter
 *  second of staleness changes nothing about anyone's own run. */
export const CROWD_REPORT_MS = 250;

/** A run freezes after this long with no report, and no report may claim
 *  more (spec §8) — Asteroid Race's own claim window, same reasoning. */
export const CROWD_AWAY_MS = 3000;

/** Half a second of walking's worth of slack in the anti-cheat bound, so
 *  ordinary clock jitter is never punished. */
export const CROWD_CLAIM_SLACK = CROWD_WALK_SPEED / 2;

/** Derived from players.ts, so a card and its referee cannot disagree. */
export const CROWD_MIN_PLAYERS = PLAYERS['crowd-race'][0];
export const CROWD_MAX_PLAYERS = PLAYERS['crowd-race'][1];

/* ── Rhino Spin ─────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/rhino-spin.md
 */

export const RHINO_MIN_PLAYERS = PLAYERS['rhino-spin'][0];
export const RHINO_MAX_PLAYERS = PLAYERS['rhino-spin'][1];

/** The throwing window, and the countdown before it. */
export const RHINO_ROUND_MS = 30_000;
export const RHINO_COUNTDOWN_MS = 3_000;

/** How often a phone reports its running spin count. */
export const RHINO_REPORT_MS = 400;

/**
 * The biggest jump in gravity's screen angle a single sample may claim,
 * radians. A real phone cannot rotate most of a turn between two samples, so a
 * step past this is a glitch and is dropped rather than banked as spin.
 */
export const RHINO_MAX_STEP = Math.PI * 0.9;

/**
 * The most spins per second of elapsed round the referee will believe. A
 * hand-thrown phone tops out well under this; it is here to bound a phone that
 * simply makes numbers up (spec §6).
 */
export const RHINO_MAX_RATE = 12;

/** How hard the pupils chase gravity, and how fast that chase decays — the two
 *  numbers that make a rhino look dizzy rather than merely responsive. */
export const RHINO_PUPIL_SPRING = 22;
export const RHINO_PUPIL_DAMP = 1.8;

/** Below this angular speed the eyes count as settled and the closing scene
 *  starts, radians per second. */
export const RHINO_SETTLE_RATE = 0.6;

/** How long the sick-rhino scene holds before the scoreboard. */
export const RHINO_SCENE_MS = 2_000;

export type RhinoSpinState = {
  roundId: number;
  phase: 'spin' | 'done';
  startsAt: number;
  endsAt: number;
  /** Best spin count seen per player. */
  spins: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Maximum Jump ────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/maximum-jump.md
 *
 * World units are metres and seconds throughout, so the ballistic maths reads
 * as physics rather than as pixels; the canvas scales them at draw time.
 */

export const MAXJUMP_MIN_PLAYERS = PLAYERS['maximum-jump'][0];
export const MAXJUMP_MAX_PLAYERS = PLAYERS['maximum-jump'][1];

/** Attempts each, best one counting — the sport's own three (spec §2). */
export const MAXJUMP_ATTEMPTS = 3;

/** How far down the track the take-off line is, in steps (spec §2.2), and how
 *  much ground one of those steps covers. The position along the run-up is a
 *  distance, not a press count: pressing in rhythm buys speed, and the speed
 *  is what carries the jumper to the line. */
export const MAXJUMP_JUMP_STEP = 50;
export const MAXJUMP_STRIDE = 1.6;

/** A sprinter's top speed, m/s. The ceiling every other number is scaled
 *  against, including the referee's own anti-cheat bound (spec §8). */
export const MAXJUMP_MAX_SPEED = 11;

/** What one perfectly timed step is worth, m/s (spec §2.1). Fifty of them
 *  reach `MAXJUMP_MAX_SPEED` with a little to spare, so a flawless run-up is
 *  fast and a merely good one is not. */
export const MAXJUMP_SPEED_PER_STEP = 0.25;

/** One leg's animation, standing still and flat out, ms. Between them it is
 *  linear in the speed: the faster the jumper, the tighter the rhythm. */
export const MAXJUMP_STEP_SLOW_MS = 520;
export const MAXJUMP_STEP_FAST_MS = 150;

/** How far either side of the beat still scores something, ms. Wide enough
 *  that a first-timer builds some speed, narrow enough that the rhythm is the
 *  skill (spec §2.1). */
export const MAXJUMP_TIMING_WINDOW_MS = 220;

/**
 * The slice of the last step that counts as hitting the line exactly, as a
 * fraction of one step (spec §2.2).
 *
 * Read as time rather than distance: at `MAXJUMP_MAX_SPEED` this is about
 * 60 ms, which is demanding without being a coin flip. A tenth of a step — the
 * first try — came out at 20 ms, one or two frames, and no thumb hits that.
 */
export const MAXJUMP_PERFECT_BAND = 0.4;

/** What hitting it exactly is worth, in whole step increments. */
export const MAXJUMP_TAKEOFF_BONUS = 2;

/** The two take-off angles, radians: the one that goes furthest, and the
 *  steep, short, safe one an early jump gets (spec §2.2). */
export const MAXJUMP_BEST_ANGLE = (42 * Math.PI) / 180;
export const MAXJUMP_EARLY_ANGLE = (50 * Math.PI) / 180;

/** m/s². Earth, because the jump reads wrong at anything else. */
export const MAXJUMP_GRAVITY = 9.81;

/** The drag coefficient on the horizontal component, per second, with the
 *  player doing nothing at all in the air. */
export const MAXJUMP_DRAG = 1.6;

/** Taps a second that cancel the drag entirely (spec §2.3). The issue names
 *  both four and five; five is the top of the ramp, because "at least 5 per
 *  second" is what it asks for to remove the deceleration. */
export const MAXJUMP_FLAP_RATE = 5;

/** The rolling window the tap rate is measured over, ms. Short enough that
 *  stopping shows up inside the flight rather than after it. */
export const MAXJUMP_TAP_WINDOW_MS = 600;

/** The safety cap on a whole round, and the one on a single run-up: a jumper
 *  who never reaches the line fouls rather than holding the room up. */
export const MAXJUMP_ROUND_CAP_MS = 180_000;
export const MAXJUMP_RUNUP_CAP_MS = 45_000;

/** A metre of slack in the referee's bound, for a phone whose own frame timing
 *  put it a hair past the ideal arc (spec §8). */
export const MAXJUMP_CLAIM_SLACK = 1;

export type MaximumJumpAttempt = {
  /** Metres. 0 for a faceplant, which still spends an attempt. */
  best: number;
  /** The top speed behind that best jump, m/s — the scoreboard's colour. */
  speed: number;
  /** How many of `MAXJUMP_ATTEMPTS` have been spent. */
  used: number;
};

export type MaximumJumpState = {
  roundId: number;
  phase: 'jumping' | 'done';
  startsAt: number;
  endsAt: number;
  jumpers: Record<PlayerId, MaximumJumpAttempt>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Blink Tapper ────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/blink-tapper.md
 *
 * The blinking and the scoring run entirely on the phone; the referee sees one
 * report per phone, at the end (spec §6). The cadence maths both sides share is
 * shared/blink.ts.
 */

export const BLINK_MIN_PLAYERS = PLAYERS['blink-tapper'][0];
export const BLINK_MAX_PLAYERS = PLAYERS['blink-tapper'][1];

/** Blinks a second at the start and at the top of the ramp, and how long the
 *  ramp takes; the rate climbs linearly between them, then holds (spec §2.1). */
export const BLINK_START_RATE = 0.5;
export const BLINK_MAX_RATE = 30;
export const BLINK_RAMP_MS = 720_000;

/** The share of each blink the light is on for. */
export const BLINK_ON_FRACTION = 0.5;

/** The host's two options (spec §3). A duration of 0 is `unlimited`, which
 *  ends a phone's round at `BLINK_MISS_LIMIT` misses instead of on a clock. */
export const BLINK_LIGHT_CHOICES = [1, 2, 3, 4] as const;
export const BLINK_DURATION_CHOICES = [30_000, 60_000, 100_000, 0] as const;
export const BLINK_DEFAULT_LIGHTS = 1;
export const BLINK_DEFAULT_DURATION = 60_000;
export const BLINK_MISS_LIMIT = 10;
/** A hit is worth up to this, the quicker after the light comes on the more (spec §2). */
export const BLINK_MAX_POINTS = 10;

/** 3·2·1 before the first blink. */
export const BLINK_COUNTDOWN_MS = 3000;

/** How long the referee waits past a round's expected end for a report that is
 *  still on its way, and the room-wide cap on an `unlimited` round for a phone
 *  that has simply gone silent (spec §7). */
export const BLINK_REPORT_GRACE_MS = 5000;
export const BLINK_UNLIMITED_CAP_MS = BLINK_RAMP_MS;

export type BlinkOptions = { lights: number; duration: number };

export type BlinkFinal = { hits: number; misses: number; score: number };

export type BlinkTapperState = {
  roundId: number;
  phase: 'playing' | 'done';
  /** Server time of the first blink. */
  startsAt: number;
  endsAt: number;
  options: BlinkOptions;
  /** Everyone in the round; `null` until their phone has reported. */
  finals: Record<PlayerId, BlinkFinal | null>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Double Fusion ──────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/double-fusion.md
 *
 * The moves happen on the phone; the referee owns the seed, the clock and the
 * winner, and bounds what a phone claims (spec §8). The rules both sides share
 * are shared/merge.ts.
 */

export const MERGE_MIN_PLAYERS = PLAYERS['double-fusion'][0];
export const MERGE_MAX_PLAYERS = PLAYERS['double-fusion'][1];

/** The board is `MERGE_SIZE` × `MERGE_SIZE`; a cell holds an exponent, 0 empty. */
export const MERGE_SIZE = 4;
export const MERGE_CELLS = MERGE_SIZE * MERGE_SIZE;
/** The largest exponent a cell can hold: 2^17 is the most a 4×4 board can build. */
export const MERGE_MAX_EXPONENT = 17;

/** The three ways to play (spec §3). */
export const MERGE_MODES = ['race', 'crescendo', 'highlander'] as const;
export type MergeMode = (typeof MERGE_MODES)[number];

/**
 * "Endless": a race with no finish line. It is an exponent no board can reach
 * (`MERGE_MAX_EXPONENT` is 17), so nobody ever makes it, and the race ends only
 * when everyone is stuck.
 */
export const MERGE_TARGET_ENDLESS = 99;
/** A race's target tiles, as exponents: 512 up to 8192, or endless. */
export const MERGE_TARGETS = [9, 10, 11, 12, 13, MERGE_TARGET_ENDLESS] as const;
export const MERGE_DEFAULT_TARGET = 11;

/** Crescendo: each tile count from 2 to 16 (the full board) is played twice, so
 *  `MERGE_CRESCENDO_LEVELS` levels of ever longer puzzles. It has no clock of its own — like a race it counts
 *  up and is capped only by `MERGE_RACE_CAP_MS`. */
export const MERGE_CRESCENDO_LEVELS = 30;
/** Highlander's clock for each puzzle: a minute, so it is solved, or not, within one breath. */
export const MERGE_HIGHLANDER_MS = 60_000;
/** Highlander is a series of puzzles: ten rounds, or rounds until one goes unsolved. */
export const MERGE_SERIES = ['ten', 'endless'] as const;
export type MergeSeries = (typeof MERGE_SERIES)[number];
export const MERGE_HIGHLANDER_ROUNDS = 10;
/** How long past a Highlander round's clock the referee waits for a last solve. */
export const MERGE_ROUND_GRACE_MS = 1500;
/** A race has no clock of its own; this only stops a room that never gets there. */
export const MERGE_RACE_CAP_MS = 30 * 60_000;
export const MERGE_COUNTDOWN_MS = 3000;
/** How long past the round the referee waits for the final reports. */
export const MERGE_REPORT_GRACE_MS = 4000;
/** The least time between two board reports from one phone. */
export const MERGE_REPORT_MS = 250;
/** More moves a second than this is not a thumb (spec §8). */
export const MERGE_MAX_MOVES_PER_S = 12;
/** The share of spawns that are a 4 rather than a 2. */
export const MERGE_FOUR_CHANCE = 0.1;
/** The shortest swipe that counts as a move, in CSS pixels. */
export const MERGE_SWIPE_PX = 24;

export type MergeEntry = {
  /** `MERGE_CELLS` exponents, row by row. */
  board: number[];
  score: number;
  moves: number;
  /** No move left: the score stands and the phone stops reporting. */
  over: boolean;
  /**
   * Highlander only: ms from the start of the round to the report that arrived
   * with the puzzle down to one tile, on the referee's clock — so every restart
   * is inside it.
   */
  solvedMs?: number;
  /** Crescendo only: levels finished, and ms from the start of the round to the
   *  last of them — the score, and what breaks a tie on it. */
  level?: number;
  levelMs?: number;
  /** Highlander: rounds won, and the time they took in all (the tiebreak). */
  wins?: number;
  winMs?: number;
};

export type MergeOptions = { mode: MergeMode; target: number; aggressive: boolean; baby: boolean; series: MergeSeries };

/* Aggressive race (spec §3.1): a big merge unlocks a malus, which its player
   sends by dropping it on a rival's thumbnail. */

/** The smallest tile whose making unlocks a malus: 64. */
export const MERGE_MALUS_FROM = 6;
/** How many unlocked maluses a player can hold; one more is lost. */
export const MERGE_MALUS_STOCK = 3;
/** The local rival an admin's solo aggressive race plays against (spec §3.1): it
 *  exists on the phone only, but the referee lets maluses be sent to it. */
export const MERGE_BOT_ID = 'bot';
/** A player's maluses go out at least this far apart. */
export const MERGE_MALUS_COOLDOWN_MS = 10_000;
export const MERGE_MALUS_KINDS = ['explode', 'add', 'freeze', 'fog', 'stone', 'gravity', 'swap'] as const;
export type MergeMalusKind = (typeof MERGE_MALUS_KINDS)[number];
/** How many of its receiver's moves a freeze, fog, stone or gravity lasts. */
export const MERGE_MALUS_MOVES = 3;
/** The referee keeps only the latest few; a phone acts on the ones it has not seen. */
export const MERGE_MALUS_KEPT = 12;

/** An unlocked malus, waiting to be sent. */
export type MergeStock = { id: number; kind: MergeMalusKind };

export type MergeMalus = {
  /** Counts up through the round, so a phone knows which it has seen. */
  id: number;
  kind: MergeMalusKind;
  from: PlayerId;
  to: PlayerId;
  /** In [0, 1): picks the cell on the receiver's board, which only it knows. */
  r: number;
  /** The tile `add` drops, as an exponent (1–3); 0 for the others. */
  exp: number;
};

export type MergeRushState = {
  roundId: number;
  phase: 'playing' | 'done';
  startsAt: number;
  endsAt: number;
  mode: MergeMode;
  /** A race's target exponent; 0 in the other modes. */
  target: number;
  /** The countdown phones show; 0 for a race, which counts up instead. */
  roundMs: number;
  /** The board every player starts on — a puzzle in Highlander. */
  start: number[];
  /** Every phone builds the starting board and every spawn from this. */
  seed: number;
  boards: Record<PlayerId, MergeEntry>;
  solo: boolean;
  winner: PlayerId | null;
  /** A race with maluses (spec §3.1); always false in the other modes. */
  aggressive: boolean;
  /** A race in baby mode (spec §3.2); always false in the other modes. */
  baby: boolean;
  /** An admin's solo aggressive race: the phone plays a bot rival. */
  bot: boolean;
  /** Highlander: which series, the round being played (from 1; `startsAt`, `start`
   *  and `endsAt` are that round's), how many there are (0 = endless), and how
   *  the last one ended. Always round 1, 0 and null in the other modes. */
  series: MergeSeries;
  round: number;
  rounds: number;
  last: { round: number; winner: PlayerId | null } | null;
  /** The latest maluses sent, oldest first. */
  maluses: MergeMalus[];
  /** Each player's unlocked maluses, and when (server ms) they may next send one. */
  stock: Record<PlayerId, MergeStock[]>;
  readyAt: Record<PlayerId, number>;
  /** Who took the last malus: nobody takes two in a row while there is a choice. */
  lastTarget: PlayerId | null;
};

/* ── Tentacules ─────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/tentacules.md
 *
 * The climb happens on the phone; only grabs and let-gos travel. The referee
 * owns the seed, who holds which peg, every height and the winner — a held body
 * sits where its pegs put it, so it computes heights itself (shared/tentacules.ts).
 */

export const TENT_MIN_PLAYERS = PLAYERS.tentacules[0];
export const TENT_MAX_PLAYERS = PLAYERS.tentacules[1];
export const TENT_MODES = ['trial', 'summit'] as const;
export type TentMode = (typeof TENT_MODES)[number];
export const TENT_ARMS = 2;
export const TENT_COUNTDOWN_MS = 3000;
/** Time trial: one minute, the highest point reached wins. */
export const TENT_TRIAL_MS = 60_000;
/** Summit: the line, in metres above the start, and the cap. */
export const TENT_SUMMIT_M = 25;
export const TENT_SUMMIT_CAP_MS = 120_000;
/** A rival's peg can be taken over once it has been held this long. */
export const TENT_SQUAT_MS = 3000;
/** Hanging by one tentacle longer than this, the octopus lets go. */
export const TENT_HANG_MS = 3000;
/** Grabs a second, at most, before the referee stops believing a thumb. */
export const TENT_MAX_GRABS_PER_S = 8;
export const TENT_REPORT_GRACE_MS = 2000;

export type TentPlayer = {
  /** The peg each tentacle holds, or null; negative ids are this player's own starting pegs. */
  holds: (number | null)[];
  /** When each hold began (server ms), so a phone can see which rival pegs are up for grabs. */
  since: number[];
  /** The highest point reached, in metres above the start, and when. */
  best: number;
  bestAt: number;
  /** Summit: ms from the start to the line. */
  finishedMs?: number;
};

export type TentaculesState = {
  roundId: number;
  phase: 'playing' | 'done';
  startsAt: number;
  endsAt: number;
  seed: number;
  mode: TentMode;
  players: Record<PlayerId, TentPlayer>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Vortex ─────────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/vortex.md
 *
 * Each phone flies its own pod down the same seeded tunnel and reports where it
 * is four times a second; the referee bounds every claim and owns the clock,
 * the placings and the winner.
 */

export const VORTEX_MIN_PLAYERS = PLAYERS.vortex[0];
export const VORTEX_MAX_PLAYERS = PLAYERS.vortex[1];
export const VORTEX_COUNTDOWN_MS = 3000;
/** The tunnel, in metres: two minutes at the normal speed (`VORTEX_V0`). */
export const VORTEX_LENGTH = 4800;
/** A race that has not finished by then ends, placed by distance. */
export const VORTEX_CAP_MS = 240_000;
export const VORTEX_REPORT_MS = 250;
/** The referee rebroadcasts the field at most this often. */
export const VORTEX_BROADCAST_MS = 200;
/** Cruise and top speed, m/s. */
export const VORTEX_V0 = 40;
export const VORTEX_VMAX = 100;
/** The most a phone may claim to have covered: a boost at 2×, with slipstream and the catch-up on top, plus slack. */
export const VORTEX_CLAIM_SPEED = VORTEX_VMAX * 1.25;
export const VORTEX_CLAIM_SLACK_M = 5;

export type VortexPod = {
  s: number;
  theta: number;
  v: number;
  flip: boolean;
  /** ms from the start to the core; null until then. */
  finishedMs: number | null;
  left: boolean;
};

export type VortexState = {
  roundId: number;
  phase: 'countdown' | 'running' | 'done';
  seed: number;
  length: number;
  startsAt: number;
  endsAt: number;
  pods: Record<PlayerId, VortexPod>;
  /** Finishers first, then the rest by distance — final once `done`. */
  order: PlayerId[];
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Brick Pong ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/brick-pong.md
 *
 * Each phone runs the balls on its own half and hands one over when it leaves
 * the top; the referee owns lives, brick counts, the draws, the clock and the winner.
 */

export const PONG_MIN_PLAYERS = PLAYERS['brick-pong'][0];
export const PONG_MAX_PLAYERS = PLAYERS['brick-pong'][1];
export const PONG_LIVES = 10;
export const PONG_COUNTDOWN_MS = 3000;
export const PONG_CAP_MS = 5 * 60_000;
export const PONG_EFFECT_MS = 5000;
/** A bonus brick pays a player at most this often (§2.3, §8). */
export const PONG_SPECIAL_MIN_GAP_MS = 2000;
export const PONG_BONUSES = ['multi', 'wide', 'narrow', 'wall', 'silver', 'rocket'] as const;
export type PongBonusKind = (typeof PONG_BONUSES)[number];

/** A ball as it crosses from one phone to the other, in the receiving phone's frame. */
export type PongBall = {
  id: string;
  /** 0..1 across the field, where it enters at the top. */
  x: number;
  vx: number;
  vy: number;
  owner: PlayerId;
  silver: boolean;
  /** A rocket that has not looped yet. */
  rocket: boolean;
};

export type PongPlayer = {
  lives: number;
  /** Server times the effects end at; 0 when off. */
  wideUntil: number;
  narrowUntil: number;
  wallUntil: number;
  /** When a bonus brick last paid this player. */
  specialAt: number;
};

export type PongDraw = { n: number; kind: PongBonusKind; from: PlayerId; to: PlayerId; at: number };

export type PongState = {
  roundId: number;
  phase: 'playing' | 'done';
  startsAt: number;
  endsAt: number;
  seats: PlayerId[];
  players: Record<PlayerId, PongPlayer>;
  /** Every draw so far, in order; phones act on the ones they have not seen. */
  draws: PongDraw[];
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Popcorn ───────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/popcorn.md
 *
 * Every phone builds the same pan from the seed and catches on its own screen;
 * the referee keeps the counts, the clock and the winner.
 */

export const POPCORN_MIN_PLAYERS = PLAYERS.popcorn[0];
export const POPCORN_MAX_PLAYERS = PLAYERS.popcorn[1];
export const POPCORN_KERNELS = 100;
/** The pops are spread over this, ms after the start. */
export const POPCORN_POP_MS = 40_000;
export const POPCORN_COUNTDOWN_MS = 3000;
/** How long past the last popcorn a late count is still taken. */
export const POPCORN_GRACE_MS = 2000;

export type PopcornState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  /** Server time of the start: pop times count from here. */
  startsAt: number;
  endsAt: number;
  counts: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Puff Up ───────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/puff-up.md
 *
 * Every phone builds the same twelve balloons from the seed and plays them on
 * its own; the referee scores each result from the seed, and keeps the clock.
 */

export const PUFF_MIN_PLAYERS = PLAYERS['puff-up'][0];
export const PUFF_MAX_PLAYERS = PLAYERS['puff-up'][1];
export const PUFF_ROUND_MS = 60_000;
export const PUFF_COUNTDOWN_MS = 3000;

export type PuffState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  endsAt: number;
  /** Each player's results in order: the points banked, -1 for a burst. */
  results: Record<PlayerId, number[]>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Core Breaker ──────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/core-breaker.md
 *
 * Every phone builds the same arena from the seed and turns its rings with the
 * round's clock; each runs its own balls. The referee keeps the bricks, the
 * core, the bonuses and the clock.
 */

export const CORE_MIN_PLAYERS = PLAYERS['core-breaker'][0];
export const CORE_MAX_PLAYERS = PLAYERS['core-breaker'][1];
export const CORE_ROUND_MS = 180_000;
export const CORE_COUNTDOWN_MS = 3000;
export const CORE_MODES = ['classic', 'avalanche'] as const;
export type CoreMode = (typeof CORE_MODES)[number];

export type CoreBonusState = { triple: boolean; fire: boolean; bomb: boolean; longUntil: number; rapidUntil: number; magnetUntil: number; drillUntil: number };

export type CoreState = {
  roundId: number;
  mode: CoreMode;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  endsAt: number;
  /** Everyone round the edge, seat 0 first. */
  seats: PlayerId[];
  /** Per ring and brick, the round time until which it is broken (0: never broken). A ring rebuilds whole. */
  gone: number[][];
  /** Each player's hits on the core. */
  hits: Record<PlayerId, number>;
  /** Avalanche: each player's balls left. */
  left: Record<PlayerId, number>;
  bonus: Record<PlayerId, CoreBonusState>;
  /** The latest bonus drawn, to announce: `n` counts draws. */
  draw: { n: number; id: PlayerId; bonus: 'triple' | 'fire' | 'long' | 'rapid' | 'magnet' | 'drill' | 'bomb' } | null;
  /** The round time from which the core fights back, or null while it has more than half its hits. */
  rageAt: number | null;
  solo: boolean;
  winner: PlayerId | null;
  /** When the core broke, or null. */
  brokeAt: number | null;
  /** The hits the core takes before it breaks. */
  target: number;
};

export type CoreShot = { roundId: number; id: PlayerId; aim: number; at: number; triple: boolean; fire: boolean; life: number; magnet: boolean; drill: boolean; bomb: boolean };

/* ── Color Bazar ───────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/color-bazar.md
 *
 * Every phone shows squares dealt from the seed (shared/colorBazar.ts) and
 * reports the ones tapped on it; the referee scores them for their colour's player.
 */

export const BAZAR_MIN_PLAYERS = PLAYERS['color-bazar'][0];
export const BAZAR_MAX_PLAYERS = PLAYERS['color-bazar'][1];
/** Long enough to learn a colour and lay the phone down. */
export const BAZAR_COUNTDOWN_MS = 6000;

export type BazarState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  endsAt: number;
  seats: PlayerId[];
  /** Each seat's colour. */
  colours: number[];
  /** The squares taken on each seat's phone. */
  taken: number[][];
  scores: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Orbicube ──────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/orbicube.md
 *
 * The puzzles come from the seed (shared/orbicube.ts); the referee replays every
 * turn, on one board per player in `race`, on the room's in `coop`.
 */

export const ORBI_MIN_PLAYERS = PLAYERS.orbicube[0];
export const ORBI_MAX_PLAYERS = PLAYERS.orbicube[1];
export const ORBI_COOP_MIN_PLAYERS = 2;
export const ORBI_COUNTDOWN_MS = 3000;

export type OrbiState = {
  roundId: number;
  phase: 'playing' | 'done';
  mode: OrbiMode;
  seed: number;
  startsAt: number;
  /** Null without a time limit: the host ends it. */
  endsAt: number | null;
  /** `coop`: seat i turns family i % 3. */
  seats: PlayerId[];
  /** One per seat, or a single one in `coop`. */
  boards: OrbiBoard[];
  /** The last move heard from each seat, so a phone knows which of its own are in. */
  acks: number[];
  /** The last move applied, for the others to see it turn; `ring` is -1 for starting over. */
  last: { id: PlayerId; n: number; ring: number; quarters: number } | null;
  /** `coop`: the most puzzles this room has solved in a round. */
  best: number;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Tale Clash ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/tale-clash.md
 *
 * Secret picks, all at once: the referee keeps them until the reveal, scores
 * the turn and runs the clock. Rules in shared/taleClash.ts.
 */

export const TALE_MIN_PLAYERS = PLAYERS['tale-clash'][0];
export const TALE_MAX_PLAYERS = PLAYERS['tale-clash'][1];
export const TALE_TURNS = 7;
export const TALE_SUDDEN_DEATHS = 3;
export const TALE_COUNTDOWN_MS = 3000;
export const TALE_PICK_MS = 5000;
/** The reveal plays every duel in turn, each for this long — shorter when there are many, so it stays within the budget — then pauses on the scores. */
export const TALE_ATTACK_MS = 3000;
export const TALE_ATTACK_MIN_MS = 1200;
export const TALE_ATTACKS_BUDGET_MS = 18_000;
export const TALE_REVEAL_PAUSE_MS = 1500;

export type TaleReveal = {
  turn: number;
  /** Every pick of the turn; a player who did not pick is absent. */
  picks: Record<PlayerId, string>;
  gained: Record<PlayerId, number>;
  /** Every attack, one player beating another, in the order they play. */
  attacks: { winner: PlayerId; loser: PlayerId; hero: string; victim: string }[];
  /** Server time the reveal began, and how long each attack holds the screen. */
  at: number;
  attackMs: number;
};

export type TaleState = {
  roundId: number;
  phase: 'picking' | 'reveal' | 'done';
  turn: number;
  turns: number;
  /** Picks open at this server time, and close at `deadline`; in a reveal, `deadline` is when it ends. */
  opensAt: number;
  deadline: number;
  seats: PlayerId[];
  /** Who plays this turn: everyone, or the tied players in a sudden death. */
  contenders: PlayerId[];
  /** Who has picked this turn — never what, until the reveal. */
  picked: PlayerId[];
  points: Record<PlayerId, number>;
  last: TaleReveal | null;
  suddenDeath: number;
  solo: boolean;
  winner: PlayerId | null;
  /** Everyone sharing the win; one name when there is a winner. */
  winners: PlayerId[];
};

/* ── Beach Hunt ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/beach-hunt.md
 *
 * One beach from one seed; the referee applies every dig and every tool action
 * (shared/beachHunt.ts), relays the digs for every phone to replay, and keeps
 * the bags and the clock.
 */

export const BEACH_MIN_PLAYERS = PLAYERS['beach-hunt'][0];
export const BEACH_MAX_PLAYERS = PLAYERS['beach-hunt'][1];
export const BEACH_COLS = 64;
export const BEACH_ROWS = 112;
/** An object in someone's hand stays theirs this long without news, so a lost finger cannot lock it for good. */
export const BEACH_HOLD_MS = 4000;
export const BEACH_COUNTDOWN_MS = 3000;
export const BEACH_ROUND_MS = 180_000;
/** At most this many dig segments in one batch. */
export const BEACH_MAX_DIGS = 30;

export type BeachObject = {
  id: number;
  kind: 'jewel' | 'metalChest' | 'goldChest' | 'jewelChest' | 'ball' | 'screw' | 'shell' | 'coin';
  x: number;
  y: number;
  r: number;
  /** The height its top sits at: out of the sand once the sand there is this low. */
  depth: number;
  state: string;
  hits: number;
  turns: number;
  /** A gold chest's coins still inside, and where they lie once it is broken. */
  coins: number;
  scattered: [number, number][];
  /** Who bagged it; gone from the beach once set. */
  by: PlayerId | null;
  /** Who holds it in their hand, and since when (server time): nobody else can touch it meanwhile. */
  heldBy: PlayerId | null;
  heldAt: number;
};

export type BeachState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  endsAt: number;
  objects: BeachObject[];
  bags: Record<PlayerId, number>;
  /** Digs applied so far. */
  dug: number;
  mapSeen: boolean;
  solo: boolean;
  winner: PlayerId | null;
  winners: PlayerId[];
};

/* ── Waterworld ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/waterworld.md
 *
 * One sea for every room, held by `Boards`; the round is the room's. Each phone
 * swims its own swimmer.
 */

export const WATER_MIN_PLAYERS = PLAYERS.waterworld[0];
export const WATER_MAX_PLAYERS = PLAYERS.waterworld[1];
export const WATER_COUNTDOWN_MS = 3000;
/** How often a room asks what the others changed where it looks. */
export const WATER_SYNC_MS = 6000;

export type WaterState = {
  roundId: number;
  phase: 'playing' | 'done';
  mode: WaterMode;
  /** Which week's sea (`weekOf`): a round keeps its own to the end. */
  week: number;
  start: [x: number, y: number];
  startsAt: number;
  endsAt: number;
  lives: Record<PlayerId, number>;
  /** Where each starts their next life: the last land they stood on. */
  back: Record<PlayerId, [x: number, y: number]>;
  pearls: Record<PlayerId, number>;
  chests: Record<PlayerId, number>;
  /** The furthest from the start each has drowned, in cells. */
  far: Record<PlayerId, number>;
  /** Islets each has left. */
  islets: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Jump on Me ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/jump-on-me.md
 *
 * One tower for every room, held by `Boards`; the round is the room's. Each
 * phone climbs its own climber.
 */

export const FOSSIL_MIN_PLAYERS = PLAYERS['jump-on-me'][0];
export const FOSSIL_MAX_PLAYERS = PLAYERS['jump-on-me'][1];
export const FOSSIL_COUNTDOWN_MS = 3000;
/** How often a room asks what the others changed on its floors. */
export const FOSSIL_SYNC_MS = 6000;

export type FossilState = {
  roundId: number;
  phase: 'playing' | 'done';
  /** Which week's tower (`weekOf`): a round keeps its own to the end. */
  week: number;
  /** The floor everybody starts from: the highest open. */
  floor: number;
  startsAt: number;
  endsAt: number;
  lives: Record<PlayerId, number>;
  /** The highest each has been, from the ground. */
  heights: Record<PlayerId, number>;
  /** When, in ms after the start: the earlier wins a tie. */
  reachedAt: Record<PlayerId, number>;
  /** Fossils each has left. */
  stones: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};

/* ── Climb Duo ────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/climb-duo.md §6
 */

export const CLIMB_MIN_PLAYERS = PLAYERS['climb-duo'][0];
export const CLIMB_MAX_PLAYERS = PLAYERS['climb-duo'][1];
export const CLIMB_COUNTDOWN_MS = 3000;
export const CLIMB_ROUND_MS = 300_000;
export const CLIMB_SAVE_MS = 5000;
/** How long a duo may be a player short. */
export const CLIMB_GONE_MS = 10_000;

export type ClimbSide = {
  /** Who builds first, then who climbs first. One alone does both. */
  ids: PlayerId[];
  swapped: boolean;
  board: ClimbBoard;
  piece: ClimbPiece;
  /** Rises whenever the board changes under the piece. */
  rev: number;
  climber: Climber;
  /** The last step heard. */
  k: number;
  best: number;
  /** Squashed until then; 0 when not. */
  downUntil: number;
  swapUntil: number;
  /** Rows about to be lost to another duo. */
  hits: { rows: number[]; at: number; by: number }[];
  out: boolean;
};
export type ClimbWhy = { what: 'lock' | 'squash' | 'free' | 'back' | 'warn' | 'attack' | 'swap' | 'out'; rows: number[] };
export type ClimbState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  endsAt: number;
  duos: ClimbSide[];
  winners: number[];
};

/* ── Maze Duo ─────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/maze-duo.md §6
 */

export const MAZE_MIN_PLAYERS = PLAYERS['maze-duo'][0];
export const MAZE_MAX_PLAYERS = PLAYERS['maze-duo'][1];
export const MAZE_COUNTDOWN_MS = 4000;
export const MAZE_ROUND_MS = 300_000;
/** What the others have left once a duo is out. */
export const MAZE_LAST_MS = 30_000;
export const MAZE_SAVE_MS = 5000;
/** How long a duo may be a player short. */
export const MAZE_GONE_MS = 10_000;
/** How often Master is told where Lost is. */
export const MAZE_LOST_MS = 500;

/** One duo, as the two of them know it. */
export type MazeSide = {
  at: MazeSpot & { a: number };
  /** How many times Lost was put somewhere by the referee: positions sent before that are void. */
  back: number;
  coins: number;
  light: MazeLamp;
  /** Things seen, and those that are no more. */
  met: number[];
  gone: number[];
  /** Hits left, for the monsters already hit. */
  hp: Record<number, number>;
  /** Nothing touches Lost until then. */
  safeUntil: number;
};
/** What every phone in the room knows of a duo. */
export type MazeDuo = {
  /** Lost, then Master. One alone is both. */
  ids: PlayerId[];
  /** Out of the maze, in ms from the start. */
  outAt: number | null;
  /** Given up: a player short for too long. */
  left: boolean;
  /** Their coins once out, with the first duo's bonus. */
  score: number;
  /** Cells they still had to walk at the end. */
  way: number;
};
export type MazeWhy = { what: 'coin' | 'spikes' | 'trap' | 'strike' | 'ghost' | 'back' | 'met' | 'hit' | 'dead' | 'out' | 'snap'; id: number };
export type MazeState = {
  roundId: number;
  phase: 'playing' | 'done';
  grid: MazeGrid;
  swapped: boolean;
  startsAt: number;
  endsAt: number;
  duos: MazeDuo[];
  winners: number[];
};

/* ── Chained Coop ─────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/chained-coop.md §6
 *
 * The referee runs the physics of `shared/chained.ts`; phones send their stick
 * and run the same physics ahead of it.
 */

export const CHAIN_MIN_PLAYERS = PLAYERS['chained-coop'][0];
export const CHAIN_MAX_PLAYERS = PLAYERS['chained-coop'][1];
export const CHAIN_COUNTDOWN_MS = 3000;
export const CHAIN_BEAT_MS = Math.round(1000 / 15);
/** How often the round is written down, and its room checked. */
export const CHAIN_SAVE_MS = 5000;
/** With nobody touching a stick for this long, the round ends: it has no clock. */
export const CHAIN_IDLE_MS = 180_000;
/** Between two uses of the button that takes one back to the others. */
export const CHAIN_BOOM_MS = 1500;
/** Thrown coins are numbered from here, the map's own from 0. */
export const CHAIN_LOOSE = 1000;

/** A coin thrown by player `by` at tick `at`, from (fx, fy) to where it lies. */
export type LooseCoin = ChainSpot & { id: number; fx: number; fy: number; at: number; by: number };

export type ChainState = {
  roundId: number;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  /** In the order they are tied. */
  ids: PlayerId[];
  tick: number;
  bodies: ChainBody[];
  /** The map's coins and bonuses already taken. */
  taken: number[];
  prizes: number[];
  loose: LooseCoin[];
};

/** Everybody, some 15 times a second. */
export type ChainBodies = {
  roundId: number;
  tick: number;
  bodies: ChainBody[];
  /** Per player: their stick, and the tick and earliness of the last one received. */
  sticks: [x: number, y: -1 | 0 | 1, tick: number, early: number][];
};

export type ChainThings = {
  roundId: number;
  /** Coins picked up, by which player. */
  got: [coin: number, who: number][];
  prizes: [prize: number, who: number][];
  loose: LooseCoin[];
  boom: [who: number, done: boolean][];
  /** Everybody fell and is back. */
  fell: boolean;
};

/* ── Orbit Hop ─────────────────────────────────────────────────────────────────
 * Spec: docs/specs/games/orbit-hop.md
 *
 * Every phone builds the same chain of planets from the seed and flies its own
 * ball; the referee keeps each player's height, the clock and the winner.
 */

export const ORBIT_MIN_PLAYERS = PLAYERS['orbit-hop'][0];
export const ORBIT_MAX_PLAYERS = PLAYERS['orbit-hop'][1];
export const ORBIT_COUNTDOWN_MS = 3000;
export const ORBIT_ROUND_MS = 180_000;
/** Infinite: how often a room syncs with Boards, and so how often the crowd moves. */
export const ORBIT_SYNC_MS = 2000;
export const ORBIT_MODES = ['classic', 'infinite'] as const;
export type OrbitMode = (typeof ORBIT_MODES)[number];

export type OrbitState = {
  roundId: number;
  mode: OrbitMode;
  phase: 'playing' | 'done';
  seed: number;
  startsAt: number;
  /** Null in Infinite: no clock — each player leaves when they like. */
  endsAt: number | null;
  heights: Record<PlayerId, number>;
  /** When each reached their height (ms after the start): the earlier wins a tie. */
  reachedAt: Record<PlayerId, number>;
  solo: boolean;
  winner: PlayerId | null;
};
