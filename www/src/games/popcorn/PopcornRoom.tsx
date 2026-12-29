import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { POPCORN_MAX_PLAYERS, POPCORN_MIN_PLAYERS, type PopcornState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { buildPan, catchAt, flightAt, type Kernel } from '../../../../shared/popcorn';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import sheetUrl from './art/sheet.webp?url&no-inline';
import { pop, preparePops } from './pop';
import './popcorn.css';

/**
 * Popcorn's room screen. Spec: docs/specs/games/popcorn.md §4
 *
 * The pan is built from the round's seed (shared/popcorn.ts) and drawn on a
 * canvas against the room's clock; a tap asks it which popcorn is under the
 * finger. Only the count leaves the phone.
 */

const load = (src: string): HTMLImageElement => {
  const img = new Image();
  img.src = src;
  return img;
};

/**
 * The sprite sheet: one row per variant, four poses across — the kernel, it
 * cracks, it bursts, the popcorn. Drawn cell by cell straight from the sheet.
 */
const SHEET = { cols: 4, rows: 5 };
const POSE = { kernel: 0, crack: 1, burst: 2, popcorn: 3 } as const;
/** How wide a cell is drawn, as a share of the screen width: the art fills only part of its cell. */
const KERNEL_W = 0.2;
const POPCORN_W = 0.24;
/** A kernel cracks, then bursts, over this long as it pops; the popcorn shows from halfway. */
const POP_MS = 220;
/** A caught popcorn bursts for this long. */
const BURST_MS = 350;
/** The count goes to the referee at most this often. */
const SEND_MS = 250;

export function PopcornRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <PopcornRoomInner game={card} code={code} />}</RoomGate>;
}

function PopcornRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<PopcornState | null>(null);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'popcorn') setState(msg.d);
  }, []);
  // Armed in the lobby, so the tap on Start or Ready lets the pops play.
  useEffect(() => preparePops(), []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'popcorn', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [POPCORN_MIN_PLAYERS, POPCORN_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = Object.entries(state.counts)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: text({ en: `${n} popcorn`, fr: `${n} pop-corn` }), out: false }));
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
    return <Pan card={card} state={state} me={myId} avatarOf={avatarOf} send={(caught) => clientRef.current?.send({ t: 'popcorn-count', d: { roundId: state.roundId, caught } })} now={() => clientRef.current?.now() ?? Date.now()} />;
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
    />
  );
}

type PanProps = {
  card: GameCard;
  state: PopcornState;
  me: string;
  avatarOf: (id: string) => string;
  send: (caught: number) => void;
  now: () => number;
};

