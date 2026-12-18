import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { PUFF_MAX_PLAYERS, PUFF_MIN_PLAYERS, type PuffState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { BALLOONS, KINDS, buildBalloons, pulseGap, resultOf, sizeAfter, totalOf, type Kind } from '../../../../shared/puffUp';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { banked, fillTo, popped, prepareSounds, startFill, stopFill, tick } from './sfx';
import './puff-up.css';

/**
 * Puff Up's room screen. Spec: docs/specs/games/puff-up.md §4
 *
 * The twelve balloons come from the round's seed; this phone plays them in
 * order and sends each result. The referee scores them again from the seed.
 */

/** How long a result shows before the next balloon comes up. */
const BEAT_MS = 700;

const COLOUR: Record<Kind, string> = { green: '#3DDC84', yellow: '#FFD23F', red: '#FF4D5E', gold: '#FFC93C' };
const NAME: Record<Kind, { en: string; fr: string }> = {
  green: { en: 'green', fr: 'vert' },
  yellow: { en: 'yellow', fr: 'jaune' },
  red: { en: 'red', fr: 'rouge' },
  gold: { en: 'gold', fr: 'or' },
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
  send: (index: number, size: number) => void;
};

/** What the current balloon is doing. */
type Beat = { kind: 'ready' } | { kind: 'holding'; since: number } | { kind: 'banked'; size: number; points: number; at: number } | { kind: 'popped'; size: number; at: number };

function Party({ card, state, me, avatarOf, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const balloons = useMemo(() => buildBalloons(state.seed), [state.seed]);
  /** My results as I play them: the referee scores the same from the seed. */
  const [mine, setMine] = useState<number[]>(() => state.results[me] ?? []);
  const [beat, setBeat] = useState<Beat>({ kind: 'ready' });
  const [size, setSize] = useState(0);
  const [clock, setClock] = useState(now());
  const beatRef = useRef(beat);
  beatRef.current = beat;
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const sendRef = useRef(send);
  sendRef.current = send;
  const nowRef = useRef(now);
  nowRef.current = now;
  /** The last warning pulse: buzz, tick and throb, closer and closer as the burst nears. */
  const pulseAt = useRef(0);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

  // A fresh round, a fresh set.
  useEffect(() => {
    setMine(state.results[me] ?? []);
    setBeat({ kind: 'ready' });
    setSize(0);
  }, [state.roundId]);

  const index = mine.length;
  const balloon = balloons[index];
  const live = (): boolean => {
    const n = nowRef.current();
    return n >= state.startsAt && n < state.endsAt;
  };

  const settle = (s: number): void => {
    const i = mineRef.current.length;
    const b = balloons[i];
    if (!b) return;
    const points = resultOf(b, s);
    sendRef.current(i, s);
    const at = performance.now();
    if (points === null) {
      popped();
      if ('vibrate' in navigator) navigator.vibrate?.([30, 30, 60]);
      setBeat({ kind: 'popped', size: s, at });
    } else {
      banked(s, b.kind === 'gold');
      if ('vibrate' in navigator) navigator.vibrate?.(15);
      setBeat({ kind: 'banked', size: s, points, at });
    }
    setMine([...mineRef.current, points ?? -1]);
  };

  const press = (e: PointerEvent): void => {
    e.preventDefault();
    if (beatRef.current.kind !== 'ready' || !balloons[mineRef.current.length] || !live()) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    startFill();
    pulseAt.current = performance.now();
    setBeat({ kind: 'holding', since: performance.now() });
  };
  const release = (): void => {
    const b = beatRef.current;
    if (b.kind !== 'holding') return;
    settle(sizeAfter(performance.now() - b.since));
  };

  // A held balloon is let go when the page is hidden.
  useEffect(() => {
    const away = (): void => {
      if (document.hidden) release();
    };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);

  // Every frame: the balloon grows while held, bursts at its point; after a result, the next one.
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      setClock(nowRef.current());
      const b = beatRef.current;
      if (b.kind === 'holding') {
        const s = sizeAfter(performance.now() - b.since);
        const target = balloons[mineRef.current.length];
        fillTo(s);
        setSize(s);
        // The warning: every pulse buzzes the phone, ticks and throbs the balloon (for phones that cannot buzz).
        const t = performance.now();
        if (target && s < target.burst && t - pulseAt.current >= pulseGap(s, target.burst)) {
          pulseAt.current = t;
          if ('vibrate' in navigator) navigator.vibrate?.(18);
          tick();
        }
        if (target && s >= target.burst) settle(target.burst);
        else if (!live()) settle(s);
      } else if ((b.kind === 'banked' || b.kind === 'popped') && performance.now() - b.at > BEAT_MS) {
        setSize(0);
        setBeat({ kind: 'ready' });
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
  const shown = beat.kind === 'banked' || beat.kind === 'popped' ? balloons[index - 1] : balloon;
  const shownIndex = beat.kind === 'banked' || beat.kind === 'popped' ? index - 1 : index;
  const scale = 0.22 + (0.78 * size) / 100;
  const wobble = reduced || beat.kind !== 'holding' ? 0 : (size / 100) ** 2 * 3;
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
              {r === undefined ? (b.kind === 'gold' ? '★' : '') : r < 0 ? '💥' : r}
            </li>
          );
        })}
      </ol>
      <div class="puff__sky" onPointerDown={press} onPointerUp={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()}>
        {done ? (
          <p class="puff__done">
            {text({ en: `All twelve! ${total} pts — waiting for the others…`, fr: `Les douze ! ${total} pts — on attend les autres…` })}
          </p>
        ) : shown ? (
          <>
            <div
              key={shownIndex}
              class={`puff__balloon puff__balloon--${shown.kind}${beat.kind === 'popped' ? ' puff__balloon--popped' : ''}${beat.kind === 'banked' ? ' puff__balloon--banked' : ''}${beat.kind === 'holding' && performance.now() - pulseAt.current < 70 ? ' puff__balloon--throb' : ''}`}
              style={{ '--size': `${beat.kind === 'ready' ? 0.22 : scale}`, '--wobble': `${wobble}deg`, '--colour': COLOUR[shown.kind] } as JSX.CSSProperties}
              role="img"
              aria-label={text({ en: `A ${NAME[shown.kind].en} balloon`, fr: `Un ballon ${NAME[shown.kind].fr}` })}
            >
              <span class="puff__knot" />
            </div>
            {beat.kind === 'popped' && !reduced && (
              <span key={`c${shownIndex}`} class="puff__confetti" aria-hidden="true">
                {Array.from({ length: 14 }, (_, k) => (
                  <i key={k} style={{ '--a': `${(k / 14) * 360}deg`, '--c': k % 2 ? COLOUR[shown.kind] : '#fff' } as JSX.CSSProperties} />
                ))}
              </span>
            )}
            <p class="puff__size" aria-live="polite">
              {beat.kind === 'popped'
                ? text({ en: 'Burst!', fr: 'Éclaté !' })
                : beat.kind === 'banked'
                  ? `+${beat.points}`
                  : beat.kind === 'holding'
                    ? Math.floor(size)
                    : KINDS[shown.kind].times > 1
                      ? text({ en: 'Gold: ×3', fr: 'Or : ×3' })
                      : text({ en: 'Hold to blow', fr: 'Maintenez pour gonfler' })}
            </p>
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
