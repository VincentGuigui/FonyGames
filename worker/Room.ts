import { DurableObject } from 'cloudflare:workers';
import {
  CLOCK_SKEW_TOLERANCE_MS,
  DUEL_TIMEOUT_MS,
  FIRE_MAX_MS,
  FIRE_MIN_MS,
  CHAIN_BEAT_MS,
  HOST_GRACE_MS,
  LOBBY_OPTIONS_MAX_CHARS,
  MAX_FRAME_BYTES,
  MAX_PLAYERS,
  RATE_LIMIT_MSGS,
  RATE_LIMIT_WINDOW_MS,
  MIN_HUMAN_REACTION_MS,
  preroundFor,
  driftSpeed,
  DUEL_MATCH_TARGET,
  randomTarget,
  RECONNECT_GRACE_MS,
  isClientMessage,
  type ClientMessage,
  type Player,
  type PlayerId,
  type Reaction,
  type RoomSnapshot,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart, canSwitchToGame, gameOfMode, PLAYERS } from '../shared/players';
import { isPlayable } from '../shared/flags';
import { flagGateDisabled, sharedFlags } from './flags';
import { guestsReady } from '../shared/readiness';
import { playsUrl, reportPlay, roundKey } from './plays';
/*
 * Type-only, so it is erased at build time and the cycle with index.ts (which imports this
 * class) never exists at runtime. The alternative — a second Env shape declared here —
 * would be a copy that drifts the first time a var is added.
 */
import type { Env } from './index';
import {
  nextDeadline as gridDeadline,
  onGridPlayerGone,
  onGridReady,
  onGridTap,
  onGridTick,
  startGrid,
  type Ctx as GridCtx,
  type Grid,
} from './gridAttack';
import {
  nextDeadline as squashDeadline,
  onSquashTap,
  startSquash,
  tick as squashTick,
  toState as squashToState,
  type Ctx as SquashCtx,
  type Squash,
} from './squashMosquitoes';
import {
  nextDeadline as neonDeadline,
  onPlayerGone as neonPlayerGone,
  onShoot as neonShoot,
  onSteer as neonSteer,
  startNeon,
  tick as neonTick,
  toState as neonToState,
  type Ctx as NeonCtx,
  type NeonFall,
} from './neonFall';
import {
  nextDeadline as taptapDeadline,
  onTapTap,
  startTapTap,
  tick as taptapTick,
  toState as taptapToState,
  type Ctx as TapTapCtx,
  type TapTap,
} from './tapTapMusic';
import {
  nextDeadline as taps100Deadline,
  onTaps100,
  startTaps100,
  tick as taps100Tick,
  toState as taps100ToState,
  type Ctx as Taps100Ctx,
  type Taps100,
} from './taps100';
import {
  nextDeadline as ufoHuntDeadline,
  onUfoMissile,
  onUfoShoot,
  startUfoHunt,
  tick as ufoHuntTick,
  toState as ufoHuntToState,
  type Ctx as UfoHuntCtx,
  type UfoHunt,
} from './ufoHunt';
import {
  abductTick,
  nextDeadline as abductDeadline,
  onPick as onAbductPick,
  startAbduct,
  toState as abductToState,
  type Abduct,
  type Ctx as AbductCtx,
} from './aliensLoveCows';
import {
  nextDeadline as tilesDeadline,
  onPlayerGone as tilesPlayerGone,
  onTilesReport,
  startTilesSurfer,
  tick as tilesTick,
  toState as tilesToState,
  type Ctx as TilesCtx,
  type TilesSurfer,
} from './tilesSurfer';
import {
  nextDeadline as gravityDeadline,
  onGravityAim,
  onGravityShot,
  onPlayerGone as gravityPlayerGone,
  startGravityShooter,
  tick as gravityTick,
  toState as gravityToState,
  type Ctx as GravityCtx,
  type Gravity,
} from './gravityShooter';
import {
  nextDeadline as asteroidDeadline,
  onAsteroidReport,
  onPlayerGone as asteroidPlayerGone,
  startAsteroidRace,
  tick as asteroidTick,
  toState as asteroidToState,
  type AsteroidRace,
  type Ctx as AsteroidCtx,
} from './asteroidRace';
import {
  nextDeadline as matchDeadline,
  onColorConfirm,
  onColorPick,
  onPlayerGone as matchPlayerGone,
  startColorMatch,
  tick as matchTick,
  toState as matchToState,
  type ColorMatch,
  type Ctx as MatchCtx,
} from './colorMatch';
import {
  nextDeadline as mathDeadline,
  onMathAnswer,
  onPlayerGone as mathPlayerGone,
  startMathOMatic,
  tick as mathTick,
  toState as mathToState,
  type MathOMatic,
  type Ctx as MathCtx,
} from './mathOMatic';
import {
  nextDeadline as tiltDeadline,
  onFinish as onTiltFinish,
  onMove as onTiltMove,
  onPlayerGone as tiltPlayerGone,
  startTiltRace,
  tick as tiltTick,
  toState as tiltToState,
  type TiltRace,
  type Ctx as TiltCtx,
} from './tiltRace';
import {
  nextDeadline as vortexDeadline,
  onFinish as onVortexFinish,
  onPlayerGone as vortexPlayerGone,
  onPos as onVortexPos,
  startVortex,
  tick as vortexTick,
  toState as vortexToState,
  type Vortex,
  type Ctx as VortexCtx,
} from './vortex';
import {
  nextDeadline as pongDeadline,
  onLost as onPongLost,
  onMiss as onPongMiss,
  onPass as onPongPass,
  onPlayerGone as pongPlayerGone,
  onSpecial as onPongSpecial,
  startBrickPong,
  tick as pongTick,
  toState as pongToState,
  type BrickPong,
  type Ctx as PongCtx,
} from './brickPong';
import {
  nextDeadline as popcornDeadline,
  onCount as onPopcornCount,
  startPopcorn,
  tick as popcornTick,
  toState as popcornToState,
  type Ctx as PopcornCtx,
  type Popcorn,
} from './popcorn';
import {
  nextDeadline as puffDeadline,
  onResult as onPuffResult,
  startPuffUp,
  tick as puffTick,
  toState as puffToState,
  type Ctx as PuffCtx,
  type PuffUp,
} from './puffUp';
import {
  nextDeadline as coreDeadline,
  onBrick as onCoreBrick,
  onHit as onCoreHit,
  onShot as onCoreShot,
  startCoreBreaker,
  tick as coreTick,
  toState as coreToState,
  type CoreBreaker,
  type Ctx as CoreCtx,
} from './coreBreaker';
import {
  nextDeadline as bazarDeadline,
  onTap as onBazarTap,
  startColorBazar,
  tick as bazarTick,
  type ColorBazar,
  type Ctx as BazarCtx,
} from './colorBazar';
import {
  nextDeadline as orbiDeadline,
  onEnd as onOrbiEnd,
  onReset as onOrbiReset,
  onTurn as onOrbiTurn,
  onUndo as onOrbiUndo,
  startOrbicube,
  tick as orbiTick,
  type Ctx as OrbiCtx,
  type Orbicube,
} from './orbicube';
import {
  newWatch as newWaterWatch,
  nextDeadline as waterDeadline,
  onAt as onWaterAt,
  onDrown as onWaterDrown,
  onLook as onWaterLook,
  onMap as onWaterMap,
  onPlayerGone as waterPlayerGone,
  onTake as onWaterTake,
  startWaterworld,
  tick as waterTick,
  toState as waterToState,
  type Ctx as WaterCtx,
  type Waterworld,
} from './waterworld';
import {
  newWatch as newFossilWatch,
  nextDeadline as fossilDeadline,
  onAt as onFossilAt,
  onLook as onFossilLook,
  onMap as onFossilMap,
  onPlayerGone as fossilPlayerGone,
  onSet as onFossilSet,
  onUse as onFossilUse,
  startFossils,
  tick as fossilTick,
  toState as fossilToState,
  type Ctx as FossilCtx,
  type Fossils,
} from './fossils';
import type { Floor as FossilFloor, TowerChart } from '../shared/fossils';
import {
  newLive as newChainLive,
  nextDeadline as chainDeadline,
  onBeat as onChainBeat,
  onBoom as onChainBoom,
  onEmpty as onChainEmpty,
  onPresence as onChainPresence,
  onStick as onChainStick,
  startChained,
  tick as chainTick,
  toState as chainToState,
  type Chained,
  type Ctx as ChainCtx,
} from './chained';
import {
  nextDeadline as climbDeadline,
  onFree as onClimbFree,
  onPiece as onClimbPiece,
  onPresence as onClimbPresence,
  onStep as onClimbStep,
  startClimb,
  tick as climbTick,
  toState as climbToState,
  type Climb,
  type Ctx as ClimbCtx,
} from './climbDuo';
import {
  nextDeadline as mazeDeadline,
  onAt as onMazeAt,
  onHit as onMazeHit,
  onLight as onMazeLight,
  onPresence as onMazePresence,
  onSeen as onMazeSeen,
  show as showMaze,
  startMaze,
  tick as mazeTick,
  type Ctx as MazeCtx,
  type Maze,
} from './mazeDuo';
import type { Maker } from '../shared/worlds';
import type { Islet, SeaChart, SeaChunk } from '../shared/waterworld';
import {
  nextDeadline as orbitDeadline,
  onBall as onOrbitBall,
  onPlayerGone as orbitPlayerGone,
  onHeight as onOrbitHeight,
  startOrbitHop,
  tick as orbitTick,
  toState as orbitToState,
  type Ctx as OrbitCtx,
  type OrbitHop,
} from './orbitHop';
import {
  nextDeadline as taleDeadline,
  onPick as onTalePick,
  onPlayerGone as talePlayerGone,
  startTaleClash,
  tick as taleTick,
  toState as taleToState,
  type Ctx as TaleCtx,
  type TaleClash,
} from './taleClash';
import {
  nextDeadline as beachDeadline,
  onAct as onBeachAct,
  onDig as onBeachDig,
  sandOf as beachSand,
  startBeachHunt,
  tick as beachTick,
  toState as beachToState,
  type BeachHunt,
  type Ctx as BeachCtx,
} from './beachHunt';
import {
  nextDeadline as screamDeadline,
  onAlive as onScreamAlive,
  onLevel as onScreamLevel,
  onPlayerGone as screamPlayerGone,
  onScore as onScreamScore,
  startScreamMeter,
  tick as screamTick,
  toState as screamToState,
  type ScreamMeter,
  type Ctx as ScreamCtx,
} from './screamMeter';
import {
  nextDeadline as darkDeadline,
  onAct as onDarkAct,
  onPlayerGone as darkPlayerGone,
  startDark,
  tick as darkTick,
  toState as darkToState,
  type Dark,
  type Ctx as DarkCtx,
} from './togetherInTheDark';
import {
  nextDeadline as crowdDeadline,
  onCrowdMove,
  onPlayerGone as crowdPlayerGone,
  startCrowdRace,
  tick as crowdTick,
  toState as crowdToState,
  type CrowdRace,
  type Ctx as CrowdCtx,
} from './crowdRace';
import {
  nextDeadline as rhinoDeadline,
  onPlayerGone as rhinoPlayerGone,
  onRhinoSpins,
  startRhinoSpin,
  tick as rhinoTick,
  toState as rhinoToState,
  type RhinoSpin,
  type Ctx as RhinoCtx,
} from './rhinoSpin';
import {
  nextDeadline as jumpDeadline,
  onJumpResult,
  onPlayerGone as jumpPlayerGone,
  startMaximumJump,
  tick as jumpTick,
  toState as jumpToState,
  type MaximumJump,
  type Ctx as JumpCtx,
} from './maximumJump';
import {
  nextDeadline as blinkDeadline,
  onBlinkFinal,
  onPlayerGone as blinkPlayerGone,
  startBlinkTapper,
  tick as blinkTick,
  toState as blinkToState,
  type BlinkTapper,
  type Ctx as BlinkCtx,
} from './blinkTapper';
import {
  nextDeadline as mergeDeadline,
  onMergeBoard,
  onMergeMalus,
  onPlayerGone as mergePlayerGone,
  startMergeRush,
  tick as mergeTick,
  toState as mergeToState,
  type MergeRush,
  type Ctx as MergeCtx,
} from './mergeRush';
import {
  nextDeadline as tentDeadline,
  onGrab as onTentGrab,
  onLetGo as onTentLetGo,
  onPlayerGone as tentPlayerGone,
  onReset as onTentReset,
  startTentacules,
  tick as tentTick,
  toState as tentToState,
  type Tentacules,
  type Ctx as TentCtx,
} from './tentacules';
import {
  nextDeadline as huntColorDeadline,
  onHuntConfirm,
  onHuntFind,
  onPlayerGone as huntColorPlayerGone,
  startColorHunt,
  tick as huntColorTick,
  toState as huntColorToState,
  type ColorHunt,
  type Ctx as HuntColorCtx,
} from './colorHunt';
import {
  nextDeadline as ttttDeadline,
  onSelect as onTtttSelect,
  onTap as onTtttTap,
  startTttt,
  tick as ttttTick,
  toState as ttttToState,
  type Ctx as TtttCtx,
  type Ttt as Tttt,
} from './ticTacTicTacToe';
import {
  nextDeadline as fighterDeadline,
  onFighterLock,
  startTapFighter,
  tick as fighterTick,
  toState as fighterToState,
  type Ctx as FighterCtx,
  type TapFighter,
} from './tapFighter';
import {
  onBump as bombBump,
  onFuse as bombFuse,
  onPass as bombPass,
  onPlayerGone as bombPlayerGone,
  startBomb,
  type Ctx as BombCtx,
  type Bomb,
} from './passTheBomb';
import {
  nextDeadline as steadyDeadline,
  onPlayerGone as steadyPlayerGone,
  onSteadyTick,
  onWobble,
  startSteady,
  type Ctx as SteadyCtx,
  type Steady,
} from './steadyHand';
import {
  nextDeadline as rushDeadline,
  onPlayerGone as rushPlayerGone,
  onRushTick,
  onShake,
  startRush,
  type Ctx as RushCtx,
  type Rush,
} from './shakeRush';
import {
  nextDeadline as huntDeadline,
  onFound,
  onHuntTick,
  startHunt,
  type Ctx as HuntCtx,
  type Hunt,
} from './ghostHunt';
import {
  nextDeadline as spillDeadline,
  onCatch as spillCatch,
  onFling as spillFling,
  onPlayerGone as spillPlayerGone,
  startSpill,
  tick as spillTick,
  toState,
  type Ctx as SpillCtx,
  type Spill,
} from './spill';
import {
  nextDeadline as siegeDeadline,
  onLob as siegeLob,
  onPlayerGone as siegePlayerGone,
  onShoo as siegeShoo,
  startSiege,
  tick as siegeTick,
  toState as siegeToState,
  type Ctx as SiegeCtx,
  type Siege,
} from './goatSiege';
import {
  nextDeadline as slingDeadline,
  onCross as slingCross,
  onPlayerGone as slingPlayerGone,
  startSling,
  tick as slingTick,
  toState as slingToState,
  type Ctx as SlingCtx,
  type Sling,
} from './slingPuck';
import {
  nextDeadline as cmDeadline,
  onMove as cmMove,
  onPlayerGone as cmPlayerGone,
  startCatMouse,
  tick as cmTick,
  toState as cmToState,
  type CatMouse,
  type Ctx as CatMouseCtx,
} from './catMouse';
import {
  randomAvatar,
  randomName,
  sanitiseAvatar,
  sanitiseName,
} from '../shared/names';

/**
 * One Durable Object per room. `idFromName(roomCode)` guarantees every player
 * with the same code reaches this exact instance — that room affinity is the
 * reason we chose Durable Objects (docs/realtime-options.md §3.3).
 *
 * Uses the WebSocket **Hibernation** API: sockets stay open while the object is
 * evicted from memory, so an idle lobby costs no duration billing. That means
 * per-connection state cannot live in a field — it is attached to the socket
 * via serializeAttachment() and survives hibernation.
 */

type Attachment = {
  playerId: PlayerId;
};

/** Per-connection, non-durable. Rebuilt after hibernation; that is fine — it only rate-limits. */
type Bucket = { count: number; windowStart: number };

