import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { CORE_MAX_PLAYERS, CORE_MIN_PLAYERS, CORE_MODES, type CoreMode, type CoreShot, type CoreState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  BALL_LIFE_MS,
  CORE_R,
  FOREVER_MS,
  LAUNCH_R,
  LONG_LIFE_MS,
  MAG,
  RAPID_GAP_MS,
  RAPID_RELOAD_MS,
  RELOAD_MS,
  SHOT_GAP_MS,
  advance,
  ammoNow,
  breakableLeft,
  brokenAt,
  ringFallen,
  waveAt,
  buildArena,
  clampAim,
  normaliseCoreMode,
  seatAngle,
  shoot,
  type Ammo,
  type Bonus,
} from '../../../../shared/coreBreaker';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameRoom } from '../../core/room/useRoom';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { seatColours } from './colours';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { boom, broke, clink, coreHit, dry, gold, prepareSounds, ringDown, ringUp, roar, shattered, shot, wave } from './sfx';
import { CORE_COLOURS, brickAt, burst, draw, float, frameOf, newFx, shake, trail, type Flying, type Hand } from './render';
import './core-breaker.css';

/**
 * Core Breaker's room screen. Spec: docs/specs/games/core-breaker.md §4
 *
 * The arena comes from the round's seed and turns with the round's clock; this
 * phone runs its own balls and reports what they break and hit. Everyone
 * else's balls are replayed from their relayed shots, for show.
 */

loadAvatarColors();

type Options = { mode: CoreMode };
const DEFAULT_OPTIONS: Options = { mode: 'classic' };
const normaliseOptions = (raw: unknown): Options => ({ mode: normaliseCoreMode(raw) });

const MODE_TEXT: Record<CoreMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  classic: { name: { en: 'Classic', fr: 'Classique' }, blurb: { en: 'Your balls reload. Gold bricks give bonuses.', fr: 'Vos balles se rechargent. Les briques dorées donnent des bonus.' } },
  avalanche: { name: { en: 'Avalanche', fr: 'Avalanche' }, blurb: { en: '50 balls each, bouncing until they hit the core. No bonuses.', fr: '50 balles chacun, qui rebondissent jusqu’au noyau. Sans bonus.' } },
};

function Options({ value, onChange, editable }: { value: Options; onChange: (o: Options) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="core-options" disabled={!editable}>
      <legend class="core-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {CORE_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value.mode === mode}
          class={`core-options__mode${value.mode === mode ? ' core-options__mode--on' : ''}`}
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

/** Seat colours round the edge, seat 0 first, for players whose avatar has no tint. */
const SEAT = ['#FF6B00', '#5EEAD4', '#F472B6', '#FACC15', '#60A5FA', '#A3E635', '#C084FC', '#FB7185'];
/** A brick I broke shows broken this long before the referee's word comes back. */
const HOPE_MS = 1500;
/** A finger held down keeps firing, this often. */
const AUTO_GAP_MS = 220;
/** Core hits this close together build a combo. */
const COMBO_MS = 1500;
/** How long the shattered core, or the clock run out, shows before the results. */
const BROKE_SHOW_MS = 2400;
const TIME_SHOW_MS = 1400;

const BONUS_NAME: Record<Bonus, { en: string; fr: string }> = {
  triple: { en: 'Triple', fr: 'Triple' },
  fire: { en: 'Fireball', fr: 'Boule de feu' },
  long: { en: 'Long life', fr: 'Longue vie' },
  rapid: { en: 'Rapid fire', fr: 'Tir rapide' },
  magnet: { en: 'Magnet', fr: 'Aimant' },
  drill: { en: 'Drill', fr: 'Foreuse' },
  bomb: { en: 'Bomb', fr: 'Bombe' },
};

export function CoreRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <CoreRoomInner game={card} code={code} />}</RoomGate>;
}

function CoreRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<CoreState | null>(null);
  const shots = useRef<CoreShot[]>([]);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'core-breaker') setState(msg.d);
    else if (msg.t === 'core-shot') shots.current.push(msg.d);
  }, []);
  useEffect(() => prepareSounds(), []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const [options, setOptions] = useLobbyOptions<Options>(room, normaliseOptions, DEFAULT_OPTIONS);
  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'core', solo, core: { ...options } } });
  }, [solo, options]);
  const canStart = room.isHost && enoughToStart(room.connected, [CORE_MIN_PLAYERS, CORE_MAX_PLAYERS], solo);

  // The end shows in the arena a moment before the results take over.
  const [over, setOver] = useState(false);
  useEffect(() => {
    setOver(false);
    if (state?.phase !== 'done') return;
    const id = window.setTimeout(() => setOver(true), state.brokeAt !== null ? BROKE_SHOW_MS : TIME_SHOW_MS);
    return () => clearTimeout(id);
  }, [state?.phase, state?.roundId]);

  if (state && state.phase === 'done' && over) {
    const secs = state.brokeAt === null ? null : Math.round((state.brokeAt - state.startsAt) / 100) / 10;
    const rows = Object.entries(state.hits)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({
        id,
        avatar: avatarOf(id),
        name: nameOf(id),
        value: state.solo && secs !== null ? `${secs} s` : text({ en: `${n} hits`, fr: `${n} touches` }),
        detail: state.solo ? text({ en: `core ${n}/${state.target}`, fr: `noyau ${n}/${state.target}` }) : '🎯',
        out: false,
      }));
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
      <Party
        card={card}
        state={state}
        me={myId}
        shots={shots}
        avatarOf={avatarOf}
        nameOf={nameOf}
        connected={(id) => players.find((p) => p.id === id)?.connected ?? false}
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
      extras={<Options value={options} onChange={setOptions} editable={room.isHost} />}
    />
  );
}

type Send = (msg: { t: 'core-shot'; d: { roundId: number; aim: number } } | { t: 'core-brick'; d: { roundId: number; ring: number; slot: number } } | { t: 'core-hit'; d: { roundId: number } }) => void;

type PartyProps = {
  card: GameCard;
  state: CoreState;
  me: string;
  shots: { current: CoreShot[] };
  avatarOf: (id: string) => string;
  nameOf: (id: string) => string;
  connected: (id: string) => boolean;
  now: () => number;
  send: Send;
};

