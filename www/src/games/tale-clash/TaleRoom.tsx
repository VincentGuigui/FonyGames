import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { TALE_MAX_PLAYERS, TALE_MIN_PLAYERS, TALE_PICK_MS, type ServerMessage, type TaleState } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { DUEL_BEATS, HEROES, beats, isHero, type Hero } from '../../../../shared/taleClash';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { BURST, LINES, LOOK } from './heroes';
import { prepareStrikes, strike } from './sfx';
import './tale-clash.css';

/**
 * Tale Clash's room screen. Spec: docs/specs/games/tale-clash.md §4
 *
 * The pentacle is the screen: tap a hero to pick it. The referee keeps every
 * pick until the turn closes; then each duel plays in four beats (§2.2) — the
 * names, the slide along the arrow, the strike, the way back — driven by the
 * room's clock, so every phone shows the same duel at the same moment.
 */

/** Bots in a solo test have no avatar of their own. */
const BOT_AVATAR = '🤖';
const isBot = (id: string): boolean => id.startsWith('bot-');
const times = (n: number): string => `×${n}`;
/** Holds a caption line's height while it is empty. */
const BLANK = '\u00a0';

/** Where each hero sits on the pentacle, as fractions of the board: clockwise from the top. */
const SPOT: Record<Hero, { x: number; y: number }> = Object.fromEntries(
  HEROES.map((h, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / HEROES.length;
    return [h, { x: 0.5 + 0.38 * Math.cos(a), y: 0.52 + 0.38 * Math.sin(a) }];
  }),
) as Record<Hero, { x: number; y: number }>;

export function TaleRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <TaleRoomInner game={card} code={code} />}</RoomGate>;
}

function TaleRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<TaleState | null>(null);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'tale-clash') setState(msg.d);
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  // Armed in the lobby, so the tap on Start or Ready lets the strikes sound.
  useEffect(() => prepareStrikes(), []);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? (isBot(id) ? text({ en: 'Bot', fr: 'Robot' }) : text({ en: 'Someone', fr: 'Quelqu’un' }));
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? (isBot(id) ? BOT_AVATAR : '🙂');

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'tale', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [TALE_MIN_PLAYERS, TALE_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = [...state.seats]
      .sort((a, b) => (state.points[b] ?? 0) - (state.points[a] ?? 0))
      .map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: text({ en: `${state.points[id] ?? 0} pts`, fr: `${state.points[id] ?? 0} pts` }), out: false }));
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
        headline={state.winner === null && state.winners.length > 1 ? text({ en: 'A shared win!', fr: 'Victoire partagée !' }) : undefined}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Board
        card={card}
        state={state}
        me={myId}
        avatarOf={avatarOf}
        nameOf={nameOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        pick={(hero) => clientRef.current?.send({ t: 'tale-pick', d: { roundId: state.roundId, turn: state.turn, hero } })}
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

type BoardProps = {
  card: GameCard;
  state: TaleState;
  me: string;
  avatarOf: (id: string) => string;
  nameOf: (id: string) => string;
  now: () => number;
  pick: (hero: Hero) => void;
};

/** A hero's circle, as a share of the board's width: arrows start and stop at its edge. */
const CIRCLE = 0.23;
const ease = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Where the current duel is: which attack, which beat, and how far through it (0..1). */
type Beat = { index: number; beat: 'intro' | 'slide' | 'strike' | 'back'; t: number };

function beatAt(elapsed: number, attackMs: number, count: number): Beat | null {
  if (attackMs <= 0 || elapsed < 0) return null;
  const index = Math.floor(elapsed / attackMs);
  if (index >= count) return null;
  let f = (elapsed - index * attackMs) / attackMs;
  for (const beat of ['intro', 'slide', 'strike', 'back'] as const) {
    if (f < DUEL_BEATS[beat] || beat === 'back') return { index, beat, t: Math.min(1, f / DUEL_BEATS[beat]) };
    f -= DUEL_BEATS[beat];
  }
  return null;
}

function Board({ card, state, me, avatarOf, nameOf, now, pick }: BoardProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mine, setMine] = useState<Hero | null>(null);
  const [clock, setClock] = useState(now());
  const nowRef = useRef(now);
  nowRef.current = now;
  const struck = useRef('');
  const reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  // A fresh turn, a fresh pick.
  useEffect(() => setMine(null), [state.roundId, state.turn]);
  // Every frame: the duels move, the timer bar shrinks.
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      setClock(nowRef.current());
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const playing = state.contenders.includes(me);
  const picking = state.phase === 'picking';
  const opensIn = Math.ceil((state.opensAt - clock) / 1000);
  const last = state.last;
  const showing = state.phase === 'reveal' ? last : null;
  const duel = showing ? beatAt(clock - showing.at, showing.attackMs, showing.attacks.length) : null;
  const attack = showing && duel ? showing.attacks[duel.index] : undefined;
  const fighters = attack && isHero(attack.hero) && isHero(attack.victim) ? { hero: attack.hero, victim: attack.victim } : null;
  // How far the duel is from its start (0) to fully on (1), for the fighters' size.
  const on = !duel ? 0 : duel.beat === 'intro' ? ease(duel.t * 3) : duel.beat === 'back' ? 1 - ease(duel.t) : 1;
  // How far the winner has slid towards the loser.
  const reach = !duel ? 0 : duel.beat === 'slide' ? ease(duel.t) : duel.beat === 'strike' ? 1 : duel.beat === 'back' ? 1 - ease(duel.t) : 0;

  // The strike's sound, once per duel.
  if (attack && duel && (duel.beat === 'strike' || duel.beat === 'back')) {
    const key = `${state.roundId}:${showing?.turn}:${duel.index}`;
    if (struck.current !== key) {
      struck.current = key;
      strike(attack.hero, attack.victim);
    }
  }

  /** Where a hero's circle sits right now: the winner leaves its point during its duel. */
  const spotOf = (h: Hero): { x: number; y: number } => {
    const p = SPOT[h];
    if (!fighters || h !== fighters.hero || reduced) return p;
    const q = SPOT[fighters.victim];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const go = (reach * Math.max(0, len - CIRCLE * 1.05)) / len;
    return { x: p.x + (q.x - p.x) * go, y: p.y + (q.y - p.y) * go };
  };
  const scaleOf = (h: Hero): number => {
    if (!fighters || reduced) return 1;
    const active = h === fighters.hero || h === fighters.victim;
    return 1 + (active ? 0.2 : -0.2) * on;
  };

  // The arrows, over the heroes: all ten in violet, the duel's in white.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = el.clientWidth;
    if (el.width !== Math.round(size * dpr)) {
      el.width = Math.round(size * dpr);
      el.height = Math.round(size * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const accent = getComputedStyle(el).getPropertyValue('--game-accent').trim() || '#A78BFA';
    // The arrows stay put through a reveal: only the circles move.
    const arrow = (a: Hero, b: Hero, color: string, width: number): void => {
      const p = SPOT[a];
      const q = SPOT[b];
      const x0 = p.x * size;
      const y0 = p.y * size;
      const dx = (q.x - p.x) * size;
      const dy = (q.y - p.y) * size;
      const len = Math.hypot(dx, dy);
      if (len < 1) return;
      const ux = dx / len;
      const uy = dy / len;
      const r0 = (CIRCLE / 2) * size;
      const r1 = (CIRCLE / 2) * size;
      const sx = x0 + ux * r0;
      const sy = y0 + uy * r0;
      const ex = x0 + ux * (len - r1);
      const ey = y0 + uy * (len - r1);
      if ((ex - sx) * ux + (ey - sy) * uy <= 0) return;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      const head = Math.max(8, width * 3);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex - ux * head * 0.8, ey - uy * head * 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - ux * head - uy * head * 0.55, ey - uy * head + ux * head * 0.55);
      ctx.lineTo(ex - ux * head + uy * head * 0.55, ey - uy * head - ux * head * 0.55);
      ctx.closePath();
      ctx.fill();
    };
    ctx.globalAlpha = fighters ? 0.35 + 0.4 * (1 - on) : 0.85;
    for (const a of HEROES) for (const b of HEROES) if (beats(a, b) && !(fighters && a === fighters.hero && b === fighters.victim)) arrow(a, b, accent, 2);
    ctx.globalAlpha = 1;
    if (fighters) arrow(fighters.hero, fighters.victim, '#fff', 5);
    else if (!showing && mine) for (const b of HEROES) if (beats(mine, b)) arrow(mine, b, '#fff', 3);
  });

  const tap = (h: Hero): void => {
    if (!picking || !playing || opensIn > 0) return;
    setMine(h);
    pick(h);
  };

  // Who played each hero last turn: the read the game is about.
  const lastCount: Partial<Record<Hero, number>> = {};
  if (last && picking) for (const h of Object.values(last.picks)) if (isHero(h)) lastCount[h] = (lastCount[h] ?? 0) + 1;

  const turnLabel = state.suddenDeath > 0 ? text({ en: 'Sudden death', fr: 'Mort subite' }) : text({ en: `Turn ${state.turn}/${state.turns}`, fr: `Tour ${state.turn}/${state.turns}` });
  // The scores climb duel by duel: a win counts from its strike.
  const struckBy = (index: number): number => (!duel ? (showing ? showing.attacks.length : 0) : duel.beat === 'strike' || duel.beat === 'back' ? index + 1 : index);
  const counted = showing ? (clock - showing.at < 0 ? 0 : duel ? struckBy(duel.index) : showing.attacks.length) : 0;
  const won = (id: string, upTo: number): number => (showing ? showing.attacks.slice(0, upTo).filter((a) => a.winner === id).length : 0);
  const pointsOf = (id: string): number => (state.points[id] ?? 0) - (showing ? won(id, showing.attacks.length) - won(id, counted) : 0);
  const myPoints = pointsOf(me);
  const gained = showing ? won(me, counted) : undefined;

  let versus: string | null = null;
  let caption: string | null = null;
  if (showing) {
    if (attack && duel) {
      const full = text({ en: `${avatarOf(attack.winner)} ${nameOf(attack.winner)} vs ${avatarOf(attack.loser)} ${nameOf(attack.loser)}`, fr: `${avatarOf(attack.winner)} ${nameOf(attack.winner)} contre ${avatarOf(attack.loser)} ${nameOf(attack.loser)}` });
      // Letter by letter over the duel's first beat.
      const chars = [...full];
      versus = duel.beat === 'intro' && !reduced ? chars.slice(0, Math.ceil(chars.length * Math.min(1, duel.t / 0.8))).join('') : full;
      if (duel.beat !== 'intro') caption = text(LINES[`${attack.hero}>${attack.victim}`] ?? { en: '', fr: '' });
    } else if (showing.attacks.length === 0) {
      caption = Object.keys(showing.picks).length > 1 ? text({ en: 'All the same hero! Nobody wins.', fr: 'Tous le même héros ! Personne ne gagne.' }) : text({ en: 'Nobody else picked.', fr: 'Personne d’autre n’a choisi.' });
    }
  } else if (opensIn > 0) caption = text({ en: 'Get ready…', fr: 'Préparez-vous…' });
  else if (!playing) caption = text({ en: `Sudden death: ${state.contenders.map(nameOf).join(' vs ')}`, fr: `Mort subite : ${state.contenders.map(nameOf).join(' contre ')}` });
  else caption = mine ? text({ en: `${text(LOOK[mine].name)}: hold on, others are picking…`, fr: `${text(LOOK[mine].name)} : on attend les autres…` }) : text({ en: 'Pick your hero!', fr: 'Choisissez votre héros !' });

  const timer = picking && opensIn <= 0 ? Math.max(0, Math.min(1, (state.deadline - clock) / TALE_PICK_MS)) : null;
  const striking = fighters && duel && duel.beat === 'strike';

  return (
    <div class="tale" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={turnLabel} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <p class="tale__me">
        {text({ en: `${myPoints} pts`, fr: `${myPoints} pts` })}
        {gained !== undefined && gained > 0 && <span class="tale__gain"> +{gained}</span>}
      </p>
      {/* One fixed-height slot above the board: the timer while picking, the duellists while revealing — so the board never moves. */}
      <div class="tale__top" aria-live="polite">
        {versus !== null ? (
          <p class="tale__versus"><Avatars text={versus} /></p>
        ) : (
          <div class="tale__timer" aria-hidden="true">
            {timer !== null && <span style={{ width: `${timer * 100}%` }} />}
          </div>
        )}
      </div>
      <div class="tale__board">
        {HEROES.map((h) => {
          const who = showing ? Object.entries(showing.picks).filter(([, x]) => x === h).map(([id]) => id) : [];
          const at = spotOf(h);
          const hit = striking && fighters && h === fighters.victim;
          return (
            <div
              key={h}
              role="button"
              aria-pressed={mine === h}
              aria-label={text(LOOK[h].name)}
              class={`tale__hero${mine === h ? ' tale__hero--mine' : ''}${!picking || !playing ? ' tale__hero--idle' : ''}${hit && !reduced ? ' tale__hero--hit' : ''}`}
              style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%`, scale: `${scaleOf(h)}`, zIndex: fighters && h === fighters.hero ? 2 : 1 }}
              onPointerDown={(e) => {
                e.preventDefault();
                tap(h);
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span class="tale__emoji">{LOOK[h].emoji}</span>
              <span class="tale__name">{text(LOOK[h].name)}</span>
              {lastCount[h] !== undefined && <span class="tale__count">{times(lastCount[h] ?? 0)}</span>}
              {who.length > 0 && <span class="tale__who"><Avatars text={who.map(avatarOf).join('')} /></span>}
            </div>
          );
        })}
        <canvas ref={canvas} class="tale__lines" aria-hidden="true" />
        {striking && attack && fighters && (
          <>
            <span key={`b${duel?.index}`} class="tale__burst" style={{ left: `${SPOT[fighters.victim].x * 100}%`, top: `${SPOT[fighters.victim].y * 100}%` }} aria-hidden="true">
              {BURST[`${attack.hero}>${attack.victim}`] ?? '💥'}
            </span>
            <span key={`p${duel?.index}`} class="tale__plus" style={{ left: `${spotOf(fighters.hero).x * 100}%`, top: `${spotOf(fighters.hero).y * 100}%` }} aria-hidden="true">
              +1
            </span>
          </>
        )}
      </div>
      <div class="tale__caption" aria-live="polite">
        <p key={attack ? `l${duel?.index}` : 'l'} class="tale__line">{caption ?? BLANK}</p>
      </div>
      <ul class="tale__players" aria-label={text({ en: 'Players', fr: 'Joueurs' })}>
        {state.seats.map((id) => (
          <li key={id} class={state.contenders.includes(id) ? '' : 'tale__player--out'}>
            <Avatars text={`${avatarOf(id)} ${pointsOf(id)}`} />
            {picking && state.contenders.includes(id) && !isBot(id) && <span class="tale__picked">{state.picked.includes(id) ? ' ✔' : ' …'}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
