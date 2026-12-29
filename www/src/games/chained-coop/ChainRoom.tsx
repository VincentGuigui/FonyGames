import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { CHAIN_LOOSE, CHAIN_MAX_PLAYERS, CHAIN_MIN_PLAYERS, type ChainState, type ChainThings, type LooseCoin, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { BONUS_TICKS, CRUISE, FLIGHT_FLOOR, HZ, STILL, TALL, WIDE, arrived, flyerOf, looksOf, mapOf, type Map2, type Stick } from '../../../../shared/chained';
import { useGameRoom } from '../../core/room/useRoom';
import { useGameOrientation } from '../../core/screen';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { predict, type Prediction } from './predict';
import { COIN_URL, VIEW_H, draw, type Pop } from './render';
import * as sfx from './sfx';
import './chained-coop.css';

/**
 * Chained Coop's room screen. Spec: docs/specs/games/chained-coop.md §4
 *
 * The referee runs the world; this phone sends its stick and its two buttons, and
 * draws the same world a little ahead (`predict.ts`).
 */

/** The round as this phone knows it, kept out of the renders. */
type World = {
  roundId: number;
  map: Map2;
  run: Prediction;
  me: number;
  gone: Set<number>;
  prizes: Set<number>;
  loose: Map<number, LooseCoin>;
  flying: { x: number; y: number; who: number; at: number }[];
  pops: Pop[];
  /** Coins this phone has seen itself take, before the referee says so. */
  mine: Map<number, number>;
  cam: { x: number; y: number } | null;
  /** How big each is drawn, and how far above their feet's place; eased. */
  looks: { size: number; lift: number }[];
  flyer: number;
};

export function ChainRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <ChainRoomInner game={card} code={code} />}</RoomGate>;
}

function ChainRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<ChainState | null>(null);
  const [said, setSaid] = useState<{ what: 'fell' | 'stuck'; at: number } | null>(null);
  const world = useRef<World | null>(null);
  const meRef = useRef<string | undefined>(undefined);

  const things = (w: World, d: ChainThings): void => {
    const at = performance.now();
    for (const [id, who] of d.got) {
      const c = id < CHAIN_LOOSE ? w.map.coins[id] : w.loose.get(id);
      if (c && !w.mine.has(id)) w.flying.push({ x: c.x, y: c.y, who, at });
      if (who === w.me && !w.mine.has(id)) sfx.coin();
      if (id < CHAIN_LOOSE) w.gone.add(id);
      w.loose.delete(id);
    }
    for (const c of d.loose) w.loose.set(c.id, c);
    for (const [k, who] of d.prizes) {
      w.prizes.add(k);
      const p = w.map.prizes[k];
      if (p) w.pops.push({ x: p.x, y: p.y, at, colour: '#F8F8F8' });
      if (who === w.me) sfx.bonus();
    }
    for (const [who, done] of d.boom) {
      const b = w.run.bodies()[who];
      if (done && b) w.pops.push({ x: b.px, y: b.py + 0.5, at, colour: '#F85030' });
      if (who !== w.me) continue;
      if (done) sfx.boom();
      else {
        sfx.no();
        setSaid({ what: 'stuck', at });
      }
    }
    if (d.fell) {
      sfx.lost();
      navigator.vibrate?.([60, 40, 90]);
      setSaid({ what: 'fell', at });
    }
  };

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'chained') {
      const map = world.current?.roundId === msg.d.roundId ? world.current.map : mapOf(msg.d.seed);
      const me = msg.d.ids.indexOf(meRef.current ?? '');
      world.current = {
        roundId: msg.d.roundId, map, me, run: predict(map, msg.d, me), gone: new Set(msg.d.taken), prizes: new Set(msg.d.prizes),
        loose: new Map(msg.d.loose.map((c) => [c.id, c])), flying: [], pops: [], mine: new Map(), looks: [], flyer: -1, cam: world.current?.roundId === msg.d.roundId ? world.current.cam : null,
      };
      if (msg.d.phase === 'done' && arrived(map, msg.d)) sfx.home();
      setState(msg.d);
      return;
    }
    const w = world.current;
    if (!w) return;
    if (msg.t === 'chain-bodies' && msg.d.roundId === w.roundId) w.run.hear(msg.d);
    if (msg.t === 'chain-things' && msg.d.roundId === w.roundId) things(w, msg.d);
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  useEffect(() => sfx.prepareSounds(), []);
  useGameOrientation(card.screen?.orientation, state !== null);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  meRef.current = myId;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'chain', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [CHAIN_MIN_PLAYERS, CHAIN_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rich = state.ids.map((id, i) => ({ id, coins: state.bodies[i]?.coins ?? 0 })).sort((a, b) => b.coins - a.coins);
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={rich.map(({ id, coins }) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: `${coins} 🪙` }))}
        me={myId}
        winner={null}
        headline={arrived(mapOf(state.seed), state) ? text({ en: 'Everybody made it!', fr: 'Tout le monde est arrivé !' }) : text({ en: 'Round over', fr: 'Fin de la partie' })}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Board
        key={state.roundId}
        card={card}
        state={state}
        world={world}
        said={said}
        avatarOf={avatarOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(msg) => clientRef.current?.send(msg)}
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
      extras={<p class="chain-turn">{text({ en: 'Played with the phone on its side.', fr: 'Se joue avec le téléphone à l’horizontale.' })}</p>}
    />
  );
}

