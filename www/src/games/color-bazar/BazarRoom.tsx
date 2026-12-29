import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { BAZAR_MAX_PLAYERS, BAZAR_MIN_PLAYERS, type BazarState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { COLOURS, buildDeal, showing, squareId } from '../../../../shared/colorBazar';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { beep, decoy, gong, prepareSounds, taken as takenSound } from './sfx';
import shapesUrl from './art/shapes.svg?url&no-inline';
import './color-bazar.css';

/**
 * Color Bazar's room screen. Spec: docs/specs/games/color-bazar.md §4
 *
 * This phone shows its own share of the deal and reports what is tapped on it,
 * by anyone. The referee gives each square to its colour's player.
 */

export function BazarRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <BazarRoomInner game={card} code={code} />}</RoomGate>;
}

function BazarRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<BazarState | null>(null);
  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'color-bazar') setState(msg.d);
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
    clientRef.current?.send({ t: 'start', d: { mode: 'bazar', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [BAZAR_MIN_PLAYERS, BAZAR_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = state.seats
      .map((id, seat) => ({ id, points: state.scores[id] ?? 0, colour: COLOURS[state.colours[seat] ?? 0] ?? COLOURS[0] }))
      .sort((a, b) => b.points - a.points)
      .map(({ id, points, colour }) => ({
        id,
        avatar: avatarOf(id),
        name: nameOf(id),
        value: points,
        unit: text({ en: 'pts', fr: 'pts' }),
        detail: text(colour.name),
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
        key={state.roundId}
        card={card}
        state={state}
        me={myId}
        nameOf={nameOf}
        avatarOf={avatarOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(index, side) => clientRef.current?.send({ t: 'bazar-tap', d: { roundId: state.roundId, index, side } })}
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

/** The colour's own shape, cut out of the sprite. */
function Shape({ colour }: { colour: number }): JSX.Element {
  const style = { '--shapes': `url("${shapesUrl}")`, '--at': `${(colour / (COLOURS.length - 1)) * 100}%` } as JSX.CSSProperties;
  return <span class="bazar__shape" style={style} aria-hidden="true" />;
}

type PartyProps = {
  card: GameCard;
  state: BazarState;
  me: string;
  nameOf: (id: string) => string;
  avatarOf: (id: string) => string;
  now: () => number;
  send: (index: number, side: 0 | 1) => void;
};

function Party({ card, state, me, nameOf, avatarOf, now, send }: PartyProps): JSX.Element {
  const text = useGameText();
  const seat = state.seats.indexOf(me);
  const pairs = useMemo(() => buildDeal(state.seed, state.seats.length)[seat] ?? [], [state.seed, seat]);
  const [clock, setClock] = useState(now);
  const nowRef = useRef(now);
  nowRef.current = now;
  /** Taken on this phone, shown at once; the referee's word follows. */
  const [taken, setTaken] = useState<ReadonlySet<number>>(() => new Set(state.taken[seat] ?? []));
  const takenRef = useRef(new Set(taken));

  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      setClock(nowRef.current());
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const countdown = Math.max(0, Math.ceil((state.startsAt - clock) / 1000));
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const wasCounting = useRef(countdown);
  useEffect(() => {
    if (countdown < wasCounting.current && countdown <= 3) beep(countdown === 0);
    wasCounting.current = countdown;
  }, [countdown]);
  useEffect(() => {
    if (left === 0) gong();
  }, [left === 0]);

  const index = showing(pairs, clock - state.startsAt);
  const pair = pairs[index];
  const ownerOf = (colour: number): string | undefined => state.seats[state.colours.indexOf(colour)];

  const take = (side: 0 | 1): void => {
    const square = squareId(index, side);
    if (!pair || takenRef.current.has(square)) return;
    takenRef.current.add(square);
    setTaken(new Set(takenRef.current));
    send(index, side);
    const colour = pair.colours[side];
    if (ownerOf(colour) === undefined) decoy();
    else takenSound(colour);
    navigator.vibrate?.(20);
  };

  const mine = state.colours[seat];
  const colour = mine === undefined ? undefined : COLOURS[mine];
  if (mine === undefined || !colour) {
    return (
      <div class="bazar bazar--waiting">
        <p>{text({ en: 'A round is on. You are in for the next one.', fr: 'Une manche est en cours. Vous jouez la suivante.' })}</p>
      </div>
    );
  }

  if (countdown > 0) {
    return (
      <div class="bazar bazar--yours" style={{ '--colour': colour.hex } as JSX.CSSProperties}>
        <p class="bazar__you">{text({ en: 'Your colour', fr: 'Votre couleur' })}</p>
        <Shape colour={mine} />
        <p class="bazar__name">{text(colour.name)}</p>
        <p class="bazar__lay">{text({ en: 'Lay your phone flat, in the middle of the table. Gentle hands!', fr: 'Posez votre téléphone à plat, au milieu de la table. En douceur !' })}</p>
        <p class="bazar__countdown" aria-live="assertive">{countdown}</p>
      </div>
    );
  }

  return (
    <div class="bazar" onContextMenu={(e) => e.preventDefault()}>
      <StatusBar score={{ value: `${left} s` }} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="bazar__stall">
        {([0, 1] as const).map((side) => {
          if (!pair) return <span key={`dark-${side}`} class="bazar__slot" />;
          const c = pair.colours[side];
          const hue = COLOURS[c] ?? COLOURS[0];
          const owner = ownerOf(c);
          return taken.has(squareId(index, side)) ? (
            <span key={`${index}-${side}t`} class="bazar__slot bazar__slot--taken" style={{ '--colour': hue.hex } as JSX.CSSProperties}>
              <Avatars text={owner === undefined ? '✕' : avatarOf(owner)} />
            </span>
          ) : (
            <button
              key={`${index}-${side}`}
              type="button"
              class="bazar__slot bazar__square"
              style={{ '--colour': hue.hex } as JSX.CSSProperties}
              aria-label={text(hue.name)}
              onPointerDown={() => take(side)}
              onClick={() => take(side)}
            >
              <Shape colour={c} />
            </button>
          );
        })}
      </div>
      {left === 0 ? (
        <p class="bazar__owner">{text({ en: 'Time!', fr: 'Terminé !' })}</p>
      ) : (
        <p class="bazar__owner" style={{ '--colour': colour.hex } as JSX.CSSProperties}>
          <Shape colour={mine} />
          {nameOf(me)}
        </p>
      )}
    </div>
  );
}