function Pan({ card, state, me, avatarOf, send, now }: PanProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const pan = useMemo(() => buildPan(state.seed), [state.seed]);
  const sheet = useMemo(() => load(sheetUrl), []);
  const caught = useRef(new Set<number>());
  const bursts = useRef<{ i: number; at: number; x: number; y: number }[]>([]);
  const [mine, setMine] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const sentAt = useRef(0);
  const pending = useRef<number | null>(null);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const stateRef = useRef(state);
  stateRef.current = state;
  const nowRef = useRef(now);
  nowRef.current = now;

  // A fresh round, a fresh pan.
  useEffect(() => {
    caught.current = new Set();
    bursts.current = [];
    setMine(0);
  }, [state.roundId]);

  const report = useCallback((n: number) => {
    const at = performance.now();
    if (pending.current !== null) window.clearTimeout(pending.current);
    const wait = Math.max(0, sentAt.current + SEND_MS - at);
    pending.current = window.setTimeout(() => {
      sentAt.current = performance.now();
      pending.current = null;
      send(n);
    }, wait);
  }, [send]);

  const onDown = (e: PointerEvent): void => {
    e.preventDefault();
    const el = canvas.current;
    if (!el) return;
    const ms = nowRef.current() - stateRef.current.startsAt;
    if (ms < 0) return;
    const r = el.getBoundingClientRect();
    const i = catchAt(pan, caught.current, ms, e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    if (i < 0) return;
    const f = flightAt(pan[i] as Kernel, ms);
    caught.current.add(i);
    if (f) bursts.current.push({ i, at: ms, x: f.x, y: f.y });
    setMine(caught.current.size);
    report(caught.current.size);
    if ('vibrate' in navigator) navigator.vibrate?.(15);
  };

  useEffect(() => {
    let raf = 0;
    let heard = -Infinity;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const ms = nowRef.current() - stateRef.current.startsAt;
      setCountdown(ms < 0 ? Math.ceil(-ms / 1000) : 0);
      // A pop for every kernel that burst since the last frame; a handful at most, so a rush stays a crackle.
      if (heard > -Infinity) {
        let n = 0;
        for (const k of pan) if (k.at > heard && k.at <= ms && n++ < 4) pop();
      }
      heard = ms;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!sheet.complete || sheet.naturalWidth === 0) return;
      const cw = sheet.naturalWidth / SHEET.cols;
      const ch = sheet.naturalHeight / SHEET.rows;
      /** One cell of the sheet — a variant's pose — centred on (x, y), `size` of the screen's width across. */
      const draw = (row: number, pose: number, x: number, y: number, size: number, turn: number, alpha = 1): void => {
        const dw = size * w;
        const dh = (dw * ch) / cw;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x * w, y * h);
        if (!reduced) ctx.rotate(turn * Math.PI * 2);
        ctx.drawImage(sheet, pose * cw, (row % SHEET.rows) * ch, cw, ch, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      };
      // The heap: every kernel that has not popped yet.
      pan.forEach((k, i) => {
        if (ms < k.at) draw(k.look, POSE.kernel, k.x, k.y, KERNEL_W * k.size, ((i % 7) / 7 - 0.5) * 0.3);
      });
      // Popping: it cracks, then bursts, where it lay.
      for (const k of pan) {
        const t = ms - k.at;
        if (t >= 0 && t < POP_MS) draw(k.look, t < POP_MS / 2 ? POSE.crack : POSE.burst, k.x, k.y, POPCORN_W * k.size, 0);
      }
      // In the air.
      pan.forEach((k, i) => {
        if (caught.current.has(i) || ms - k.at < POP_MS / 2) return;
        const f = flightAt(k, ms);
        if (f) draw(k.look, POSE.popcorn, f.x, f.y, POPCORN_W * k.size, f.turn);
      });
      // Caught: a quick swell and fade where it was.
      bursts.current = bursts.current.filter((b) => ms - b.at < BURST_MS);
      for (const b of bursts.current) {
        const p = (ms - b.at) / BURST_MS;
        const k = pan[b.i] as Kernel;
        draw(k.look, POSE.popcorn, b.x, b.y, POPCORN_W * k.size * (1 + p * 0.8), 0, 1 - p);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [pan, sheet, reduced]);

  useEffect(() => () => {
    if (pending.current !== null) window.clearTimeout(pending.current);
  }, []);

  const others = Object.entries(state.counts).filter(([id]) => id !== me);
  return (
    <div class="popcorn" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={text({ en: `🍿 ${mine}`, fr: `🍿 ${mine}` })} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      {others.length > 0 && (
        <ul class="popcorn__rivals" aria-label={text({ en: 'Players', fr: 'Joueurs' })}>
          {others.map(([id, n]) => (
            <li key={id}>
              <Avatars text={`${avatarOf(id)} ${n}`} />
            </li>
          ))}
        </ul>
      )}
      <canvas
        ref={canvas}
        class="popcorn__pan"
        onPointerDown={onDown}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={text({ en: 'The popcorn pan', fr: 'La poêle à pop-corn' })}
      />
      {countdown > 0 && <p class="popcorn__countdown" aria-live="assertive">{countdown}</p>}
      <p class="visually-hidden" aria-live="polite">
        {text({ en: `${mine} popcorn`, fr: `${mine} pop-corn` })}
      </p>
    </div>
  );
}
