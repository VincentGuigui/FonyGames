import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { CLIMB_MAX_PLAYERS, CLIMB_MIN_PLAYERS, type ClimbSide, type ClimbState, type ClimbWhy, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  FALL_MS, FLAG, REST_MS, cellsOf, duosOf, fits, heightOf, kindAt, landing, normaliseTurn, stuck, sweep, turned, walk,
  type Climber, type Piece,
} from '../../../../shared/climbDuo';
import { useGameRoom } from '../../core/room/useRoom';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameOrientation } from '../../core/screen';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { drawBoard, drawNext, drawRival, type Pop } from './render';
import * as sfx from './sfx';
import './climb-duo.css';

/**
 * Climb Duo's room screen. Spec: docs/specs/games/climb-duo.md §4–§6
 *
 * The builder's phone moves the falling piece and tells the referee; the
 * climber's phone takes its steps at once and again on what the referee says.
 */

type Turn = { turn: number };
const readTurn = (raw: unknown): Turn => ({ turn: normaliseTurn(raw) });

/** The round as this phone knows it, kept out of the renders. */
type World = {
  roundId: number;
  seed: number;
  duos: ClimbSide[];
  mine: number;
  /** The piece as this builder has moved it. */
  piece: Piece;
  /** Settled here, and not yet by the referee. */
  sent: boolean;
  fallAt: number;
  restAt: number;
  /** Steps the referee has not answered. */
  steps: { k: number; dir: -1 | 1 }[];
  k: number;
  seen: Climber;
  pops: Pop[];
};

export function DuoRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <DuoRoomInner game={card} code={code} />}</RoomGate>;
}

function DuoRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<ClimbState | null>(null);
  const world = useRef<World | null>(null);
  const meRef = useRef<string | undefined>(undefined);

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'climb') {
      const mine = Math.max(0, msg.d.duos.findIndex((d) => d.ids.includes(meRef.current ?? '')));
      const side = msg.d.duos[mine]!;
      const t0 = performance.now();
      world.current = {
        roundId: msg.d.roundId, seed: msg.d.seed, duos: msg.d.duos, mine, piece: { ...side.piece }, sent: false,
        fallAt: t0, restAt: 0, steps: [], k: side.k, seen: { ...side.climber }, pops: [],
      };
      setState(msg.d);
      return;
    }
    const w = world.current;
    if (!w) return;
    if (msg.t === 'climb-now' && msg.d.roundId === w.roundId) {
      const d = w.duos[msg.d.duo];
      if (!d) return;
      Object.assign(d, { piece: msg.d.piece, rev: msg.d.rev, climber: msg.d.climber, k: msg.d.k });
      if (msg.d.duo === w.mine) w.steps = w.steps.filter((s) => s.k > d.k);
    }
    if (msg.t === 'climb-board' && msg.d.roundId === w.roundId) {
      w.duos[msg.d.duo] = msg.d.side;
      if (msg.d.duo === w.mine) changed(w, msg.d.side, msg.d.why);
    }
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

  const [{ turn }, setTurn] = useLobbyOptions<Turn>(room, readTurn, { turn: 0 });
  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'climb', solo, climb: { turn } } });
  }, [solo, turn]);
  const even = room.connected % 2 === 0;
  const canStart = room.isHost && enoughToStart(room.connected, [CLIMB_MIN_PLAYERS, CLIMB_MAX_PLAYERS], solo) && (even || solo);

  if (state && state.phase === 'done') {
    const rows = state.duos
      .map((d, i) => ({ id: d.ids.find((id) => id === myId) ?? d.ids[0]!, ids: d.ids, best: d.best, out: d.out, won: state.winners.includes(i) }))
      .sort((a, b) => Number(b.won) - Number(a.won) || Number(a.out) - Number(b.out) || b.best - a.best);
    const won = rows.filter((r) => r.won);
    const first = won.length === 1 ? won[0]! : null;
    const names = (ids: string[]): string => ids.map(nameOf).join(' & ');
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={rows.map((r) => ({ id: r.id, avatar: avatarOf(r.ids[1] ?? r.ids[0]!), name: names(r.ids), value: `${r.best}/${FLAG}`, out: r.out }))}
        me={myId}
        winner={first?.id ?? null}
        headline={
          first === null ? (won.length > 1 ? text({ en: 'Neck and neck!', fr: 'À égalité !' }) : undefined)
          : first.id === myId ? text({ en: 'Your duo won!', fr: 'Votre duo a gagné !' })
          : text({ en: `${names(first.ids)} won!`, fr: `${names(first.ids)} ont gagné !` })
        }
        onAgain={start}
        canAct={canStart}
        note={!even && !solo ? text({ en: 'One more player needed: duos only.', fr: 'Il manque un joueur : on joue en duo.' }) : undefined}
      />
    );
  }

  if (state && myId !== undefined) {
    return <Board key={state.roundId} card={card} state={state} world={world} me={myId} nameOf={nameOf} avatarOf={avatarOf} now={() => clientRef.current?.now() ?? Date.now()} send={(msg) => clientRef.current?.send(msg)} />;
  }

  const here = players.filter((p) => p.connected);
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
        <section class="panel duo-pairs">
          <h2 class="panel__heading">{text({ en: 'Duos', fr: 'Duos' })}</h2>
          <ul>
            {duosOf(here.map((p) => p.id), turn).map((ids) => (
              <li key={ids.join()}>
                <span>🧱 <Avatars text={`${avatarOf(ids[0]!)} ${nameOf(ids[0]!)}`} /></span>
                <span>🧗 <Avatars text={ids[1] === undefined ? '…' : `${avatarOf(ids[1])} ${nameOf(ids[1])}`} /></span>
              </li>
            ))}
          </ul>
          {!even && <p role="status">{text({ en: 'One more player needed: duos only.', fr: 'Il manque un joueur : on joue en duo.' })}</p>}
          {room.isHost && here.length > 2 && <button type="button" class="btn" onClick={() => setTurn({ turn: (turn + 1) % (here.length - 1) })}>{text({ en: 'Change duos', fr: 'Changer les duos' })}</button>}
        </section>
      }
    />
  );
}

/** One's own board as the referee has it now, and what that sounds like. */
function changed(w: World, side: ClimbSide, why: ClimbWhy[]): void {
  const at = performance.now();
  w.steps = w.steps.filter((s) => s.k > side.k);
  w.sent = false;
  if (side.piece.n !== w.piece.n || why.some((q) => q.what === 'swap')) {
    w.piece = { ...side.piece };
    w.fallAt = at;
    w.restAt = 0;
  } else {
    const kind = kindAt(w.seed, w.piece.n);
    while (!fits(side.board, cellsOf(kind, w.piece)) && w.piece.y < side.piece.y) w.piece.y++;
    if (!fits(side.board, cellsOf(kind, w.piece))) w.piece = { ...side.piece };
  }
  for (const { what, rows } of why) {
    if (rows.length > 0 && what !== 'warn') w.pops.push({ rows, at, colour: what === 'lock' ? '#fff' : '#FF4654' });
    if (what === 'lock') rows.length > 0 ? sfx.line(rows.length) : sfx.settle();
    if (what === 'squash' || what === 'free') {
      sfx.squash();
      navigator.vibrate?.([50, 30, 80]);
    }
    if (what === 'warn') sfx.warn();
    if (what === 'attack') {
      sfx.hit();
      navigator.vibrate?.(60);
    }
    if (what === 'swap') {
      sfx.swap();
      navigator.vibrate?.([40, 40, 40, 40, 120]);
    }
  }
}