function Party({ card, state, me, shots, avatarOf, nameOf, connected, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const avalanche = state.mode === 'avalanche';
  const arena = useMemo(() => buildArena(state.seed, !avalanche), [state.seed, avalanche]);
  const seat = Math.max(0, state.seats.indexOf(me));
  const n = state.seats.length;
  const mySeat = seatAngle(seat, n);
  const turn = Math.PI / 2 - mySeat;
  const canvas = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const nowRef = useRef(now);
  nowRef.current = now;
  const sendRef = useRef(send);
  sendRef.current = send;
  const colours = seatColours(state.seats.map((id) => colorFor(avatarOf(id))), SEAT);
  const helpers = useRef({ avatarOf, connected, colours });
  helpers.current = { avatarOf, connected, colours };
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  const mine = useRef<Flying[]>([]);
  const theirs = useRef<Flying[]>([]);
  /** Bricks I broke and the referee has not confirmed yet: when, per ring and slot. */
  const hoped = useRef<{ ring: number; slot: number; at: number }[]>([]);
  const lastShot = useRef(-Infinity);
  /** A bonus spent by a shot, until the referee's next word. */
  const spent = useRef({ triple: false, fire: false, bomb: false });
  /** Which rings are down, and whether a shockwave is out, to mark the moment each changes. */
  const fallen_ = useRef<boolean[] | null>(null);
  const waving = useRef(false);
  /** Classic: my stack, in round time. Avalanche: shots fired that the referee's count has not caught up with yet. */
  const ammo = useRef<Ammo>({ n: MAG, at: 0 });
  const pending = useRef(0);
  /** Fingers down, latest last: each keeps firing where it points. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const fx = useRef(newFx());
  const seen = useRef<number[] | null>(null);
  const combo = useRef({ n: 0, at: -Infinity });
  const lastHits = useRef(state.hits);
  const [clock, setClock] = useState(now());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    spent.current = { triple: false, fire: false, bomb: false };
    pending.current = 0;
  }, [state]);
  const ballsLeft = (): number => Math.max(0, (stateRef.current.left[me] ?? 0) - pending.current);

  useEffect(() => {
    mine.current = [];
    theirs.current = [];
    hoped.current = [];
    shots.current = [];
    ammo.current = { n: MAG, at: 0 };
    fx.current = newFx();
    seen.current = null;
    fallen_.current = null;
    waving.current = false;
    combo.current = { n: 0, at: -Infinity };
    setToast(null);
  }, [state.roundId]);

  // A bonus drawn: everyone hears who got what.
  useEffect(() => {
    const d = state.draw;
    if (!d) return;
    const who = d.id === me ? text({ en: 'you', fr: 'vous' }) : nameOf(d.id);
    setToast(text({ en: `${BONUS_NAME[d.bonus].en} for ${who}!`, fr: `${BONUS_NAME[d.bonus].fr} pour ${who} !` }));
    if (d.id === me) gold();
    const id = window.setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(id);
  }, [state.draw?.n]);

  // Someone else hits the core: it flashes, sparks fly on their side.
  useEffect(() => {
    const before = lastHits.current;
    lastHits.current = state.hits;
    for (const [id, hits] of Object.entries(state.hits)) {
      const i = state.seats.indexOf(id);
      if (id === me || i < 0 || hits <= (before[id] ?? 0)) continue;
      const a = seatAngle(i, n);
      fx.current.flash = performance.now();
      burst(fx.current, Math.cos(a) * CORE_R, Math.sin(a) * CORE_R, 6, [colours[i] as string, '#fff'], { speed: 0.8, life: 350, size: 0.016, dir: a, spread: Math.PI });
    }
  }, [state.hits]);

  // Half way: the core fights back.
  useEffect(() => {
    if (state.rageAt === null || state.phase !== 'playing') return;
    roar();
    if ('vibrate' in navigator) navigator.vibrate?.([60, 40, 60]);
    shake(fx.current, 10);
    setToast(text({ en: '💢 The core fights back!', fr: '💢 Le noyau riposte !' }));
    const id = window.setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(id);
  }, [state.rageAt !== null]);

  // The end: the core shatters, or the clock runs out.
  useEffect(() => {
    if (state.phase !== 'done') return;
    fingers.current.clear();
    if (state.brokeAt === null) {
      setToast(text({ en: '⏱ Time!', fr: '⏱ Temps écoulé !' }));
      return;
    }
    shattered();
    if ('vibrate' in navigator) navigator.vibrate?.([40, 30, 90]);
    fx.current.flash = performance.now();
    burst(fx.current, 0, 0, 110, CORE_COLOURS, { speed: 2.2, life: 1400, size: 0.035 });
    shake(fx.current, 16);
    const secs = Math.round((state.brokeAt - state.startsAt) / 100) / 10;
    const who = state.winner === me ? text({ en: 'You break', fr: 'Vous brisez' }) : state.winner ? text({ en: `${nameOf(state.winner)} breaks`, fr: `${nameOf(state.winner)} brise` }) : null;
    setToast(who ? text({ en: `💥 ${who} the core!`, fr: `💥 ${who} le noyau !` }) : text({ en: `💥 Broken in ${secs} s!`, fr: `💥 Brisé en ${secs} s !` }));
  }, [state.phase]);

  const total = Object.values(state.hits).reduce((a, b) => a + b, 0);

  const roundMs = (): number => nowRef.current() - stateRef.current.startsAt;
  const live = (): boolean => {
    const s = stateRef.current;
    const t = nowRef.current();
    return s.phase === 'playing' && t >= s.startsAt && t < s.endsAt;
  };

  const broken = (): number[] => {
    const at = performance.now();
    hoped.current = hoped.current.filter((h) => at - h.at < HOPE_MS);
    const b = brokenAt(stateRef.current.gone, roundMs());
    for (const h of hoped.current) b[h.ring] = (b[h.ring] ?? 0) | (1 << h.slot);
    return b;
  };

  const reload = (): number => {
    const bonus = stateRef.current.bonus[me];
    return bonus && nowRef.current() < bonus.rapidUntil ? RAPID_RELOAD_MS : RELOAD_MS;
  };

  const hand = (b: number[]): Hand =>
    stateRef.current.mode === 'avalanche' ? { kind: 'avalanche', left: ballsLeft() } : !breakableLeft(arena, b) ? { kind: 'unlimited' } : { kind: 'stack', n: ammoNow(ammo.current, roundMs(), reload()) };

  /** Screen to arena: undo the centring, the scale and the turn. */
  const toWorld = (e: PointerEvent): { x: number; y: number } | null => {
    const el = canvas.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const { cx, cy, R } = frameOf(r.width, r.height);
    const sx = (e.clientX - r.left - cx) / R;
    const sy = (e.clientY - r.top - cy) / R;
    const c = Math.cos(-turn);
    const s = Math.sin(-turn);
    return { x: sx * c - sy * s, y: sx * s + sy * c };
  };

  const aimAt = (w: { x: number; y: number }): number => clampAim(mySeat, Math.atan2(w.y - Math.sin(mySeat) * LAUNCH_R, w.x - Math.cos(mySeat) * LAUNCH_R));

  /** Fire towards `w`, if a ball is in hand; a tap with none says so. */
  const fire = (w: { x: number; y: number }, tapped: boolean): void => {
    if (!live()) return;
    const s = stateRef.current;
    const bonus = s.bonus[me];
    const t = nowRef.current();
    const rapid = !!bonus && t < bonus.rapidUntil;
    const at = performance.now();
    if (at - lastShot.current < (rapid ? RAPID_GAP_MS : SHOT_GAP_MS)) return;
    const ms = roundMs();
    const h = hand(broken());
    if ((h.kind === 'avalanche' && h.left < 1) || (h.kind === 'stack' && h.n < 1)) {
      if (tapped && at - fx.current.dryAt > 200) {
        dry();
        fx.current.dryAt = at;
      }
      return;
    }
    if (h.kind === 'avalanche') pending.current += 1;
    else if (h.kind === 'stack') ammo.current = { n: h.n - 1, at: ms };
    lastShot.current = at;
    const angle = aimAt(w);
    const balls = shoot(mySeat, angle, ms, {
      triple: !!bonus?.triple && !spent.current.triple,
      fire: !!bonus?.fire && !spent.current.fire,
      bomb: !!bonus?.bomb && !spent.current.bomb,
      magnet: !!bonus && t < bonus.magnetUntil,
      drill: !!bonus && t < bonus.drillUntil,
      life: h.kind === 'avalanche' ? FOREVER_MS : bonus && t < bonus.longUntil ? LONG_LIFE_MS : BALL_LIFE_MS,
    });
    spent.current = { triple: true, fire: true, bomb: true };
    for (const b of balls) mine.current.push({ ball: b, at: ms, owner: me, trail: [] });
    fx.current.aims[me] = angle;
    fx.current.recoil[me] = at;
    const ox = Math.cos(mySeat) * LAUNCH_R + Math.cos(angle) * 0.09;
    const oy = Math.sin(mySeat) * LAUNCH_R + Math.sin(angle) * 0.09;
    burst(fx.current, ox, oy, 5, [colours[seat] as string, '#fff'], { speed: 0.6, life: 180, size: 0.014, dir: angle, spread: 1 });
    shot();
    sendRef.current({ t: 'core-shot', d: { roundId: s.roundId, aim: angle } });
  };

  // A touch fires at once, towards the finger; held down, it keeps firing where it points.
  const down = (e: PointerEvent): void => {
    e.preventDefault();
    const w = toWorld(e);
    if (!w) return;
    fingers.current.set(e.pointerId, w);
    fire(w, true);
  };
  const move = (e: PointerEvent): void => {
    if (!fingers.current.has(e.pointerId)) return;
    const w = toWorld(e);
    if (w) fingers.current.set(e.pointerId, w);
  };
  const up = (e: PointerEvent): void => {
    fingers.current.delete(e.pointerId);
  };

  /** One of my balls on the core: a hit, a combo, a flash, sparks and a rising number. */
  const hitCore = (b: { x: number; y: number }, roundId: number): void => {
    const at = performance.now();
    combo.current = { n: at - combo.current.at < COMBO_MS ? combo.current.n + 1 : 1, at };
    const c = combo.current.n;
    coreHit(c);
    if ('vibrate' in navigator) navigator.vibrate?.(25);
    sendRef.current({ t: 'core-hit', d: { roundId } });
    const a = Math.atan2(b.y, b.x);
    const f = fx.current;
    f.flash = at;
    burst(f, b.x, b.y, 10 + 2 * Math.min(c, 6), ['#fff', '#fff3c4', '#FFC400', colours[seat] as string], { speed: 1.1, life: 450, size: 0.018, dir: a, spread: Math.PI * 1.2 });
    shake(f, Math.min(10, 3 + c));
    float(f, Math.cos(a) * (CORE_R + 0.1), Math.sin(a) * (CORE_R + 0.1), c > 1 ? `+1 ×${c}` : '+1', colours[seat] as string, Math.min(28, 18 + c * 2));
  };

  // Every frame: move the balls, report what mine hit, shatter what broke, draw.
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const s = stateRef.current;
      setClock(nowRef.current());
      const t = roundMs();
      const playing = live();
      const at = performance.now();
      const b = broken();
      const f = fx.current;
      // Shots relayed from the others: their balls join the arena from when they were fired.
      for (const sh of shots.current.splice(0)) {
        if (sh.roundId !== s.roundId || sh.id === me) continue;
        const i = s.seats.indexOf(sh.id);
        if (i < 0) continue;
        for (const ball of shoot(seatAngle(i, s.seats.length), sh.aim, sh.at, sh)) theirs.current.push({ ball, at: sh.at, owner: sh.id, trail: [] });
        f.aims[sh.id] = sh.aim;
        f.recoil[sh.id] = at;
      }
      // A finger held down keeps firing where it points.
      const held = [...fingers.current.values()].at(-1) ?? null;
      if (held) {
        f.aims[me] = aimAt(held);
        if (playing && at - lastShot.current >= AUTO_GAP_MS) fire(held, false);
      }
      if (playing) {
        mine.current = mine.current.filter((fl) => {
          const out = advance(fl.ball, arena, b, fl.at, t, true, s.rageAt);
          fl.at = t;
          trail(fl);
          for (const h of out.hits) {
            if (h.kind === 'brick') {
              if (h.brick === 'steel') {
                clink();
                burst(f, fl.ball.x, fl.ball.y, 4, ['#d7dbe3', '#fff'], { speed: 0.5, life: 220, size: 0.01 });
              } else {
                hoped.current.push({ ring: h.ring, slot: h.slot, at });
                broke();
                sendRef.current({ t: 'core-brick', d: { roundId: s.roundId, ring: h.ring, slot: h.slot } });
              }
            } else if (h.kind === 'core') hitCore(fl.ball, s.roundId);
            else if (h.kind === 'boom') {
              boom();
              shake(f, 9);
              burst(f, fl.ball.x, fl.ball.y, 30, ['#fff', '#FFC400', '#ff3b1f'], { speed: 1.3, life: 500, size: 0.026 });
            }
          }
          return out.alive;
        });
        theirs.current = theirs.current.filter((fl) => {
          const out = advance(fl.ball, arena, b.slice(), fl.at, t, false, s.rageAt);
          fl.at = t;
          trail(fl);
          return out.alive;
        });
      }
      // Every brick that has just gone, mine or anyone's, bursts into shards.
      const now = broken();
      const before = seen.current;
      if (before) {
        now.forEach((bits, k) => {
          let fresh = bits & ~(before[k] ?? 0);
          for (let slot = 0; fresh; slot++, fresh >>>= 1) {
            if (!(fresh & 1)) continue;
            const p = brickAt(arena, k, slot, t, s.rageAt);
            burst(f, p.x, p.y, 9, [p.colour, p.colour, '#fff'], { speed: 0.7, life: 600, size: 0.022 });
          }
        });
      }
      seen.current = now;
      // A ring falling is a moment; so is its coming back.
      const fallen = arena.map((ring, k) => ringFallen(ring, k, now));
      const was = fallen_.current;
      if (was && playing) {
        if (fallen.some((x, k) => x && !was[k])) {
          ringDown();
          shake(f, 8);
        }
        if (fallen.some((x, k) => !x && was[k])) ringUp();
      }
      fallen_.current = fallen;
      const front = playing && waveAt(t, s.rageAt) !== null;
      if (front && !waving.current) {
        wave();
        shake(f, 6);
      }
      waving.current = front;
      draw(canvas.current, { arena, broken: now, t, turn, s, me, hand: hand(now), mine: mine.current, theirs: theirs.current, aim: held, mySeat, reduced, ...helpers.current }, f);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [arena, turn]);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const bonus = state.bonus[me];
  const marks = [
    bonus?.triple ? '×3' : '',
    bonus?.fire ? '🔥' : '',
    bonus?.bomb ? '💣' : '',
    bonus && clock < bonus.longUntil ? '⏳' : '',
    bonus && clock < bonus.rapidUntil ? '⚡' : '',
    bonus && clock < bonus.magnetUntil ? '🧲' : '',
    bonus && clock < bonus.drillUntil ? '🔩' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div class="core" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar
        status={`⏱ ${mm} · 🎯 ${total}/${state.target}${marks ? ` · ${marks}` : ''}`}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        screen={card.screen}
      />
      <canvas
        ref={canvas}
        class="core__arena"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        role="img"
        aria-label={text({ en: `The arena: the core has taken ${total} of ${state.target} hits`, fr: `L’arène : le noyau a encaissé ${total} touches sur ${state.target}` })}
      />
      {toast && (
        <p class={`core__toast${state.phase === 'done' ? ' core__toast--end' : ''}`} aria-live="polite">
          {toast}
        </p>
      )}
      {countdown > 0 && <p class="core__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}