/** A Tap Duel in progress. Persisted, so it survives hibernation. */
type Duel = {
  roundId: number;
  /** Server time at which every screen flips to TAP. */
  fireAt: number;
  phase: 'armed' | 'done';
  taps: Record<PlayerId, { ms: number | null; falseStart: boolean }>;
  /** Players present when the duel started; late joiners spectate. */
  entrants: PlayerId[];
};

export class Room extends DurableObject<Env> {
  /**
   * Ordering token for server->client frames. Clients drop anything not above the highest they
   * have seen, so this must only ever go **up** — for the life of the room, not the life of this
   * object.
   *
   * That distinction is what this shape exists for. A plain counter starting at 0 cannot hold
   * it: a Durable Object is evicted whenever the room goes quiet, the next instance begins again
   * at 1, every frame it sends looks stale to a client that has already seen 11, and
   * `RoomClient` drops all of them for the rest of the session. Pass the Bomb is where that
   * bites hardest — its fuse is a deliberate 8-25 second silence, an eviction window by design —
   * but every game has quiet moments.
   *
   * Seeded from the clock instead of from storage, so it needs no write per frame and no
   * migration: wall-clock time survives eviction, and every value sent is also roughly
   * `Date.now()`, so a fresh instance resumes above them. The `+1` keeps it strictly
   * increasing when two frames land in the same millisecond, which `boom` and the `bomb` that
   * follows it always do.
   *
   * The values are opaque to clients — only their order carries meaning — so making them
   * timestamps costs nothing. If a backwards clock adjustment across an eviction ever does bite,
   * the alternative is to persist a high-water mark and reserve blocks of ids from it.
   */
  #seq = 0;