type Sending = Parameters<NonNullable<ReturnType<typeof useGameRoom>['room']['client']>['send']>[0];
type BoardProps = {
  card: GameCard;
  state: ClimbState;
  world: { current: World | null };
  me: string;
  nameOf: (id: string) => string;
  avatarOf: (id: string) => string;
  now: () => number;
  send: (msg: Sending) => void;
};

/** The room refuses a flood: a moving piece is told at most this often. */
const TELL_MS = 80;
/** A button held: the wait before it repeats, then between two moves. */
const HOLD_MS = 190;
const SLIDE_MS = 70;
const STEP_MS = 140;
const FLICK = 36;
const ACT = { west: 'west', east: 'east', left: 'left', right: 'right', turn: 'turn', drop: 'drop' } as const;

type View = { clock: number; duo: ClimbSide | null; kind: number; stuck: boolean; warned: boolean };

/** A canvas as sharp as the screen, and its size in CSS pixels. */
function ready(el: HTMLCanvasElement | null): [CanvasRenderingContext2D, number, number] | null {
  const g = el?.getContext('2d');
  if (!el || !g || el.clientWidth === 0) return null;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const [w, h] = [Math.round(el.clientWidth * dpr), Math.round(el.clientHeight * dpr)];
  if (el.width !== w || el.height !== h) Object.assign(el, { width: w, height: h });
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [g, el.clientWidth, el.clientHeight];
}

