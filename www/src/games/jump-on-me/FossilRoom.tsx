import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { FOSSIL_MAX_PLAYERS, FOSSIL_MIN_PLAYERS, type FossilState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  JUMP,
  FOSSIL_ROUND_MS,
  POSES,
  SET_UNDER,
  TOWER_W,
  climb,
  floorOf,
  footOf,
  within,
  taken,
  trapAllowed,
  type Climber,
  type Floor,
  type Pose,
  type TowerChart,
} from '../../../../shared/fossils';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { Scoreboard } from '../../core/ui/Scoreboard';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { POSE_URL, draw } from './render';
import { boing, crunch, floorUp, hop, prepareSounds, stone as stoneSound } from './sfx';
import './jump-on-me.css';

/**
 * Jump on Me's room screen. Spec: docs/specs/games/jump-on-me.md §4
 *
 * This phone climbs its own climber over the floors it has been sent, and tells
 * the referee where it is, what it lands on and where it turns to stone.
 */

const POSE_TEXT: Record<Pose, { en: string; fr: string }> = {
  step: { en: 'Step', fr: 'Marche' },
  spring: { en: 'Springboard', fr: 'Ressort' },
  trap: { en: 'Trap', fr: 'Piège' },
};

/** What this phone knows of the tower and of the others, kept out of the renders. */
type World = { roundId: number; floors: Map<number, Floor>; others: Map<string, { x: number; y: number; tx: number; ty: number; falling: boolean; hit: number }> };
const newWorld = (roundId: number): World => ({ roundId, floors: new Map(), others: new Map() });

export function FossilRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <FossilRoomInner game={card} code={code} />}</RoomGate>;
}

function FossilRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<FossilState | null>(null);
  const [chart, setChart] = useState<TowerChart | null | undefined>(undefined);
  const world = useRef<World>(newWorld(-1));
  const meRef = useRef<string | undefined>(undefined);
  const onGame = useCallback((msg: ServerMessage) => {
    const w = world.current;
    if (msg.t === 'fossils') {
      if (msg.d.roundId !== w.roundId) world.current = newWorld(msg.d.roundId);
      setState(msg.d);
    }
    if (msg.t === 'fossil-map') setChart(msg.d.chart);
    if (msg.t === 'fossil-floors' && msg.d.roundId === w.roundId) for (const f of msg.d.floors) if ((w.floors.get(f.n)?.v ?? -1) <= f.v) w.floors.set(f.n, f);
    if (msg.t === 'fossil-at' && msg.d.roundId === w.roundId && msg.d.id !== meRef.current) {
      const o = w.others.get(msg.d.id);
      if (o && Math.abs(o.ty - msg.d.y) < 10) {
        // Their landings are not sent: a fall that turns into a climb is one.
        const falling = msg.d.y < o.ty;
        if (o.falling && !falling) o.hit = performance.now();
        [o.tx, o.ty, o.falling] = [msg.d.x, msg.d.y, falling];
      } else w.others.set(msg.d.id, { x: msg.d.x, y: msg.d.y, tx: msg.d.x, ty: msg.d.y, falling: false, hit: 0 });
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

  const inLobby = state === null;
  useEffect(() => {
    if (inLobby && myId !== undefined) clientRef.current?.send({ t: 'fossil-map', d: {} });
  }, [inLobby, myId]);

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'fossil', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [FOSSIL_MIN_PLAYERS, FOSSIL_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const left = Object.values(state.stones).reduce((a, b) => a + b, 0);
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={Object.keys(state.heights)
          .sort((a, b) => (state.heights[b] ?? 0) - (state.heights[a] ?? 0) || (state.reachedAt[a] ?? 0) - (state.reachedAt[b] ?? 0))
          .map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: `${Math.floor(state.heights[id] ?? 0)} m`, out: false }))}
        me={myId}
        winner={state.winner}
        note={left === 0 ? '' : text({ en: `Your room left ${left} fossil${left === 1 ? '' : 's'} on the world’s tower.`, fr: `Votre salle laisse ${left} fossile${left === 1 ? '' : 's'} sur la tour du monde.` })}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Tower
        key={state.roundId}
        card={card}
        state={state}
        me={myId}
        world={world}
        avatarOf={avatarOf}
        nameOf={nameOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(msg) => clientRef.current?.send(msg)}
      />
    );
  }

  const days = chart ? Math.max(1, Math.ceil((chart.ends - Date.now()) / 86_400_000)) : 0;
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
      extras={
        chart === undefined ? undefined : (
          <p class="fossil-chart">
            {chart === null
              ? text({ en: 'The shared tower is out of reach. You can still play.', fr: 'La tour partagée est injoignable. Vous pouvez jouer quand même.' })
              : text({
                  en: `This week’s tower: floor ${chart.top}, fossils ${chart.stones}. It crumbles in ${days} d.`,
                  fr: `La tour de la semaine : étage ${chart.top}, fossiles ${chart.stones}. Elle s’écroule dans ${days} j.`,
                })}
          </p>
        )
      }
    />
  );
}

