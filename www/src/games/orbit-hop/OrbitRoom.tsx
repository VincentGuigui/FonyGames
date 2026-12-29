import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { ORBIT_MAX_PLAYERS, ORBIT_MIN_PLAYERS, ORBIT_MODES, type OrbitMode, type OrbitState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  AUTOPILOT_HOPS,
  COURSES,
  FALL_HOPS,
  GRAPPLE_SPEED,
  HEAVY_MS,
  HEAVY_PULL,
  MILESTONE,
  MOON_MS,
  PORTAL_HOPS,
  ROCKET_HOPS,
  ROCKET_HOP_MS,
  SPIN_MS,
  advance,
  ballAt,
  buildChain,
  centreAt,
  flyOut,
  isBonus,
  launch,
  normaliseOrbitMode,
  planetOf,
  startBall,
  reshape,
  ASTEROID_MS,
  REGROW_MS,
  LIFT_MS,
  type Ball,
  type Chain,
  type Perk,
  type Planet,
} from '../../../../shared/orbitHop';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { draw } from './render';
import { caught, crash, lost, perkSound, prepareSounds, swallowed, tractor, weee } from './sfx';
import { PERK_LOOK } from './perks';
import './orbit-hop.css';

/**
 * Orbit Hop's room screen. Spec: docs/specs/games/orbit-hop.md §4
 *
 * The chain is built from the round's seed; this phone flies its own ball on
 * it against the room's clock and tells the referee each new height.
 */

loadAvatarColors();

type Options = { mode: OrbitMode };
const DEFAULT_OPTIONS: Options = { mode: 'classic' };
const normaliseOptions = (raw: unknown): Options => ({ mode: normaliseOrbitMode(raw) });

const MODE_TEXT: Record<OrbitMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  classic: { name: { en: 'Normal', fr: 'Normal' }, blurb: { en: '3 minutes to get as high as you can.', fr: '3 minutes pour aller le plus haut.' } },
  infinite: { name: { en: 'Infinite', fr: 'Infini' }, blurb: { en: 'An endless map. Beat the world record.', fr: 'Une carte sans fin. Battez le record mondial.' } },
};

function Options({ value, onChange, editable }: { value: Options; onChange: (o: Options) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="orbit-options" disabled={!editable}>
      <legend class="orbit-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {ORBIT_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value.mode === mode}
          class={`orbit-options__mode${value.mode === mode ? ' orbit-options__mode--on' : ''}`}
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

/** What a player holds or suffers: grapple charges, autopilot hops, and when each malus wears off (round ms). */
type Effects = {
  grapples: number;
  autopilot: number;
  spinUntil: number;
  heavyUntil: number;
  moonUntil: number;
  /** Gravity+: until when. */
  liftUntil: number;
  /** The asteroid on its way: the planet it will break, and when. */
  asteroid: { target: number; from: number; hitAt: number } | null;
  /** When the last asteroid struck, and where, for the debris. */
  impact: { at: number; x: number; y: number } | null;
  /** Planets an asteroid has broken, for this player, and when: each grows back after REGROW_MS. */
  broken: Map<number, number>;
};
const noEffects = (): Effects => ({ grapples: 0, autopilot: 0, spinUntil: 0, heavyUntil: 0, moonUntil: 0, liftUntil: 0, asteroid: null, impact: null, broken: new Map() });
/** How long a planet takes to grow back, once its time is up. */
const REGROW_ANIM_MS = 800;
/** The planets still broken at `ms`. */
const brokenAt = (f: Effects, ms: number): Set<number> => new Set([...f.broken].filter(([, at]) => ms - at < REGROW_MS).map(([n]) => n));
/** How long an asteroid's debris flies. */
const IMPACT_MS = 700;
/** A trip that ignores gravity: the rocket up the chain, or the grapple's beam. */
type Travel =
  | { kind: 'rocket'; from: number; to: number; start: number; x: number; y: number }
  | { kind: 'grapple'; from: number; target: number; x: number; y: number }
  /** The portal: the satellite scatters, the sky scrolls up to the far planet, it gathers again there. */
  | { kind: 'portal'; from: number; to: number; start: number; x: number; y: number };
/** The portal's three beats: scatter, scroll, gather. */
const PORTAL_OUT_MS = 900;
const PORTAL_SCROLL_MS = 3000;
const PORTAL_IN_MS = 600;
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** How long a bonus or malus is announced. */
const TOAST_MS = 1600;

/** The planet a grapple tap aims at: the nearest in reach of the tap, not the one the ball is on. */
function planetNear(chain: Chain, x: number, y: number, ms: number, not: number): number | null {
  let found: number | null = null;
  let bestD = Infinity;
  for (let i = 0; i < chain.length; i++) {
    const p = chain[i] as Planet;
    if (p.y < y - 0.5) continue;
    if (p.y > y + 0.5) break;
    if (i === not) continue;
    const c = centreAt(p, ms);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < Math.max(p.orbit * 1.4, 0.09) && d < bestD) {
      bestD = d;
      found = i;
    }
  }
  return found;
}

/** Points kept for the trail; the drawing trims it to its length on screen. */
const TRAIL = 120;
/** How long the red edge lasts after a miss. */
const FLASH_MS = 400;

export function OrbitRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <OrbitRoomInner game={card} code={code} />}</RoomGate>;
}

function OrbitRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<OrbitState | null>(null);
  /** The other players' balls, as last relayed: the sky flies them on. */
  const others = useRef(new Map<string, Ball>());
  /** Infinite: other rooms' players per planet, and the milestone tally. */
  const crowd = useRef(new Map<number, number>());
  const [milestones, setMilestones] = useState<[number, number][]>([]);
  const meRef = useRef<string | undefined>(undefined);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'orbit-hop') setState(msg.d);
    if (msg.t === 'orbit-ball' && msg.d.id !== meRef.current) others.current.set(msg.d.id, msg.d.ball);
    if (msg.t === 'orbit-crowd') {
      crowd.current = new Map(msg.d.crowd);
      setMilestones(msg.d.milestones);
    }
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  useEffect(() => prepareSounds(), []);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  meRef.current = myId;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const [options, setOptions] = useLobbyOptions<Options>(room, normaliseOptions, DEFAULT_OPTIONS);
  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'orbit', solo, orbit: { ...options } } });
  }, [solo, options]);
  const canStart = room.isHost && enoughToStart(room.connected, [ORBIT_MIN_PLAYERS, ORBIT_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = Object.keys(state.heights)
      .sort((a, b) => (state.heights[b] ?? 0) - (state.heights[a] ?? 0) || (state.reachedAt[a] ?? 0) - (state.reachedAt[b] ?? 0))
      .map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: text({ en: `planet ${state.heights[id] ?? 0}`, fr: `planète ${state.heights[id] ?? 0}` }), out: false }));
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={rows}
        me={myId}
        winner={state.winner}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Sky
        card={card}
        state={state}
        me={myId}
        avatarOf={avatarOf}
        others={others.current}
        crowd={crowd}
        milestones={milestones}
        now={() => clientRef.current?.now() ?? Date.now()}
        report={(height) => clientRef.current?.send({ t: 'orbit-height', d: { roundId: state.roundId, height } })}
        sendBall={(ball) => clientRef.current?.send({ t: 'orbit-ball', d: { roundId: state.roundId, ball } })}
      />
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
      canStart={canStart}
      startLabel={t.common.startRound}
      onStart={start}
      extras={<Options value={options} onChange={setOptions} editable={room.isHost} />}
    />
  );
}

type SkyProps = {
  card: GameCard;
  state: OrbitState;
  me: string;
  avatarOf: (id: string) => string;
  others: Map<string, Ball>;
  crowd: { current: Map<number, number> };
  milestones: [number, number][];
  now: () => number;
  report: (height: number) => void;
  sendBall: (ball: Ball) => void;
};