function Board({ card, state, world, me, nameOf, avatarOf, now, send }: BoardProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const next = useRef<HTMLCanvasElement>(null);
  const rivals = useRef(new Map<number, HTMLCanvasElement>());
  const [view, setView] = useState<View>({ clock: now(), duo: world.current?.duos[world.current.mine] ?? null, kind: 0, stuck: false, warned: false });
  const live = useRef({ now, send, avatarOf });
  live.current = { now, send, avatarOf };
  const told = useRef({ at: 0, dirty: false });
  const held = useRef<{ what: string; at: number } | null>(null);

  /** What this player does now: both, when testing alone. */
  const role = (w: World): { builds: boolean; climbs: boolean; d: ClimbSide } => {
    const d = w.duos[w.mine]!;
    const seat = d.ids.indexOf(me);
    const one = d.ids.length < 2;
    return { d, builds: seat >= 0 && (one || seat === (d.swapped ? 1 : 0)), climbs: seat >= 0 && (one || seat === (d.swapped ? 0 : 1)) };
  };
  const free = (d: ClimbSide): boolean => live.current.now() >= state.startsAt && live.current.now() >= d.swapUntil && !d.out;

  const tellPiece = (w: World, d: ClimbSide, lock: boolean): void => {
    told.current = { at: performance.now(), dirty: false };
    live.current.send({ t: 'climb-piece', d: { roundId: w.roundId, n: w.piece.n, rev: d.rev, x: w.piece.x, y: w.piece.y, r: w.piece.r, lock } });
    if (lock) w.sent = true;
  };

  const act = (what: string): void => {
    const w = world.current;
    if (!w) return;
    const { d, builds, climbs } = role(w);
    if (!free(d)) return;
    if (what === 'west' || what === 'east') {
      if (!climbs || d.downUntil > 0) return;
      const dir = what === 'east' ? 1 : -1;
      const from = where(w, d);
      w.steps.push({ k: ++w.k, dir });
      const to = where(w, d);
      if (to.y > from.y) sfx.climb();
      else if (to.x !== from.x) sfx.step();
      live.current.send({ t: 'climb-step', d: { roundId: w.roundId, k: w.k, dir } });
      return;
    }
    if (!builds) return;
    if (what === 'free') {
      if (d.downUntil === 0) live.current.send({ t: 'climb-free', d: { roundId: w.roundId } });
      return;
    }
    if (w.sent) return;
    const kind = kindAt(w.seed, w.piece.n);
    if (what === 'drop') {
      w.piece = landing(d.board, kind, w.piece);
      return tellPiece(w, d, true);
    }
    const to = what === 'turn' ? turned(d.board, kind, w.piece)
      : what === 'down' ? { ...w.piece, y: w.piece.y - 1 }
      : { ...w.piece, x: w.piece.x + (what === 'right' ? 1 : -1) };
    if (!to || !fits(d.board, cellsOf(kind, to))) return;
    if (what === 'turn') sfx.turn();
    if (what === 'down') w.fallAt = performance.now();
    w.piece = to;
    w.restAt = 0;
    told.current.dirty = true;
  };
  const actRef = useRef(act);
  actRef.current = act;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let viewAt = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const w = world.current;
      const on = ready(canvas.current);
      if (!w || !on) return;
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const { d, builds } = role(w);
      const time = live.current.now();

      const h = held.current;
      if (h && t >= h.at) {
        h.at = t + (h.what === 'west' || h.what === 'east' ? STEP_MS : SLIDE_MS);
        actRef.current(h.what);
      }
      const kind = kindAt(w.seed, builds ? w.piece.n : d.piece.n);
      if (!free(d)) w.fallAt = t;
      else if (builds && !w.sent) {
        const under = { ...w.piece, y: w.piece.y - 1 };
        if (fits(d.board, cellsOf(kind, under))) {
          w.restAt = 0;
          if (t - w.fallAt >= FALL_MS) {
            w.fallAt = t;
            w.piece = under;
            told.current.dirty = true;
          }
        } else if (w.restAt === 0) w.restAt = t;
        else if (t - w.restAt >= REST_MS) tellPiece(w, d, true);
        if (told.current.dirty && !w.sent && t - told.current.at >= TELL_MS) tellPiece(w, d, false);
      }

      const piece = builds ? w.piece : d.piece;
      const down = d.downUntil > 0;
      let at = where(w, d);
      // The builder's piece is ahead of what the referee knows: so is whoever stands under it.
      if (builds && !down) at = sweep(d.board, kind, d.piece, piece, at) ?? at;
      const pull = Math.min(1, dt * 24);
      w.seen = Math.hypot(at.x - w.seen.x, at.y - w.seen.y) > 5 ? { ...at } : { x: w.seen.x + (at.x - w.seen.x) * pull, y: w.seen.y + (at.y - w.seen.y) * pull };
      w.pops = w.pops.filter((p) => t - p.at < 380);
      const to = landing(d.board, kind, piece);
      const settled = builds && w.sent;
      drawBoard(...on, {
        board: d.board, kind, piece, shadow: settled ? null : { cells: cellsOf(kind, to), bad: !down && sweep(d.board, kind, piece, to, at) === null },
        climber: at, seen: w.seen, avatar: live.current.avatarOf(d.ids[1] ?? d.ids[0]!), down, hits: d.hits.flatMap((q) => q.rows), pops: w.pops, t, reduced,
      });
      const box = ready(next.current);
      if (box) drawNext(...box, kindAt(w.seed, piece.n + 1));
      for (const [i, el] of rivals.current) {
        const o = w.duos[i];
        const r = ready(el);
        if (o && r) drawRival(...r, o.board, o.climber, live.current.avatarOf(o.ids[1] ?? o.ids[0]!), o.hits.flatMap((q) => q.rows));
      }
      if (t - viewAt > 120) {
        viewAt = t;
        setView({ clock: time, duo: d, kind, stuck: !down && heightOf(d.board) > 1 && stuck(d.board, d.climber), warned: d.hits.length > 0 });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const keys: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'turn', ArrowDown: 'down', Space: 'drop', KeyA: 'west', KeyD: 'east' };
    const key = (e: KeyboardEvent): void => {
      const w = world.current;
      let what = keys[e.code];
      if (!what || !w || (e.target as HTMLElement).closest?.('input')) return;
      e.preventDefault();
      const { builds } = role(w);
      if (!builds && what === 'left') what = 'west';
      if (!builds && what === 'right') what = 'east';
      if (e.type === 'keyup') {
        if (held.current?.what === what) held.current = null;
      } else if (!e.repeat) {
        act(what);
        if (what !== 'turn' && what !== 'drop') held.current = { what, at: performance.now() + HOLD_MS };
      }
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, []);

  const finger = useRef<{ id: number; x: number; y: number; from: number; at: number; moved: boolean; done: boolean } | null>(null);
  const down = (e: PointerEvent): void => {
    if (finger.current || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: e.clientY, at: performance.now(), moved: false, done: false };
  };
  const move = (e: PointerEvent): void => {
    const f = finger.current;
    const el = canvas.current;
    const w = world.current;
    if (!f || !el || !w || f.id !== e.pointerId || f.done) return;
    const { builds } = role(w);
    const dy = e.clientY - f.from;
    // Up or down counts once, and never in the middle of a slide: a drop cannot be taken back.
    if (builds && !f.moved && Math.abs(dy) > FLICK && Math.abs(dy) > 1.5 * Math.abs(e.clientX - f.x)) {
      f.done = true;
      return act(dy < 0 ? 'turn' : 'drop');
    }
    const cell = el.clientWidth / 8;
    while (Math.abs(e.clientX - f.x) >= cell * 0.8) {
      const dir = Math.sign(e.clientX - f.x);
      f.x += dir * cell * 0.8;
      f.moved = true;
      act(builds ? (dir > 0 ? 'right' : 'left') : dir > 0 ? 'east' : 'west');
    }
  };
  const up = (e: PointerEvent): void => {
    const f = finger.current;
    if (!f || f.id !== e.pointerId) return;
    finger.current = null;
    if (e.type === 'pointercancel') return;
    if (!f.done && !f.moved && performance.now() - f.at < 350 && Math.hypot(e.clientX - f.x, e.clientY - f.from) < 12) act('turn');
  };

  const w = world.current;
  const d = view.duo;
  const now2 = w && d ? role(w) : null;
  const countdown = Math.ceil((state.startsAt - view.clock) / 1000);
  const swapping = d !== null && view.clock < d.swapUntil;
  const plays = now2 !== null && (now2.builds || now2.climbs);
  const left = Math.ceil((state.endsAt - view.clock) / 1000);
  useEffect(() => {
    held.current = null;
  }, [d?.swapped]);

  const hold = (what: string, sign: string, label: string, repeat = true): JSX.Element => (
    <button
      type="button"
      class={`duo__button duo__button--${what}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        act(what);
        if (repeat) held.current = { what, at: performance.now() + HOLD_MS };
      }}
      onPointerUp={() => (held.current = null)}
      onPointerCancel={() => (held.current = null)}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => e.detail === 0 && act(what)}
    >
      <span aria-hidden="true">{sign}</span>
    </button>
  );

  const say =
    countdown > 0 && now2 ? (now2.builds ? text({ en: 'You build', fr: 'Vous construisez' }) : now2.climbs ? text({ en: 'You climb', fr: 'Vous grimpez' }) : null)
    : !plays ? text({ en: 'You are in for the next round.', fr: 'Vous jouerez à la prochaine partie.' })
    : d?.out ? text({ en: 'Your partner has left', fr: 'Votre partenaire est parti' })
    : view.warned ? text({ en: 'Attack! These rows are going', fr: 'Attaque ! Ces lignes vont sauter' })
    : left <= 30 ? text({ en: `${left} s left`, fr: `Plus que ${left} s` })
    : null;
  const job = !now2 || !plays ? '' : now2.builds ? text({ en: '🧱 You build', fr: '🧱 Vous construisez' }) : text({ en: '🧗 You climb', fr: '🧗 Vous grimpez' });

  return (
    <div class={`duo${now2?.climbs && !now2.builds ? ' duo--climbs' : ''}`} style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={`${job} · 🚩 ${d?.climber.y ?? 0}/${FLAG}`} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="duo__stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
        <div class={`duo__frame${swapping ? ' duo__frame--swap' : ''}`}>
          <canvas ref={canvas} class="duo__board" aria-label={text({ en: 'Your duo’s board', fr: 'Le plateau de votre duo' })} />
        </div>
        <aside class="duo__side">
          <p>{text({ en: 'Next', fr: 'Ensuite' })}</p>
          <canvas ref={next} class="duo__next" aria-hidden="true" />
          {(w?.duos ?? []).map((o, i) => i !== w?.mine && (
            <figure key={i} class={`duo__rival${o.out ? ' duo__rival--out' : ''}`}>
              <canvas ref={(el) => void (el ? rivals.current.set(i, el) : rivals.current.delete(i))} aria-hidden="true" />
              <figcaption aria-label={o.ids.map(nameOf).join(' & ')}><Avatars text={`${o.ids.map(avatarOf).join('')} ${o.climber.y}`} /></figcaption>
            </figure>
          ))}
          {now2?.builds && (
            <button type="button" class={`duo__free${view.stuck ? ' duo__free--now' : ''}`} disabled={countdown > 0 || swapping || (d?.downUntil ?? 0) > 0} onClick={() => act('free')} aria-label={text({ en: 'Free your partner: costs this piece and their row', fr: 'Libérer votre partenaire : coûte cette pièce et sa ligne' })}>
              <b aria-hidden="true">🆘</b>
              {text({ en: 'Free them', fr: 'Libérer' })}
            </button>
          )}
        </aside>
        {say && !swapping && <p class="duo__say" role="status">{say}</p>}
        {countdown > 0 && <p class="duo__countdown" aria-live="assertive">{countdown}</p>}
        {swapping && d && (
          <div class="duo__swap" role="status">
            <strong>{text({ en: 'Swap!', fr: 'On échange !' })}</strong>
            <div class="duo__cross">
              <i aria-hidden="true">🧱</i>
              <i aria-hidden="true">🧗</i>
              <span><Avatars text={avatarOf(d.ids[0]!)} /><small>{nameOf(d.ids[0]!)}</small></span>
              <span><Avatars text={avatarOf(d.ids[1] ?? d.ids[0]!)} /><small>{nameOf(d.ids[1] ?? d.ids[0]!)}</small></span>
            </div>
            <em>{now2?.builds ? text({ en: 'Now you build', fr: 'À vous de construire' }) : now2?.climbs ? text({ en: 'Now you climb', fr: 'À vous de grimper' }) : ''}</em>
          </div>
        )}
      </div>
      {now2?.climbs && (
        <div key={`c${d?.swapped}`} class="duo__pad duo__pad--climber">
          {hold(ACT.west, '◀', text({ en: 'Step left', fr: 'Pas à gauche' }))}
          {hold(ACT.east, '▶', text({ en: 'Step right', fr: 'Pas à droite' }))}
        </div>
      )}
      {now2?.builds && (
        <div key={`b${d?.swapped}`} class="duo__pad">
          {hold(ACT.left, '◀', text({ en: 'Piece left', fr: 'Pièce à gauche' }))}
          {hold(ACT.turn, '⟳', text({ en: 'Turn', fr: 'Tourner' }), false)}
          {hold(ACT.drop, '⤓', text({ en: 'Drop', fr: 'Lâcher' }), false)}
          {hold(ACT.right, '▶', text({ en: 'Piece right', fr: 'Pièce à droite' }))}
        </div>
      )}
    </div>
  );
}

/** Where the climber is once the steps on their way have been taken. */
function where(w: World, d: ClimbSide): Climber {
  if (d.downUntil > 0) return d.climber;
  const cells = cellsOf(kindAt(w.seed, d.piece.n), d.piece);
  return w.steps.reduce((c, s) => walk(d.board, cells, c, s.dir), d.climber);
}