type Sending = Parameters<NonNullable<ReturnType<typeof useGameRoom>['room']['client']>['send']>[0];
type TowerProps = {
  card: GameCard;
  state: FossilState;
  me: string;
  world: { current: World };
  avatarOf: (id: string) => string;
  nameOf: (id: string) => string;
  now: () => number;
  send: (msg: Sending) => void;
};

const SEND_MS = 200;
/** How long one watches oneself turn to stone before the next life. */
const SET_MS = 1000;
/** The climber is kept this far up the screen at most. */
const EYE = 0.5;
/** Ground shown under the start. */
const UNDER = 2;
/** The physics' own step, so that a slow phone climbs the same. */
const STEP = 1 / 120;

function Tower({ card, state, me, world, avatarOf, nameOf, now, send }: TowerProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [clock, setClock] = useState(now);
  const [caught, setCaught] = useState(false);
  const [noTrap, setNoTrap] = useState(true);
  const [touched, setTouched] = useState(false);
  /** The loop's own view of the props, which change under it. */
  const live = useRef({ state, now, send, avatarOf, nameOf, text });
  live.current = { state, now, send, avatarOf, nameOf, text };
  /** Where the thumb wants the climber: it moves as far as the thumb does. */
  const aim = useRef(TOWER_W / 2);
  const finger = useRef<{ id: number; x: number; from: number } | null>(null);
  const setNow = useRef<(pose: Pose) => void>(() => {});

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const foot = footOf(state.floor);
    const fresh = (): Climber => ({ x: TOWER_W / 2, y: foot, vy: JUMP });
    let mine = fresh();
    /** One step before `mine`: what is drawn is between the two. */
    let was = mine;
    let cam = foot - UNDER;
    /** Where this jump, and this life, went highest. */
    let apex = { x: mine.x, y: mine.y };
    let best = foot;
    let over: { at: number; lives: number } | null = null;
    let floor = state.floor;
    let sentAt = 0;
    let clockAt = 0;
    let lookedAt = 0;
    let owed = 0;
    let hit = 0;

    const between = (): { x: number; y: number } => {
      const k = Math.min(1, owed / STEP);
      return { x: was.x + (mine.x - was.x) * k, y: was.y + (mine.y - was.y) * k };
    };
    const end = (): void => {
      over = { at: performance.now(), lives: live.current.state.lives[me] ?? 0 };
      navigator.vibrate?.([50, 30, 80]);
    };
    const tell = (): void => {
      sentAt = performance.now();
      live.current.send({ t: 'fossil-at', d: { roundId: state.roundId, x: mine.x, y: mine.y } });
    };
    const alive = (): boolean => {
      const { state: s, now: time } = live.current;
      return !over && time() >= s.startsAt && time() < s.endsAt && (s.lives[me] ?? 0) > 0;
    };
    setNow.current = (pose) => {
      if (!alive() || mine.y < foot + SET_UNDER + 0.6) return;
      const y = mine.y - SET_UNDER;
      const x = within(mine.x, pose);
      const under = world.current.floors.get(floorOf(y));
      // A tap that would leave nothing costs nothing.
      if (under && (taken(under, x, y) || (pose === 'trap' && !trapAllowed(under, y)))) return;
      end();
      stoneSound();
      live.current.send({ t: 'fossil-set', d: { roundId: state.roundId, x: mine.x, y, pose } });
    };

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (!el || !g) return;
      const t = performance.now();
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const { state: s, now: time, send: say } = live.current;
      const w = world.current;
      const lives = s.lives[me] ?? 0;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const [cw, ch] = [el.clientWidth, el.clientHeight];
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) {
        el.width = Math.round(cw * dpr);
        el.height = Math.round(ch * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const high = (ch / cw) * TOWER_W;

      if (over && t - over.at > SET_MS && lives > 0 && (lives < over.lives || t - over.at > SET_MS * 2)) {
        over = null;
        mine = fresh();
        was = mine;
        apex = { x: mine.x, y: mine.y };
        cam = foot - UNDER;
        aim.current = mine.x;
        if (finger.current) finger.current.from = mine.x;
        setCaught(false);
      }
      if (alive()) {
        owed += dt;
        while (owed >= STEP && !over) {
          owed -= STEP;
          was = mine;
          const r = climb(mine, aim.current, STEP, w.floors.values());
          mine = r.c;
          if (mine.y > apex.y) apex = { x: mine.x, y: mine.y };
          if (!r.landing) continue;
          apex = { x: mine.x, y: mine.y };
          // Already giving in the frame that lands, or the head would hop before it sinks.
          hit = t - 16;
          if (r.landing.on === 'stone') {
            const { stone } = r.landing;
            const n = floorOf(stone.y);
            if (stone.pose === 'trap') {
              tell();
              say({ t: 'fossil-use', d: { roundId: s.roundId, floor: n, stone: stone.id, caught: true } });
              crunch();
              setCaught(true);
              end();
              continue;
            }
            if (stone.pose === 'spring') {
              tell();
              say({ t: 'fossil-use', d: { roundId: s.roundId, floor: n, stone: stone.id, caught: false } });
              boing();
              continue;
            }
          }
          hop();
          if (floorOf(mine.y) > floor) {
            floor = floorOf(mine.y);
            floorUp();
            navigator.vibrate?.([15, 25, 40]);
          }
        }
        best = Math.max(best, mine.y);
        cam = Math.max(cam, between().y - high * EYE);
        if (!over && mine.y < cam - 0.4) {
          // Out of sight: stone where this jump was highest.
          end();
          stoneSound();
          say({ t: 'fossil-set', d: { roundId: s.roundId, x: apex.x, y: apex.y - SET_UNDER, pose: 'step' } });
        } else if (!over && t - sentAt > SEND_MS) tell();
      } else {
        owed = 0;
        // Out of lives: up with whoever climbs highest.
        const top = Math.max(0, ...[...w.others].filter(([id]) => (s.lives[id] ?? 0) > 0).map(([, o]) => o.y));
        if (lives === 0 && !over && top > 0) cam += (Math.max(foot - UNDER, top - high * EYE) - cam) * Math.min(1, dt * 4);
      }

      if (t - clockAt > 150) {
        clockAt = t;
        setClock(time());
        const under = w.floors.get(floorOf(mine.y - SET_UNDER));
        setNoTrap(!under || !trapAllowed(under, mine.y - SET_UNDER));
      }
      const from = Math.max(s.floor, floorOf(cam));
      const missing = [from, from + 1].filter((n) => !w.floors.has(n));
      if (missing.length > 0 && t - lookedAt > 1500) {
        lookedAt = t;
        say({ t: 'fossil-look', d: { roundId: s.roundId, floors: missing } });
      }

      const headOf = (id: string, x: number, y: number, landed: number) => ({ x, y, avatar: live.current.avatarOf(id), name: live.current.nameOf(id), hit: landed });
      const others = [];
      for (const [id, o] of w.others) {
        o.x += (o.tx - o.x) * Math.min(1, dt * 12);
        o.y += (o.ty - o.y) * Math.min(1, dt * 12);
        if ((s.lives[id] ?? 0) > 0) others.push(headOf(id, o.x, o.y, o.hit));
      }
      const seen = between();
      draw(g, cw, ch, {
        floors: [...w.floors.values()],
        cam,
        me: me in s.lives && (lives > 0 || over) ? { ...headOf(me, seen.x, seen.y, hit), vy: mine.vy, set: over ? Math.min(1, (t - over.at) / 350) : 0 } : null,
        others,
        best,
        t,
        floorWord: live.current.text({ en: 'FLOOR', fr: 'ÉTAGE' }),
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const down = (e: PointerEvent): void => {
    e.preventDefault();
    if (finger.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    finger.current = { id: e.pointerId, x: e.clientX, from: aim.current };
    setTouched(true);
  };
  const move = (e: PointerEvent): void => {
    const f = finger.current;
    if (!f || f.id !== e.pointerId) return;
    const across = (e.currentTarget as HTMLElement).clientWidth;
    // Slightly more than the thumb's own travel: wall to wall without lifting it.
    const want = f.from + ((e.clientX - f.x) / across) * TOWER_W * 1.4;
    aim.current = Math.max(0, Math.min(TOWER_W, want));
    if (want !== aim.current) [f.x, f.from] = [e.clientX, aim.current];
  };
  const up = (e: PointerEvent): void => {
    if (finger.current?.id === e.pointerId) finger.current = null;
  };

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const secs = Math.max(0, Math.min(FOSSIL_ROUND_MS / 1000, Math.ceil((state.endsAt - clock) / 1000)));
  const lives = state.lives[me] ?? 0;
  const status = `⏱ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · 🏔 ${Math.floor(state.heights[me] ?? 0)} m · ${lives > 0 ? '❤️' : '🖤'} ${lives}`;
  const say =
    countdown > 0 ? null
    : !(me in state.lives) ? text({ en: 'You are in for the next round.', fr: 'Vous jouerez à la prochaine manche.' })
    : lives === 0 ? text({ en: 'Your fossils stay. Waiting for the others…', fr: 'Vos fossiles restent. En attente des autres…' })
    : caught ? text({ en: 'Caught by a trap!', fr: 'Pris au piège !' })
    : !touched ? text({ en: 'Slide to steer, tap a pose to turn to stone', fr: 'Glissez pour vous diriger, touchez une pose pour vous pétrifier' })
    : null;

  return (
    <div class="fossils" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={text({ en: status, fr: status })} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="fossils__stage">
        <canvas ref={canvas} class="fossils__tower" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} aria-label={text({ en: 'The tower. Slide to steer', fr: 'La tour. Glissez pour vous diriger' })} />
        {Object.keys(state.lives).length > 1 && (
          <Scoreboard rows={Object.keys(state.lives).map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: Math.floor(state.heights[id] ?? 0) }))} me={me} unit={text({ en: 'metres', fr: 'mètres' })} corner="top-left" />
        )}
        {say && <p class="fossils__say" role="status">{say}</p>}
        {countdown > 0 && <p class="fossils__countdown" aria-live="assertive">{countdown}</p>}
      </div>
      <div class="fossils__poses" role="group" aria-label={text({ en: 'Turn to stone', fr: 'Se pétrifier' })}>
        {POSES.map((pose) => (
          <button key={pose} type="button" class="fossils__pose" disabled={lives === 0 || countdown > 0 || (pose === 'trap' && noTrap)} onPointerDown={() => setNow.current(pose)} onClick={(e) => e.detail === 0 && setNow.current(pose)}>
            <img src={POSE_URL[pose]} alt="" draggable={false} />
            <span>{text(POSE_TEXT[pose])}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
