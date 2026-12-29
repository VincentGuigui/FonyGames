import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { ORBI_COOP_MIN_PLAYERS, ORBI_MAX_PLAYERS, ORBI_MIN_PLAYERS, type ClientMessage, type OrbiState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { FIGURE, ORBI_MODES, groupsDone, mayTurn, nextTurn, normaliseOrbiEndless, normaliseOrbiMode, play, turn, turnsIn, undoOf, type Act, type Board, type Cells, type OrbiMode, type Ring, type Turn } from '../../../../shared/orbicube';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { crack, group as groupSound, hint as hintSound, notch, over, prepareSounds, settle, shatter, solved as solvedSound } from './sfx';
import { draw, ringMeant, ringsNear, sweep, viewOf, type Finger, type Shift } from './render';
import iceUrl from './art/ice.svg?url&no-inline';
import './orbicube.css';

/**
 * Orbicube's room screen. Spec: docs/specs/games/orbicube.md §4–§6
 *
 * A turn shows at once: the board drawn is the referee's, plus the moves of mine
 * it has not answered yet.
 */

type Options = { mode: OrbiMode; endless: boolean };
const DEFAULT_OPTIONS: Options = { mode: 'race', endless: false };
const normaliseOptions = (raw: unknown): Options => ({ mode: normaliseOrbiMode(raw), endless: normaliseOrbiEndless(raw) });

const MODE_TEXT: Record<OrbiMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  race: { name: { en: 'Race', fr: 'Course' }, blurb: { en: 'Solve the most Orbicubes.', fr: 'Résolvez le plus d’Orbicubes.' } },
  coop: { name: { en: 'Co-op', fr: 'Coop' }, blurb: { en: 'Work together: each player turns only their own rings.', fr: 'Coopérez : chaque joueur ne tourne que ses cercles.' } },
};

function OptionsPicker({ value, onChange, editable }: { value: Options; onChange: (o: Options) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="orbi-options" disabled={!editable}>
      <legend class="orbi-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {ORBI_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value.mode === mode}
          class={`orbi-options__mode${value.mode === mode ? ' orbi-options__mode--on' : ''}`}
          disabled={!editable}
          onClick={() => onChange({ ...value, mode })}
        >
          <b>{text(MODE_TEXT[mode].name)}</b>
          <span>{text(MODE_TEXT[mode].blurb)}</span>
        </button>
      ))}
      <div class="orbi-options__pair" role="radiogroup" aria-label={text({ en: 'Length', fr: 'Durée' })}>
        {[false, true].map((endless) => (
          <button
            key={`${endless}`}
            type="button"
            role="radio"
            aria-checked={value.endless === endless}
            class={`orbi-options__mode${value.endless === endless ? ' orbi-options__mode--on' : ''}`}
            disabled={!editable}
            onClick={() => onChange({ ...value, endless })}
          >
            <b>{endless ? text({ en: 'No time limit', fr: 'Sans limite' }) : text({ en: '5 min', fr: '5 min' })}</b>
          </button>
        ))}
      </div>
      {!editable && <p class="howto__aside">{text({ en: 'The host picks these.', fr: 'L’hôte choisit ces réglages.' })}</p>}
    </fieldset>
  );
}

export function OrbiRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <OrbiRoomInner game={card} code={code} />}</RoomGate>;
}

function OrbiRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<OrbiState | null>(null);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'orbicube') setState(msg.d);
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
    clientRef.current?.send({ t: 'start', d: { mode: 'orbi', solo, orbi: { ...options } } });
  }, [solo, options]);
  const canStart = room.isHost && enoughToStart(room.connected, [options.mode === 'coop' ? ORBI_COOP_MIN_PLAYERS : ORBI_MIN_PLAYERS, ORBI_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const coop = state.mode === 'coop';
    const shared = state.boards[0]?.solved ?? 0;
    const rows = coop
      ? []
      : state.seats
          .map((id, seat) => ({ id, board: state.boards[seat] as Board }))
          .sort((a, b) => b.board.solved - a.board.solved || a.board.spent - b.board.spent)
          .map(({ id, board }) => ({
            id,
            avatar: avatarOf(id),
            name: nameOf(id),
            value: board.solved,
            unit: board.solved === 1 ? text({ en: 'puzzle', fr: 'puzzle' }) : text({ en: 'puzzles', fr: 'puzzles' }),
            detail: text({ en: `in ${board.spent} turns`, fr: `en ${board.spent} rotations` }),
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
        headline={
          coop
            ? shared === 1
              ? text({ en: 'One puzzle solved together', fr: 'Un puzzle résolu ensemble' })
              : text({ en: `${shared} puzzles solved together`, fr: `${shared} puzzles résolus ensemble` })
            : state.solo
              ? text({ en: 'Time!', fr: 'Terminé !' })
              : undefined
        }
        note={coop ? text({ en: `This room’s best: ${state.best}`, fr: `Record de la salle : ${state.best}` }) : undefined}
        rows={rows}
        me={myId}
        winner={state.winner}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    if (!state.seats.includes(myId)) {
      return (
        <div class="orbi orbi--waiting">
          <p>{text({ en: 'A round is on. You are in for the next one.', fr: 'Une manche est en cours. Vous jouez la suivante.' })}</p>
        </div>
      );
    }
    return (
      <Party
        key={state.roundId}
        card={card}
        state={state}
        me={myId}
        host={room.isHost}
        nameOf={nameOf}
        present={players.filter((p) => p.connected).map((p) => p.id)}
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
      extras={<OptionsPicker value={options} onChange={setOptions} editable={room.isHost} />}
    />
  );
}

/** A finger may still mean either of two rings until it has gone this far. */
const DECIDE_PX = 8;
const SETTLE_MS = 140;
/** Another player's turn, slow enough to follow. */
const WATCH_MS = 320;
const SOLVED_MS = 1000;
/**
 * Feature switch, how a hint is earned: hammering the ice it is caught in (`tap`),
 * or waiting, always as long (`fixed`) or ten seconds more each time (`growing`).
 */
const HINT_UNLOCK = 'tap' as 'tap' | 'fixed' | 'growing';
/** Taps to break the ice. */
const ICE_TAPS = 20;
/** Looks of the ice before it breaks, each more cracked: the sprite's cells but the last. */
const ICE_STAGES = 4;
/** How long the next hint takes to fill, after `used` of them on this puzzle. */
const hintFillMs = (used: number): number => (HINT_UNLOCK === 'growing' ? 10_000 * (used + 1) : 15_000);
/** A move not answered by then is sent again. */
const RESEND_MS = 1500;

type PartyProps = {
  card: GameCard;
  state: OrbiState;
  me: string;
  host: boolean;
  present: string[];
  avatarOf: (id: string) => string;
  nameOf: (id: string) => string;
  now: () => number;
  send: (msg: ClientMessage) => void;
};

type Move = { n: number; puzzle: number; act: Act; at: number };
type Hold = { id: number; from: Finger; rings: number[]; ring: number | null; last: Finger; off: number; swing: number; notch: number };

/** Where a ring shown turning by `quarters` comes from: the short way round. */
const startOf = (quarters: number): number => (quarters === 3 ? 1 : -quarters);
const quartersOf = (off: number): number => ((Math.round(off) % 4) + 4) % 4;

function Party({ card, state, me, host, present, avatarOf, nameOf, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const seat = state.seats.indexOf(me);
  const coop = state.mode === 'coop';
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, present, now, send });
  live.current = { state, present, now, send };
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const mine = (family: number): boolean => !coop || mayTurn(live.current.state.seats, live.current.present, me, family);

  const next = useRef((state.acks[seat] ?? 0) + 1);
  const moves = useRef<Move[]>([]);
  const boardNow = (): Board => {
    const s = live.current.state;
    return moves.current.reduce((b, m) => (m.puzzle === b.solved ? play(s.seed, b, m.act) : b), s.boards[coop ? 0 : seat] as Board);
  };
  const [board, setBoard] = useState(boardNow);
  const boardRef = useRef(board);
  const hold = useRef<Hold | null>(null);
  const easing = useRef<(Shift & { at: number; ms: number }) | null>(null);
  /** The figure just solved, shown spinning before the next one. */
  const cheer = useRef<{ cells: Cells; at: number } | null>(null);
  const [clock, setClock] = useState(now);

  /** My hints on this puzzle: how many are used, since when the next one is counted, the taps on its ice, the turn on show. */
  const [hints, setHints] = useState<{ used: number; from: number; taps: number; shown: Turn | null }>(() => ({ used: 0, from: Math.max(now(), state.startsAt), taps: 0, shown: null }));
  const hintRef = useRef(hints);
  const keepHints = (h: typeof hints): void => {
    hintRef.current = h;
    setHints(h);
  };

  /** A puzzle just come up, or started over: hints from the first again. */
  const freshHints = (): void => keepHints({ used: 0, from: live.current.now(), taps: 0, shown: null });

  /** Show a board, sounding what the turn that led there brought together. */
  const show = (b: Board, by: Turn | null): void => {
    const was = boardRef.current;
    boardRef.current = b;
    setBoard(b);
    if (b.solved > was.solved) freshHints();
    else if (b.cells !== was.cells) keepHints({ ...hintRef.current, shown: null });
    if (!by) return;
    const solvedIt = b.solved > was.solved;
    const cells = solvedIt ? turn(was.cells, by.ring, by.quarters) : b.cells;
    const before = groupsDone(was.cells);
    const gained = groupsDone(cells).flatMap((done, g) => (done && !before[g] ? [g] : []));
    if (solvedIt) {
      cheer.current = { cells, at: performance.now() };
      solvedSound();
      navigator.vibrate?.([20, 40, 20, 40, 60]);
    } else if (gained.length > 0) {
      gained.forEach(groupSound);
      navigator.vibrate?.(25);
    }
  };

  // The referee's word: drop the moves it has answered; another's turn is shown turning.
  const heard = useRef(state.last ? `${state.last.id}/${state.last.n}` : '');
  useEffect(() => {
    const ack = state.acks[seat] ?? 0;
    moves.current = moves.current.filter((m) => m.n > ack);
    const last = state.last;
    const key = last ? `${last.id}/${last.n}` : '';
    const theirs = coop && last !== null && last.id !== me && last.ring >= 0 && key !== heard.current;
    const restarted = last !== null && last.id !== me && last.ring < 0 && key !== heard.current;
    heard.current = key;
    if (theirs) easing.current = { ring: last.ring, off: startOf(last.quarters), swing: 0, at: performance.now(), ms: WATCH_MS };
    show(boardNow(), theirs ? { ring: last.ring, quarters: last.quarters } : null);
    if (coop && restarted) freshHints();
  }, [state]);

  const tell = (m: Move): void =>
    live.current.send(
      typeof m.act === 'object'
        ? { t: 'orbi-turn', d: { roundId: state.roundId, n: m.n, puzzle: m.puzzle, ...m.act } }
        : { t: m.act === 'undo' ? 'orbi-undo' : 'orbi-reset', d: { roundId: state.roundId, n: m.n, puzzle: m.puzzle } },
    );
  const make = (act: Act): void => {
    const m: Move = { n: next.current++, puzzle: boardRef.current.solved, act, at: performance.now() };
    moves.current.push(m);
    tell(m);
    show(boardNow(), typeof act === 'object' ? act : null);
    if (act === 'reset') freshHints();
  };
  /** May I take back the last turn? In `coop`, only on a ring of mine. */
  const back = undoOf(board);
  const canUndo = back !== null && mine((FIGURE[back.ring] as Ring).family);
  const undo = (): void => {
    const t = undoOf(boardRef.current);
    if (!t || hold.current || cheer.current || !inRound() || !mine((FIGURE[t.ring] as Ring).family)) return;
    settle();
    easing.current = { ring: t.ring, off: startOf(t.quarters), swing: 0, at: performance.now(), ms: WATCH_MS };
    make('undo');
  };

  const inRound = (): boolean => {
    const n = live.current.now();
    return n >= state.startsAt && n < (state.endsAt ?? Infinity);
  };

  const ask = (): void => {
    const h = hintRef.current;
    const n = live.current.now();
    if (h.shown || cheer.current || !inRound()) return;
    if (HINT_UNLOCK === 'tap') {
      const taps = h.taps + 1;
      navigator.vibrate?.(taps < ICE_TAPS ? 8 : [15, 25, 40]);
      if (taps < ICE_TAPS) {
        crack(taps);
        keepHints({ ...h, taps });
        return;
      }
      shatter();
    } else if (n < h.from + hintFillMs(h.used)) return;
    hintSound();
    keepHints({ used: h.used + 1, from: n, taps: 0, shown: nextTurn(state.seed, boardRef.current) });
  };

  const at = (e: PointerEvent): Finger => {
    const box = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const view = (): ReturnType<typeof viewOf> => viewOf(canvas.current?.clientWidth ?? 1, canvas.current?.clientHeight ?? 1);

  const grab = (e: PointerEvent): void => {
    e.preventDefault();
    if (hold.current || cheer.current || !inRound()) return;
    const from = at(e);
    const rings = ringsNear(view(), from, mine);
    if (rings.length === 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    hold.current = { id: e.pointerId, from, rings, ring: null, last: from, off: 0, swing: 0, notch: 0 };
  };
  const drag = (e: PointerEvent): void => {
    const h = hold.current;
    if (!h || h.id !== e.pointerId) return;
    const p = at(e);
    if (h.ring === null) {
      if (Math.hypot(p.x - h.from.x, p.y - h.from.y) < DECIDE_PX) return;
      h.ring = ringMeant(view(), h.rings, h.from, p);
      easing.current = null;
    }
    const { quarters, angle } = sweep(view(), FIGURE[h.ring] as Ring, h.last, p);
    h.off += quarters;
    h.swing += angle;
    h.last = p;
    if (Math.round(h.off) !== h.notch) {
      h.notch = Math.round(h.off);
      notch();
    }
  };
  const drop = (e: PointerEvent, keep: boolean): void => {
    const h = hold.current;
    if (!h || h.id !== e.pointerId) return;
    hold.current = null;
    if (h.ring === null) return;
    const quarters = keep && inRound() ? quartersOf(h.off) : 0;
    easing.current = { ring: h.ring, off: quarters === 0 && !keep ? h.off : h.off - Math.round(h.off), swing: h.swing, at: performance.now(), ms: SETTLE_MS };
    if (quarters === 0) return;
    settle();
    make({ ring: h.ring, quarters });
  };

  // Every frame: the figure, and whatever is moving on it.
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (!el || !g) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const t = performance.now();
      const shifts: Shift[] = [];
      const ease = easing.current;
      if (ease) {
        const left = 1 - (t - ease.at) / ease.ms;
        if (left <= 0) easing.current = null;
        else shifts.push({ ring: ease.ring, off: ease.off * left * left, swing: ease.swing * left * left });
      }
      const held = hold.current;
      if (held && held.ring !== null) shifts.push({ ring: held.ring, off: held.off, swing: held.swing });
      const party = cheer.current;
      if (party && t - party.at > SOLVED_MS) cheer.current = null;
      draw(g, w, h, dpr, {
        cells: cheer.current?.cells ?? boardRef.current.cells,
        shifts,
        lit: held ? (held.ring === null ? held.rings : [held.ring]) : ease ? [ease.ring] : [],
        held: held !== null && held.ring !== null,
        mine,
        hint: cheer.current ? null : hintRef.current.shown,
        time: reduced ? 0.5 : t / 700,
        spin: cheer.current && !reduced ? Math.max(0, Math.min(1, (t - cheer.current.at - 250) / (SOLVED_MS - 300))) : null,
        glow: reduced ? 0 : Math.sin(t / 260),
      });
    };
    raf = requestAnimationFrame(frame);
    const beat = window.setInterval(() => {
      setClock(live.current.now());
      const t = performance.now();
      if (moves.current[0] && t - moves.current[0].at > RESEND_MS) {
        for (const m of moves.current) {
          m.at = t;
          tell(m);
        }
      }
    }, 100);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(beat);
    };
  }, []);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const endless = state.endsAt === null;
  const left = state.endsAt === null ? Infinity : Math.max(0, Math.ceil((state.endsAt - Math.max(clock, state.startsAt)) / 1000));
  /** Time left, or time gone by when there is no limit. */
  const shownTime = endless ? Math.max(0, Math.floor((clock - state.startsAt) / 1000)) : left;
  /** Ending takes a second tap, soon after the first. */
  const [ending, setEnding] = useState(false);
  useEffect(() => {
    if (!ending) return;
    const id = window.setTimeout(() => setEnding(false), 3000);
    return () => clearTimeout(id);
  }, [ending]);
  useEffect(() => {
    if (left === 0) over();
  }, [left === 0]);

  /** How full the next hint is, 0 to 1. */
  const filled = Math.max(0, Math.min(1, (clock - hints.from) / hintFillMs(hints.used)));
  const shown = hints.shown;
  const family = shown ? (FIGURE[shown.ring] as Ring).family : 0;
  const holder = shown && !mine(family) ? state.seats.find((id, i) => i % 3 === family && present.includes(id)) : undefined;
  const least = turnsIn(board.solved);
  /** `coop` opens on whose rings are whose; from the first turn or tap, the line is the hint's. */
  const ringsLine = coop && board.solved === 0 && board.turns === 0 && hints.taps === 0;
  const inviting = HINT_UNLOCK === 'tap' && !shown && !ringsLine;

  return (
    <div class="orbi" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar score={{ value: `${Math.floor(shownTime / 60)}:${String(shownTime % 60).padStart(2, '0')}` }} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <p class="orbi__score" aria-live="polite">
        <b>{text({ en: `Puzzle ${board.solved + 1}`, fr: `Puzzle ${board.solved + 1}` })}</b>
        <span>
          {text({ en: `Can be done in ${least} turns`, fr: `Faisable en ${least} rotations` })}
          {board.turns > 0 && text({ en: ` · ${board.turns} made`, fr: ` · ${board.turns} ${board.turns === 1 ? 'faite' : 'faites'}` })}
        </span>
      </p>
      <canvas
        ref={canvas}
        class="orbi__figure"
        role="img"
        aria-label={text({ en: 'Nine crossing rings of coloured beads', fr: 'Neuf cercles entrecroisés de billes de couleur' })}
        onPointerDown={grab}
        onPointerMove={drag}
        onPointerUp={(e) => drop(e, true)}
        onPointerCancel={(e) => drop(e, false)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div class="orbi__foot">
        <p class={`orbi__line${inviting ? ' orbi__line--tap' : ''}`} aria-live="polite">
          {shown
            ? `💡 ${shown.quarters === 2 ? text({ en: 'Half a turn', fr: 'Un demi-tour' }) : text({ en: 'A quarter turn', fr: 'Un quart de tour' })}${holder ? text({ en: ` for ${nameOf(holder)}`, fr: ` pour ${nameOf(holder)}` }) : ''}`
            : inviting
              ? text({ en: '↙\uFE0E Tap to unlock a hint', fr: '↙\uFE0E Tapez pour débloquer un indice' })
              : ringsLine
                ? text({ en: 'Your rings are the bold ones.', fr: 'Vos cercles sont les plus marqués.' })
                : ''}
        </p>
        <div class="orbi__tools">
          {HINT_UNLOCK === 'tap' ? (
            <button
              type="button"
              class={`orbi__ice${hints.taps > 0 && !shown ? (hints.taps % 2 ? ' orbi__ice--hit' : ' orbi__ice--hit-again') : ''}${shown ? ' orbi__ice--broken' : ''}`}
              style={{ '--ice': `url("${iceUrl}")`, '--stage': `${((shown ? ICE_STAGES : Math.floor((hints.taps / ICE_TAPS) * ICE_STAGES)) / ICE_STAGES) * 100}%` } as JSX.CSSProperties}
              disabled={countdown > 0 || left === 0}
              aria-label={text({ en: 'Hint: tap again and again to break the ice', fr: 'Indice : tapez plusieurs fois pour briser la glace' })}
              onPointerDown={ask}
              onClick={(e) => { if (e.detail === 0) ask(); }}
            />
          ) : (
            <button
              type="button"
              class={`orbi__hint${filled === 1 && !shown ? ' orbi__hint--ready' : ''}`}
              style={{ '--fill': `${filled * 100}%` } as JSX.CSSProperties}
              disabled={filled < 1 || shown !== null || countdown > 0 || left === 0}
              aria-label={text({ en: 'Hint: show the next turn', fr: 'Indice : montrer le prochain coup' })}
              onClick={ask}
            >
              <span>💡</span>
            </button>
          )}
          <button type="button" class="orbi__again" disabled={!canUndo || countdown > 0 || left === 0} onClick={undo}>
            {text({ en: '↶ Undo', fr: '↶ Annuler' })}
          </button>
          <button type="button" class="orbi__again" disabled={board.turns === 0 || countdown > 0 || left === 0} onClick={() => { if (!hold.current && !cheer.current) make('reset'); }}>
            {text({ en: '↺ Start over', fr: '↺ Recommencer' })}
          </button>
        </div>
        {!coop && state.seats.length > 1 && (
          <ul class="orbi__others">
            <li class="orbi__others-label">{text({ en: 'On puzzle', fr: 'Au puzzle' })}</li>
            {state.seats.map((id, i) => (id === me ? null : <li key={id}><Avatars text={avatarOf(id)} /> <b>{(state.boards[i]?.solved ?? 0) + 1}</b></li>))}
          </ul>
        )}
      </div>
      {endless && host && countdown <= 0 && (
        <button
          type="button"
          class={`orbi__end${ending ? ' orbi__end--sure' : ''}`}
          onClick={() => (ending ? live.current.send({ t: 'orbi-end', d: { roundId: state.roundId } }) : setEnding(true))}
        >
          {ending ? text({ en: 'End for everyone?', fr: 'Finir pour tous ?' }) : text({ en: 'End', fr: 'Terminer' })}
        </button>
      )}
      {countdown > 0 && <p class="orbi__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}