function Sky({ card, state, me, avatarOf, others, crowd, milestones, now, report, sendBall }: SkyProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const chain = useMemo(() => buildChain(state.seed, COURSES[state.mode]), [state.seed, state.mode]);
  const ball = useRef<Ball>(startBall());
  const trail = useRef<{ x: number; y: number }[]>([]);
  const camY = useRef(0);
  const viewH = useRef(2);
  const missedAt = useRef(-Infinity);
  const best = useRef(0);
  const [height, setHeight] = useState(0);
  const [clock, setClock] = useState(now());
  /* Bonuses and maluses (§2.3): what this player has used, holds, and suffers. */
  const used = useRef(new Set<number>());
  const fx = useRef<Effects>(noEffects());
  const travel = useRef<Travel | null>(null);
  /** The flight in the air was launched by the autopilot. */
  const autoFlight = useRef(false);
  const [toast, setToast] = useState<{ kind: Perk; at: number } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const nowRef = useRef(now);
  nowRef.current = now;
  const reportRef = useRef(report);
  reportRef.current = report;
  const sendRef = useRef(sendBall);
  sendRef.current = sendBall;
  const avatarRef = useRef(avatarOf);
  avatarRef.current = avatarOf;
  // Infinite: a line every MILESTONE planets, with how many have ever got there.
  const marks = useMemo(() => {
    if (state.mode !== 'infinite') return [];
    const tally = new Map(milestones);
    return Array.from({ length: Math.floor((chain.length - 1) / MILESTONE) }, (_, k) => {
      const level = (k + 1) * MILESTONE;
      const n = tally.get(level) ?? 0;
      return { level, label: text({ en: `🏁 ${level} · ${n} player${n === 1 ? '' : 's'}`, fr: `🏁 ${level} · ${n} joueur${n > 1 ? 's' : ''}` }) };
    });
  }, [state.mode, milestones, chain, text]);
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const avatar = avatarOf(me);
  const colour = colorFor(avatar) ?? card.accent;
  /** The chain with the extra-moon malus on: built once, the first time it is needed. */
  /** The map as this player sees it right now, rebuilt only when what shapes it changes. */
  const shaped = useRef<{ key: string; world: Chain } | null>(null);
  const chainAt = (ms: number): Chain => {
    const f = fx.current;
    const moon = ms < f.moonUntil;
    // Gravity+ follows the ball: always counted from the planet it is on.
    const lift = ms < f.liftUntil ? planetOf(ball.current) : null;
    const broken = brokenAt(f, ms);
    if (!moon && lift === null && broken.size === 0) return chain;
    const key = `${state.seed}|${moon}|${lift}|${[...broken].join(',')}`;
    if (shaped.current?.key !== key) shaped.current = { key, world: reshape(chain, { moon, broken, lift }) };
    return shaped.current.world;
  };

  // A fresh round, a fresh ball.
  useEffect(() => {
    ball.current = startBall();
    trail.current = [];
    camY.current = 0;
    best.current = 0;
    used.current = new Set();
    fx.current = noEffects();
    travel.current = null;
    others.clear();
    // Everyone starts on planet 0, the way this phone does.
    for (const id of Object.keys(stateRef.current.heights)) if (id !== me) others.set(id, startBall());
    setHeight(0);
  }, [state.roundId]);

  const live = (ms: number): boolean => ms >= 0 && ms < (stateRef.current.endsAt ?? Infinity) - stateRef.current.startsAt;

  const climbTo = (n: number): void => {
    if (n <= best.current) return;
    best.current = n;
    setHeight(n);
    reportRef.current(n);
  };

  /** Put the ball straight onto planet `n`'s orbit. */
  const placeAt = (n: number, ms: number, theta = -Math.PI / 2): void => {
    ball.current = { mode: 'orbit', planet: n, theta, dir: ball.current.dir, at: ms };
    trail.current = [];
    sendRef.current(ball.current);
  };

  /** The ball has reached planet `n`, by any means: score it, then its bonus or malus. */
  const arrive = (n: number, ms: number): void => {
    climbTo(n);
    const p = chain[n] as Planet;
    const byAutopilot = autoFlight.current;
    autoFlight.current = false;
    if (!p.perk || used.current.has(n)) return;
    used.current.add(n);
    const kind = p.perk;
    // An autopilot hop flies past the maluses on its way: used up, harmless.
    if (byAutopilot && !isBonus(kind)) return;
    setToast({ kind, at: ms });
    perkSound(isBonus(kind));
    const f = fx.current;
    const last = chain.length - 1;
    if (kind === 'grapple') f.grapples++;
    else if (kind === 'autopilot') f.autopilot += AUTOPILOT_HOPS;
    else if (kind === 'spin') f.spinUntil = ms + SPIN_MS;
    else if (kind === 'heavy') f.heavyUntil = ms + HEAVY_MS;
    else if (kind === 'moon') f.moonUntil = ms + MOON_MS;
    else if (kind === 'lift') f.liftUntil = ms + LIFT_MS;
    else if (kind === 'asteroid') f.asteroid = { target: n, from: ms, hitAt: ms + ASTEROID_MS };
    else if (kind === 'rocket') {
      const at = ballAt(chain, ball.current, ms);
      travel.current = { kind: 'rocket', from: n, to: Math.min(last, n + ROCKET_HOPS), start: ms, x: at.x, y: at.y };
    }
    else if (kind === 'portal') {
      const at = ballAt(chain, ball.current, ms);
      travel.current = { kind: 'portal', from: n, to: Math.min(last, n + PORTAL_HOPS), start: ms, ...at };
    } else if (kind === 'fall') placeAt(Math.max(0, n - FALL_HOPS), ms);
  };

  const letGo = (ms: number): void => {
    if (ball.current.mode !== 'orbit') return;
    ball.current = launch(chainAt(ms), ball.current, ms);
    sendRef.current(ball.current);
    weee();
  };

  const onDown = (e: PointerEvent): void => {
    e.preventDefault();
    const ms = nowRef.current() - stateRef.current.startsAt;
    if (!live(ms) || travel.current || ball.current.mode !== 'orbit') return;
    // Holding a grapple: a tap on a planet pulls the ball straight to it.
    if (fx.current.grapples > 0) {
      const el = e.currentTarget as HTMLCanvasElement;
      const box = el.getBoundingClientRect();
      const wx = (e.clientX - box.left) / box.width;
      const wy = camY.current + (box.height - (e.clientY - box.top)) / box.width;
      const target = planetNear(chain, wx, wy, ms, ball.current.planet);
      if (target !== null) {
        const from = ballAt(chain, ball.current, ms);
        fx.current.grapples--;
        travel.current = { kind: 'grapple', from: ball.current.planet, target, x: from.x, y: from.y };
        tractor();
        return;
      }
    }
    letGo(ms);
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const tNow = performance.now();
      const dt = Math.min(0.05, (tNow - last) / 1000);
      last = tNow;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      viewH.current = h / w;
      const ms = Math.max(0, nowRef.current() - stateRef.current.startsAt);
      setClock(nowRef.current());
      const f = fx.current;
      // The asteroid strikes: the planet breaks; still on it, the ball drops one planet.
      if (f.asteroid && ms >= f.asteroid.hitAt) {
        const target = f.asteroid.target;
        const c = centreAt(chain[target] as Planet, ms);
        f.asteroid = null;
        f.broken = new Map(f.broken).set(target, ms);
        f.impact = { at: ms, x: c.x, y: c.y };
        crash();
        if (ball.current.mode === 'orbit' && ball.current.planet === target && !travel.current) placeAt(Math.max(0, target - 1), ms);
      }
      // A ball on a broken planet (back from a loss, or dropped there) moves down to a whole one.
      const broken = brokenAt(f, ms);
      if (ball.current.mode !== 'fly' && broken.has(ball.current.planet) && !travel.current) {
        let n = ball.current.planet;
        while (n > 0 && broken.has(n)) n--;
        placeAt(n, ms);
      }
      const world = chainAt(ms);
      const pull = ms < f.heavyUntil ? HEAVY_PULL : 1;
      // Leaving the screen, any side, loses the flight.
      const view = { bottom: camY.current, top: camY.current + h / w };
      let beam: { x: number; y: number } | null = null;
      let burst: { x: number; y: number; k: number; out: boolean } | null = null;
      let hidden = false;
      /** Where the camera looks, when a trip says so rather than the ball's planet. */
      let focusY: number | null = null;

      const trip = travel.current;
      if (trip?.kind === 'rocket') {
        // Straight at the target planet, nothing in the way, landing on its orbit.
        const u = Math.min(1, (ms - trip.start) / ((trip.to - trip.from) * ROCKET_HOP_MS));
        const target = chain[trip.to] as Planet;
        const c = centreAt(target, ms);
        const t = smooth(u);
        const x = trip.x + (c.x - trip.x) * t;
        const y = trip.y + (c.y - target.orbit - trip.y) * t;
        if (u >= 1) {
          travel.current = null;
          placeAt(trip.to, ms);
          arrive(trip.to, ms);
        } else {
          // The camera climbs with it: it looks at whichever planet the rocket is level with.
          let level = trip.from;
          while (level < trip.to && (chain[level + 1] as Planet).y <= y) level++;
          ball.current = { mode: 'fly', from: level, x, y, vx: 0, vy: 0, at: ms, left: ms, dir: ball.current.dir };
        }
      } else if (trip?.kind === 'portal') {
        const t = ms - trip.start;
        const fromY = (chain[trip.from] as Planet).y;
        const to = chain[trip.to] as Planet;
        hidden = true;
        if (t < PORTAL_OUT_MS) {
          burst = { x: trip.x, y: trip.y, k: t / PORTAL_OUT_MS, out: true };
          focusY = fromY;
        } else if (t < PORTAL_OUT_MS + PORTAL_SCROLL_MS) {
          focusY = fromY + (to.y - fromY) * smooth((t - PORTAL_OUT_MS) / PORTAL_SCROLL_MS);
        } else if (t < PORTAL_OUT_MS + PORTAL_SCROLL_MS + PORTAL_IN_MS) {
          const c = centreAt(to, ms);
          burst = { x: c.x, y: c.y - to.orbit, k: (t - PORTAL_OUT_MS - PORTAL_SCROLL_MS) / PORTAL_IN_MS, out: false };
          focusY = to.y;
        } else {
          travel.current = null;
          hidden = false;
          placeAt(trip.to, ms);
          arrive(trip.to, ms);
        }
        if (travel.current) trail.current = [];
      } else if (trip?.kind === 'grapple') {
        // Reeled in along the beam: gravity, moons and holes ignored.
        const target = chain[trip.target] as Planet;
        const c = centreAt(target, ms);
        const dx = c.x - trip.x;
        const dy = c.y - trip.y;
        const d = Math.hypot(dx, dy);
        const go = Math.min(d, GRAPPLE_SPEED * dt);
        trip.x += (dx / (d || 1)) * go;
        trip.y += (dy / (d || 1)) * go;
        beam = c;
        if (d - go <= target.orbit) {
          travel.current = null;
          placeAt(trip.target, ms, Math.atan2(trip.y - c.y, trip.x - c.x));
          arrive(trip.target, ms);
        } else ball.current = { mode: 'fly', from: trip.from, x: trip.x, y: trip.y, vx: 0, vy: 0, at: ms, left: ms, dir: 1 };
      } else {
        // The spin malus: re-base the orbit so it turns twice as fast until it wears off.
        const b = ball.current;
        if (b.mode === 'orbit' && ms < f.spinUntil && b.fast !== f.spinUntil) {
          const p = ballAt(world, b, ms);
          const c = centreAt(world[b.planet] as Planet, ms);
          ball.current = { ...b, theta: Math.atan2(p.y - c.y, p.x - c.x), at: ms, fast: f.spinUntil };
          sendRef.current(ball.current);
        }
        // Autopilot: let go the moment a flight would land higher.
        const o = ball.current;
        if (f.autopilot > 0 && o.mode === 'orbit' && live(ms)) {
          const tryIt = flyOut(world, launch(world, o, ms), ms, view, pull);
          if (tryIt.caught && planetOf(tryIt.ball) > o.planet) {
            f.autopilot--;
            letGo(ms);
            autoFlight.current = true;
          }
        }
        const step = advance(world, ball.current, ms, view, pull);
        ball.current = step.ball;
        if (step.caught || step.lost) sendRef.current(step.ball);
        if (step.caught) {
          caught(planetOf(step.ball));
          if ('vibrate' in navigator) navigator.vibrate?.(15);
          arrive(planetOf(step.ball), ms);
        }
        if (step.lost) {
          missedAt.current = ms;
          autoFlight.current = false;
          if (step.cause === 'hole') swallowed();
          else lost();
          if ('vibrate' in navigator) navigator.vibrate?.([40, 40, 40]);
        }
      }

      if (ball.current.mode !== 'lost' && !hidden) {
        trail.current.push(ballAt(world, ball.current, ms));
        if (trail.current.length > TRAIL) trail.current.shift();
      } else trail.current = [];

      // The camera keeps the ball's planet low on the screen, gliding up as it climbs.
      const home = chain[planetOf(ball.current)] as Planet;
      const target = (focusY ?? home.y) - (h / w) * 0.22;
      // A portal's scroll is paced by the trip itself, not eased after it.
      camY.current = focusY !== null ? target : camY.current + (target - camY.current) * Math.min(1, dt * 3);

      // The others fly on from what they last sent, on the same clock.
      const flock: { x: number; y: number; avatar: string; colour: string }[] = [];
      for (const [id, b] of others) {
        const next = advance(chain, b, ms).ball;
        others.set(id, next);
        if (next.mode === 'lost') continue;
        const avatar = avatarRef.current(id);
        flock.push({ ...ballAt(chain, next, ms), avatar, colour: colorFor(avatar) ?? card.accent });
      }

      draw(ctx, w, h, {
        crowd: crowd.current,
        milestones: marksRef.current,
        others: flock,
        chain: world,
        used: used.current,
        beam,
        burst,
        hidden,
        asteroid: f.asteroid ? { target: f.asteroid.target, k: (ms - f.asteroid.from) / ASTEROID_MS } : null,
        regrow: new Map([...f.broken].filter(([, at]) => ms - at >= REGROW_MS && ms - at < REGROW_MS + REGROW_ANIM_MS).map(([n, at]) => [n, (ms - at - REGROW_MS) / REGROW_ANIM_MS])),
        impact: f.impact && ms - f.impact.at < IMPACT_MS ? { x: f.impact.x, y: f.impact.y, k: (ms - f.impact.at) / IMPACT_MS } : null,
        aiming: f.grapples > 0 && !travel.current,
        ball: ball.current,
        ms,
        camY: camY.current,
        trail: trail.current,
        colour,
        avatar,
        flash: Math.max(0, 1 - (ms - missedAt.current) / FLASH_MS),
        reduced,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [chain, colour, avatar, reduced, others, card.accent]);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  // Normal counts down; Infinite counts up.
  const secs = state.endsAt === null ? Math.max(0, Math.floor((clock - state.startsAt) / 1000)) : Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const shown = state.endsAt === null ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `${secs} s`;
  // The height bar: everyone's avatar at their height.
  const heights = { ...state.heights, [me]: Math.max(height, state.heights[me] ?? 0) };
  const top = Math.max(5, ...Object.values(heights)) + 2;
  // What this player holds or suffers right now, under the status bar.
  const msNow = clock - state.startsAt;
  const f = fx.current;
  const left = (until: number): number => Math.ceil((until - msNow) / 1000);
  const effects = [
    ...(f.grapples > 0 ? [`🪝 ×${f.grapples}`] : []),
    ...(f.autopilot > 0 ? [`🤖 ${f.autopilot}`] : []),
    ...(msNow < f.spinUntil ? [`🌪️ ${left(f.spinUntil)} s`] : []),
    ...(msNow < f.heavyUntil ? [`🧲 ${left(f.heavyUntil)} s`] : []),
    ...(msNow < f.moonUntil ? [`🌚 ${left(f.moonUntil)} s`] : []),
    ...(msNow < f.liftUntil ? [`💫 ${left(f.liftUntil)} s`] : []),
    ...(f.asteroid ? [`☄️ ${left(f.asteroid.hitAt)} s`] : []),
  ];
  const toastMs = toast ? msNow - toast.at : Infinity;

  return (
    <div class="orbit" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar
        status={text({ en: `⏱ ${shown} · 🪐 ${heights[me]}`, fr: `⏱ ${shown} · 🪐 ${heights[me]}` })}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        screen={card.screen}
      />
      <canvas ref={canvas} class="orbit__sky" onPointerDown={onDown} onContextMenu={(e) => e.preventDefault()} aria-label={text({ en: 'Tap to let go', fr: 'Touchez pour lâcher' })} />
      {state.mode !== 'infinite' && (
        <ol class="orbit__bar" aria-label={text({ en: 'Heights', fr: 'Hauteurs' })}>
          {Object.entries(heights).map(([id, n]) => (
            <li key={id} class={id === me ? 'orbit__mark orbit__mark--me' : 'orbit__mark'} style={{ bottom: `${(n / top) * 100}%` }}>
              <Avatars text={avatarOf(id)} />
              <span class="visually-hidden">{n}</span>
            </li>
          ))}
        </ol>
      )}
      {effects.length > 0 && <p class="orbit__perks">{effects.join(' · ')}</p>}
      {toast && toastMs < TOAST_MS && (
        <p key={toast.at} class={`orbit__toast${isBonus(toast.kind) ? '' : ' orbit__toast--bad'}`} aria-live="polite">
          {PERK_LOOK[toast.kind].emoji} {text(PERK_LOOK[toast.kind].name)}
          <small>{text(PERK_LOOK[toast.kind].hint)}</small>
        </p>
      )}
      {countdown > 0 && <p class="orbit__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}
