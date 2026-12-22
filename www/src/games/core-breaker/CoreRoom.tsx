import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { CORE_MAX_PLAYERS, CORE_MIN_PLAYERS, CORE_MODES, type CoreMode, type CoreShot, type CoreState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  BALL_LIFE_MS,
  BALL_R,
  CORE_HITS,
  CORE_R,
  LAUNCH_R,
  LONG_LIFE_MS,
  QUOTA_LIFE_MS,
  RAPID_GAP_MS,
  SHOT_GAP_MS,
  WALL_R,
  advance,
  breakableLeft,
  buildArena,
  inFlightCap,
  clampAim,
  isBroken,
  normaliseCoreMode,
  ringAngle,
  seatAngle,
  shoot,
  type Ball,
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
import { broke, clink, coreHit, gold, prepareSounds, shattered, shot } from './sfx';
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
  classic: { name: { en: 'Classic', fr: 'Classique' }, blurb: { en: 'Balls come back. The last hit wins.', fr: 'Les balles reviennent. Le dernier coup gagne.' } },
  quota: { name: { en: 'Quota', fr: 'Quota' }, blurb: { en: '50 balls each, never back, never fading.', fr: '50 balles chacun, sans retour, qui ne s’éteignent jamais.' } },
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
const BRICK = ['#7C5CFF', '#60A5FA', '#5EEAD4', '#A3E635', '#F472B6'];
/** A brick I broke shows broken this long before the referee's word comes back. */
const HOPE_MS = 1500;

const BONUS_NAME: Record<Bonus, { en: string; fr: string }> = {
  triple: { en: 'Triple', fr: 'Triple' },
  fire: { en: 'Fireball', fr: 'Boule de feu' },
  long: { en: 'Long life', fr: 'Longue vie' },
  rapid: { en: 'Rapid fire', fr: 'Tir rapide' },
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

  if (state && state.phase === 'done') {
    const secs = state.brokeAt === null ? null : Math.round((state.brokeAt - state.startsAt) / 100) / 10;
    const rows = Object.entries(state.hits)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({
        id,
        avatar: avatarOf(id),
        name: nameOf(id),
        value: state.solo && secs !== null ? `${secs} s` : text({ en: `${n} hits`, fr: `${n} touches` }),
        detail: state.solo ? text({ en: `core ${n}/${CORE_HITS}`, fr: `noyau ${n}/${CORE_HITS}` }) : '🎯',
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

type Flying = { ball: Ball; at: number; owner: string };

function Party({ card, state, me, shots, avatarOf, nameOf, connected, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const arena = useMemo(() => buildArena(state.seed), [state.seed]);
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
  /** Quota mode: shots fired that the referee's count has not caught up with yet. */
  const pending = useRef(0);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  const mine = useRef<Flying[]>([]);
  const theirs = useRef<Flying[]>([]);
  /** Bricks I broke and the referee has not confirmed yet: when, per ring and slot. */
  const hoped = useRef<{ ring: number; slot: number; at: number }[]>([]);
  const lastShot = useRef(-Infinity);
  /** A bonus spent by a shot, until the referee's next word. */
  const spent = useRef({ triple: false, fire: false });
  const aim = useRef<{ x: number; y: number } | null>(null);
  const flash = useRef(0);
  const [clock, setClock] = useState(now());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    spent.current = { triple: false, fire: false };
    pending.current = 0;
  }, [state]);
  const quotaLeft = (): number => Math.max(0, (stateRef.current.left[me] ?? 0) - pending.current);

  useEffect(() => {
    mine.current = [];
    theirs.current = [];
    hoped.current = [];
    shots.current = [];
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

  const total = Object.values(state.hits).reduce((a, b) => a + b, 0);
  const lastTotal = useRef(total);
  useEffect(() => {
    if (total > lastTotal.current) flash.current = performance.now();
    lastTotal.current = total;
  }, [total]);

  const roundMs = (): number => nowRef.current() - stateRef.current.startsAt;
  const live = (): boolean => {
    const s = stateRef.current;
    const t = nowRef.current();
    return s.phase === 'playing' && t >= s.startsAt && t < s.endsAt;
  };

  const broken = (): number[] => {
    const at = performance.now();
    hoped.current = hoped.current.filter((h) => at - h.at < HOPE_MS);
    const b = stateRef.current.broken.slice();
    for (const h of hoped.current) b[h.ring] = (b[h.ring] ?? 0) | (1 << h.slot);
    return b;
  };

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

  // A touch fires at once, towards the finger: no waiting for it to lift.
  const down = (e: PointerEvent): void => {
    e.preventDefault();
    const w = toWorld(e);
    aim.current = w;
    if (w) fire(w);
  };
  const move = (e: PointerEvent): void => {
    if (aim.current && e.buttons) aim.current = toWorld(e);
  };
  const up = (): void => {
    aim.current = null;
  };
  const fire = (w: { x: number; y: number }): void => {
    if (!live()) return;
    const s = stateRef.current;
    const bonus = s.bonus[me];
    const t = nowRef.current();
    const rapid = !!bonus && t < bonus.rapidUntil;
    const at = performance.now();
    if (at - lastShot.current < (rapid ? RAPID_GAP_MS : SHOT_GAP_MS)) return;
    const quota = s.mode === 'quota';
    if (quota ? quotaLeft() <= 0 : mine.current.length >= inFlightCap(rapid, breakableLeft(arena, broken()))) return;
    if (quota) pending.current += 1;
    lastShot.current = at;
    const ms = roundMs();
    const angle = Math.atan2(w.y - Math.sin(mySeat) * LAUNCH_R, w.x - Math.cos(mySeat) * LAUNCH_R);
    const balls = shoot(mySeat, angle, ms, {
      triple: !!bonus?.triple && !spent.current.triple,
      fire: !!bonus?.fire && !spent.current.fire,
      life: quota ? QUOTA_LIFE_MS : bonus && t < bonus.longUntil ? LONG_LIFE_MS : BALL_LIFE_MS,
    });
    spent.current = { triple: true, fire: true };
    for (const b of balls) mine.current.push({ ball: b, at: ms, owner: me });
    shot();
    sendRef.current({ t: 'core-shot', d: { roundId: s.roundId, aim: clampAim(mySeat, angle) } });
  };

  // Every frame: move the balls, report what mine hit, draw.
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const s = stateRef.current;
      setClock(nowRef.current());
      const t = roundMs();
      const playing = live();
      const b = broken();
      // Shots relayed from the others: their balls join the arena from when they were fired.
      for (const sh of shots.current.splice(0)) {
        if (sh.roundId !== s.roundId || sh.id === me) continue;
        const at = s.seats.indexOf(sh.id);
        if (at < 0) continue;
        for (const ball of shoot(seatAngle(at, s.seats.length), sh.aim, sh.at, sh)) theirs.current.push({ ball, at: sh.at, owner: sh.id });
      }
      if (playing) {
        mine.current = mine.current.filter((f) => {
          const out = advance(f.ball, arena, b, f.at, t, true);
          f.at = t;
          for (const h of out.hits) {
            if (h.kind === 'brick') {
              if (h.brick === 'steel') clink();
              else {
                hoped.current.push({ ring: h.ring, slot: h.slot, at: performance.now() });
                broke();
                sendRef.current({ t: 'core-brick', d: { roundId: s.roundId, ring: h.ring, slot: h.slot } });
              }
            } else if (h.kind === 'core') {
              coreHit();
              if ('vibrate' in navigator) navigator.vibrate?.(25);
              sendRef.current({ t: 'core-hit', d: { roundId: s.roundId } });
            }
          }
          return out.alive;
        });
        theirs.current = theirs.current.filter((f) => {
          const out = advance(f.ball, arena, b.slice(), f.at, t, false);
          f.at = t;
          return out.alive;
        });
      }
      const bonusNow = s.bonus[me];
      const cap = inFlightCap(!!bonusNow && nowRef.current() < bonusNow.rapidUntil, breakableLeft(arena, b));
      const stock = s.mode === 'quota' ? quotaLeft() : cap === Infinity ? Infinity : Math.max(0, cap - mine.current.length);
      draw(canvas.current, { arena, broken: b, t, turn, s, me, stock, mine: mine.current, theirs: theirs.current, aim: aim.current, mySeat, flash: flash.current, reduced, ...helpers.current });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [arena, turn]);

  useEffect(() => {
    if (state.phase === 'done' && state.brokeAt !== null) shattered();
  }, [state.phase]);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const bonus = state.bonus[me];
  const marks = [bonus?.triple ? '×3' : '', bonus?.fire ? '🔥' : '', bonus && clock < bonus.longUntil ? '⏳' : '', bonus && clock < bonus.rapidUntil ? '⚡' : ''].filter(Boolean).join(' ');

  return (
    <div class="core" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar
        status={`⏱ ${mm} · 🎯 ${total}/${CORE_HITS}${marks ? ` · ${marks}` : ''}`}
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
        aria-label={text({ en: `The arena: the core has taken ${total} of ${CORE_HITS} hits`, fr: `L’arène : le noyau a encaissé ${total} touches sur ${CORE_HITS}` })}
      />
      {toast && (
        <p class="core__toast" aria-live="polite">
          {toast}
        </p>
      )}
      {countdown > 0 && <p class="core__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}

/** The arena's centre and scale on a canvas this size: my launcher near the bottom, the rings across the width. */
function frameOf(w: number, h: number): { cx: number; cy: number; R: number } {
  return { cx: w / 2, cy: h / 2, R: Math.min((h / 2 - 36) / LAUNCH_R, w / 2 / 0.92) };
}

type Scene = {
  arena: ReturnType<typeof buildArena>;
  broken: number[];
  t: number;
  turn: number;
  s: CoreState;
  me: string;
  /** Balls I may still fire now; Infinity once nothing breakable is left. */
  stock: number;
  mine: Flying[];
  theirs: Flying[];
  aim: { x: number; y: number } | null;
  mySeat: number;
  flash: number;
  reduced: boolean;
  avatarOf: (id: string) => string;
  connected: (id: string) => boolean;
  colours: string[];
};

function draw(el: HTMLCanvasElement | null, sc: Scene): void {
  if (!el) return;
  const w = el.clientWidth;
  const h = el.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const g = el.getContext('2d');
  if (!g) return;
  const { cx, cy, R } = frameOf(w, h);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.save();
  g.translate(cx, cy);
  g.scale(R, R);
  g.rotate(sc.turn);
  const px = 1 / R;

  // The wall.
  g.beginPath();
  g.arc(0, 0, WALL_R, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.03)';
  g.fill();
  g.lineWidth = 2 * px;
  g.strokeStyle = '#3a2c52';
  g.stroke();

  // The rings, brick by brick.
  const gap = 1.2 * px;
  sc.arena.forEach((ring, k) => {
    const base = ringAngle(ring, sc.t);
    const step = (Math.PI * 2) / ring.kinds.length;
    ring.kinds.forEach((kind, slot) => {
      if (isBroken(sc.broken, k, slot)) return;
      const mid = (ring.inner + ring.outer) / 2;
      const a0 = base + slot * step + gap / mid;
      const a1 = base + (slot + 1) * step - gap / mid;
      g.beginPath();
      g.arc(0, 0, ring.outer, a0, a1);
      g.arc(0, 0, ring.inner, a1, a0, true);
      g.closePath();
      g.fillStyle = kind === 'steel' ? '#6b7180' : kind === 'gold' ? '#FFC400' : (BRICK[k] as string);
      g.fill();
      if (kind === 'steel') {
        g.beginPath();
        g.arc(0, 0, mid, a0, a1);
        g.lineWidth = 1.5 * px;
        g.strokeStyle = '#a3a9b6';
        g.stroke();
      } else if (kind === 'gold') {
        const a = (a0 + a1) / 2;
        g.beginPath();
        g.arc(Math.cos(a) * mid, Math.sin(a) * mid, 1.8 * px, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
      }
    });
  });

  // The core, cracking as its hits add up.
  const total = Object.values(sc.s.hits).reduce((a, b) => a + b, 0);
  const since = performance.now() - sc.flash;
  const pulse = since < 200 && !sc.reduced ? 1 + 0.15 * (1 - since / 200) : 1;
  const grad = g.createRadialGradient(-CORE_R * 0.3, -CORE_R * 0.3, 0, 0, 0, CORE_R * pulse);
  grad.addColorStop(0, '#fff3c4');
  grad.addColorStop(0.45, '#FF6B00');
  grad.addColorStop(1, '#8a2300');
  g.beginPath();
  g.arc(0, 0, CORE_R * pulse, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  const cracks = Math.floor((total / CORE_HITS) * 10);
  g.strokeStyle = '#2a0d00';
  g.lineWidth = 1.5 * px;
  for (let i = 0; i < cracks; i++) {
    const a = i * 2.39996;
    g.beginPath();
    g.moveTo(Math.cos(a) * CORE_R * 0.15, Math.sin(a) * CORE_R * 0.15);
    g.lineTo(Math.cos(a + 0.3) * CORE_R * 0.55, Math.sin(a + 0.3) * CORE_R * 0.55);
    g.lineTo(Math.cos(a - 0.1) * CORE_R * 0.95, Math.sin(a - 0.1) * CORE_R * 0.95);
    g.stroke();
  }

  // The launchers.
  const n = sc.s.seats.length;
  const here = sc.s.seats.filter((id) => id === sc.me || sc.connected(id));
  sc.s.seats.forEach((id, i) => {
    if (!here.includes(id)) return;
    g.save();
    g.rotate(seatAngle(i, n));
    g.translate(LAUNCH_R + 0.03, 0);
    g.fillStyle = sc.colours[i] as string;
    g.beginPath();
    g.roundRect(-0.03, -0.07, 0.05, 0.14, 0.025);
    g.fill();
    g.restore();
  });

  // My aim: a dotted guide out of my launcher.
  if (sc.aim) {
    const ox = Math.cos(sc.mySeat) * LAUNCH_R;
    const oy = Math.sin(sc.mySeat) * LAUNCH_R;
    const a = clampAim(sc.mySeat, Math.atan2(sc.aim.y - oy, sc.aim.x - ox));
    g.setLineDash([6 * px, 6 * px]);
    g.lineWidth = 2 * px;
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.moveTo(ox, oy);
    g.lineTo(ox + Math.cos(a) * 0.5, oy + Math.sin(a) * 0.5);
    g.stroke();
    g.setLineDash([]);
  }

  // The balls, each in its player's colour; a fireball orange.
  const ball = (f: Flying, colour: string): void => {
    const left = f.ball.born + f.ball.life - sc.t;
    g.globalAlpha = Math.max(0.2, Math.min(1, left / 600));
    g.beginPath();
    g.arc(f.ball.x, f.ball.y, BALL_R, 0, Math.PI * 2);
    g.fillStyle = f.ball.fire ? '#FF6B00' : colour;
    g.fill();
    if (f.ball.fire) {
      g.lineWidth = 3 * px;
      g.strokeStyle = '#FFC400';
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const mineColour = sc.colours[sc.s.seats.indexOf(sc.me)] ?? '#fff';
  for (const f of sc.theirs) ball(f, sc.colours[sc.s.seats.indexOf(f.owner)] ?? '#fff');
  for (const f of sc.mine) ball(f, mineColour);
  g.restore();

  // My balls in hand, stacked beside my launcher: a full golden stack once they are unlimited;
  // in quota mode, small balls in columns of ten.
  const unlimited = sc.stock === Infinity;
  const quota = sc.s.mode === 'quota';
  const br = BALL_R * R * (quota ? 0.6 : 1.15);
  for (let i = 0; i < (unlimited ? 5 : sc.stock); i++) {
    const col = quota ? Math.floor(i / 10) : 0;
    const row = quota ? i % 10 : i;
    g.beginPath();
    g.arc(cx + 0.2 * R + col * br * 2.3, cy + (LAUNCH_R + 0.04) * R - row * br * 2.15, br, 0, Math.PI * 2);
    g.fillStyle = unlimited ? '#FFC400' : mineColour;
    g.fill();
  }

  // Everyone's hits, upright, just inside their launcher — held on screen when their seat is off it.
  g.font = '700 15px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  sc.s.seats.forEach((id, i) => {
    if (!here.includes(id)) return;
    const a = seatAngle(i, n) + sc.turn;
    const r = (LAUNCH_R - 0.16) * R;
    g.fillStyle = sc.colours[i] as string;
    g.fillText(`${sc.avatarOf(id)} ${sc.s.hits[id] ?? 0}`, Math.max(30, Math.min(w - 30, cx + Math.cos(a) * r)), Math.max(16, Math.min(h - 16, cy + Math.sin(a) * r)));
  });
}
