import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import {
  GRAVITY_MAX_HEALTH,
  GRAVITY_MAX_PLAYERS,
  GRAVITY_MIN_PLAYERS,
  type ServerMessage,
} from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { useGameRoom } from '../../core/room/useRoom';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { useSoloTesting } from '../../core/useSolo';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { GRAVITY_MODES, normaliseGravityMode, type GravityMode } from '../../../../shared/gravityFlight';
import {
  GravityGame,
  GRAVITY_EXPLOSION_GIF_MS,
  GRAVITY_IMPACT_GIF_MS,
  aimFromFinger,
  shipPosition,
  viewTransform,
  type Seat,
} from './game';
import { GravityCanvas, type DyingShip, type FlightEnd } from './GravityCanvas';
import impactMissileGif from './art/impact_missile.gif?url&no-inline';
import explosionGif from './art/explosion.gif?url&no-inline';
import './gravity-shooter.css';

/**
 * Gravity Shooter's room screen. Spec: docs/specs/games/gravity-shooter.md
 *
 * The lobby is the shared template. The round screen has no `Scoreboard` —
 * there is no score, just each ship's own health bar (spec §4) — and its own
 * GIF burst overlay follows UFO Hunt's exact pattern (`UfoRoom.tsx`'s
 * `addBurst`): triggered once, positioned once, removed by a timeout.
 */
export function GravityRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <GravityRoomInner game={card} code={code} />}</RoomGate>;
}

type Options = { mode: GravityMode };
const DEFAULT_OPTIONS: Options = { mode: 'together' };
const normaliseOptions = (raw: unknown): Options => ({ mode: normaliseGravityMode(raw) });

const MODE_TEXT: Record<GravityMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  together: {
    name: { en: 'Both at once', fr: 'Simultané' },
    blurb: { en: 'Fire at will. Missiles that meet blow each other up.', fr: 'Tirez quand vous voulez. Deux missiles qui se croisent explosent.' },
  },
  turns: {
    name: { en: 'Turn by turn', fr: 'Chacun son tour' },
    blurb: { en: 'One shot each, one after the other.', fr: 'Un tir chacun, l’un après l’autre.' },
  },
};

function Options({ value, onChange, editable }: { value: Options; onChange: (o: Options) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="gravity-options" disabled={!editable}>
      <legend class="gravity-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {GRAVITY_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value.mode === mode}
          class={`gravity-options__mode${value.mode === mode ? ' gravity-options__mode--on' : ''}`}
          disabled={!editable}
          onClick={() => onChange({ mode })}
        >
          <b>{text(MODE_TEXT[mode].name)}</b>
          <span>{text(MODE_TEXT[mode].blurb)}</span>
        </button>
      ))}
      {!editable && <p class="howto__aside">{text({ en: 'The host picks the mode.', fr: 'L’hôte choisit le mode.' })}</p>}
    </fieldset>
  );
}

type Burst = { id: number; kind: 'missile' | 'explosion'; x: number; y: number };

/** Each burst stays up for exactly as long as its own GIF runs — the real
 *  durations, measured off the files (`game.ts`), not padded guesses. */
const BURST_MS: Record<Burst['kind'], number> = { missile: GRAVITY_IMPACT_GIF_MS, explosion: GRAVITY_EXPLOSION_GIF_MS };
/** How often my aim goes to the other phone while I drag: five times a second. */
const AIM_SEND_MS = 200;
const BURST_ART: Record<Burst['kind'], string> = { missile: impactMissileGif, explosion: explosionGif };

function GravityRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [, redraw] = useState(0);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const burstId = useRef(0);

  const gameRef = useRef<GravityGame | null>(null);
  if (!gameRef.current) gameRef.current = new GravityGame();
  const game = gameRef.current;

  /*
   * The referee's own health, held back from the screen until the shot that
   * changed it has actually been watched — the referee decides a hit (and
   * broadcasts the new health) the instant a `gravity-shot` arrives, seconds
   * before the missile's own flight finishes animating on either phone. Read
   * straight from `state.health`, the bar would give the result away mid-flight.
   * Reset only when a fresh match starts; every hit taken within one is
   * revealed by `onFlightEnd` below, exactly when the flight is done.
   *
   * Indexed by seat, not player id — solo mode puts the same player in both
   * seats (see shared/protocol.ts's own `GravityShooterState` docblock).
   */
  const [displayedHealth, setDisplayedHealth] = useState<[number, number]>([GRAVITY_MAX_HEALTH, GRAVITY_MAX_HEALTH]);
  /** The match-ending GIF sequence is still playing — see `onFlightEnd`. */
  const [finaleRunning, setFinaleRunning] = useState(false);
  const [dying, setDying] = useState<DyingShip | null>(null);
  /** The last timed-out turn this phone has already reacted to, so a re-sent
   *  frame does not blow the same ship up twice. */
  const blownUpAt = useRef(-1);

  const addBurst = useCallback((kind: Burst['kind'], pos: { x: number; y: number }): void => {
    const id = ++burstId.current;
    setBursts((prev) => [...prev, { id, kind, x: Math.min(1, Math.max(0, pos.x)), y: Math.min(1, Math.max(0, pos.y)) }]);
    setTimeout(() => setBursts((prev) => prev.filter((b) => b.id !== id)), BURST_MS[kind]);
  }, []);

  /** The other player's missile while they aim: its angle, and when it last moved. */
  const theirAim = useRef<{ angle: number; at: number } | null>(null);

  const onGame = useCallback(
    (msg: ServerMessage) => {
      if (msg.t === 'gravity-aim') {
        if (game.state?.volley ? !game.state.solo && msg.d.id !== game.me : !game.isMyTurn) theirAim.current = { angle: msg.d.angle, at: performance.now() };
        return;
      }
      if (msg.t === 'gravity' && !msg.d.volley) theirAim.current = null;
      const before = game.state;
      game.apply(msg);
      if (msg.t === 'gravity' && msg.d.volley && before?.roundId === msg.d.roundId && before.volley) {
        const view = game.mySeat ?? 0;
        for (const seat of [0, 1] as const) {
          if (msg.d.volley.fizzles[seat] > before.volley.fizzles[seat]) addBurst('missile', viewTransform(view, shipPosition(seat)));
        }
        // A match won by a missile, not by the other leaving, ends on the ship going up.
        if (msg.d.phase === 'done' && before.phase === 'running' && msg.d.winner !== null) {
          const loser: Seat = msg.d.winner === 0 ? 1 : 0;
          if (msg.d.health[loser] <= 0) {
            setFinaleRunning(true);
            setTimeout(() => {
              addBurst('explosion', viewTransform(view, shipPosition(loser)));
              setDying({ seat: loser, startedAt: performance.now() });
            }, GRAVITY_IMPACT_GIF_MS);
            setTimeout(() => setFinaleRunning(false), GRAVITY_IMPACT_GIF_MS + GRAVITY_EXPLOSION_GIF_MS);
          }
        }
      }
      /**
       * A turn that ran out the shot clock (spec §2.4): the referee marks it
       * with a zero-strength `lastShot` and takes health off the SHOOTER. There
       * is no flight to watch, so unlike a real shot there is nothing to hold
       * the news back for — the blast goes off on their own ship right now, and
       * the bar follows it immediately rather than waiting for an
       * `onFlightEnd` that will never come.
       */
      if (msg.t === 'gravity' && msg.d.lastShot?.timedOut && msg.d.shots !== blownUpAt.current) {
        blownUpAt.current = msg.d.shots;
        const victim = msg.d.lastShot.shooter;
        const at = viewTransform(game.mySeat ?? 0, shipPosition(victim));
        addBurst('missile', at);
        setDisplayedHealth(msg.d.health);
        // A shot clock that ends the match earns the same send-off a winning
        // shot gets, rather than cutting straight to the results panel.
        if (msg.d.phase === 'done') {
          setFinaleRunning(true);
          setTimeout(() => {
            addBurst('explosion', at);
            setDying({ seat: victim, startedAt: performance.now() });
          }, GRAVITY_IMPACT_GIF_MS);
          setTimeout(() => setFinaleRunning(false), GRAVITY_IMPACT_GIF_MS + GRAVITY_EXPLOSION_GIF_MS);
        }
      }
      redraw((n) => n + 1);
    },
    [game, addBurst],
  );

  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const client = room.client;
  const myId = room.me?.id;
  const roundId = game.state?.roundId;

  useEffect(() => {
    if (client && myId) game.identify(myId, () => client.now());
  }, [game, client, myId]);

  // While I aim, my missile's angle goes out five times a second, for the other to watch it turn.
  useEffect(() => {
    let sent: number | null = null;
    const id = window.setInterval(() => {
      const aim = game.aim;
      const s = game.state;
      if (!aim || !s || !game.canAim) {
        sent = null;
        return;
      }
      const { angle } = aimFromFinger(aim.x, aim.y);
      if (sent !== null && Math.abs(angle - sent) < 0.01) return;
      sent = angle;
      client?.send({ t: 'gravity-aim', d: { roundId: s.roundId, angle } });
    }, AIM_SEND_MS);
    return () => clearInterval(id);
  }, [game, client]);

  useEffect(() => {
    if (game.state) setDisplayedHealth(game.state.health);
    // A fresh match starts with nothing exploding and both ships intact.
    setFinaleRunning(false);
    setDying(null);
  }, [game, roundId]);

  const onFlightEnd = useCallback(
    (end: FlightEnd) => {
      // A shot swallowed by a planet gets the same impact GIF a ship hit
      // does, played where it was actually absorbed — a miss is still a
      // collision, just not with the ship it was aimed at.
      if (end.planetImpact) addBurst('missile', end.planetImpact);
      if (end.crash) addBurst('explosion', end.local);
      // Both at once, the referee's word carries the health and the match's end by itself.
      if (game.state?.volley) {
        if (end.hit) addBurst('missile', end.contact);
        return;
      }
      if (end.hit) {
        // `end.contact` — where the flight actually met the hull. Not
        // `end.local` (the simulation stops a hit radius out, floating above
        // the ship) and not `end.target` either (the ship's centre, which is
        // where the ship's own explosion belongs, not the missile's impact).
        addBurst('missile', end.contact);
        // The referee's own broadcast — which decides `phase`/`winner` — arrives
        // well before the flight animation finishes, so by the time the flight
        // ends `game.state` already knows whether this was the killing blow
        // (spec §4).
        const finished = game.state;
        if (finished?.phase === 'done' && finished.winner !== null) {
          /**
           * The match-ending sequence, played out in full before the result
           * panel appears (spec §4): the missile's own impact GIF where it
           * landed, then — once that has actually finished, not 200ms in — an
           * explosion centred on the ship that was destroyed, which fades out
           * underneath it. `finaleRunning` is what holds the results screen
           * back for the whole span; without it the panel replaced the board
           * the frame the flight ended, cutting both GIFs off.
           */
          const loser: Seat = finished.winner === 0 ? 1 : 0;
          setFinaleRunning(true);
          setTimeout(() => {
            addBurst('explosion', end.target);
            setDying({ seat: loser, startedAt: performance.now() });
          }, GRAVITY_IMPACT_GIF_MS);
          setTimeout(() => setFinaleRunning(false), GRAVITY_IMPACT_GIF_MS + GRAVITY_EXPLOSION_GIF_MS);
        }
      }
      // The flight this phone has been watching is over — only now does the
      // outcome it decided become visible.
      if (game.state) setDisplayedHealth(game.state.health);
    },
    [game, addBurst],
  );

  const onShoot = useCallback(
    (payload: { roundId: number; angle: number; strength: number; hit: boolean; self: boolean; flightMs: number }) => {
      client?.send({ t: 'gravity-shot', d: payload });
      redraw((n) => n + 1);
    },
    [client],
  );

  const [options, setOptions] = useLobbyOptions<Options>(room, normaliseOptions, DEFAULT_OPTIONS);
  const start = (): void => client?.send({ t: 'start', d: { mode: 'gravity', solo, gravity: { ...options } } });

  const state = game.state;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  // A match-ending shot still has to be watched: the referee decides `phase:
  // 'done'` the instant the shot lands, but the missile carrying that news is
  // still flying (or the impact GIF is still playing) on this phone. Cutting
  // straight to the results screen would skip the very shot that won it.
  const stillAnimating = game.activeShot !== null || finaleRunning;

  if (state && state.phase === 'done' && !stillAnimating) {
    return (
      <GameOverScreen
        room={room}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={state.seats.map((id, seat) => ({
          id,
          avatar: avatarOf(id),
          name: nameOf(id),
          value: seat === state.winner ? t.common.win : t.common.lose,
        }))}
        me={myId}
        winner={state.winner !== null ? state.seats[state.winner] : null}
        onAgain={start}
        canAct={room.isHost && enoughToStart(room.connected, [GRAVITY_MIN_PLAYERS, GRAVITY_MAX_PLAYERS], solo)}
      />
    );
  }

  if (state && (state.phase === 'running' || stillAnimating)) {
    const mySeat = game.mySeat;
    const health = state.volley ? state.health : displayedHealth;
    const myHealth = mySeat !== null ? health[mySeat] : 0;
    const otherSeatIndex = mySeat === 0 ? 1 : 0;
    const opponentHealth = mySeat !== null ? health[otherSeatIndex] : 0;
    const isMyTurn = game.isMyTurn;
    const turnName = nameOf(state.seats[state.turn] ?? '');

    return (
      <div class="gravity" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
        <StatusBar
          status={
            state.phase === 'done'
              ? text({ en: 'That was the winning shot…', fr: 'Voici le tir décisif…' })
              : state.volley
                ? state.volley.moving
                  ? text({ en: 'Hit! The planets are about to move…', fr: 'Touché ! Les planètes vont bouger…' })
                  : mySeat !== null && state.volley.flights[mySeat]
                    ? text({ en: 'Missile away! Line up the next one', fr: 'Missile lancé ! Préparez le suivant' })
                    : text({ en: 'Fire!', fr: 'Tirez !' })
              : isMyTurn
                ? text({ en: 'Your turn', fr: 'À vous' })
                : text({ en: `${turnName}’s turn`, fr: `Au tour de ${turnName}` })
          }
          title={card.title}
          concept={card.concept}
          rules={card.rules}
        />
        <HealthBar health={opponentHealth} mirrored label={text({ en: 'Their health', fr: 'Vie adverse' })} />
        <div class="gravity__board">
          <GravityCanvas
            game={game}
            onFlightEnd={onFlightEnd}
            onShoot={onShoot}
            dying={dying}
            seatAvatars={[avatarOf(state.seats[0]), avatarOf(state.seats[1])]}
            theirAim={() => theirAim.current}
          />
          {bursts.map((b) => (
            <img
              key={b.id}
              src={BURST_ART[b.kind]}
              class={`gravity__gifburst gravity__gifburst--${b.kind}`}
              style={{ left: `${(b.x * 100).toFixed(2)}%`, top: `${(b.y * 100).toFixed(2)}%` }}
              alt=""
            />
          ))}
        </div>
        <HealthBar health={myHealth} label={text({ en: 'Your health', fr: 'Votre vie' })} />
      </div>
    );
  }

  return (
    <GameLobby
      card={card}
      code={code}
      joinUrl={joinUrl}
      room={room}
      copied={copied}
      showQr={showQr}
      onShare={share}
      onToggleQr={toggleQr}
      canStart={room.isHost && enoughToStart(room.connected, [GRAVITY_MIN_PLAYERS, GRAVITY_MAX_PLAYERS], solo)}
      startLabel={state ? t.common.playAgain : t.common.startRound}
      onStart={start}
      extras={<Options value={options} onChange={setOptions} editable={room.isHost} />}
    />
  );
}

/**
 * One ship's own health bar — the same `role="meter"` idiom UFO Hunt's shared
 * saucer health uses (`UfoScreen.tsx`'s `.ufohunt__health`), one per ship
 * instead of one shared bar. `mirrored` fills right-to-left, so the two bars
 * empty toward each other the way the two ships face each other on the board.
 */
function HealthBar({ health, mirrored = false, label }: { health: number; mirrored?: boolean; label: string }): JSX.Element {
  const pct = Math.max(0, Math.min(1, health / GRAVITY_MAX_HEALTH));
  return (
    <div
      class={`gravity__health${mirrored ? ' gravity__health--them' : ' gravity__health--me'}`}
      role="meter"
      aria-valuenow={Math.round(pct * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div class="gravity__health-fill" style={{ width: `${(pct * 100).toFixed(1)}%` }} />
    </div>
  );
}
