import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { PUFF_MAX_PLAYERS, PUFF_MIN_PLAYERS, type PuffState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { BALLOONS, DEFLATE_DELAY_MS, DEFLATE_SPEED, pumped, KINDS, MAX_LEVEL, atMax, buildBalloons, maxOf, nearness, pointsAt, pulseGap, resultOf, totalOf, type Balloon, type Kind } from '../../../../shared/puffUp';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { deflate, fillTo, popped, prepareSounds, startFill, stopFill, tick, tied } from './sfx';
import knotUrl from './art/knot.webp?url&no-inline';
import './puff-up.css';

/**
 * Puff Up's room screen. Spec: docs/specs/games/puff-up.md §4
 *
 * The twelve balloons come from the round's seed; this phone plays them in
 * order — pressed to fill, tied off with the knot — and sends each result. The
 * referee scores them again from the seed.
 */

/** How much of the pump's height its handle travels. */
const PUMP_TRAVEL = 0.4;
/** How long a result shows before the next balloon comes up. */
const BEAT_MS = 700;

const COLOUR: Record<Kind, string> = { green: '#3DDC84', yellow: '#FFD23F', red: '#FF4D5E', violet: '#9B5CFF' };
const NAME: Record<Kind, { en: string; fr: string }> = {
  green: { en: 'green', fr: 'vert' },
  yellow: { en: 'yellow', fr: 'jaune' },
  red: { en: 'red', fr: 'rouge' },
  violet: { en: 'violet', fr: 'violet' },
};

export function PuffRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <PuffRoomInner game={card} code={code} />}</RoomGate>;
}

function PuffRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<PuffState | null>(null);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'puff-up') setState(msg.d);
  }, []);
  useEffect(() => prepareSounds(), []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'puff', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [PUFF_MIN_PLAYERS, PUFF_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = Object.entries(state.results)
      .map(([id, r]) => ({ id, total: totalOf(r), pops: r.filter((n) => n < 0).length }))
      .sort((a, b) => b.total - a.total)
      .map(({ id, total, pops }) => ({
        id,
        avatar: avatarOf(id),
        name: nameOf(id),
        value: text({ en: `${total} pts`, fr: `${total} pts` }),
        detail: text({ en: `💥 ×${pops}`, fr: `💥 ×${pops}` }),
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
        avatarOf={avatarOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(index, size) => clientRef.current?.send({ t: 'puff-result', d: { roundId: state.roundId, index, size } })}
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
    />
  );
}

type PartyProps = {
  card: GameCard;
  state: PuffState;
  me: string;
  avatarOf: (id: string) => string;
  now: () => number;
  send: (index: number, level: number) => void;
};

/** The balloon in play: being filled, or its result showing for a beat. */
type Phase = { kind: 'live' } | { kind: 'banked'; points: number; max: boolean; at: number } | { kind: 'popped'; at: number };

function Party({ card, state, me, avatarOf, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const balloons = useMemo(() => buildBalloons(state.seed), [state.seed]);
  /** My results as I play them: the referee scores the same from the seed. */
  const [mine, setMine] = useState<number[]>(() => state.results[me] ?? []);
  const [phase, setPhase] = useState<Phase>({ kind: 'live' });
  const [level, setLevel] = useState(0);
  const [clock, setClock] = useState(now());
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const levelRef = useRef(0);
  const pressing = useRef(false);
  /** Let go: the level the air runs out to, and when it starts to. */
  const deflateTo = useRef<number | null>(null);
  const deflateFrom = useRef(0);
  /** The last warning pulse: buzz, tick and throb, closer and closer as the burst nears. */
  const pulseAt = useRef(-Infinity);
  const leakTimer = useRef(0);
  const sendRef = useRef(send);
  sendRef.current = send;
  const nowRef = useRef(now);
  nowRef.current = now;
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  // A fresh round, a fresh set.
  useEffect(() => {
    setMine(state.results[me] ?? []);
    setPhase({ kind: 'live' });
    levelRef.current = 0;
    setLevel(0);
  }, [state.roundId]);

  const index = mine.length;
  const live = (): boolean => {
    const n = nowRef.current();
    return n >= state.startsAt && n < state.endsAt;
  };
  const current = (): Balloon | undefined => balloons[mineRef.current.length];

  const finish = (points: number | null): void => {
    const i = mineRef.current.length;
    if (!balloons[i]) return;
    sendRef.current(i, levelRef.current);
    pressing.current = false;
    pumpFinger.current = null;
    depthRef.current = 0;
    setDepth(0);
    deflateTo.current = null;
    clearTimeout(leakTimer.current);
    const at = performance.now();
    if (points === null) {
      popped();
      if ('vibrate' in navigator) navigator.vibrate?.([30, 30, 60]);
      setPhase({ kind: 'popped', at });
    } else {
      const b = balloons[i] as Balloon;
      const max = atMax(b, levelRef.current);
      tied(points, max);
      if ('vibrate' in navigator) navigator.vibrate?.(max ? [15, 40, 15, 40, 40] : 15);
      setPhase({ kind: 'banked', points, max, at });
    }
    setMine([...mineRef.current, points ?? -1]);
  };

  /** The pump: how far down its handle is (0 up, 1 at the bottom), the finger on it, and where it last was. */
  const pump = useRef<HTMLDivElement>(null);
  const [depth, setDepth] = useState(0);
  const depthRef = useRef(0);
  const pumpFinger = useRef<{ id: number; y: number } | null>(null);
  const hush = useRef(0);
  const grab = (e: PointerEvent): void => {
    e.preventDefault();
    if (phaseRef.current.kind !== 'live' || !current() || !live() || pumpFinger.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pumpFinger.current = { id: e.pointerId, y: e.clientY };
    pressing.current = true;
    deflateTo.current = null;
    clearTimeout(leakTimer.current);
    stopFill();
    pulseAt.current = performance.now();
  };
  /** Down fills, by how far it goes; up only lifts the handle; still does nothing. */
  const stroke = (e: PointerEvent): void => {
    const f = pumpFinger.current;
    const b = current();
    const el = pump.current;
    if (!f || f.id !== e.pointerId || !b || !el || phaseRef.current.kind !== 'live') return;
    const travel = el.clientHeight * PUMP_TRAVEL;
    const dy = (e.clientY - f.y) / travel;
    f.y = e.clientY;
    const was = depthRef.current;
    const now = Math.max(0, Math.min(1, was + dy));
    depthRef.current = now;
    setDepth(now);
    const down = now - was;
    if (down <= 0 || !live()) return;
    startFill();
    clearTimeout(hush.current);
    hush.current = window.setTimeout(stopFill, 120);
    const l = levelRef.current + pumped(b, levelRef.current, down);
    fillTo(l);
    if (l >= b.burst) {
      levelRef.current = b.burst;
      setLevel(b.burst);
      finish(null);
      return;
    }
    levelRef.current = l;
    setLevel(l);
  };
  const letGoPump = (e: PointerEvent): void => {
    if (pumpFinger.current?.id !== e.pointerId) return;
    pumpFinger.current = null;
    depthRef.current = 0;
    setDepth(0);
    clearTimeout(hush.current);
    release();
  };
  const release = (): void => {
    pumpFinger.current = null;
    if (!pressing.current) return;
    pressing.current = false;
    // Let go, the air runs out — all of it, unless pressed again.
    deflateTo.current = 0;
    deflateFrom.current = performance.now() + DEFLATE_DELAY_MS;
    leakTimer.current = window.setTimeout(() => {
      if (deflateTo.current !== null) deflate(levelRef.current / DEFLATE_SPEED);
    }, DEFLATE_DELAY_MS);
  };
  /** The knot: tie it off, bank its points, let it fly. */
  const tie = (e: Event): void => {
    e.stopPropagation();
    const b = current();
    if (phaseRef.current.kind !== 'live' || !b || levelRef.current < 1 || !live()) return;
    stopFill();
    finish(resultOf(b, levelRef.current));
  };

  // A pressed balloon is let go when the page is hidden.
  useEffect(() => {
    const away = (): void => {
      if (document.hidden) release();
    };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);

  // Every frame: it fills while pressed — slower near the burst — and bursts at its point; let go, it loses a little air.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const t = performance.now();
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      setClock(nowRef.current());
      const ph = phaseRef.current;
      const b = current();
      if (ph.kind === 'live' && b) {
        let l = levelRef.current;
        if (pressing.current && live()) {
          // A hand on the pump: the warning keeps beating; the level moves only with the strokes.
          if (t - pulseAt.current >= pulseGap(l, b.burst)) {
            pulseAt.current = t;
            if ('vibrate' in navigator) navigator.vibrate?.(18);
            tick();
          }
        } else if (deflateTo.current !== null && t >= deflateFrom.current) {
          l = Math.max(deflateTo.current, l - DEFLATE_SPEED * dt);
          if (l <= deflateTo.current) deflateTo.current = null;
        }
        if (pressing.current && !live()) release();
        if (l !== levelRef.current) {
          levelRef.current = l;
          setLevel(l);
        }
      } else if ((ph.kind === 'banked' || ph.kind === 'popped') && t - ph.at > BEAT_MS) {
        levelRef.current = 0;
        setLevel(0);
        setPhase({ kind: 'live' });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stopFill();
    };
  }, [balloons]);

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const total = totalOf(mine);
  const done = index >= BALLOONS;
  // What the balloon on screen is: the one just played while its result shows, else the next.
  const showing = phase.kind !== 'live';
  const shownIndex = showing ? index - 1 : index;
  const shown = balloons[shownIndex];
  const scale = shown ? KINDS[shown.kind].scale * (0.22 + (0.78 * level) / MAX_LEVEL) : 0;
  const near = shown && phase.kind === 'live' ? nearness(level, shown.burst) : 0;
  const throb = phase.kind === 'live' && pressing.current && performance.now() - pulseAt.current < 90;
  const others = Object.entries(state.results).filter(([id]) => id !== me);

  return (
    <div class="puff" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar
        status={text({ en: `⏱ ${left} s · ${total} pts`, fr: `⏱ ${left} s · ${total} pts` })}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        screen={card.screen}
      />
      <ol class="puff__strip" aria-label={text({ en: 'Balloons', fr: 'Ballons' })}>
        {balloons.map((b, i) => {
          const r = mine[i];
          return (
            <li key={i} class={`puff__slot${i === index && !done ? ' puff__slot--now' : ''}`} style={{ '--slot': COLOUR[b.kind] } as JSX.CSSProperties}>
              {r === undefined ? '' : r < 0 ? '💥' : r}
            </li>
          );
        })}
      </ol>
      <div class="puff__sky" onContextMenu={(e) => e.preventDefault()}>
        {done ? (
          <p class="puff__done">
            {text({ en: `All twelve! ${total} pts — waiting for the others…`, fr: `Les douze ! ${total} pts — on attend les autres…` })}
          </p>
        ) : shown ? (
          <>
            {/* One slot of fixed height: the points now out of the most, or what just happened. */}
            <p class={`puff__gauge${phase.kind !== 'live' ? ' puff__gauge--news' : ''}`} aria-live="polite">
              {phase.kind === 'popped' ? (
                text({ en: 'Burst!', fr: 'Éclaté !' })
              ) : phase.kind === 'banked' ? (
                phase.max ? text({ en: `At the max! +${phase.points}`, fr: `Au maximum ! +${phase.points}` }) : `+${phase.points}`
              ) : (
                <>
                  <b>{pointsAt(shown.kind, Math.min(maxOf(shown), level))}</b> / {text({ en: `${pointsAt(shown.kind, maxOf(shown))} pts`, fr: `${pointsAt(shown.kind, maxOf(shown))} pts` })}
                </>
              )}
            </p>
            <div class="puff__stage">
              <div
                key={shownIndex}
                class={`puff__balloon${phase.kind === 'popped' ? ' puff__balloon--popped' : ''}${phase.kind === 'banked' ? ' puff__balloon--banked' : ''}${throb ? ' puff__balloon--throb' : ''}${near > 0 && !reduced ? ' puff__balloon--near' : ''}`}
                style={{ '--size': `${scale}`, '--shake': `${(near * 4).toFixed(2)}px`, '--colour': COLOUR[shown.kind] } as JSX.CSSProperties}
                role="img"
                aria-label={text({ en: `A ${NAME[shown.kind].en} balloon`, fr: `Un ballon ${NAME[shown.kind].fr}` })}
              >
                <span class="puff__knot" />
              </div>
              {phase.kind === 'live' && (
                <button
                  type="button"
                  class="puff__tie"
                  disabled={level < 1}
                  onPointerDown={(e) => {
                    // A second finger: it ties off even while another still presses the balloon.
                    e.preventDefault();
                    tie(e);
                  }}
                  onClick={tie}
                  aria-label={text({ en: 'Tie it off and bank the points', fr: 'Faire le nœud et encaisser les points' })}
                >
                  <img src={knotUrl} alt="" />
                  <small>{text({ en: 'Tie', fr: 'Nouer' })}</small>
                </button>
              )}
            </div>
            {phase.kind === 'popped' && !reduced && (
              <span key={`c${shownIndex}`} class="puff__confetti" aria-hidden="true">
                {Array.from({ length: 14 }, (_, k) => (
                  <i key={k} style={{ '--a': `${(k / 14) * 360}deg`, '--c': k % 2 ? COLOUR[shown.kind] : '#fff' } as JSX.CSSProperties} />
                ))}
              </span>
            )}
            <div
              ref={pump}
              class={`puff__pump${phase.kind !== 'live' ? ' puff__pump--idle' : ''}`}
              style={{ '--depth': `${depth}` } as JSX.CSSProperties}
              onPointerDown={grab}
              onPointerMove={stroke}
              onPointerUp={letGoPump}
              onPointerCancel={letGoPump}
              role="slider"
              aria-label={text({ en: 'The pump: swipe down to inflate', fr: 'La pompe : glissez vers le bas pour gonfler' })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(depth * 100)}
            >
              <span class="puff__pump-handle" />
              <span class="puff__pump-rod" />
              <span class="puff__pump-barrel">{level < 0.5 && phase.kind === 'live' ? '⬇' : ''}</span>
            </div>
          </>
        ) : null}
        {!done && others.length > 0 && (
          <ul class="puff__others" aria-label={text({ en: 'The others on this balloon', fr: 'Les autres sur ce ballon' })}>
            {others.map(([id, r]) => {
              const got = r[shownIndex];
              return (
                <li key={id} class={got === undefined ? 'puff__other puff__other--waiting' : 'puff__other'}>
                  {avatarOf(id)}
                  <b>{got === undefined ? '…' : got < 0 ? '💥' : '✓'}</b>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {countdown > 0 && <p class="puff__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}