  #nextSeq(): number {
    this.#seq = Math.max(this.#seq + 1, Date.now());
    return this.#seq;
  }
  #buckets = new WeakMap<WebSocket, Bucket>();

  /**
   * The last round this instance counted as played, so one end frame scores once.
   *
   * In memory rather than in storage: it guards against a frame being broadcast twice
   * inside one instance, which is the only way a double count can plausibly happen. A
   * round cannot end twice across an eviction, so persisting it would be a write per
   * round to protect against nothing.
   */
  #countedRound: string | null = null;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    /**
     * `CODE → slug` for the hub's join field (docs/specs/hub.md §4).
     *
     * Reads and **writes nothing**: a lookup must not bring a room into being,
     * or every mistyped code would leave an empty object behind. An unknown code
     * is a room nobody has joined, which is a 404 either way.
     */
    if (url.pathname === '/room/game') {
      const game = (await this.ctx.storage.get<string>('game')) ?? null;
      if (!game) return new Response('No such room', { status: 404 });
      return Response.json({ game });
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const code = url.searchParams.get('code') ?? '';
    const game = url.searchParams.get('game');

    /*
     * The flag gate's second half. `index.ts` decides whether the game is `active` and
     * forwards the verdict as `open`; the **in-flight rule is decided here**, because
     * only this object knows whether anyone is still in the room.
     *
     * Disabling a game blocks *new* rooms and never interrupts a round
     * (docs/specs/backoffice.md §2b). So a closed game is refused only when nobody is
     * connected — a duel already running keeps accepting the player who just dropped
     * their wifi, which is the difference between "no new rooms" and "kick everyone out".
     *
     * `getWebSockets()` rather than the stored player list: a stored player inside the
     * reconnect grace is not evidence that the round is live, and using it would keep a
     * disabled game openable for RECONNECT_GRACE_MS after the last person really left.
     */
    if (url.searchParams.get('open') === '0' && this.ctx.getWebSockets().length === 0) {
      return new Response('Game unavailable', { status: 403 });
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    // acceptWebSocket (not server.accept) is what enables hibernation.
    this.ctx.acceptWebSocket(server);
    await this.ctx.storage.put('code', code);

    // The **first** connection decides which game the room is, and later ones
    // cannot change it. Otherwise someone opening another game's page on an
    // existing code would repoint the room and send the hub to the wrong place.
    if (game && !(await this.ctx.storage.get<string>('game'))) {
      await this.ctx.storage.put('game', game);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string') return; // protocol is JSON text only
    if (raw.length > MAX_FRAME_BYTES) return;
    if (!this.#allow(ws)) {
      this.#send(ws, {
        t: 'error',
        d: { code: 'rate-limited', message: 'Slow down.' },
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isClientMessage(parsed)) return;
    const msg = parsed as ClientMessage;

    switch (msg.t) {
      case 'join':
        await this.#onJoin(ws, msg.d);
        return;
      case 'set-profile':
        await this.#onSetProfile(ws, msg.d);
        return;
      case 'set-ready':
        await this.#onSetReady(ws, msg.d);
        return;
      case 'lobby-options':
        await this.#onLobbyOptions(ws, msg.d.options);
        return;
      case 'ping':
        this.#send(ws, {
          t: 'pong',
          d: { at: msg.d.at, serverTime: Date.now() },
        });
        return;
      case 'start':
        await this.#onStart(ws, msg.d.mode, msg.d.drag, msg.d.roles, msg.d.symbols, msg.d.math, msg.d.blink, msg.d.merge, msg.d.tentacules, msg.d.solo === true, msg.d.orbit, msg.d.core, msg.d.orbi, msg.d.water, msg.d.climb, msg.d.maze, msg.d.gravity);
        return;
      case 'tap':
        await this.#onTap(ws, msg.d);
        return;
      case 'bump': {
        const id = this.#idOf(ws);
        if (id) await bombBump(this.#bombCtx(), id, msg.d.roundId, msg.d.at);
        return;
      }
      case 'wobble': {
        const id = this.#idOf(ws);
        if (id) await onWobble(this.#steadyCtx(), id, msg.d.roundId, msg.d.w, msg.d.held);
        return;
      }
      case 'shake': {
        const id = this.#idOf(ws);
        if (id) await onShake(this.#rushCtx(), id, msg.d.roundId, msg.d.n);
        return;
      }
      case 'found': {
        const id = this.#idOf(ws);
        if (id) await onFound(this.#huntCtx(), id, msg.d.roundId, msg.d.index, msg.d.ms);
        return;
      }
      case 'pass': {
        const id = this.#idOf(ws);
        if (id) await bombPass(this.#bombCtx(), id, msg.d.roundId, msg.d.to);
        return;
      }
      case 'grid-tap': {
        const id = this.#idOf(ws);
        if (id) await onGridTap(this.#gridCtx(), id, msg.d.roundId, msg.d.cell, msg.d.side);
        return;
      }
      case 'grid-ready': {
        const id = this.#idOf(ws);
        if (id) await onGridReady(this.#gridCtx(), id, msg.d.roundId);
        return;
      }
      case 'squash-tap': {
        const id = this.#idOf(ws);
        if (id) await onSquashTap(this.#squashCtx(), id, msg.d.roundId, msg.d.position);
        return;
      }
      case 'taptap-tap': {
        const id = this.#idOf(ws);
        if (id) await onTapTap(this.#taptapCtx(), id, msg.d.roundId, msg.d.cell);
        return;
      }
      case 'taps100-tap': {
        const id = this.#idOf(ws);
        if (id) await onTaps100(this.#taps100Ctx(), id, msg.d.roundId, msg.d.cell);
        return;
      }
      case 'ufo-shoot': {
        const id = this.#idOf(ws);
        if (id) await onUfoShoot(this.#ufoHuntCtx(), id, msg.d.roundId, msg.d.aimAz, msg.d.aimEl);
        return;
      }
      case 'ufo-missile': {
        const id = this.#idOf(ws);
        if (id) await onUfoMissile(this.#ufoHuntCtx(), id, msg.d.roundId, msg.d.aimAz, msg.d.aimEl);
        return;
      }
      case 'abduct-pick': {
        const id = this.#idOf(ws);
        if (id) await onAbductPick(this.#abductCtx(), id, msg.d.roundId, msg.d.round, msg.d.barn);
        return;
      }
      case 'tiles-report': {
        const id = this.#idOf(ws);
        if (id) {
          await onTilesReport(
            this.#tilesCtx(), id, msg.d.roundId, msg.d.score, msg.d.lives, msg.d.perfects, msg.d.longestStreak, msg.d.avgReactionMs,
          );
        }
        return;
      }
      case 'gravity-aim': {
        const id = this.#idOf(ws);
        if (id) await onGravityAim(this.#gravityCtx(), id, msg.d.roundId, msg.d.angle);
        return;
      }
      case 'gravity-shot': {
        const id = this.#idOf(ws);
        if (id) await onGravityShot(this.#gravityCtx(), id, msg.d.roundId, msg.d.angle, msg.d.strength, msg.d.hit, msg.d.flightMs, msg.d.self === true);
        return;
      }
      case 'asteroid-report': {
        const id = this.#idOf(ws);
        if (id) await onAsteroidReport(this.#asteroidCtx(), id, msg.d.roundId, msg.d.distance, msg.d.lives, msg.d.hits, msg.d.at);
        return;
      }
      case 'color-pick': {
        const id = this.#idOf(ws);
        if (id) await onColorPick(this.#matchCtx(), id, msg.d.roundId, msg.d.level, msg.d.rgb, msg.d.at);
        return;
      }
      case 'color-confirm': {
        const id = this.#idOf(ws);
        if (id) await onColorConfirm(this.#matchCtx(), id, msg.d.roundId, msg.d.level);
        return;
      }
      case 'dark-act': {
        const id = this.#idOf(ws);
        if (id) await onDarkAct(this.#darkCtx(), id, msg.d.roundId, msg.d.turn, msg.d.action, msg.d.dir);
        return;
      }
      case 'crowd-move': {
        const id = this.#idOf(ws);
        if (id) await onCrowdMove(this.#crowdCtx(), id, msg.d.roundId, msg.d.x, msg.d.y, msg.d.at);
        return;
      }
      case 'rhino-spins': {
        const id = this.#idOf(ws);
        if (id) await onRhinoSpins(this.#rhinoCtx(), id, msg.d.roundId, msg.d.spins, msg.d.at);
        return;
      }
      case 'jump-result': {
        const id = this.#idOf(ws);
        if (id) await onJumpResult(this.#jumpCtx(), id, msg.d.roundId, msg.d.attempt, msg.d.speed, msg.d.distance);
        return;
      }
      case 'merge-board': {
        const id = this.#idOf(ws);
        if (id) await onMergeBoard(this.#mergeCtx(), id, msg.d.roundId, msg.d.board, msg.d.score, msg.d.moves, msg.d.over, msg.d.level, msg.d.fusions, msg.d.round);
        return;
      }
      case 'tentacules-grab': {
        const id = this.#idOf(ws);
        if (id) await onTentGrab(this.#tentCtx(), id, msg.d.roundId, msg.d.arm, msg.d.peg);
        return;
      }
      case 'tentacules-let-go': {
        const id = this.#idOf(ws);
        if (id) await onTentLetGo(this.#tentCtx(), id, msg.d.roundId, msg.d.arms);
        return;
      }
      case 'tentacules-reset': {
        const id = this.#idOf(ws);
        if (id) await onTentReset(this.#tentCtx(), id, msg.d.roundId);
        return;
      }
      case 'merge-malus': {
        const id = this.#idOf(ws);
        if (id) await onMergeMalus(this.#mergeCtx(), id, msg.d.roundId, msg.d.id, msg.d.to);
        return;
      }
      case 'blink-final': {
        const id = this.#idOf(ws);
        if (id) await onBlinkFinal(this.#blinkCtx(), id, msg.d.roundId, msg.d.hits, msg.d.misses, msg.d.points);
        return;
      }
      case 'scream-alive': {
        const id = this.#idOf(ws);
        if (id) await onScreamAlive(this.#screamCtx(), id, msg.d.roundId, msg.d.round);
        return;
      }
      case 'scream-score': {
        const id = this.#idOf(ws);
        if (id) await onScreamScore(this.#screamCtx(), id, msg.d.roundId, msg.d.round, msg.d.score, msg.d.peak, msg.d.floor, msg.d.partial);
        return;
      }
      case 'scream-level': {
        const id = this.#idOf(ws);
        if (id) await onScreamLevel(this.#screamCtx(), id, msg.d.roundId, msg.d.round, msg.d.level);
        return;
      }
      case 'tilt-move': {
        const id = this.#idOf(ws);
        if (id) await onTiltMove(this.#tiltCtx(), id, msg.d.roundId, msg.d.s, msg.d.lap);
        return;
      }
      case 'vortex-pos': {
        const id = this.#idOf(ws);
        if (id) await onVortexPos(this.#vortexCtx(), id, msg.d.roundId, msg.d.s, msg.d.theta, msg.d.v, msg.d.flip);
        return;
      }
      case 'pong-pass': {
        const id = this.#idOf(ws);
        if (id) await onPongPass(this.#pongCtx(), id, msg.d.roundId, msg.d.ball);
        return;
      }
      case 'pong-special': {
        const id = this.#idOf(ws);
        if (id) await onPongSpecial(this.#pongCtx(), id, msg.d.roundId, msg.d.owner);
        return;
      }
      case 'pong-lost': {
        const id = this.#idOf(ws);
        if (id) await onPongLost(this.#pongCtx(), id, msg.d.roundId, msg.d.owner);
        return;
      }
      case 'pong-miss': {
        const id = this.#idOf(ws);
        if (id) await onPongMiss(this.#pongCtx(), id, msg.d.roundId);
        return;
      }
      case 'beach-dig': {
        const id = this.#idOf(ws);
        if (id) await onBeachDig(this.#beachCtx(), id, msg.d.roundId, msg.d.digs);
        return;
      }
      case 'beach-act': {
        const id = this.#idOf(ws);
        if (id) await onBeachAct(this.#beachCtx(), id, msg.d.roundId, msg.d.id, msg.d.action, msg.d.tool, msg.d.x, msg.d.y);
        return;
      }
      case 'tale-pick': {
        const id = this.#idOf(ws);
        if (id) await onTalePick(this.#taleCtx(), id, msg.d.roundId, msg.d.turn, msg.d.hero);
        return;
      }
      case 'orbit-height': {
        const id = this.#idOf(ws);
        if (id) await onOrbitHeight(this.#orbitCtx(), id, msg.d.roundId, msg.d.height);
        return;
      }
      case 'orbit-ball': {
        const id = this.#idOf(ws);
        if (id) await onOrbitBall(this.#orbitCtx(), id, msg.d.roundId, msg.d.ball);
        return;
      }
      case 'core-shot': {
        const id = this.#idOf(ws);
        if (id) await onCoreShot(this.#coreCtx(), id, msg.d.roundId, msg.d.aim);
        return;
      }
      case 'core-brick': {
        const id = this.#idOf(ws);
        if (id) await onCoreBrick(this.#coreCtx(), id, msg.d.roundId, msg.d.ring, msg.d.slot);
        return;
      }
      case 'bazar-tap': {
        const id = this.#idOf(ws);
        if (id) await onBazarTap(this.#bazarCtx(), id, msg.d.roundId, msg.d.index, msg.d.side);
        return;
      }
      case 'climb-piece': {
        const id = this.#idOf(ws);
        if (id) await onClimbPiece(this.#climbCtx(), id, msg.d);
        return;
      }
      case 'climb-step': {
        const id = this.#idOf(ws);
        if (id) await onClimbStep(this.#climbCtx(), id, msg.d.roundId, msg.d.k, msg.d.dir);
        return;
      }
      case 'climb-free': {
        const id = this.#idOf(ws);
        if (id) await onClimbFree(this.#climbCtx(), id, msg.d.roundId);
        return;
      }
      case 'maze-at': {
        const id = this.#idOf(ws);
        if (id) await onMazeAt(this.#mazeCtx(), id, msg.d);
        return;
      }
      case 'maze-light': {
        const id = this.#idOf(ws);
        if (id) onMazeLight(this.#mazeCtx(), id, msg.d);
        return;
      }
      case 'maze-hit': {
        const id = this.#idOf(ws);
        if (id) onMazeHit(this.#mazeCtx(), id, msg.d);
        return;
      }
      case 'maze-seen': {
        const id = this.#idOf(ws);
        if (id) onMazeSeen(this.#mazeCtx(), id, msg.d);
        return;
      }
      case 'chain-stick': {
        const id = this.#idOf(ws);
        if (id) onChainStick(this.#chainCtx(), id, msg.d.roundId, msg.d.tick, msg.d.x, msg.d.up, msg.d.down);
        return;
      }
      case 'chain-empty': {
        const id = this.#idOf(ws);
        if (id) onChainEmpty(this.#chainCtx(), id, msg.d.roundId);
        return;
      }
      case 'chain-boom': {
        const id = this.#idOf(ws);
        if (id) onChainBoom(this.#chainCtx(), id, msg.d.roundId);
        return;
      }
      case 'fossil-map': {
        const id = this.#idOf(ws);
        if (id) await onFossilMap(this.#fossilCtx(), id);
        return;
      }
      case 'fossil-look': {
        const id = this.#idOf(ws);
        if (id) await onFossilLook(this.#fossilCtx(), id, msg.d.roundId, msg.d.floors);
        return;
      }
      case 'fossil-at': {
        const id = this.#idOf(ws);
        if (id) await onFossilAt(this.#fossilCtx(), id, msg.d.roundId, msg.d.x, msg.d.y);
        return;
      }
      case 'fossil-set': {
        const id = this.#idOf(ws);
        if (id) await onFossilSet(this.#fossilCtx(), id, msg.d.roundId, msg.d.x, msg.d.y, msg.d.pose);
        return;
      }
      case 'fossil-use': {
        const id = this.#idOf(ws);
        if (id) await onFossilUse(this.#fossilCtx(), id, msg.d.roundId, msg.d.floor, msg.d.stone, msg.d.caught === true);
        return;
      }
      case 'water-map': {
        const id = this.#idOf(ws);
        if (id) await onWaterMap(this.#waterCtx(), id);
        return;
      }
      case 'water-look': {
        const id = this.#idOf(ws);
        if (id) await onWaterLook(this.#waterCtx(), id, msg.d.roundId, msg.d.chunks);
        return;
      }
      case 'water-at': {
        const id = this.#idOf(ws);
        if (id) await onWaterAt(this.#waterCtx(), id, msg.d.roundId, msg.d.x, msg.d.y);
        return;
      }
      case 'water-take': {
        const id = this.#idOf(ws);
        if (id) await onWaterTake(this.#waterCtx(), id, msg.d.roundId, msg.d.x, msg.d.y);
        return;
      }
      case 'water-drown': {
        const id = this.#idOf(ws);
        if (id) await onWaterDrown(this.#waterCtx(), id, msg.d.roundId, msg.d.x, msg.d.y, msg.d.back);
        return;
      }
      case 'orbi-turn': {
        const id = this.#idOf(ws);
        if (id) await onOrbiTurn(this.#orbiCtx(), id, msg.d.roundId, msg.d.n, msg.d.puzzle, msg.d.ring, msg.d.quarters);
        return;
      }
      case 'orbi-undo': {
        const id = this.#idOf(ws);
        if (id) await onOrbiUndo(this.#orbiCtx(), id, msg.d.roundId, msg.d.n, msg.d.puzzle);
        return;
      }
      case 'orbi-end': {
        const id = this.#idOf(ws);
        if (id && id === (await this.ctx.storage.get<PlayerId>('hostId'))) await onOrbiEnd(this.#orbiCtx(), msg.d.roundId);
        return;
      }
      case 'orbi-reset': {
        const id = this.#idOf(ws);
        if (id) await onOrbiReset(this.#orbiCtx(), id, msg.d.roundId, msg.d.n, msg.d.puzzle);
        return;
      }
      case 'core-hit': {
        const id = this.#idOf(ws);
        if (id) await onCoreHit(this.#coreCtx(), id, msg.d.roundId);
        return;
      }
      case 'puff-result': {
        const id = this.#idOf(ws);
        if (id) await onPuffResult(this.#puffCtx(), id, msg.d.roundId, msg.d.index, msg.d.size);
        return;
      }
      case 'popcorn-count': {
        const id = this.#idOf(ws);
        if (id) await onPopcornCount(this.#popcornCtx(), id, msg.d.roundId, msg.d.caught);
        return;
      }
      case 'vortex-finish': {
        const id = this.#idOf(ws);
        if (id) await onVortexFinish(this.#vortexCtx(), id, msg.d.roundId);
        return;
      }
      case 'tilt-finish': {
        const id = this.#idOf(ws);
        if (id) await onTiltFinish(this.#tiltCtx(), id, msg.d.roundId);
        return;
      }
      case 'math-answer': {
        const id = this.#idOf(ws);
        if (id) await onMathAnswer(this.#mathCtx(), id, msg.d.roundId, msg.d.index, msg.d.choice);
        return;
      }
      case 'hunt-find': {
        const id = this.#idOf(ws);
        if (id) await onHuntFind(this.#huntColorCtx(), id, msg.d.roundId, msg.d.round, msg.d.rgb, msg.d.at);
        return;
      }
      case 'hunt-confirm': {
        const id = this.#idOf(ws);
        if (id) await onHuntConfirm(this.#huntColorCtx(), id, msg.d.roundId, msg.d.round);
        return;
      }
      case 'tttt-select': {
        const id = this.#idOf(ws); if (id) await onTtttSelect(this.#ttttCtx(), id, msg.d.roundId, msg.d.metaCell); return;
      }
      case 'tttt-tap': {
        const id = this.#idOf(ws); if (id) await onTtttTap(this.#ttttCtx(), id, msg.d.roundId, msg.d.smallCell); return;
      }
      case 'fighter-lock': {
        const id = this.#idOf(ws); if (id) await onFighterLock(this.#fighterCtx(), id, msg.d.roundId, msg.d.actions, msg.d.seat); return;
      }
      case 'switch-game': {
        await this.#onSwitchGame(ws, msg.d.game, msg.d.bring);
        return;
      }
      case 'neon-steer': {
        const id = this.#idOf(ws);
        if (id) await neonSteer(this.#neonCtx(), id, msg.d.roundId, msg.d.steer);
        return;
      }
      case 'neon-shoot': {
        const id = this.#idOf(ws);
        if (id) await neonShoot(this.#neonCtx(), id, msg.d.roundId, msg.d.lane);
        return;
      }
      case 'fling': {
        const id = this.#idOf(ws);
        if (id) {
          await spillFling(
            this.#spillCtx(),
            id,
            msg.d.roundId,
            msg.d.angle,
            msg.d.speed,
            msg.d.dropId,
          );
        }
        return;
      }
      case 'catch': {
        const id = this.#idOf(ws);
        if (id) await spillCatch(this.#spillCtx(), id, msg.d.roundId, msg.d.dropId);
        return;
      }
      case 'lob': {
        const id = this.#idOf(ws);
        if (id) await siegeLob(this.#siegeCtx(), id, msg.d.roundId, msg.d.to);
        return;
      }
      case 'shoo': {
        const id = this.#idOf(ws);
        if (id) await siegeShoo(this.#siegeCtx(), id, msg.d.roundId, msg.d.goatId);
        return;
      }
      case 'cross': {
        const id = this.#idOf(ws);
        if (id) {
          await slingCross(this.#slingCtx(), id, msg.d.roundId, {
            x: msg.d.x,
            vx: msg.d.vx,
            vy: msg.d.vy,
          });
        }
        return;
      }
      case 'move': {
        const id = this.#idOf(ws);
        if (id) {
          await cmMove(this.#cmCtx(), id, msg.d.roundId, { x: msg.d.x, y: msg.d.y });
        }
        return;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.#onGone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.#onGone(ws);
  }

  /**
   * There is exactly **one** alarm slot, and every game wants it: a live duel's
   * timeout, a Pass the Bomb fuse, a spill drop landing, a goat arriving, a Sling Puck
   * round cap — plus seat/host housekeeping underneath all of them.
   *
   * So the handler never assumes it was woken for its own reason. It runs every
   * deadline that is actually due, then re-arms from scratch via #rearm().
   * Anything else lets one subsystem silently cancel another's alarm.
   */
  async alarm(): Promise<void> {
    const duel = await this.#duel();
    if (duel && duel.phase === 'armed' && Date.now() >= duel.fireAt + DUEL_TIMEOUT_MS) {
      // Nobody tapped in time. #resolveDuel re-arms on its way out.
      await this.#resolveDuel();
      return;
    }

    const bomb = await this.#bomb();
    if (bomb && bomb.phase === 'running' && Date.now() >= Math.min(bomb.fuseAt, bomb.endsAt)) {
      await bombFuse(this.#bombCtx());
      await this.#rearm();
      return;
    }

    const steady = await this.#steady();
    if (steady && steady.phase === 'running' && Date.now() >= steadyDeadline(steady)) {
      await onSteadyTick(this.#steadyCtx());
      await this.#rearm();
      return;
    }

    const rush = await this.#rush();
    if (rush && rush.phase === 'running' && Date.now() >= rushDeadline(rush)) {
      await onRushTick(this.#rushCtx());
      await this.#rearm();
      return;
    }

    const hunt = await this.#hunt();
    if (hunt && hunt.phase === 'running' && Date.now() >= huntDeadline(hunt)) {
      await onHuntTick(this.#huntCtx());
      await this.#rearm();
      return;
    }

    const spill = await this.#spill();
    if (spill && spill.phase === 'running' && Date.now() >= spillDeadline(spill)) {
      await spillTick(this.#spillCtx());
      await this.#rearm();
      return;
    }

    const siege = await this.#siege();
    if (siege && siege.phase === 'running' && Date.now() >= siegeDeadline(siege)) {
      await siegeTick(this.#siegeCtx());
      await this.#rearm();
      return;
    }

    const sling = await this.#sling();
    if (sling && sling.phase === 'running' && Date.now() >= slingDeadline(sling)) {
      await slingTick(this.#slingCtx());
      await this.#rearm();
      return;
    }

    const grid = await this.#grid();
    if (grid && grid.phase !== 'done' && Date.now() >= gridDeadline(grid)) {
      await onGridTick(this.#gridCtx());
      await this.#rearm();
      return;
    }

    const squash = await this.#squash();
    if (squash && squash.phase === 'running' && Date.now() >= squashDeadline(squash)) {
      await squashTick(this.#squashCtx());
      await this.#rearm();
      return;
    }

    const neon = await this.#neon();
    if (neon && neon.phase === 'running' && Date.now() >= neonDeadline(neon)) {
      await neonTick(this.#neonCtx());
      await this.#rearm();
      return;
    }

    const taptap = await this.#taptap();
    if (taptap && taptap.phase === 'running' && Date.now() >= taptapDeadline(taptap)) {
      await taptapTick(this.#taptapCtx());
      await this.#rearm();
      return;
    }
    const taps100 = await this.#taps100();
    if (taps100 && taps100.phase === 'running' && Date.now() >= taps100Deadline(taps100)) {
      await taps100Tick(this.#taps100Ctx());
      await this.#rearm();
      return;
    }
    const ufoHunt = await this.#ufoHunt();
    if (ufoHunt && ufoHunt.phase === 'running' && Date.now() >= ufoHuntDeadline(ufoHunt)) {
      await ufoHuntTick(this.#ufoHuntCtx());
      await this.#rearm();
      return;
    }
    const abducting = await this.#abduct();
    if (abducting && abducting.phase !== 'done' && Date.now() >= abductDeadline(abducting)) {
      await abductTick(this.#abductCtx());
      await this.#rearm();
      return;
    }
    const surfing = await this.#tiles();
    if (surfing && surfing.phase === 'running' && Date.now() >= tilesDeadline(surfing)) {
      await tilesTick(this.#tilesCtx());
      await this.#rearm();
      return;
    }
    const shooting = await this.#gravity();
    if (shooting && shooting.phase === 'running' && Date.now() >= gravityDeadline(shooting)) {
      await gravityTick(this.#gravityCtx());
      await this.#rearm();
      return;
    }
    const racing = await this.#asteroid();
    if (racing && racing.phase === 'running' && Date.now() >= asteroidDeadline(racing)) {
      await asteroidTick(this.#asteroidCtx());
      await this.#rearm();
      return;
    }
    const matching = await this.#colorMatch();
    if (matching && matching.phase !== 'done' && Date.now() >= matchDeadline(matching)) {
      await matchTick(this.#matchCtx());
      await this.#rearm();
      return;
    }
    const summing = await this.#math();
    if (summing && summing.phase !== 'done' && Date.now() >= mathDeadline(summing)) {
      await mathTick(this.#mathCtx());
      await this.#rearm();
      return;
    }
    const ponging = await this.#pong();
    if (ponging && ponging.phase !== 'done' && Date.now() >= pongDeadline(ponging)) {
      await pongTick(this.#pongCtx());
      await this.#rearm();
      return;
    }
    const puffing = await this.#puff();
    if (puffing && puffing.phase !== 'done' && Date.now() >= puffDeadline(puffing)) {
      await puffTick(this.#puffCtx());
      await this.#rearm();
      return;
    }
    const coring = await this.#core();
    if (coring && coring.phase !== 'done' && Date.now() >= coreDeadline(coring)) {
      await coreTick(this.#coreCtx());
      await this.#rearm();
      return;
    }
    const bazaring = await this.#bazar();
    if (bazaring && bazaring.phase !== 'done' && Date.now() >= bazarDeadline(bazaring)) {
      await bazarTick(this.#bazarCtx());
      await this.#rearm();
      return;
    }
    const orbiing = await this.#orbi();
    if (orbiing && orbiing.phase !== 'done' && Date.now() >= orbiDeadline(orbiing)) {
      await orbiTick(this.#orbiCtx());
      await this.#rearm();
      return;
    }
    const swimming = await this.#water();
    if (swimming && swimming.phase !== 'done' && Date.now() >= waterDeadline(swimming)) {
      await waterTick(this.#waterCtx());
      await this.#rearm();
      return;
    }
    const duoing = await this.#climb();
    if (duoing && duoing.phase !== 'done' && Date.now() >= climbDeadline(duoing)) {
      await climbTick(this.#climbCtx());
      await this.#rearm();
      return;
    }
    const mazing = await this.#maze();
    if (mazing && mazing.phase !== 'done' && Date.now() >= mazeDeadline(mazing)) {
      await mazeTick(this.#mazeCtx());
      await this.#rearm();
      return;
    }
    const chaining = await this.#chained();
    if (chaining && chaining.phase !== 'done' && Date.now() >= chainDeadline(chaining)) {
      await chainTick(this.#chainCtx());
      await this.#rearm();
      return;
    }
    const fossilising = await this.#fossils();
    if (fossilising && fossilising.phase !== 'done' && Date.now() >= fossilDeadline(fossilising)) {
      await fossilTick(this.#fossilCtx());
      await this.#rearm();
      return;
    }

    const popping = await this.#popcorn();
    if (popping && popping.phase !== 'done' && Date.now() >= popcornDeadline(popping)) {
      await popcornTick(this.#popcornCtx());
      await this.#rearm();
      return;
    }
    const orbiting = await this.#orbit();
    if (orbiting && orbiting.phase !== 'done' && Date.now() >= orbitDeadline(orbiting)) {
      await orbitTick(this.#orbitCtx());
      await this.#rearm();
      return;
    }
    const clashing = await this.#tale();
    if (clashing && clashing.phase !== 'done' && Date.now() >= taleDeadline(clashing)) {
      await taleTick(this.#taleCtx());
      await this.#rearm();
      return;
    }
    const beaching = await this.#beach();
    if (beaching && beaching.phase !== 'done' && Date.now() >= beachDeadline(beaching)) {
      await beachTick(this.#beachCtx());
      await this.#rearm();
      return;
    }
    const swirling = await this.#vortex();
    if (swirling && swirling.phase !== 'done' && Date.now() >= vortexDeadline(swirling)) {
      await vortexTick(this.#vortexCtx());
      await this.#rearm();
      return;
    }
    const tilting = await this.#tilt();
    if (tilting && tilting.phase !== 'done' && Date.now() >= tiltDeadline(tilting)) {
      await tiltTick(this.#tiltCtx());
      await this.#rearm();
      return;
    }
    const screaming = await this.#scream();
    if (screaming && screaming.phase !== 'done' && Date.now() >= screamDeadline(screaming)) {
      await screamTick(this.#screamCtx());
      await this.#rearm();
      return;
    }
    const inTheDark = await this.#dark();
    if (inTheDark && inTheDark.phase !== 'done' && Date.now() >= darkDeadline(inTheDark)) {
      await darkTick(this.#darkCtx());
      await this.#rearm();
      return;
    }
    const crowding = await this.#crowd();
    if (crowding && crowding.phase === 'running' && Date.now() >= crowdDeadline(crowding)) {
      await crowdTick(this.#crowdCtx());
      await this.#rearm();
      return;
    }
    const spinning = await this.#rhino();
    if (spinning && spinning.phase === 'spin' && Date.now() >= rhinoDeadline(spinning)) {
      await rhinoTick(this.#rhinoCtx());
      await this.#rearm();
      return;
    }
    const jumping = await this.#jump();
    if (jumping && jumping.phase === 'jumping' && Date.now() >= jumpDeadline(jumping)) {
      await jumpTick(this.#jumpCtx());
      await this.#rearm();
      return;
    }
    const blinking = await this.#blink();
    if (blinking && blinking.phase === 'playing' && Date.now() >= blinkDeadline(blinking)) {
      await blinkTick(this.#blinkCtx());
      await this.#rearm();
      return;
    }
    const merging = await this.#merge();
    if (merging && merging.phase === 'playing' && Date.now() >= mergeDeadline(merging)) {
      await mergeTick(this.#mergeCtx());
      await this.#rearm();
      return;
    }
    const climbing = await this.#tent();
    if (climbing && climbing.phase === 'playing' && Date.now() >= tentDeadline(climbing)) {
      await tentTick(this.#tentCtx());
      await this.#rearm();
      return;
    }
    const hunting = await this.#colorHunt();
    if (hunting && hunting.phase === 'hunt' && Date.now() >= huntColorDeadline(hunting)) {
      await huntColorTick(this.#huntColorCtx());
      await this.#rearm();
      return;
    }
    const tttt = await this.#tttt();
    if (tttt && tttt.phase !== 'over' && Date.now() >= ttttDeadline(tttt)) {
      await ttttTick(this.#ttttCtx()); await this.#rearm(); return;
    }
    const fighter = await this.#fighter();
    if (fighter && Number.isFinite(fighterDeadline(fighter)) && Date.now() >= fighterDeadline(fighter)) {
      await fighterTick(this.#fighterCtx()); await this.#rearm(); return;
    }

    const chase = await this.#catMouse();
    if (chase && chase.phase === 'running' && Date.now() >= cmDeadline(chase)) {
      await cmTick(this.#cmCtx());
      await this.#rearm();
      return;
    }

    const players = await this.#players();
    const now = Date.now();
    let changed = false;

    for (const [id, p] of players) {
      if (!p.connected && now - (p.goneAt ?? 0) >= RECONNECT_GRACE_MS) {
        players.delete(id);
        changed = true;
        // Only *now* is a Spill player genuinely gone. Doing this when the
        // socket closed would knock anyone who refreshed out of the round,
        // which is precisely what the reconnect grace exists to prevent
        // (docs/specs/games/spill.md §8).
        await spillPlayerGone(this.#spillCtx(), id);
        await siegePlayerGone(this.#siegeCtx(), id);
        await slingPlayerGone(this.#slingCtx(), id);
        await cmPlayerGone(this.#cmCtx(), id);
        await orbitPlayerGone(this.#orbitCtx(), id);
      }
    }
    if (changed) await this.#savePlayers(players);

    // Host promotion is deliberately deferred to here rather than done on
    // disconnect, so a refreshing host keeps the role (see #ensureHost).
    const hostBefore = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;
    await this.#ensureHost(players);
    const hostAfter = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;

    if (changed || hostBefore !== hostAfter) {
      await this.#broadcastPresence();
    }

    // A room's state dies with the room (docs/architecture.md §1). Once nobody
    // is left and no socket is still attached, drop everything rather than
    // leave an abandoned room paying rent in storage forever.
    if (players.size === 0 && this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAll();
      return;
    }

    await this.#rearm(players);
  }

  /* ----------------------- Tap Duel: pistol ------------------------ */
  /* Spec: docs/specs/games/tap-duel.md                                 */

  /**
   * Host begins a round. `mode` selects the game.
   *
   * `drag` is Cat and Mouse's only host setting and is orthogonal to `mode`
   * (cat-and-mouse.md §6); every other game ignores it.
   */
  async #onStart(
    ws: WebSocket,
    mode: string,
    drag?: 'direct' | 'capped',
    /** Neon Fall's seat picks — orthogonal to `mode`, same as `drag` above. */
    roles?: { glider: PlayerId; protector: PlayerId },
    symbols?: { x: PlayerId; o: PlayerId; chooser: PlayerId },
    /**
     * Math-o-matic's calculus toggles. Passed straight through and sanitised by
     * the referee (`normaliseOptions`) rather than validated here — it decides
     * difficulty, not fairness, so it needs to be survivable rather than
     * trusted (math-o-matic.md §3).
     */
    math?: unknown,
    /** Blink Tapper's light count and duration, sanitised by the referee
     *  (`normaliseBlinkOptions`) for the same reason as `math` above. */
    blink?: unknown,
    /** Double Fusion's mode and race target, sanitised by `normaliseMergeOptions`. */
    merge?: unknown,
    /** Tentacules' mode, sanitised by `normaliseTentMode`. */
    tentacules?: unknown,
    /**
     * Solo test mode. Relaxes the minimum player count and the "last one standing"
     * end condition, and nothing else — `enoughToStart` in shared/players.ts lists
     * both and says why it is not a permission.
     */
    solo = false,
    /** Orbit Hop's mode, sanitised by `normaliseOrbitMode`. */
    orbit?: unknown,
    /** Core Breaker's mode, sanitised by `normaliseCoreMode`. */
    core?: unknown,
    /** Orbicube's mode and time limit, sanitised by its referee. */
    orbi?: unknown,
    /** Waterworld's mode and start, sanitised by `normaliseWaterOptions`. */
    water?: unknown,
    /** Climb Duo's pairing, sanitised by `normaliseTurn`. */
    climb?: unknown,
    /** Maze Duo's pairing and who is lost, sanitised by `normaliseSetup`. */
    maze?: unknown,
    /** Gravity Shooter's mode, sanitised by `normaliseGravityMode`. */
    gravity?: unknown,
  ): Promise<void> {
    const id = this.#idOf(ws);
    const hostId = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;
    if (!id || id !== hostId) return; // only the host starts rounds

    // The flag gate ran when this room was opened, for the game named then. A mode
    // that is not that game would start one the gate never saw, so it is refused —
    // and a room opened with no game at all has nothing to start.
    const roomGame = (await this.ctx.storage.get<string>('game')) ?? null;
    if (roomGame === null || gameOfMode(mode) !== roomGame) {
      this.#send(ws, { t: 'error', d: { code: 'bad-message', message: 'That game does not belong to this room.' } });
      return;
    }

    const duel = await this.#duel();
    if (duel && duel.phase !== 'done') return; // one round at a time
    const bomb = await this.#bomb();
    if (bomb && bomb.phase !== 'done') return;
    const stilling = await this.#steady();
    if (stilling && stilling.phase !== 'done') return;
    const rushing = await this.#rush();
    if (rushing && rushing.phase !== 'done') return;
    const hunting = await this.#hunt();
    if (hunting && hunting.phase !== 'done') return;
    const running = await this.#spill();
    if (running && running.phase !== 'done') return;
    const besieged = await this.#siege();
    if (besieged && besieged.phase !== 'done') return;
    const slinging = await this.#sling();
    if (slinging && slinging.phase !== 'done') return;
    const chasing = await this.#catMouse();
    if (chasing && chasing.phase !== 'done') return;
    const gridding = await this.#grid();
    if (gridding && gridding.phase !== 'done') return;
    const squashing = await this.#squash();
    if (squashing && squashing.phase !== 'done') return;
    const falling = await this.#neon();
    if (falling && falling.phase !== 'done') return;
    const tapping = await this.#taptap();
    if (tapping && tapping.phase !== 'done') return;
    const tapping100 = await this.#taps100();
    if (tapping100 && tapping100.phase !== 'done') return;
    const huntingUfo = await this.#ufoHunt();
    if (huntingUfo && huntingUfo.phase !== 'done') return;
    const abducting = await this.#abduct();
    if (abducting && abducting.phase !== 'done') return;
    const surfing = await this.#tiles();
    if (surfing && surfing.phase !== 'done') return;
    const shooting = await this.#gravity();
    if (shooting && shooting.phase !== 'done') return;
    const racing = await this.#asteroid();
    if (racing && racing.phase !== 'done') return;
    const matching = await this.#colorMatch();
    if (matching && matching.phase !== 'done') return;
    const summing = await this.#math();
    if (summing && summing.phase !== 'done') return;
    const tilting = await this.#tilt();
    if (tilting && tilting.phase !== 'done') return;
    const swirling = await this.#vortex();
    if (swirling && swirling.phase !== 'done') return;
    const ponging = await this.#pong();
    if (ponging && ponging.phase !== 'done') return;
    const popping = await this.#popcorn();
    if (popping && popping.phase !== 'done') return;
    const puffing = await this.#puff();
    if (puffing && puffing.phase !== 'done') return;
    const coring = await this.#core();
    if (coring && coring.phase !== 'done') return;
    const bazaring = await this.#bazar();
    if (bazaring && bazaring.phase !== 'done') return;
    const orbiing = await this.#orbi();
    if (orbiing && orbiing.phase !== 'done') return;
    const swimming = await this.#water();
    if (swimming && swimming.phase !== 'done') return;
    const mazing = await this.#maze();
    if (mazing && mazing.phase !== 'done') return;
    const chaining = await this.#chained();
    if (chaining && chaining.phase !== 'done') return;
    const duoing = await this.#climb();
    if (duoing && duoing.phase !== 'done') return;
    const fossilising = await this.#fossils();
    if (fossilising && fossilising.phase !== 'done') return;
    const orbiting = await this.#orbit();
    if (orbiting && orbiting.phase !== 'done') return;
    const clashing = await this.#tale();
    if (clashing && clashing.phase !== 'done') return;
    const beaching = await this.#beach();
    if (beaching && beaching.phase !== 'done') return;
    const screaming = await this.#scream();
    if (screaming && screaming.phase !== 'done') return;
    const inTheDark = await this.#dark();
    if (inTheDark && inTheDark.phase !== 'done') return;
    const crowding = await this.#crowd();
    if (crowding && crowding.phase !== 'done') return;
    const spinning = await this.#rhino();
    if (spinning && spinning.phase !== 'done') return;
    const jumping = await this.#jump();
    if (jumping && jumping.phase !== 'done') return;
    const blinking = await this.#blink();
    if (blinking && blinking.phase !== 'done') return;
    const merging = await this.#merge();
    if (merging && merging.phase !== 'done') return;
    const climbingNow = await this.#tent();
    if (climbingNow && climbingNow.phase !== 'done') return;
    const colorHunting = await this.#colorHunt();
    if (colorHunting && colorHunting.phase !== 'done') return;
    const tttt = await this.#tttt();
    if (tttt && tttt.phase !== 'over') return;
    const fighter = await this.#fighter();
    if (fighter && (fighter.phase === 'planning' || fighter.phase === 'fighting')) return;

    const players = await this.#players();
    const connected = [...players.values()].filter((p) => p.connected);
    if (!solo && !guestsReady(connected, hostId)) return;

    if (
      mode === 'bomb' ||
      mode === 'steady' ||
      mode === 'rush' ||
      mode === 'hunt' ||
      mode === 'spill' ||
      mode === 'siege' ||
      mode === 'sling' ||
      mode === 'chase' ||
      mode === 'grid' ||
      mode === 'squash' ||
      mode === 'neon' ||
      mode === 'taptap' ||
      mode === 'taps100' ||
      mode === 'ufo' ||
      mode === 'abduct' ||
      mode === 'tiles' ||
      mode === 'gravity' ||
      mode === 'asteroid' ||
      mode === 'color-match' ||
      mode === 'color-hunt' ||
      mode === 'math' ||
      mode === 'tilt' ||
      mode === 'scream' ||
      mode === 'dark' ||
      mode === 'tttt'
      || mode === 'fighter'
      || mode === 'crowd'
      || mode === 'rhino'
      || mode === 'jump'
      || mode === 'blink'
      || mode === 'merge'
      || mode === 'tentacules'
      || mode === 'vortex'
      || mode === 'pong'
      || mode === 'popcorn'
      || mode === 'puff'
      || mode === 'core'
      || mode === 'bazar'
      || mode === 'orbi'
      || mode === 'water'
      || mode === 'fossil'
      || mode === 'chain'
      || mode === 'climb'
      || mode === 'maze'
      || mode === 'tale'
      || mode === 'beach'
      || mode === 'orbit'
    ) {
      const roundId = ((await this.ctx.storage.get<number>('roundId')) ?? 0) + 1;
      await this.ctx.storage.put('roundId', roundId);
      const ids = connected.map((p) => p.id);
      let started: boolean;
      if (mode === 'bomb') started = await startBomb(this.#bombCtx(), roundId, ids, solo);
      else if (mode === 'grid') started = await startGrid(this.#gridCtx(), roundId, ids);
      else if (mode === 'squash') started = await startSquash(this.#squashCtx(), roundId, ids, solo);
      else if (mode === 'steady') started = await startSteady(this.#steadyCtx(), roundId, ids, solo);
      else if (mode === 'rush') started = await startRush(this.#rushCtx(), roundId, ids, solo);
      else if (mode === 'hunt') started = await startHunt(this.#huntCtx(), roundId, ids, solo);
      else if (mode === 'spill') started = await startSpill(this.#spillCtx(), roundId, ids, solo);
      else if (mode === 'siege') started = await startSiege(this.#siegeCtx(), roundId, ids, solo);
      else if (mode === 'sling') started = await startSling(this.#slingCtx(), roundId, ids);
      else if (mode === 'neon') started = await startNeon(this.#neonCtx(), roundId, ids, roles, solo);
      else if (mode === 'taptap') started = await startTapTap(this.#taptapCtx(), roundId, ids, solo);
      else if (mode === 'taps100') started = await startTaps100(this.#taps100Ctx(), roundId, ids, solo);
      else if (mode === 'ufo') started = await startUfoHunt(this.#ufoHuntCtx(), roundId, ids, solo);
      else if (mode === 'abduct') started = await startAbduct(this.#abductCtx(), roundId, ids, solo);
      else if (mode === 'tiles') started = await startTilesSurfer(this.#tilesCtx(), roundId, ids, solo);
      else if (mode === 'gravity') started = await startGravityShooter(this.#gravityCtx(), roundId, ids, solo, gravity);
      else if (mode === 'asteroid') started = await startAsteroidRace(this.#asteroidCtx(), roundId, ids, solo);
      else if (mode === 'color-match') started = await startColorMatch(this.#matchCtx(), roundId, ids, solo);
      else if (mode === 'math') started = await startMathOMatic(this.#mathCtx(), roundId, ids, math, solo);
      else if (mode === 'tilt') started = await startTiltRace(this.#tiltCtx(), roundId, ids, solo);
      else if (mode === 'scream') started = await startScreamMeter(this.#screamCtx(), roundId, ids, solo);
      else if (mode === 'dark') started = await startDark(this.#darkCtx(), roundId, ids, solo);
      else if (mode === 'color-hunt') started = await startColorHunt(this.#huntColorCtx(), roundId, ids, solo);
      else if (mode === 'tttt') started = await startTttt(this.#ttttCtx(), roundId, ids, symbols, solo);
      else if (mode === 'fighter') started = await startTapFighter(this.#fighterCtx(), roundId, ids, solo);
      else if (mode === 'crowd') started = await startCrowdRace(this.#crowdCtx(), roundId, ids, solo);
      else if (mode === 'rhino') started = await startRhinoSpin(this.#rhinoCtx(), roundId, ids, solo);
      else if (mode === 'jump') started = await startMaximumJump(this.#jumpCtx(), roundId, ids, solo);
      else if (mode === 'blink') started = await startBlinkTapper(this.#blinkCtx(), roundId, ids, blink, solo);
      else if (mode === 'merge') started = await startMergeRush(this.#mergeCtx(), roundId, ids, merge, solo);
      else if (mode === 'tentacules') started = await startTentacules(this.#tentCtx(), roundId, ids, tentacules, solo);
      else if (mode === 'vortex') started = await startVortex(this.#vortexCtx(), roundId, ids, solo);
      else if (mode === 'pong') started = await startBrickPong(this.#pongCtx(), roundId, ids, solo);
      else if (mode === 'popcorn') started = await startPopcorn(this.#popcornCtx(), roundId, ids, solo);
      else if (mode === 'puff') started = await startPuffUp(this.#puffCtx(), roundId, ids, solo);
      else if (mode === 'core') started = await startCoreBreaker(this.#coreCtx(), roundId, ids, solo, core);
      else if (mode === 'bazar') started = await startColorBazar(this.#bazarCtx(), roundId, ids, solo);
      else if (mode === 'orbi') started = await startOrbicube(this.#orbiCtx(), roundId, ids, solo, orbi);
      else if (mode === 'water') started = await startWaterworld(this.#waterCtx(), roundId, ids, solo, water);
      else if (mode === 'climb') started = await startClimb(this.#climbCtx(), roundId, ids, solo, climb);
      else if (mode === 'maze') started = await startMaze(this.#mazeCtx(), roundId, ids, solo, maze);
      else if (mode === 'chain') started = await startChained(this.#chainCtx(), roundId, ids, solo);
      else if (mode === 'fossil') started = await startFossils(this.#fossilCtx(), roundId, ids, solo);
      else if (mode === 'orbit') started = await startOrbitHop(this.#orbitCtx(), roundId, ids, solo, orbit);
      else if (mode === 'tale') started = await startTaleClash(this.#taleCtx(), roundId, ids, solo);
      else if (mode === 'beach') started = await startBeachHunt(this.#beachCtx(), roundId, ids, solo);
      // `direct` is the default because it needs no explanation: grab your icon
      // and it follows your finger. `capped` is the deliberate choice.
      else started = await startCatMouse(this.#cmCtx(), roundId, ids, drag === 'capped' ? 'capped' : 'direct', solo);
      if (!started) return;
      await this.#rearm(players);
      return;
    }

    // Tap Duel's own limits, from shared/players.ts, so the card's promise and the
    // referee cannot disagree. The maximum was missing entirely: a ninth player made
    // the card a lie rather than being turned away.
    //
    // Enforced at round start, NOT at the join gate. Extra players stay in the room
    // and spectate, which is a designed behaviour — Sling Puck is exactly two and
    // shows a third player the board with `spectating` set.
    const [duelMin, duelMax] = PLAYERS['tap-duel'];
    if (!enoughToStart(connected.length, [duelMin, duelMax], solo)) return;

    const roundId = ((await this.ctx.storage.get<number>('roundId')) ?? 0) + 1;
    const spread = FIRE_MAX_MS - FIRE_MIN_MS;
    // Redrawn every duel so the delay cannot be learned (spec §2), and pushed
    // past the rules panel so the signal can never fire behind it — the one
    // game where a covered screen would cost you the round.
    const startsAt = Date.now() + preroundFor(roundId);
    const fireAt = startsAt + FIRE_MIN_MS + Math.floor(Math.random() * spread);
    // Where the target lands. Drawn here so every screen shows it in the same
    // place — a per-client position would decide the round by luck.
    const target = randomTarget();

    /*
     * How fast it drifts, from how many rounds this match has already decided.
     *
     * The sum of the scores rather than a round counter: `roundId` is the room's, shared
     * with every other game, so a room that played six rounds of Spill would start its
     * first duel at top speed. A no-contest awards nobody a point and so does not make the
     * next round harder, which is right — nothing was decided.
     */
    const decided = Object.values(
      (await this.ctx.storage.get<Record<PlayerId, number>>('scores')) ?? {},
    ).reduce((a, b) => a + b, 0);
    const speed = driftSpeed(decided);

    await this.ctx.storage.put('roundId', roundId);
    await this.#saveDuel({
      roundId,
      fireAt,
      phase: 'armed',
      taps: {},
      // Only those present when the duel started are in it; late joiners
      // spectate and play the next one.
      entrants: connected.map((p) => p.id),
    });

    this.#broadcast({ t: 'arm', s: this.#nextSeq(), d: { roundId, fireAt, startsAt, target, speed } });

    // The server owns the timer, not the host — so a host dropping mid-duel
    // cannot stall it. This alarm resolves the duel if nobody taps.
    await this.#rearm(players);
  }

  async #onSwitchGame(ws: WebSocket, game: string, bring: boolean): Promise<void> {
    if (!bring || !/^[a-z][a-z0-9-]{0,31}$/.test(game)) return;
    const id = this.#idOf(ws);
    const hostId = await this.ctx.storage.get<PlayerId>('hostId');
    if (!id || !hostId || id !== hostId) return;
    const players = await this.#players();
    const connected = [...players.values()].filter((player) => player.connected);
    if (!canSwitchToGame(game, connected.length)) {
      this.#send(ws, { t: 'error', d: { code: 'bad-message', message: 'This game cannot fit everyone in the room.' } });
      return;
    }
    // Switching opens the target game for a room that is already occupied, which the
    // connect-time gate exempts — so the target's flag is checked here instead.
    if (!flagGateDisabled(this.env.DISABLE_FLAG_GATE) && !isPlayable(await sharedFlags(this.env).stateOf(game))) {
      this.#send(ws, { t: 'error', d: { code: 'bad-message', message: 'Game unavailable' } });
      return;
    }
    this.#chainRun(false);
    Object.assign(this.#chainLive, newChainLive());
    this.#climbLive.s = null;
    Object.assign(this.#mazeLive, { s: null, things: [] });
    for (const key of ['duel', 'bomb', 'steady', 'rush', 'hunt', 'spill', 'siege', 'sling', 'chase', 'grid', 'squash', 'neon', 'taptap', 'taps100', 'ufo-hunt', 'abduct', 'tiles', 'gravity', 'asteroid', 'color-match', 'color-hunt', 'math', 'tilt', 'scream', 'dark', 'tttt', 'fighter', 'crowd', 'rhino', 'jump', 'blink', 'merge', 'tentacules', 'vortex', 'brick-pong', 'popcorn', 'puff-up', 'core-breaker', 'color-bazar', 'orbicube', 'waterworld', 'fossils', 'chained', 'climb-duo', 'maze-duo', 'tale-clash', 'beach-hunt', 'orbit-hop', 'roundId', 'scores', 'lobbyOptions']) {
      await this.ctx.storage.delete(key);
    }
    await this.#beachCtx().clearDigs();
    for (const player of players.values()) player.ready = false;
    await this.#savePlayers(players);
    await this.ctx.storage.put('game', game);
    const code = (await this.ctx.storage.get<string>('code')) ?? '';
    this.#broadcast({ t: 'room-redirect', s: this.#nextSeq(), d: { code, game } });
  }

  async #onTap(ws: WebSocket, d: { at: number; roundId: number }): Promise<void> {
    const id = this.#idOf(ws);
    if (!id) return;

    const duel = await this.#duel();
    if (!duel || duel.phase !== 'armed') return;
    if (duel.roundId !== d.roundId) return; // stale tap from a previous duel
    if (!duel.entrants.includes(id)) return; // joined after the duel began
    if (duel.taps[id]) return; // one tap per player, per duel

    const now = Date.now();
    const at = typeof d.at === 'number' && Number.isFinite(d.at) ? d.at : now;

    // Reject a timestamp from the future: a client clock running fast, or a
    // forged tap (spec §8).
    const claimed = Math.min(at, now + CLOCK_SKEW_TOLERANCE_MS);
    const reaction = claimed - duel.fireAt;

    // Early, or superhumanly fast, is a false start either way. The floor is
    // what makes knowing `fireAt` in advance useless to a cheat.
    const falseStart = reaction < MIN_HUMAN_REACTION_MS;

    duel.taps[id] = { ms: falseStart ? null : reaction, falseStart };
    await this.#saveDuel(duel);

    if (falseStart) {
      // Told only to the offender: nobody else's duel is disturbed.
      this.#send(ws, { t: 'false-start', d: { roundId: duel.roundId } });
    }

    // Resolve as soon as every entrant has committed; otherwise the deadline
    // alarm will finish it.
    const stillOut = duel.entrants.filter((p) => !duel.taps[p]);
    if (stillOut.length === 0) await this.#resolveDuel();
  }

  async #resolveDuel(): Promise<void> {
    const duel = await this.#duel();
    if (!duel || duel.phase !== 'armed') return;

    const players = await this.#players();
    const scores = (await this.ctx.storage.get<Record<PlayerId, number>>('scores')) ?? {};

    const ranking: Reaction[] = duel.entrants.map((playerId) => {
      const tap = duel.taps[playerId];
      return {
        playerId,
        ms: tap?.ms ?? null,
        falseStart: tap?.falseStart ?? false,
      };
    });

    // Fastest valid first; everyone without a valid time sinks to the bottom.
    ranking.sort((a, b) => {
      if (a.ms === null && b.ms === null) return 0;
      if (a.ms === null) return 1;
      if (b.ms === null) return -1;
      return a.ms - b.ms;
    });

    const winner = ranking.find((r) => r.ms !== null) ?? null;
    const winnerId = winner?.playerId ?? null;
    if (winnerId) scores[winnerId] = (scores[winnerId] ?? 0) + 1;

    /*
     * The match is to `DUEL_MATCH_TARGET`. Reaching it wins it, and clears the board.
     *
     * The result frame still carries the winning tally — the screen has to be able to say
     * "10–7" — but what is STORED is reset, so the next `Again` starts a fresh match from
     * nil rather than continuing past the finish line. Without this the match target would
     * be an announcement rather than a rule: play would carry on to eleven and twelve, and
     * the drift ramp would be pinned at its cap forever.
     */
    const matchOver = Object.values(scores).some((n) => n >= DUEL_MATCH_TARGET);
    await this.ctx.storage.put('scores', matchOver ? {} : scores);
    await this.#saveDuel({ ...duel, phase: 'done' });

    this.#broadcast({
      t: 'result',
      s: this.#nextSeq(),
      d: {
        roundId: duel.roundId,
        ranking: ranking.filter((r) => players.has(r.playerId)),
        winnerId,
        scores,
        // Who took the match, or null when it is still running. The screen needs to say
        // something different for the tenth point than for the ninth.
        matchWinnerId: matchOver ? (winnerId ?? null) : null,
        noContest: winnerId === null,
      },
    });

    // Hand the alarm back to seat/host housekeeping.
    await this.#rearm(players);
  }

  async #bomb(): Promise<Bomb | null> {
    return (await this.ctx.storage.get<Bomb>('bomb')) ?? null;
  }

  /**
   * Everything passTheBomb.ts needs, without giving it socket access.
   *
   * `setAlarm` ignores the requested time on purpose: the module has already
   * saved the state that implies its deadline, so #rearm recomputes the correct
   * one across *all* subsystems. A module cannot know what else wants the slot.
   */
  #bombCtx(): BombCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (playerId, msg) => {
        for (const ws of this.ctx.getWebSockets()) {
          if (this.#idOf(ws) === playerId) this.#send(ws, msg);
        }
      },
      load: () => this.#bomb(),
      save: (bomb) => this.ctx.storage.put('bomb', bomb),
      setAlarm: () => this.#rearm(),
    };
  }

  async #grid(): Promise<Grid | null> {
    return (await this.ctx.storage.get<Grid>('grid')) ?? null;
  }

  /** Everything gridAttack.ts needs. `setAlarm` defers to #rearm, as they all do. */
  #gridCtx(): GridCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#grid(),
      save: (grid) => this.ctx.storage.put('grid', grid),
      setAlarm: () => this.#rearm(),
    };
  }

  async #squash(): Promise<Squash | null> {
    return (await this.ctx.storage.get<Squash>('squash')) ?? null;
  }

  /**
   * Everything squashMosquitoes.ts needs. `random` is the one thing Grid Attack's
   * Ctx does not have — this is the referee that deals the shared pattern, the same
   * shape as `#huntCtx`'s. `sendTo` is the same private-send Pass the Bomb already
   * uses: a board is a race only its own player may see.
   */
  #squashCtx(): SquashCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (playerId, msg) => {
        for (const ws of this.ctx.getWebSockets()) {
          if (this.#idOf(ws) === playerId) this.#send(ws, msg);
        }
      },
      load: () => this.#squash(),
      save: (s) => this.ctx.storage.put('squash', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #neon(): Promise<NeonFall | null> {
    return (await this.ctx.storage.get<NeonFall>('neon')) ?? null;
  }

  /** Everything neonFall.ts needs. `random` picks a hit's bounce lane. */
  #neonCtx(): NeonCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#neon(),
      save: (s) => this.ctx.storage.put('neon', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #taptap(): Promise<TapTap | null> {
    return (await this.ctx.storage.get<TapTap>('taptap')) ?? null;
  }

  /**
   * Everything tapTapMusic.ts needs. Same shape as `#squashCtx` — a shared dealt
   * order plus a private `sendTo` for each player's own progress.
   */
  #taptapCtx(): TapTapCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (playerId, msg) => {
        for (const ws of this.ctx.getWebSockets()) {
          if (this.#idOf(ws) === playerId) this.#send(ws, msg);
        }
      },
      load: () => this.#taptap(),
      save: (s) => this.ctx.storage.put('taptap', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #taps100(): Promise<Taps100 | null> {
    return (await this.ctx.storage.get<Taps100>('taps100')) ?? null;
  }

  /** Everything taps100.ts needs. Same shape as `#taptapCtx` — no window to compute. */
  #taps100Ctx(): Taps100Ctx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (playerId, msg) => {
        for (const ws of this.ctx.getWebSockets()) {
          if (this.#idOf(ws) === playerId) this.#send(ws, msg);
        }
      },
      load: () => this.#taps100(),
      save: (s) => this.ctx.storage.put('taps100', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #ufoHunt(): Promise<UfoHunt | null> {
    return (await this.ctx.storage.get<UfoHunt>('ufo-hunt')) ?? null;
  }

  /** Everything ufoHunt.ts needs. It picks the saucer's home direction and kind, so it needs randomness. */
  #ufoHuntCtx(): UfoHuntCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#ufoHunt(),
      save: (s) => this.ctx.storage.put('ufo-hunt', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #abduct(): Promise<Abduct | null> {
    return (await this.ctx.storage.get<Abduct>('abduct')) ?? null;
  }

  /**
   * The one game whose referee needs the room's live roster mid-match, not only at
   * start: a round's own resolution scores whoever is connected right now (spec §7).
   */
  #abductCtx(): AbductCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#abduct(),
      save: (s) => this.ctx.storage.put('abduct', s),
      setAlarm: () => this.#rearm(),
      connected: async () => [...(await this.#players()).values()].filter((p) => p.connected).map((p) => p.id),
    };
  }

  async #tiles(): Promise<TilesSurfer | null> {
    return (await this.ctx.storage.get<TilesSurfer>('tiles')) ?? null;
  }

  #tilesCtx(): TilesCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#tiles(),
      save: (s) => this.ctx.storage.put('tiles', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #gravity(): Promise<Gravity | null> {
    return (await this.ctx.storage.get<Gravity>('gravity')) ?? null;
  }

  #gravityCtx(): GravityCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#gravity(),
      save: (s) => this.ctx.storage.put('gravity', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #asteroid(): Promise<AsteroidRace | null> {
    return (await this.ctx.storage.get<AsteroidRace>('asteroid')) ?? null;
  }

  #asteroidCtx(): AsteroidCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#asteroid(),
      save: (s) => this.ctx.storage.put('asteroid', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #colorMatch(): Promise<ColorMatch | null> {
    return (await this.ctx.storage.get<ColorMatch>('color-match')) ?? null;
  }

  #matchCtx(): MatchCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#colorMatch(),
      save: (s) => this.ctx.storage.put('color-match', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #math(): Promise<MathOMatic | null> {
    return (await this.ctx.storage.get<MathOMatic>('math')) ?? null;
  }

  #mathCtx(): MathCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#math(),
      save: (s) => this.ctx.storage.put('math', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #pong(): Promise<BrickPong | null> {
    return (await this.ctx.storage.get<BrickPong>('brick-pong')) ?? null;
  }

  #pongCtx(): PongCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#pong(),
      save: (s) => this.ctx.storage.put('brick-pong', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  /** Beach Hunt's sand, rebuilt from the stored digs when the room wakes. */
  #beachCache: { roundId: number; dug: number; sand: number[] } | null = null;

  async #beach(): Promise<BeachHunt | null> {
    return (await this.ctx.storage.get<BeachHunt>('beach-hunt')) ?? null;
  }

  #beachCtx(): BeachCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#beach(),
      save: (s) => this.ctx.storage.put('beach-hunt', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
      putDigs: (n, digs) => this.ctx.storage.put(`beach-dig:${String(n).padStart(7, '0')}`, digs),
      allDigs: async () => [...(await this.ctx.storage.list<number[][]>({ prefix: 'beach-dig:' })).values()].flat(),
      clearDigs: async () => {
        const keys = [...(await this.ctx.storage.list({ prefix: 'beach-dig:' })).keys()];
        for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
      },
      cache: { get: () => this.#beachCache, set: (v) => void (this.#beachCache = v) },
    };
  }

  async #tale(): Promise<TaleClash | null> {
    return (await this.ctx.storage.get<TaleClash>('tale-clash')) ?? null;
  }

  #taleCtx(): TaleCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#tale(),
      save: (s) => this.ctx.storage.put('tale-clash', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #orbit(): Promise<OrbitHop | null> {
    return (await this.ctx.storage.get<OrbitHop>('orbit-hop')) ?? null;
  }

  #orbitCtx(): OrbitCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#orbit(),
      save: (s) => this.ctx.storage.put('orbit-hop', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
      sync: async (places, reached) => {
        const code = (await this.ctx.storage.get<string>('code')) ?? this.ctx.id.toString();
        const answer = await this.env.BOARDS.get(this.env.BOARDS.idFromName('global')).sync('orbit-hop', code, places, reached);
        return { crowd: answer.crowd as [number, number][], milestones: answer.milestones as [number, number][] };
      },
    };
  }

  async #water(): Promise<Waterworld | null> {
    return (await this.ctx.storage.get<Waterworld>('waterworld')) ?? null;
  }

  #waterWatch = newWaterWatch();
  #waterCtx(): WaterCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (id, msg) => this.#sendTo(id, msg),
      load: () => this.#water(),
      save: (s) => this.ctx.storage.put('waterworld', s),
      setAlarm: () => this.#rearm(),
      connected: () => this.#present(),
      maker: (id) => this.#maker(id),
      sea: (week) => {
        const world = this.env.BOARDS.get(this.env.BOARDS.idFromName(`waterworld:${week}`));
        return {
          chart: async () => (await world.seaChart(week)) as SeaChart,
          look: async (asked) => (await world.seaLook(week, asked)) as SeaChunk[],
          take: async (x, y) => (await world.seaTake(week, x, y)) as 0 | 1 | null,
          drown: async (x, y, maker) => (await world.seaDrown(week, x, y, maker)) as Islet | null,
        };
      },
      watch: this.#waterWatch,
    };
  }

  #climbLive: ClimbCtx['live'] = { s: null };
  /** The round in memory is ahead of the one written down. */
  async #climb(): Promise<Climb | null> {
    return this.#climbLive.s ?? (await this.ctx.storage.get<Climb>('climb-duo')) ?? null;
  }
  #climbCtx(): ClimbCtx {
    return {
      now: () => Date.now(),
      random: () => Math.random(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      send: (id, msg) => this.#sendTo(id, msg),
      load: async () => (await this.ctx.storage.get<Climb>('climb-duo')) ?? null,
      save: (s) => this.ctx.storage.put('climb-duo', s),
      setAlarm: () => this.#rearm(),
      connected: () => this.#present(),
      live: this.#climbLive,
    };
  }

  #mazeLive: MazeCtx['live'] = { s: null, things: [] };
  /** The round in memory is ahead of the one written down. */
  async #maze(): Promise<Maze | null> {
    return this.#mazeLive.s ?? (await this.ctx.storage.get<Maze>('maze-duo')) ?? null;
  }
  #mazeCtx(): MazeCtx {
    return {
      now: () => Date.now(),
      random: () => Math.random(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      send: (id, msg) => this.#sendTo(id, msg),
      load: async () => (await this.ctx.storage.get<Maze>('maze-duo')) ?? null,
      save: (s) => this.ctx.storage.put('maze-duo', s),
      setAlarm: () => this.#rearm(),
      connected: () => this.#present(),
      live: this.#mazeLive,
    };
  }

  /** The round in memory is ahead of the one written down. */
  async #chained(): Promise<Chained | null> {
    return this.#chainLive.s ?? (await this.ctx.storage.get<Chained>('chained')) ?? null;
  }

  #chainLive = newChainLive();
  #chainBeat: ReturnType<typeof setInterval> | null = null;
  /** A timer rather than alarms: each alarm set is a billed write, and a timer keeps the room awake. */
  #chainRun(on: boolean): void {
    if (this.#chainBeat !== null) clearInterval(this.#chainBeat);
    this.#chainBeat = on ? setInterval(() => void onChainBeat(this.#chainCtx()), CHAIN_BEAT_MS) : null;
  }
  #chainCtx(): ChainCtx {
    return {
      now: () => Date.now(),
      random: () => Math.random(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: async () => (await this.ctx.storage.get<Chained>('chained')) ?? null,
      save: (s) => this.ctx.storage.put('chained', s),
      setAlarm: () => this.#rearm(),
      connected: () => this.#present(),
      run: (on) => this.#chainRun(on),
      live: this.#chainLive,
    };
  }

  async #fossils(): Promise<Fossils | null> {
    return (await this.ctx.storage.get<Fossils>('fossils')) ?? null;
  }

  #fossilWatch = newFossilWatch();
  #fossilCtx(): FossilCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      sendTo: (id, msg) => this.#sendTo(id, msg),
      load: () => this.#fossils(),
      save: (s) => this.ctx.storage.put('fossils', s),
      setAlarm: () => this.#rearm(),
      connected: () => this.#present(),
      maker: (id) => this.#maker(id),
      tower: (week) => {
        const world = this.env.BOARDS.get(this.env.BOARDS.idFromName(`fossils:${week}`));
        return {
          chart: async () => (await world.towerChart(week)) as TowerChart,
          look: async (asked) => (await world.towerLook(week, asked)) as FossilFloor[],
          set: async (x, y, pose, maker) => (await world.towerSet(week, x, y, pose, maker)) as FossilFloor | null,
          use: async (n, id, maker) => (await world.towerUse(week, n, id, maker)) as FossilFloor | null,
          open: async (n) => world.towerOpen(week, n),
        };
      },
      watch: this.#fossilWatch,
    };
  }

  #sendTo(id: PlayerId, msg: ServerMessage): void {
    for (const ws of this.ctx.getWebSockets()) if (this.#idOf(ws) === id) this.#send(ws, msg);
  }

  async #present(): Promise<PlayerId[]> {
    return [...(await this.#players()).values()].filter((p) => p.connected).map((p) => p.id);
  }

  /** How a player signs what they leave in a shared world: not at all under a dealt name. */
  async #maker(id: PlayerId): Promise<Maker> {
    const p = (await this.#players()).get(id);
    return p?.named ? { avatar: p.avatar, name: p.name } : null;
  }

  async #orbi(): Promise<Orbicube | null> {
    return (await this.ctx.storage.get<Orbicube>('orbicube')) ?? null;
  }

  #orbiCtx(): OrbiCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#orbi(),
      save: (s) => this.ctx.storage.put('orbicube', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
      connected: async () => [...(await this.#players()).values()].filter((p) => p.connected).map((p) => p.id),
    };
  }

  async #bazar(): Promise<ColorBazar | null> {
    return (await this.ctx.storage.get<ColorBazar>('color-bazar')) ?? null;
  }

  #bazarCtx(): BazarCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#bazar(),
      save: (s) => this.ctx.storage.put('color-bazar', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #core(): Promise<CoreBreaker | null> {
    return (await this.ctx.storage.get<CoreBreaker>('core-breaker')) ?? null;
  }

  #coreCtx(): CoreCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#core(),
      save: (s) => this.ctx.storage.put('core-breaker', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #puff(): Promise<PuffUp | null> {
    return (await this.ctx.storage.get<PuffUp>('puff-up')) ?? null;
  }

  #puffCtx(): PuffCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#puff(),
      save: (s) => this.ctx.storage.put('puff-up', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #popcorn(): Promise<Popcorn | null> {
    return (await this.ctx.storage.get<Popcorn>('popcorn')) ?? null;
  }

  #popcornCtx(): PopcornCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#popcorn(),
      save: (s) => this.ctx.storage.put('popcorn', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #vortex(): Promise<Vortex | null> {
    return (await this.ctx.storage.get<Vortex>('vortex')) ?? null;
  }

  #vortexCtx(): VortexCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#vortex(),
      save: (s) => this.ctx.storage.put('vortex', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #tilt(): Promise<TiltRace | null> {
    return (await this.ctx.storage.get<TiltRace>('tilt')) ?? null;
  }

  #tiltCtx(): TiltCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#tilt(),
      save: (s) => this.ctx.storage.put('tilt', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #scream(): Promise<ScreamMeter | null> {
    return (await this.ctx.storage.get<ScreamMeter>('scream')) ?? null;
  }

  #screamCtx(): ScreamCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#scream(),
      save: (s) => this.ctx.storage.put('scream', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #dark(): Promise<Dark | null> {
    return (await this.ctx.storage.get<Dark>('dark')) ?? null;
  }

  #darkCtx(): DarkCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#dark(),
      save: (s) => this.ctx.storage.put('dark', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #crowd(): Promise<CrowdRace | null> {
    return (await this.ctx.storage.get<CrowdRace>('crowd')) ?? null;
  }

  #crowdCtx(): CrowdCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#crowd(),
      save: (s) => this.ctx.storage.put('crowd', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #rhino(): Promise<RhinoSpin | null> {
    return (await this.ctx.storage.get<RhinoSpin>('rhino')) ?? null;
  }

  #rhinoCtx(): RhinoCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#rhino(),
      save: (s) => this.ctx.storage.put('rhino', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #jump(): Promise<MaximumJump | null> {
    return (await this.ctx.storage.get<MaximumJump>('jump')) ?? null;
  }

  #jumpCtx(): JumpCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#jump(),
      save: (s) => this.ctx.storage.put('jump', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #blink(): Promise<BlinkTapper | null> {
    return (await this.ctx.storage.get<BlinkTapper>('blink')) ?? null;
  }

  #blinkCtx(): BlinkCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#blink(),
      save: (s) => this.ctx.storage.put('blink', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #merge(): Promise<MergeRush | null> {
    return (await this.ctx.storage.get<MergeRush>('merge')) ?? null;
  }

  #mergeCtx(): MergeCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#merge(),
      save: (s) => this.ctx.storage.put('merge', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #tent(): Promise<Tentacules | null> {
    return (await this.ctx.storage.get<Tentacules>('tentacules')) ?? null;
  }

  #tentCtx(): TentCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#tent(),
      save: (s) => this.ctx.storage.put('tentacules', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #colorHunt(): Promise<ColorHunt | null> {
    return (await this.ctx.storage.get<ColorHunt>('color-hunt')) ?? null;
  }

  #huntColorCtx(): HuntColorCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#colorHunt(),
      save: (s) => this.ctx.storage.put('color-hunt', s),
      setAlarm: () => this.#rearm(),
      random: () => Math.random(),
    };
  }

  async #tttt(): Promise<Tttt | null> {
    return (await this.ctx.storage.get<Tttt>('tttt')) ?? null;
  }

  #ttttCtx(): TtttCtx {
    return {
      now: () => Date.now(), nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg), load: () => this.#tttt(),
      save: (s) => this.ctx.storage.put('tttt', s), setAlarm: () => this.#rearm(),
    };
  }

  async #fighter(): Promise<TapFighter | null> {
    return (await this.ctx.storage.get<TapFighter>('fighter')) ?? null;
  }

  #fighterCtx(): FighterCtx {
    return {
      now: () => Date.now(), nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg), load: () => this.#fighter(),
      save: (state) => this.ctx.storage.put('fighter', state), setAlarm: () => this.#rearm(),
    };
  }

  async #steady(): Promise<Steady | null> {
    return (await this.ctx.storage.get<Steady>('steady')) ?? null;
  }

  async #rush(): Promise<Rush | null> {
    return (await this.ctx.storage.get<Rush>('rush')) ?? null;
  }

  #steadyCtx(): SteadyCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#steady(),
      save: (s) => this.ctx.storage.put('steady', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #hunt(): Promise<Hunt | null> {
    return (await this.ctx.storage.get<Hunt>('hunt')) ?? null;
  }

  #huntCtx(): HuntCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      // The one game whose referee needs randomness: it picks where the ghosts go.
      random: () => Math.random(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#hunt(),
      save: (s) => this.ctx.storage.put('hunt', s),
      setAlarm: () => this.#rearm(),
    };
  }

  #rushCtx(): RushCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#rush(),
      save: (s) => this.ctx.storage.put('rush', s),
      setAlarm: () => this.#rearm(),
    };
  }

  async #spill(): Promise<Spill | null> {
    return (await this.ctx.storage.get<Spill>('spill')) ?? null;
  }

  #spillCtx(): SpillCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#spill(),
      save: (spill) => this.ctx.storage.put('spill', spill),
      setAlarm: () => this.#rearm(),
    };
  }

  async #siege(): Promise<Siege | null> {
    return (await this.ctx.storage.get<Siege>('siege')) ?? null;
  }

  #siegeCtx(): SiegeCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#siege(),
      save: (siege) => this.ctx.storage.put('siege', siege),
      setAlarm: () => this.#rearm(),
    };
  }

  async #sling(): Promise<Sling | null> {
    return (await this.ctx.storage.get<Sling>('sling')) ?? null;
  }

  async #catMouse(): Promise<CatMouse | null> {
    return (await this.ctx.storage.get<CatMouse>('catMouse')) ?? null;
  }

  #cmCtx(): CatMouseCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#catMouse(),
      save: (state) => this.ctx.storage.put('catMouse', state),
      setAlarm: () => this.#rearm(),
    };
  }

  #slingCtx(): SlingCtx {
    return {
      now: () => Date.now(),
      nextSeq: () => this.#nextSeq(),
      broadcast: (msg) => this.#broadcast(msg),
      load: () => this.#sling(),
      save: (sling) => this.ctx.storage.put('sling', sling),
      setAlarm: () => this.#rearm(),
    };
  }

  async #duel(): Promise<Duel | null> {
    return (await this.ctx.storage.get<Duel>('duel')) ?? null;
  }

  async #saveDuel(duel: Duel): Promise<void> {
    await this.ctx.storage.put('duel', duel);
  }

  #broadcast(msg: ServerMessage): void {
    for (const ws of this.ctx.getWebSockets()) this.#send(ws, msg);
    this.#countIfRoundOver(msg);
  }

  /**
   * The round that just ended, told to the web host so the hub can order itself.
   *
   * Hooked to `#broadcast` rather than to each game's referee: every game already ends by
   * broadcasting a frame that says who won (`worker/plays.ts`), so this is one place
   * instead of eight, and a new game is counted the day it broadcasts its end frame
   * rather than the day somebody remembers to add a call.
   *
   * Deliberately not awaited: the result is already on every screen, and a slow or absent
   * web host must not delay the end of a game. `waitUntil` keeps the object alive long
   * enough for the request to leave.
   */
  #countIfRoundOver(msg: ServerMessage): void {
    const key = roundKey(msg);
    if (key === null || key === this.#countedRound) return;

    const url = playsUrl(this.env.FLAGS_URL);
    if (url === null) return;

    // Marked before the request, not after: a retry of a failed count is a second play as
    // far as the database is concerned, and an over-count is worse than a lost one.
    this.#countedRound = key;

    this.ctx.waitUntil(
      (async () => {
        const slug = (await this.ctx.storage.get<string>('game')) ?? null;
        if (slug === null) return;
        await reportPlay(slug, { url, token: this.env.PLAYS_TOKEN });
      })(),
    );
  }

  /* ---------------------------------------------------------------- */

  async #onJoin(
    ws: WebSocket,
    d: { name?: string; avatar?: string; resume?: PlayerId },
  ): Promise<void> {
    const players = await this.#players();

    // Reclaiming a seat after a drop keeps the player's identity and, if they
    // were host, their host role.
    const resuming = d.resume ? players.get(d.resume) : undefined;

    let id: PlayerId;
    if (resuming) {
      id = resuming.id;
      resuming.connected = true;
      delete resuming.goneAt;
      if (d.name) resuming.name = sanitiseName(d.name) ?? resuming.name;
      if (sanitiseName(d.name)) resuming.named = true;
      if (d.avatar) resuming.avatar = sanitiseAvatar(d.avatar) ?? resuming.avatar;

      // A seat holds exactly one live connection. Duplicating a browser tab
      // copies sessionStorage, so two tabs can legitimately try to resume the
      // same seat — without this, both stay attached and whichever closes
      // first marks the player away while the other is still playing.
      for (const other of this.ctx.getWebSockets()) {
        if (other !== ws && this.#idOf(other) === id) {
          other.close(1000, 'seat-taken-elsewhere');
        }
      }
    } else {
      const active = [...players.values()].filter((p) => p.connected).length;
      if (active >= MAX_PLAYERS) {
        this.#send(ws, {
          t: 'error',
          d: { code: 'room-full', message: 'This room is full.' },
        });
        ws.close(1008, 'room-full');
        return;
      }
      id = crypto.randomUUID();
      players.set(id, {
        id,
        name: sanitiseName(d.name) ?? randomName(),
        named: sanitiseName(d.name) !== null,
        avatar: sanitiseAvatar(d.avatar) ?? randomAvatar(),
        connected: true,
        ready: false,
      });
    }

    ws.serializeAttachment({ playerId: id } satisfies Attachment);
    await this.#savePlayers(players);
    await this.#ensureHost(players);

    const room = await this.#snapshot(players);
    this.#send(ws, {
      t: 'welcome',
      s: this.#nextSeq(),
      d: { you: id, serverTime: Date.now(), room },
    });

    // Someone joining — or refreshing — into a live round needs the board, not
    // just the player list. Everything in flight is described by arrivesAt, so
    // one snapshot is enough to resume the animation exactly where it is.
    const spill = await this.#spill();
    if (spill && spill.phase === 'running') {
      this.#send(ws, { t: 'spill', s: this.#nextSeq(), d: toState(spill) });
    }
    const siege = await this.#siege();
    if (siege && siege.phase === 'running') {
      this.#send(ws, { t: 'siege', s: this.#nextSeq(), d: siegeToState(siege) });
    }
    // Sling Puck resyncs the **count** and nothing else: the pucks were never
    // the server's to remember, so a refresher gets their own five back at rest
    // and loses only the motion nobody else could see (spec §9).
    const sling = await this.#sling();
    if (sling && sling.phase === 'running') {
      this.#send(ws, { t: 'sling', s: this.#nextSeq(), d: slingToState(sling) });
    }
    /*
     * Grid Attack sends the whole board, which is all a phone needs: cells and their
     * fuses, lives, and who is ready. Tap runs are deliberately not in it and must not be
     * — a reconnecting phone learning that somebody is two taps into one of its cells
     * would be told the one thing the game withholds.
     */
    const grid = await this.#grid();
    if (grid && grid.phase !== 'done') {
      this.#send(ws, {
        t: 'grid',
        s: this.#nextSeq(),
        d: {
          roundId: grid.roundId,
          grids: grid.grids,
          lives: grid.lives,
          ready: grid.ready,
          startsAt: grid.startsAt,
          endsAt: grid.endsAt,
          winner: grid.winner,
          phase: grid.phase,
        },
      });
    }
    /*
     * Squash Mosquitoes resyncs the shared state AND, if this player has a seat in
     * it, their own private board — the one thing `#broadcastPresence` below could
     * never carry, since it goes to everybody.
     */
    const squash = await this.#squash();
    if (squash && squash.phase !== 'done') {
      this.#send(ws, { t: 'squash', s: this.#nextSeq(), d: squashToState(squash) });
      const board = squash.boards[id];
      if (board) {
        this.#send(ws, {
          t: 'squash-board',
          s: this.#nextSeq(),
          d: { roundId: squash.roundId, board: { active: [...board.active], squashed: [...board.squashed] } },
        });
      }
    }
    // Cat and Mouse resyncs the full state, then the next tick puts everyone
    // where they are — a refresher comes back at their last reported position,
    // which is what spec §8 promises.
    const chase = await this.#catMouse();
    if (chase && chase.phase === 'running') {
      this.#send(ws, { t: 'cm', s: this.#nextSeq(), d: cmToState(chase) });
    }
    // Neon Fall has no private half — the glider's lane is public the moment
    // the referee owns it — so resyncing the whole state is all a refresher needs.
    const neon = await this.#neon();
    if (neon && neon.phase === 'running') {
      this.#send(ws, { t: 'neon', s: this.#nextSeq(), d: neonToState(neon) });
    }
    const tttt = await this.#tttt();
    if (tttt && tttt.phase !== 'over') this.#send(ws, { t: 'tttt', s: this.#nextSeq(), d: ttttToState(tttt) });
    const fighter = await this.#fighter();
    if (fighter) this.#send(ws, { t: 'fighter', s: this.#nextSeq(), d: fighterToState(fighter) });
    /*
     * Tap Tap Music resyncs the shared order AND, if this player has a seat in
     * it, their own private cleared history — same split as Squash Mosquitoes' board,
     * for the same reason: how far *this* player has gone is theirs alone to see.
     */
    const taptap = await this.#taptap();
    if (taptap && taptap.phase !== 'done') {
      this.#send(ws, { t: 'taptap', s: this.#nextSeq(), d: taptapToState(taptap) });
      const cleared = taptap.cleared[id];
      if (cleared !== undefined) {
        this.#send(ws, {
          t: 'taptap-progress',
          s: this.#nextSeq(),
          d: { roundId: taptap.roundId, cleared: [...cleared] },
        });
      }
    }
    /* 100 Taps resyncs the same way — layout, plus this player's own cleared history. */
    const taps100 = await this.#taps100();
    if (taps100 && taps100.phase !== 'done') {
      this.#send(ws, { t: 'taps100', s: this.#nextSeq(), d: taps100ToState(taps100) });
      const cleared100 = taps100.cleared[id];
      if (cleared100 !== undefined) {
        this.#send(ws, {
          t: 'taps100-progress',
          s: this.#nextSeq(),
          d: { roundId: taps100.roundId, cleared: [...cleared100] },
        });
      }
    }

    /* UFO Hunt: the whole round is public, so a resend is just the shared state — no
       private half to re-attach, unlike 100 Taps' cleared history just above. */
    const ufoHunt = await this.#ufoHunt();
    if (ufoHunt && ufoHunt.phase !== 'done') {
      this.#send(ws, { t: 'ufo-hunt', s: this.#nextSeq(), d: ufoHuntToState(ufoHunt) });
    }

    /* Aliens love cows: also fully public — same reasoning as UFO Hunt just above. */
    const abducting = await this.#abduct();
    if (abducting && abducting.phase !== 'done') {
      this.#send(ws, { t: 'abduct', s: this.#nextSeq(), d: abductToState(abducting) });
    }

    /* Tiles Surfer: fully public too — every board runs on its own phone, so
       there is no private half to withhold on a reconnect (spec §6). */
    const surfing = await this.#tiles();
    if (surfing && surfing.phase !== 'done') {
      this.#send(ws, { t: 'tiles', s: this.#nextSeq(), d: tilesToState(surfing) });
    }

    /* Gravity Shooter: also fully public — both ships and both planets are
       always visible to both players (spec §6). */
    const shooting = await this.#gravity();
    if (shooting && shooting.phase !== 'done') {
      this.#send(ws, { t: 'gravity', s: this.#nextSeq(), d: gravityToState(shooting) });
    }

    /* Asteroid Race: fully public too — every run is its own phone's business,
       so the ladder is all there is to send (spec §6). */
    const racing = await this.#asteroid();
    if (racing && racing.phase !== 'done') {
      this.#send(ws, { t: 'asteroid', s: this.#nextSeq(), d: asteroidToState(racing) });
    }

    /* Brick Pong: lives, counts and draws, so a phone that comes back can carry on. */
    const ponging = await this.#pong();
    if (ponging && ponging.phase !== 'done') {
      this.#send(ws, { t: 'brick-pong', s: this.#nextSeq(), d: pongToState(ponging) });
    }

    /* Beach Hunt: the objects and bags, then the sand as dug so far. */
    const beaching = await this.#beach();
    if (beaching && beaching.phase !== 'done') {
      this.#send(ws, { t: 'beach-hunt', s: this.#nextSeq(), d: beachToState(beaching) });
      this.#send(ws, { t: 'beach-sand', s: this.#nextSeq(), d: { roundId: beaching.roundId, seq: beaching.dug, sand: await beachSand(this.#beachCtx(), beaching) } });
    }

    /* Tale Clash: the turn and the scores — never anyone's pick before the reveal. */
    const clashing = await this.#tale();
    if (clashing && clashing.phase !== 'done') {
      this.#send(ws, { t: 'tale-clash', s: this.#nextSeq(), d: taleToState(clashing) });
    }

    /* Orbit Hop: the seed and the heights, so a phone that comes back picks the chain up. */
    const orbiting = await this.#orbit();
    if (orbiting && orbiting.phase !== 'done') {
      this.#send(ws, { t: 'orbit-hop', s: this.#nextSeq(), d: orbitToState(orbiting) });
    }

    /* Waterworld: the round as it stands; the phone asks for the sea it sees. */
    const swimmingBack = await this.#water();
    if (swimmingBack && swimmingBack.phase !== 'done') {
      this.#send(ws, { t: 'waterworld', s: this.#nextSeq(), d: waterToState(swimmingBack) });
    }

    /* Climb Duo: every board as it stands. */
    await onClimbPresence(this.#climbCtx());
    const duoingBack = await this.#climb();
    if (duoingBack && duoingBack.phase !== 'done') {
      this.#send(ws, { t: 'climb', s: this.#nextSeq(), d: climbToState(duoingBack) });
    }

    /* Maze Duo: the walls, then their own side of it. */
    await onMazePresence(this.#mazeCtx());
    await showMaze(this.#mazeCtx(), id);

    /* Chained Coop: the round as it stands, its player back among the others. */
    await onChainPresence(this.#chainCtx());
    const chainingBack = await this.#chained();
    if (chainingBack && chainingBack.phase !== 'done') {
      this.#send(ws, { t: 'chained', s: this.#nextSeq(), d: chainToState(chainingBack) });
    }

    /* Jump on Me: the same. */
    const fossilisingBack = await this.#fossils();
    if (fossilisingBack && fossilisingBack.phase !== 'done') {
      this.#send(ws, { t: 'fossils', s: this.#nextSeq(), d: fossilToState(fossilisingBack) });
    }

    /* Orbicube: every board as it stands, so a phone that comes back finds its puzzle. */
    const orbiingBack = await this.#orbi();
    if (orbiingBack && orbiingBack.phase !== 'done') {
      this.#send(ws, { t: 'orbicube', s: this.#nextSeq(), d: orbiingBack });
    }

    /* Color Bazar: the deal and what is already taken, so a phone that comes back carries on. */
    const bazaringBack = await this.#bazar();
    if (bazaringBack && bazaringBack.phase !== 'done') {
      this.#send(ws, { t: 'color-bazar', s: this.#nextSeq(), d: bazaringBack });
    }

    /* Core Breaker: the arena as it stands, so a phone that comes back carries on. */
    const coringBack = await this.#core();
    if (coringBack && coringBack.phase !== 'done') {
      this.#send(ws, { t: 'core-breaker', s: this.#nextSeq(), d: coreToState(coringBack) });
    }

    /* Puff Up: the seed, the clock and everyone's results, so a phone that comes back carries on. */
    const puffingBack = await this.#puff();
    if (puffingBack && puffingBack.phase !== 'done') {
      this.#send(ws, { t: 'puff-up', s: this.#nextSeq(), d: puffToState(puffingBack) });
    }

    /* Popcorn: the seed and the start, so a phone that comes back picks the pan up. */
    const popping = await this.#popcorn();
    if (popping && popping.phase !== 'done') {
      this.#send(ws, { t: 'popcorn', s: this.#nextSeq(), d: popcornToState(popping) });
    }

    /* Vortex: every pod is public, so a phone that comes back gets the field. */
    const swirling = await this.#vortex();
    if (swirling && swirling.phase !== 'done') {
      this.#send(ws, { t: 'vortex', s: this.#nextSeq(), d: vortexToState(swirling) });
    }

    /* Both colour games: the level or target in flight, its deadline, and the
       running totals. Nobody's pick for the round in flight is in there —
       `toState` withholds it (spec §8). */
    const matching = await this.#colorMatch();
    if (matching && matching.phase !== 'done') {
      this.#send(ws, { t: 'color-match', s: this.#nextSeq(), d: matchToState(matching) });
    }
    const hunting = await this.#colorHunt();
    if (hunting && hunting.phase !== 'done') {
      this.#send(ws, { t: 'color-hunt', s: this.#nextSeq(), d: huntColorToState(hunting) });
    }

    /* Math-o-matic: the question in flight, its deadline, and the lives — but
       `toState` withholds the correct index and everyone's taps while it is
       still open, so arriving mid-question tells you nothing (spec §8). */
    const summing = await this.#math();
    if (summing && summing.phase !== 'done') {
      this.#send(ws, { t: 'math', s: this.#nextSeq(), d: mathToState(summing) });
    }

    /* Tilt Race: the whole circuit plus the field, so a phone that reconnects
       mid-race gets the track back without a second message type (spec §6). */
    const tilting = await this.#tilt();
    if (tilting && tilting.phase !== 'done') {
      this.#send(ws, { t: 'tilt', s: this.#nextSeq(), d: tiltToState(tilting) });
    }

    /* Scream Meter: the prompt and the two timestamps. No score is in there
       while the window is open — `toState` withholds every number until the
       close, so arriving mid-scream tells you nothing about what to beat
       (spec §4). */
    const screaming = await this.#scream();
    if (screaming && screaming.phase !== 'done') {
      this.#send(ws, { t: 'scream', s: this.#nextSeq(), d: screamToState(screaming) });
    }

    /* Together in the Dark: the ONE game whose snapshot is deliberately
       incomplete. `toState` sends the lit cells and the room's terrain memory
       and never the map, because here the hidden information is the game
       (spec §6). A phone joining mid-run gets what the room has learned and
       nothing more. */
    const inTheDark = await this.#dark();
    if (inTheDark && inTheDark.phase !== 'done') {
      this.#send(ws, { t: 'dark', s: this.#nextSeq(), d: darkToState(inTheDark) });
    }

    /* Crowd Race: fully public too — every walker's own position is exactly
       what "you can see each other" needs (spec §1, §6). The crowd itself is
       never here, since it is never even known to the referee (spec §2.2). */
    const crowding = await this.#crowd();
    if (crowding && crowding.phase !== 'done') {
      this.#send(ws, { t: 'crowd', s: this.#nextSeq(), d: crowdToState(crowding) });
    }

    /* Rhino Spin: the ladder is the whole state, and it is public by design —
       the spins are the score (spec §6). */
    const spinning = await this.#rhino();
    if (spinning && spinning.phase !== 'done') {
      this.#send(ws, { t: 'rhino-spin', s: this.#nextSeq(), d: rhinoToState(spinning) });
    }

    /* Maximum Jump: the board is public — best distance, best speed and how
       many attempts each player has spent (spec §6). The attempt itself only
       ever existed on one phone. */
    const jumping = await this.#jump();
    if (jumping && jumping.phase !== 'done') {
      this.#send(ws, { t: 'maximum-jump', s: this.#nextSeq(), d: jumpToState(jumping) });
    }

    /* Blink Tapper: the options, the first blink's time and whichever finals
       are in — a rejoining phone picks the schedule back up from startsAt. */
    const blinking = await this.#blink();
    if (blinking && blinking.phase !== 'done') {
      this.#send(ws, { t: 'blink-tapper', s: this.#nextSeq(), d: blinkToState(blinking) });
    }

    /* Double Fusion: everyone's last accepted board, so a phone that rejoins sees the
       strip straight away and rebuilds its own board from the seed's start. */
    const merging = await this.#merge();
    if (merging && merging.phase !== 'done') {
      this.#send(ws, { t: 'double-fusion', s: this.#nextSeq(), d: mergeToState(merging) });
    }

    /* Tentacules: who holds which peg, so a phone that rejoins is put back on its holds. */
    const climbingBack = await this.#tent();
    if (climbingBack && climbingBack.phase !== 'done') {
      this.#send(ws, { t: 'tentacules', s: this.#nextSeq(), d: tentToState(climbingBack) });
    }

    await this.#broadcastPresence(ws);
  }

  async #onSetProfile(
    ws: WebSocket,
    d: { name?: string; avatar?: string },
  ): Promise<void> {
    const id = this.#idOf(ws);
    if (!id) return;
    const players = await this.#players();
    const me = players.get(id);
    if (!me) return;

    const name = sanitiseName(d.name);
    const avatar = sanitiseAvatar(d.avatar);
    if (!name && !avatar) return;
    if (name) {
      me.named = me.named || name !== me.name;
      me.name = name;
    }
    if (avatar) me.avatar = avatar;

    await this.#savePlayers(players);
    await this.#broadcastPresence();
  }

  /**
   * The lobby's ready toggle. Deliberately unguarded against the host sending
   * one too — the host's flag simply is never read (`#onStart`'s gate below)
   * rather than being a message this handler has to reject.
   */
  async #onSetReady(ws: WebSocket, d: { ready: boolean }): Promise<void> {
    const id = this.#idOf(ws);
    if (!id) return;
    const players = await this.#players();
    const me = players.get(id);
    if (!me) return;

    me.ready = !!d.ready;

    await this.#savePlayers(players);
    await this.#broadcastPresence();
  }

  /**
   * The host's lobby panel, shared with the room. Only the host may set it and
   * the room does not interpret it — it only bounds it to a small plain object —
   * because what each game's panel means is that game's business.
   */
  async #onLobbyOptions(ws: WebSocket, options: unknown): Promise<void> {
    const id = this.#idOf(ws);
    const hostId = await this.ctx.storage.get<PlayerId>('hostId');
    if (!id || !hostId || id !== hostId) return;
    if (typeof options !== 'object' || options === null || Array.isArray(options)) return;
    if (JSON.stringify(options).length > LOBBY_OPTIONS_MAX_CHARS) return;
    await this.ctx.storage.put('lobbyOptions', options);
    await this.#broadcastPresence();
  }

  async #onGone(ws: WebSocket): Promise<void> {
    const id = this.#idOf(ws);
    if (!id) return;
    const players = await this.#players();
    const me = players.get(id);
    if (!me) return;

    // Another live socket may already hold this seat — either a refresh that
    // resumed before this one finished closing, or the duplicate-tab eviction
    // in #onJoin. Marking the player away here would undo a resume that has
    // already succeeded.
    const heldElsewhere = this.ctx
      .getWebSockets()
      .some((other) => other !== ws && this.#idOf(other) === id);
    if (heldElsewhere) return;

    // Not removed immediately: a phone that locked or switched network gets
    // RECONNECT_GRACE_MS to reclaim the same seat (docs/multiplayer.md §5).
    me.connected = false;
    me.goneAt = Date.now();

    await this.#savePlayers(players);
    // Bomb must react immediately — the bomb cannot sit on an empty seat. A
    // Spill player, by contrast, is only out once their seat is reaped, so a
    // refresh keeps their water (see the reaping loop in alarm()).
    await bombPlayerGone(this.#bombCtx(), id);
    // Grid Attack is two grids facing each other, so a phone leaving does not shrink the
    // game, it ends it — there is nobody left to attack or be attacked by.
    await onGridPlayerGone(this.#gridCtx(), id);
    await steadyPlayerGone(this.#steadyCtx(), id);
    await rushPlayerGone(this.#rushCtx(), id);
    // Tiles Surfer: same shape as Steady Hand's own lives — a phone gone is a
    // player out, immediately, not deferred to the reconnect grace window
    // (spec §7).
    await tilesPlayerGone(this.#tilesCtx(), id);
    // Gravity Shooter is the same shape as Grid Attack: two fixed seats, and a
    // phone leaving ends the match rather than shrinking it.
    await gravityPlayerGone(this.#gravityCtx(), id);
    // Asteroid Race freezes rather than eliminates: nobody was racing them
    // directly, and their lives are still theirs to come back to (spec §7).
    await asteroidPlayerGone(this.#asteroidCtx(), id);
    // Both colour games keep a departed player's total on the board — the run
    // is against the ladder or the room, not against them, so removing it would
    // rewrite a scoreboard other people are still comparing themselves to.
    await matchPlayerGone(this.#matchCtx(), id);
    await huntColorPlayerGone(this.#huntColorCtx(), id);
    await mathPlayerGone(this.#mathCtx(), id);
    await tiltPlayerGone(this.#tiltCtx(), id);
    await vortexPlayerGone(this.#vortexCtx(), id);
    await pongPlayerGone(this.#pongCtx(), id);
    await talePlayerGone(this.#taleCtx(), id);
    await screamPlayerGone(this.#screamCtx(), id);
    await darkPlayerGone(this.#darkCtx(), id);
    // Crowd Race freezes rather than eliminates too — nobody was racing them
    // directly, and it is their own street, unaffected by anyone leaving.
    await crowdPlayerGone(this.#crowdCtx(), id);
    // Rhino Spin keeps their count on the ladder — it is what they spun, and
    // a rejoin resumes from the referee's own best (spec §7).
    await rhinoPlayerGone(this.#rhinoCtx(), id);
    // Maximum Jump keeps their best too, and writes off the attempts they
    // had left so the room is not held open for jumps nobody will take.
    await jumpPlayerGone(this.#jumpCtx(), id);
    // Blink Tapper keeps a reported score; an unreported one stops holding the
    // round open (spec §7).
    await blinkPlayerGone(this.#blinkCtx(), id);
    // Double Fusion keeps their last board on the strip; it can still win.
    await mergePlayerGone(this.#mergeCtx(), id);
    // Tentacules frees their pegs at once; their best still counts.
    await tentPlayerGone(this.#tentCtx(), id);
    // Neon Fall is the same shape as Grid Attack: two fixed seats, and a phone
    // leaving means one of the roles is simply gone — there is no game left.
    await neonPlayerGone(this.#neonCtx(), id);
    await waterPlayerGone(this.#waterCtx());
    await fossilPlayerGone(this.#fossilCtx());
    await onChainPresence(this.#chainCtx());
    await onClimbPresence(this.#climbCtx());
    await onMazePresence(this.#mazeCtx());
    // No #ensureHost here: promoting the moment a socket drops is exactly
    // what stole the host role from anyone who refreshed. The alarm handles
    // it once HOST_GRACE_MS has passed.
    await this.#broadcastPresence();
    await this.#rearm(players);
  }

  /**
   * The host is a UI role only — the server owns round state — but it must
   * point at someone present, so a host leaving never stalls the room.
   *
   * Crucially it does **not** demote a host who has only just dropped: a page
   * refresh looks exactly like a disconnect, and promoting instantly would
   * hand the role to someone else every time the host reloaded. Within
   * HOST_GRACE_MS the role is held for them; the alarm promotes once that
   * expires.
   */
  async #ensureHost(players: Map<PlayerId, StoredPlayer>): Promise<void> {
    const current = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;
    const host = current ? players.get(current) : undefined;

    if (host?.connected) return;
    if (host && Date.now() - (host.goneAt ?? 0) < HOST_GRACE_MS) return;

    const next = [...players.values()].find((p) => p.connected)?.id ?? null;
    if (next === current) return;
    if (next) await this.ctx.storage.put('hostId', next);
    else await this.ctx.storage.delete('hostId');
  }

  /**
   * Next housekeeping moment: the earliest of any dropped player's seat
   * expiry and, if the host is among them, their (much shorter) host-role
   * expiry. Miss the host deadline and a genuinely departed host would hold
   * the role for the full minute. Infinity when everybody is present.
   */
  async #housekeepingDue(players?: Map<PlayerId, StoredPlayer>): Promise<number> {
    const map = players ?? (await this.#players());
    const hostId = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;
    let at = Infinity;

    for (const p of map.values()) {
      if (p.connected) continue;
      const goneAt = p.goneAt ?? 0;
      at = Math.min(at, goneAt + RECONNECT_GRACE_MS);
      if (p.id === hostId) at = Math.min(at, goneAt + HOST_GRACE_MS);
    }
    return at;
  }

  /** Earliest deadline any live game still owes an answer for. */
  async #gameDue(): Promise<number> {
    const duel = await this.#duel();
    if (duel?.phase === 'armed') return duel.fireAt + DUEL_TIMEOUT_MS;

    const bomb = await this.#bomb();
    if (bomb?.phase === 'running') return Math.min(bomb.fuseAt, bomb.endsAt);

    const steady = await this.#steady();
    if (steady?.phase === 'running') return steadyDeadline(steady);

    const rush = await this.#rush();
    if (rush?.phase === 'running') return rushDeadline(rush);

    const hunt = await this.#hunt();
    if (hunt?.phase === 'running') return huntDeadline(hunt);

    const spill = await this.#spill();
    if (spill?.phase === 'running') return spillDeadline(spill);

    const siege = await this.#siege();
    if (siege?.phase === 'running') return siegeDeadline(siege);

    const sling = await this.#sling();
    if (sling?.phase === 'running') return slingDeadline(sling);

    const grid = await this.#grid();
    if (grid && grid.phase !== 'done') return gridDeadline(grid);

    const squash = await this.#squash();
    if (squash?.phase === 'running') return squashDeadline(squash);
    const tttt = await this.#tttt();
    if (tttt && tttt.phase !== 'over') return ttttDeadline(tttt);
    const fighter = await this.#fighter();
    if (fighter && Number.isFinite(fighterDeadline(fighter))) return fighterDeadline(fighter);

    const neon = await this.#neon();
    if (neon?.phase === 'running') return neonDeadline(neon);

    const taptap = await this.#taptap();
    if (taptap?.phase === 'running') return taptapDeadline(taptap);

    const taps100 = await this.#taps100();
    if (taps100?.phase === 'running') return taps100Deadline(taps100);

    const ufoHunt = await this.#ufoHunt();
    if (ufoHunt?.phase === 'running') return ufoHuntDeadline(ufoHunt);

    const abducting = await this.#abduct();
    if (abducting && abducting.phase !== 'done') return abductDeadline(abducting);

    const surfing = await this.#tiles();
    if (surfing?.phase === 'running') return tilesDeadline(surfing);

    const shooting = await this.#gravity();
    if (shooting?.phase === 'running') return gravityDeadline(shooting);

    const racing = await this.#asteroid();
    if (racing?.phase === 'running') return asteroidDeadline(racing);

    const matching = await this.#colorMatch();
    if (matching && matching.phase !== 'done') return matchDeadline(matching);

    const hunting = await this.#colorHunt();
    if (hunting?.phase === 'hunt') return huntColorDeadline(hunting);

    const summing = await this.#math();
    if (summing && summing.phase !== 'done') return mathDeadline(summing);

    const tilting = await this.#tilt();
    if (tilting && tilting.phase !== 'done') return tiltDeadline(tilting);

    const swirling = await this.#vortex();
    if (swirling && swirling.phase !== 'done') return vortexDeadline(swirling);

    const ponging = await this.#pong();
    if (ponging && ponging.phase !== 'done') return pongDeadline(ponging);

    const popping = await this.#popcorn();
    if (popping && popping.phase !== 'done') return popcornDeadline(popping);
    const puffing = await this.#puff();
    if (puffing && puffing.phase !== 'done') return puffDeadline(puffing);
    const coring = await this.#core();
    if (coring && coring.phase !== 'done') return coreDeadline(coring);
    const bazaring = await this.#bazar();
    if (bazaring && bazaring.phase !== 'done') return bazarDeadline(bazaring);
    const orbiing = await this.#orbi();
    if (orbiing && orbiing.phase !== 'done') return orbiDeadline(orbiing);
    const swimming = await this.#water();
    if (swimming && swimming.phase !== 'done') return waterDeadline(swimming);
    const mazing = await this.#maze();
    if (mazing && mazing.phase !== 'done') return mazeDeadline(mazing);
    const chaining = await this.#chained();
    if (chaining && chaining.phase !== 'done') return chainDeadline(chaining);
    const duoing = await this.#climb();
    if (duoing && duoing.phase !== 'done') return climbDeadline(duoing);
    const fossilising = await this.#fossils();
    if (fossilising && fossilising.phase !== 'done') return fossilDeadline(fossilising);

    const orbiting = await this.#orbit();
    if (orbiting && orbiting.phase !== 'done') return orbitDeadline(orbiting);

    const clashing = await this.#tale();
    if (clashing && clashing.phase !== 'done') return taleDeadline(clashing);

    const beaching = await this.#beach();
    if (beaching && beaching.phase !== 'done') return beachDeadline(beaching);

    const screaming = await this.#scream();
    if (screaming && screaming.phase !== 'done') return screamDeadline(screaming);

    const inTheDark = await this.#dark();
    if (inTheDark && inTheDark.phase !== 'done') return darkDeadline(inTheDark);

    const crowding = await this.#crowd();
    if (crowding?.phase === 'running') return crowdDeadline(crowding);

    const spinning = await this.#rhino();
    if (spinning?.phase === 'spin') return rhinoDeadline(spinning);

    const jumping = await this.#jump();
    if (jumping?.phase === 'jumping') return jumpDeadline(jumping);

    const blinking = await this.#blink();
    if (blinking?.phase === 'playing') return blinkDeadline(blinking);

    const merging = await this.#merge();
    if (merging?.phase === 'playing') return mergeDeadline(merging);

    const climbingDeadline = await this.#tent();
    if (climbingDeadline?.phase === 'playing') return tentDeadline(climbingDeadline);

    const chase = await this.#catMouse();
    if (chase?.phase === 'running') return cmDeadline(chase);

    return Infinity;
  }

  /**
   * Point the one alarm slot at whichever deadline comes first. Every path that
   * changes a deadline ends here rather than calling setAlarm itself, which is
   * what keeps a landing drop from cancelling a seat reap and vice versa.
   */
  async #rearm(players?: Map<PlayerId, StoredPlayer>): Promise<void> {
    const at = Math.min(await this.#housekeepingDue(players), await this.#gameDue());
    if (!Number.isFinite(at)) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(at);
  }

  async #broadcastPresence(except?: WebSocket): Promise<void> {
    const room = await this.#snapshot();
    const msg: ServerMessage = { t: 'presence', s: this.#nextSeq(), d: room };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except) this.#send(ws, msg);
    }
  }

  async #snapshot(
    players?: Map<PlayerId, StoredPlayer>,
  ): Promise<RoomSnapshot> {
    const map = players ?? (await this.#players());
    const code = (await this.ctx.storage.get<string>('code')) ?? '';
    const hostId = (await this.ctx.storage.get<PlayerId>('hostId')) ?? null;
    const list: Player[] = [...map.values()].map(({ id, name, avatar, connected, ready }) => ({
      id,
      name,
      avatar,
      connected,
      ready,
    }));
    const options = await this.ctx.storage.get<unknown>('lobbyOptions');
    return options === undefined ? { code, players: list, hostId } : { code, players: list, hostId, options };
  }

  #idOf(ws: WebSocket): PlayerId | null {
    const a = ws.deserializeAttachment() as Attachment | null;
    return a?.playerId ?? null;
  }

  #send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already gone; webSocketClose will clean up.
    }
  }

  #allow(ws: WebSocket): boolean {
    const now = Date.now();
    const b = this.#buckets.get(ws);
    if (!b || now - b.windowStart >= RATE_LIMIT_WINDOW_MS) {
      this.#buckets.set(ws, { count: 1, windowStart: now });
      return true;
    }
    b.count += 1;
    return b.count <= RATE_LIMIT_MSGS;
  }

  async #players(): Promise<Map<PlayerId, StoredPlayer>> {
    const raw = (await this.ctx.storage.get<StoredPlayer[]>('players')) ?? [];
    return new Map(raw.map((p) => [p.id, p]));
  }

  async #savePlayers(players: Map<PlayerId, StoredPlayer>): Promise<void> {
    await this.ctx.storage.put('players', [...players.values()]);
  }
}

/** Player plus the drop timestamp, which never goes on the wire. */
/** `named`: they chose their name, rather than being dealt one. */
type StoredPlayer = Player & { goneAt?: number; named?: boolean };
