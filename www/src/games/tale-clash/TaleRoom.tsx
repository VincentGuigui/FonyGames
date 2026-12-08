import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { TALE_MAX_PLAYERS, TALE_MIN_PLAYERS, type ServerMessage, type TaleState } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { HEROES, beats, isHero, normaliseTaleOptions, type Hero, type TaleOptions } from '../../../../shared/taleClash';
import { useGameRoom } from '../../core/room/useRoom';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { LINES, LOOK } from './heroes';
import './tale-clash.css';

/**
 * Tale Clash's room screen. Spec: docs/specs/games/tale-clash.md §4
 *
 * The pentacle is the screen: tap a hero to pick it. The referee keeps every
 * pick until the turn closes; then the brawls light up one by one along the
 * star's lines, drawn on a canvas under the heroes.
 */

/** Bots in a solo test have no avatar of their own. */
const BOT_AVATAR = '🤖';
const isBot = (id: string): boolean => id.startsWith('bot-');
const times = (n: number): string => `×${n}`;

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
  const [options, setOptions] = useLobbyOptions<TaleOptions>(room, normaliseTaleOptions, { mode: 'classic' });
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? (isBot(id) ? text({ en: 'Bot', fr: 'Robot' }) : text({ en: 'Someone', fr: 'Quelqu’un' }));
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? (isBot(id) ? BOT_AVATAR : '🙂');

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'tale', solo, tale: { ...options } } });
  }, [solo, options]);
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
      extras={<ModePicker value={options} onChange={setOptions} editable={room.isHost} />}
    />
  );
}