type Sending = Parameters<NonNullable<ReturnType<typeof useGameRoom>['room']['client']>['send']>[0];
type BoardProps = {
  card: GameCard;
  state: ChainState;
  world: { current: World | null };
  said: { what: 'fell' | 'stuck'; at: number } | null;
  avatarOf: (id: string) => string;
  now: () => number;
  send: (msg: Sending) => void;
};

/** How far the thumb goes before it steers, and before it jumps, in CSS pixels. */
const SIDE = 13;
const UP = 20;
/** The stick follows a thumb that goes further than this. */
const LEASH = 46;
/** A stick is told at most this often: the room refuses a flood. */
const TELL_MS = 60;
const EMPTY_MS = 85;

function Board({ card, state, world, said, avatarOf, now, send }: BoardProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState(now);
  const [left, setLeft] = useState(0);
  const [coins, setCoins] = useState(0);
  const [touched, setTouched] = useState(false);
  /** Just got a balloon. */
  const [aloft, setAloft] = useState(false);
  const live = useRef({ state, now, send, avatarOf });
  live.current = { state, now, send, avatarOf };
  const stick = useRef<Stick>(STILL);
  const thumb = useRef<{ id: number; x: number; y: number } | null>(null);
  const emptied = useRef(0);
  const playing = world.current !== null && world.current.me >= 0;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let clockAt = 0;
    let toldAt = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const g = el?.getContext('2d');
      const w = world.current;
      if (!el || !g || !w) return;
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const { state: s, now: time, send: say, avatarOf: face } = live.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const [cw, ch] = [el.clientWidth, el.clientHeight];
      if (cw === 0 || ch === 0) return;
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) {
        el.width = Math.round(cw * dpr);
        el.height = Math.round(ch * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (w.me >= 0 && t - toldAt > TELL_MS && time() >= s.startsAt) {
        const tick = w.run.steer({ ...stick.current });
        if (tick !== null) {
          toldAt = t;
          say({ t: 'chain-stick', d: { roundId: s.roundId, tick, ...stick.current } });
        }
      }
      for (const e of w.run.frame(time(), s.startsAt, dt)) {
        if (e.what === 'lost' || e.who !== w.me) continue;
        if (e.what === 'jump') sfx.jump();
        if (e.what === 'spring') sfx.spring();
        if (e.what === 'spike') {
          sfx.ouch();
          navigator.vibrate?.([30, 20, 50]);
        }
      }
      const bodies = w.run.bodies();
      const me = bodies[w.me];
      if (me) {
        // A coin one runs through goes at once; it is the referee who counts it.
        const near = (x: number, y: number): boolean => Math.abs(x - me.px) < WIDE / 2 + 0.3 && Math.abs(y - (me.py + TALL / 2)) < TALL / 2 + 0.3;
        w.map.coins.forEach((c, k) => {
          if (w.gone.has(k) || !near(c.x, c.y)) return;
          w.gone.add(k);
          w.mine.set(k, t);
          sfx.coin();
        });
      }
      for (const [k, at] of w.mine) if (t - at > 1500) w.mine.delete(k);
      w.flying = w.flying.filter((c) => t - c.at < 170);
      w.pops = w.pops.filter((p) => t - p.at < 350);

      // One's own avatar, or the first in line for whoever watches.
      const flyer = flyerOf(bodies);
      if (flyer >= 0 && w.flyer < 0) {
        sfx.fly();
        navigator.vibrate?.(60);
      }
      w.flyer = flyer;
      const eye = bodies[flyer] ?? me ?? bodies[0];
      if (eye) {
        const wide = (cw / ch) * VIEW_H;
        const want = { x: Math.max(wide / 2 - 1.5, Math.min(w.map.exit + 9 - wide / 2, eye.px + 1.5)), y: Math.max(-5, Math.min(9, eye.py - VIEW_H * 0.42)) };
        // Down again with them at the end.
        if (flyer >= 0 && eye.py > CRUISE - 1.2) want.y = FLIGHT_FLOOR;
        // Room for those behind.
        if (flyer >= 0) want.x = Math.max(wide / 2 - 1.5, eye.px - wide * 0.15);
        if (!w.cam || Math.abs(want.x - w.cam.x) > 25) w.cam = want;
        w.cam.x += (want.x - w.cam.x) * Math.min(1, dt * 7);
        w.cam.y += (want.y - w.cam.y) * Math.min(1, dt * 4);
      }
      if (t - clockAt > 150) {
        clockAt = t;
        setClock(time());
        setCoins(me?.coins ?? 0);
        setAloft(me?.bonus === 'balloon' && me.until - w.run.tick > BONUS_TICKS - 4 * HZ);
        setLeft(Math.max(0, Math.ceil(w.map.exit - (eye?.px ?? 0))));
      }
      // Weight shows little by little; whoever stands on a big one is drawn as high as they look.
      w.looks = bodies.map((b, i) => {
        const was = w.looks[i] ?? { size: looksOf(bodies, i), lift: 0 };
        const near = Math.min(1, dt * 10);
        const under = bodies[-2 - b.on];
        const low = under ? w.looks[-2 - b.on] : undefined;
        return { size: was.size + (looksOf(bodies, i) - was.size) * near, lift: was.lift + ((low ? low.lift + TALL * (low.size - 1) : 0) - was.lift) * near };
      });
      draw(g, cw, ch, {
        looks: w.looks, flyer,
        map: w.map, tick: w.run.tick, bodies, avatars: s.ids.map(face), me: w.me, cam: w.cam ?? { x: 0, y: 0 },
        gone: w.gone, prizes: w.prizes, loose: [...w.loose.values()], flying: w.flying, pops: w.pops, t, reduced,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const showStick = (x: number, y: number, dx: number, dy: number): void => {
    const el = knob.current;
    const box = canvas.current?.getBoundingClientRect();
    if (!el || !box) return;
    el.style.translate = `${x - box.left}px ${y - box.top}px`;
    (el.firstElementChild as HTMLElement).style.translate = `${dx}px ${dy}px`;
    el.hidden = false;
  };
  const down = (e: PointerEvent): void => {
    e.preventDefault();
    if (thumb.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    thumb.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    showStick(e.clientX, e.clientY, 0, 0);
    setTouched(true);
  };
  const move = (e: PointerEvent): void => {
    const f = thumb.current;
    if (!f || f.id !== e.pointerId) return;
    let [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    const d = Math.hypot(dx, dy);
    if (d > LEASH) {
      f.x += dx * (1 - LEASH / d);
      f.y += dy * (1 - LEASH / d);
      [dx, dy] = [(dx * LEASH) / d, (dy * LEASH) / d];
    }
    const was = stick.current;
    // Easier to keep than to take, or a thumb on the line would flicker.
    const side = was.x === 0 ? SIDE : SIDE * 0.6;
    stick.current = { x: dx > side ? 1 : dx < -side ? -1 : 0, up: -dy > (was.up ? UP * 0.6 : UP), down: dy > (was.down ? UP * 0.6 : UP) };
    showStick(f.x, f.y, dx, dy);
  };
  const up = (e: PointerEvent): void => {
    if (thumb.current?.id !== e.pointerId) return;
    thumb.current = null;
    stick.current = STILL;
    if (knob.current) knob.current.hidden = true;
  };

  const empty = (): void => {
    const t = performance.now();
    if (!playing || t - emptied.current < EMPTY_MS) return;
    emptied.current = t;
    sfx.drop();
    send({ t: 'chain-empty', d: { roundId: state.roundId } });
  };
  const boom = (): void => {
    if (playing) send({ t: 'chain-boom', d: { roundId: state.roundId } });
  };

  useEffect(() => {
    const held = new Set<string>();
    const steer = (): void => {
      const has = (...keys: string[]): boolean => keys.some((k) => held.has(k));
      stick.current = { x: has('ArrowRight', 'KeyD') ? 1 : has('ArrowLeft', 'KeyA') ? -1 : 0, up: has('ArrowUp', 'Space', 'KeyW'), down: has('ArrowDown', 'KeyS') };
    };
    const key = (e: KeyboardEvent): void => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyS'].includes(e.code) || (e.target as HTMLElement).closest?.('button, input')) return;
      e.preventDefault();
      if (e.type === 'keydown') held.add(e.code);
      else held.delete(e.code);
      setTouched(true);
      steer();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, []);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const recent = said && performance.now() - said.at < 2500 ? said.what : null;
  const say =
    countdown > 0 ? null
    : !playing ? text({ en: 'You are in for the next round.', fr: 'Vous jouerez à la prochaine partie.' })
    : recent === 'fell' ? text({ en: 'Everybody fell! A quarter of your coins is gone', fr: 'Tout le monde est tombé ! Un quart des pièces en moins' })
    : recent === 'stuck' ? text({ en: 'Nowhere safe to come back to right now', fr: 'Aucun endroit sûr où revenir pour l’instant' })
    : aloft ? text({ en: 'Thumb up to rise, down to come lower', fr: 'Pouce en haut pour monter, en bas pour descendre' })
    : !touched ? text({ en: 'Slide your thumb: sideways to run, up to jump', fr: 'Glissez le pouce : de côté pour courir, en haut pour sauter' })
    : null;

  return (
    <div class="chain" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={text({ en: `🪙 ${coins} · 🏁 ${left} m`, fr: `🪙 ${coins} · 🏁 ${left} m` })} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="chain__stage">
        <canvas ref={canvas} class="chain__board" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} aria-label={text({ en: 'The board. Slide your thumb to run and jump', fr: 'Le plateau. Glissez le pouce pour courir et sauter' })} />
        <div ref={knob} class="chain__stick" hidden><i /></div>
        {say && <p class="chain__say" role="status">{say}</p>}
        {countdown > 0 && <p class="chain__countdown" aria-live="assertive">{countdown}</p>}
        <div class="chain__buttons">
          <button type="button" class="chain__button" disabled={!playing || countdown > 0} onPointerDown={boom} onClick={(e) => e.detail === 0 && boom()} aria-label={text({ en: 'Boom: lose half your coins, back among the others', fr: 'Boum : perdre la moitié des pièces et revenir parmi les autres' })}>
            <b aria-hidden="true">💥</b>
            <span>{text({ en: 'Boom', fr: 'Boum' })}</span>
          </button>
          <button type="button" class="chain__button" disabled={!playing || countdown > 0 || coins === 0} onPointerDown={empty} onClick={(e) => e.detail === 0 && empty()}>
            <img src={COIN_URL} alt="" draggable={false} />
            <span>{text({ en: 'Empty', fr: 'Vider' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