function ModePicker({ value, onChange, editable }: { value: TaleOptions; onChange: (v: TaleOptions) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="tale-options" disabled={!editable}>
      <legend class="tale-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      <button type="button" class={`tale-options__pick${value.mode === 'classic' ? ' tale-options__pick--on' : ''}`} aria-pressed={value.mode === 'classic'} onClick={() => onChange({ mode: 'classic' })}>
        <b>{text({ en: 'Classic', fr: 'Classique' })}</b>
        <span>{text({ en: 'Most points after seven turns', fr: 'Le plus de points après sept tours' })}</span>
      </button>
      <button type="button" class={`tale-options__pick${value.mode === 'survival' ? ' tale-options__pick--on' : ''}`} aria-pressed={value.mode === 'survival'} onClick={() => onChange({ mode: 'survival' })}>
        <b>{text({ en: 'Survival', fr: 'Survie' })}</b>
        <span>{text({ en: 'Beat the fewest, you’re out · 3 players or more', fr: 'Battez le moins, vous sortez · 3 joueurs ou plus' })}</span>
      </button>
      {!editable && <p class="howto__aside">{text({ en: 'The host picks the mode.', fr: 'L’hôte choisit le mode.' })}</p>}
    </fieldset>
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

function Board({ card, state, me, avatarOf, nameOf, now, pick }: BoardProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mine, setMine] = useState<Hero | null>(null);
  const [clock, setClock] = useState(now());
  const nowRef = useRef(now);
  nowRef.current = now;

  // A fresh turn, a fresh pick.
  useEffect(() => setMine(null), [state.roundId, state.turn]);
  // The clock and the reveal's pace: a few renders a second is plenty.
  useEffect(() => {
    const id = window.setInterval(() => setClock(nowRef.current()), 100);
    return () => window.clearInterval(id);
  }, []);

  const playing = state.contenders.includes(me);
  const picking = state.phase === 'picking';
  const opensIn = Math.ceil((state.opensAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.deadline - clock) / 1000));
  const last = state.last;
  const showing = state.phase === 'reveal' ? last : null;
  // The attacks play in turn, one at a time.
  const shown = showing && showing.attackMs > 0 ? Math.min(showing.attacks.length, Math.floor((clock - showing.at) / showing.attackMs) + 1) : 0;
  const attack = showing && shown > 0 ? showing.attacks[shown - 1] : undefined;

  // The star: faint lines for every matchup, bright arrows for the ones in play.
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
    const arrow = (a: Hero, b: Hero, color: string, width: number): void => {
      const p = SPOT[a];
      const q = SPOT[b];
      const x0 = p.x * size;
      const y0 = p.y * size;
      const dx = (q.x - p.x) * size;
      const dy = (q.y - p.y) * size;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      // Stop short of the heroes, so the arrow reads between them.
      const pad = size * 0.09;
      const sx = x0 + ux * pad;
      const sy = y0 + uy * pad;
      const ex = x0 + ux * (len - pad);
      const ey = y0 + uy * (len - pad);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      const head = width * 3.2;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - ux * head - uy * head * 0.6, ey - uy * head + ux * head * 0.6);
      ctx.lineTo(ex - ux * head + uy * head * 0.6, ey - uy * head - ux * head * 0.6);
      ctx.closePath();
      ctx.fill();
    };
    for (const a of HEROES) for (const b of HEROES) if (beats(a, b)) arrow(a, b, 'rgba(255,255,255,0.45)', 2);
    if (attack && isHero(attack.hero) && isHero(attack.victim)) arrow(attack.hero, attack.victim, '#fff', 5);
    else if (!showing && mine) {
      for (const b of HEROES) if (beats(mine, b)) arrow(mine, b, accent, 3);
    }
  });

  const tap = (h: Hero): void => {
    if (!picking || !playing || opensIn > 0) return;
    setMine(h);
    pick(h);
  };

  // Who played each hero last turn: the read the game is about.
  const lastCount: Partial<Record<Hero, number>> = {};
  if (last && picking) for (const h of Object.values(last.picks)) if (isHero(h)) lastCount[h] = (lastCount[h] ?? 0) + 1;

  const sudden = state.suddenDeath > 0;
  const turnLabel = sudden
    ? text({ en: 'Sudden death', fr: 'Mort subite' })
    : state.mode === 'survival'
      ? text({ en: `Turn ${state.turn}`, fr: `Tour ${state.turn}` })
      : text({ en: `Turn ${state.turn}/${state.turns}`, fr: `Tour ${state.turn}/${state.turns}` });
  const status = picking && opensIn <= 0 ? `${turnLabel} · ⏱ ${left}` : turnLabel;
  // The scores climb duel by duel: a win counts once its duel has played.
  const won = (id: string, upTo: number): number => (showing ? showing.attacks.slice(0, upTo).filter((a) => a.winner === id).length : 0);
  const pointsOf = (id: string): number => (state.points[id] ?? 0) - (showing ? won(id, showing.attacks.length) - won(id, shown) : 0);
  const myPoints = pointsOf(me);
  const gained = showing ? won(me, shown) : undefined;

  let versus: string | null = null;
  let caption: string;
  if (showing) {
    if (attack) versus = text({ en: `${avatarOf(attack.winner)} ${nameOf(attack.winner)} vs ${avatarOf(attack.loser)} ${nameOf(attack.loser)}`, fr: `${avatarOf(attack.winner)} ${nameOf(attack.winner)} contre ${avatarOf(attack.loser)} ${nameOf(attack.loser)}` });
    caption = attack
      ? text(LINES[`${attack.hero}>${attack.victim}`] ?? { en: '', fr: '' })
      : Object.keys(showing.picks).length > 1
        ? text({ en: 'All the same hero! Nobody wins.', fr: 'Tous le même héros ! Personne ne gagne.' })
        : text({ en: 'Nobody else picked.', fr: 'Personne d’autre n’a choisi.' });
  } else if (opensIn > 0) caption = text({ en: 'Get ready…', fr: 'Préparez-vous…' });
  else if (!playing) caption = state.mode === 'survival' ? text({ en: 'You’re out — watch the rest.', fr: 'Vous êtes sorti — regardez la suite.' }) : text({ en: `Sudden death: ${state.contenders.map(nameOf).join(' vs ')}`, fr: `Mort subite : ${state.contenders.map(nameOf).join(' contre ')}` });
  else caption = mine ? text({ en: `${text(LOOK[mine].name)}: hold on, others are picking…`, fr: `${text(LOOK[mine].name)} : on attend les autres…` }) : text({ en: 'Pick your hero!', fr: 'Choisissez votre héros !' });

  return (
    <div class="tale" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={status} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <p class="tale__me">
        {text({ en: `${myPoints} pts`, fr: `${myPoints} pts` })}
        {gained !== undefined && gained > 0 && <span class="tale__gain"> +{gained}</span>}
      </p>
      <div class="tale__board">
        <canvas ref={canvas} class="tale__lines" aria-hidden="true" />
        {HEROES.map((h) => {
          const who = showing ? Object.entries(showing.picks).filter(([, x]) => x === h).map(([id]) => id) : [];
          return (
            <div
              key={h}
              role="button"
              aria-pressed={mine === h}
              aria-label={text(LOOK[h].name)}
              class={`tale__hero${mine === h ? ' tale__hero--mine' : ''}${!picking || !playing ? ' tale__hero--idle' : ''}`}
              style={{ left: `${SPOT[h].x * 100}%`, top: `${SPOT[h].y * 100}%` }}
              onPointerDown={(e) => {
                e.preventDefault();
                tap(h);
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span class="tale__emoji">{LOOK[h].emoji}</span>
              <span class="tale__name">{text(LOOK[h].name)}</span>
              {lastCount[h] !== undefined && <span class="tale__count">{times(lastCount[h] ?? 0)}</span>}
              {who.length > 0 && <span class="tale__who">{who.map(avatarOf).join('')}</span>}
            </div>
          );
        })}
      </div>
      <div class="tale__caption" aria-live="polite">
        {versus && <p class="tale__versus">{versus}</p>}
        <p class="tale__line">{caption}</p>
      </div>
      <ul class="tale__players" aria-label={text({ en: 'Players', fr: 'Joueurs' })}>
        {state.seats.map((id) => (
          <li key={id} class={state.contenders.includes(id) ? '' : 'tale__player--out'}>
            {avatarOf(id)} {pointsOf(id)}
            {picking && state.contenders.includes(id) && !isBot(id) && <span class="tale__picked">{state.picked.includes(id) ? ' ✔' : ' …'}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
