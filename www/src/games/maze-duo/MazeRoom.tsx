import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { MAZE_MAX_PLAYERS, MAZE_MIN_PLAYERS, type MazeState, type MazeWhy, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { crews, normaliseSetup, type Setup } from '../../../../shared/mazeDuo';
import { useGameRoom } from '../../core/room/useRoom';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameOrientation } from '../../core/screen';
import { orientationSupport, requestOrientation } from '../../core/sensors/orientation';
import type { GameCard } from '../../core/types';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { Avatars } from '../../core/ui/Avatars';
import { PermissionPrimer } from '../../core/ui/PermissionPrimer';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { LostView, type Steer } from './LostView';
import { MasterView } from './MasterView';
import * as sfx from './sfx';
import type { Play, World } from './world';
import './maze-duo.css';

/** Maze Duo's room screen. Spec: docs/specs/games/maze-duo.md §4 */

const SAY_MS = 2200;
type Told = { what: MazeWhy['what'] | 'silent'; n: number };

/** Whether this phone can show the maze from inside. */
let draws: boolean | null = null;
const drawsIn3D = (): boolean => (draws ??= document.createElement('canvas').getContext('webgl2') !== null);

export function MazeRoom({ game }: { game: GameCard }): JSX.Element {
  return <RoomGate game={game}>{(code, card) => <Inside code={code} card={card} />}</RoomGate>;
}

function Inside({ code, card }: { code: string; card: GameCard }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<MazeState | null>(null);
  const [told, setTold] = useState<Told | null>(null);
  /** Rises with what this phone is told, to draw the bar again. */
  const [, stir] = useState(0);
  const world = useRef<World | null>(null);
  const tell = useCallback((what: Told['what']) => setTold((was) => ({ what, n: (was?.n ?? 0) + 1 })), []);

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'maze') return setState(msg.d);
    if (msg.t === 'maze-duo') {
      const { roundId, duo, side, things, why } = msg.d;
      const had = world.current;
      if (had?.roundId !== roundId || had.duo !== duo) {
        world.current = { roundId, duo, side, things, lamp: side.light, landedAt: 0, lost: side.at, hurt: null };
      } else {
        // The lamp has its own messages, and Master's is ahead of the referee's.
        Object.assign(had, { side, things });
        if (why.some((q) => q.what === 'back')) had.lost = side.at;
      }
      sound(world.current!, why);
      const worth = why.find((q) => q.what !== 'met' && q.what !== 'hit' && q.what !== 'coin' && q.what !== 'snap');
      if (worth) tell(worth.what);
      stir((n) => n + 1);
      return;
    }
    const w = world.current;
    if (msg.t === 'maze-lit' && w && msg.d.roundId === w.roundId) {
      if (w.lamp.up && !msg.d.light.up) {
        w.landedAt = performance.now();
        sfx.land();
      }
      w.lamp = msg.d.light;
    }
    if (msg.t === 'maze-lost' && w && msg.d.roundId === w.roundId) w.lost = msg.d;
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  useEffect(() => sfx.prepareSounds(), []);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const [setup, setSetup] = useLobbyOptions<Setup>(room, normaliseSetup, { turn: 0, swapped: false });
  const start = useCallback((chosen: Setup) => {
    clientRef.current?.send({ t: 'start', d: { mode: 'maze', solo, maze: chosen } });
  }, [solo]);
  const even = room.connected % 2 === 0;
  const canStart = room.isHost && enoughToStart(room.connected, [MAZE_MIN_PLAYERS, MAZE_MAX_PLAYERS], solo) && (even || solo);
  const oneMore = !even && !solo ? text({ en: 'One more player needed: duos only.', fr: 'Il manque un joueur : on joue en duo.' }) : undefined;

  const here = players.filter((p) => p.connected);
  const duos = crews(here.map((p) => p.id), setup);
  const [steer, setSteer] = useState<Steer>(() => (typeof window !== 'undefined' && orientationSupport() === 'ready' ? 'phone' : 'stick'));
  const [asked, setAsked] = useState<'no' | 'yes' | 'refused'>('no');

  const playing = state !== null && state.phase === 'playing';
  const mine = state?.duos.findIndex((d) => d.ids.includes(myId ?? '')) ?? -1;
  /** Testing alone, one is both: the map is a tap away. */
  const [above, setAbove] = useState(false);
  const alone = mine >= 0 && state!.duos[mine]!.ids.length < 2;
  const inside = playing && mine >= 0 && state.duos[mine]!.ids[0] === myId && !(alone && above);
  useGameOrientation('landscape', inside);
  const lostNext = duos.some((d) => d[0] === myId);
  // Three.js comes down while the lobby is still talking.
  useEffect(() => {
    if (lostNext || inside) void import('./view3d').catch(() => {});
  }, [lostNext, inside]);

  if (state && state.phase === 'done') {
    const time = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    const names = (ids: string[]): string => ids.map(nameOf).join(' & ');
    const rows = state.duos
      .map((d, i) => ({ ...d, id: d.ids.find((id) => id === myId) ?? d.ids[0]!, won: state.winners.includes(i) }))
      .sort((a, b) => Number(b.won) - Number(a.won) || Number(a.left) - Number(b.left) || Number(b.outAt !== null) - Number(a.outAt !== null) || (a.outAt === null ? a.way - b.way : b.score - a.score || a.outAt - b.outAt!));
    const won = rows.filter((r) => r.won);
    const first = won.length === 1 ? won[0]! : null;
    const together = state.duos.length < 2;
    const again = { ...setup, swapped: !state.swapped };
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={rows.map((r) => ({
          id: r.id, avatar: avatarOf(r.ids[0]!), name: names(r.ids), out: r.left,
          value: r.outAt !== null ? `🪙 ${r.score} · ${time(r.outAt)}` : r.left ? '—' : text({ en: `${r.way} from the exit`, fr: `à ${r.way} de la sortie` }),
        }))}
        me={myId}
        winner={first?.id ?? null}
        headline={
          together ? (first ? text({ en: 'Out of the dark!', fr: 'Sortis du noir !' }) : text({ en: 'Still lost in there…', fr: 'Toujours perdus…' }))
          : first === null ? (won.length > 1 ? text({ en: 'Neck and neck!', fr: 'À égalité !' }) : undefined)
          : first.id === myId ? text({ en: 'Your duo won!', fr: 'Votre duo a gagné !' })
          : text({ en: `${names(first.ids)} won!`, fr: `${names(first.ids)} ont gagné !` })
        }
        onAgain={() => {
          setSetup(again);
          start(again);
        }}
        canAct={canStart}
        note={oneMore ?? text({ en: 'Next round, roles are swapped.', fr: 'À la prochaine manche, on échange les rôles.' })}
      />
    );
  }

  if (playing && myId !== undefined && world.current?.roundId === state.roundId) {
    return (
      <Round
        key={state.roundId}
        card={card}
        state={state}
        world={world}
        told={told}
        lost={inside}
        mine={mine >= 0}
        avatar={avatarOf(state.duos[world.current.duo]!.ids[0]!)}
        partner={nameOf(state.duos[world.current.duo]!.ids[inside ? 1 : 0] ?? myId)}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(msg) => clientRef.current?.send(msg)}
        steer={steer}
        onSteer={setSteer}
        onSilent={() => {
          setSteer('stick');
          tell('silent');
        }}
        flip={alone ? () => setAbove(!above) : null}
      />
    );
  }

  const support = typeof window === 'undefined' ? 'ready' : orientationSupport();
  const safety = text({ en: 'Stand still and turn on the spot. Walk with your thumb, never with your feet.', fr: 'Restez sur place et tournez sur vous-même. Marchez avec le pouce, jamais avec les pieds.' });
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
      onStart={() => start(setup)}
      extras={
        <>
          <section class="panel maze-pairs">
            <h2 class="panel__heading">{text({ en: 'Duos', fr: 'Duos' })}</h2>
            <ul>
              {duos.map((ids) => (
                <li key={ids.join()}>
                  <span><small>{text({ en: 'Lost', fr: 'Perdu' })}</small><Avatars text={`${avatarOf(ids[0]!)} ${nameOf(ids[0]!)}`} /></span>
                  <span><small>{text({ en: 'Guide', fr: 'Guide' })}</small><Avatars text={ids[1] === undefined ? '…' : `${avatarOf(ids[1])} ${nameOf(ids[1])}`} /></span>
                </li>
              ))}
            </ul>
            {oneMore && <p role="status">{oneMore}</p>}
            {room.isHost && here.length > 1 && (
              <p class="maze-pairs__acts">
                <button type="button" class="btn" onClick={() => setSetup({ ...setup, swapped: !setup.swapped })}>{text({ en: 'Swap roles', fr: 'Échanger les rôles' })}</button>
                {here.length > 2 && <button type="button" class="btn" onClick={() => setSetup({ ...setup, turn: (setup.turn + 1) % (here.length - 1) })}>{text({ en: 'Change duos', fr: 'Changer les duos' })}</button>}
              </p>
            )}
          </section>
          {lostNext && (drawsIn3D() ? (
            <PermissionPrimer
              heading={text({ en: 'You are the one who is lost', fr: 'C’est vous qui êtes perdu' })}
              enabled={asked === 'yes'}
              body={
                asked === 'refused' ? text({ en: 'No motion sensor: you will look around with a joystick.', fr: 'Pas de capteur de mouvement : vous regarderez autour de vous avec un joystick.' })
                : `${text({ en: 'Hold the phone sideways and move it to look around.', fr: 'Tenez le téléphone à l’horizontale et bougez-le pour regarder autour de vous.' })} ${safety}`
              }
              {...(support === 'needs-permission' && asked !== 'yes' ? {
                action: {
                  label: text({ en: 'Look with the phone', fr: 'Regarder avec le téléphone' }),
                  onClick: () => void requestOrientation().then((ok) => {
                    setAsked(ok ? 'yes' : 'refused');
                    setSteer(ok ? 'phone' : 'stick');
                  }),
                },
              } : {})}
              optOut={text({ en: 'Sitting down? A joystick is one tap away in the game, bottom left.', fr: 'Assis ? Un joystick est à portée de pouce pendant le jeu, en bas à gauche.' })}
            />
          ) : (
            <PermissionPrimer
              heading={text({ en: 'Better as a guide', fr: 'Plutôt guide' })}
              body={text({ en: 'This phone cannot show the maze in 3D. Ask the host to swap roles.', fr: 'Ce téléphone ne peut pas afficher le labyrinthe en 3D. Demandez à l’hôte d’échanger les rôles.' })}
            />
          ))}
        </>
      }
    />
  );
}

function sound(w: World, why: MazeWhy[]): void {
  for (const { what, id } of why) {
    if (what === 'hit') w.hurt = { id, at: performance.now() };
    else if (what === 'coin' || what === 'spikes' || what === 'trap' || what === 'strike' || what === 'dead' || what === 'ghost' || what === 'out' || what === 'met') sfx[what]();
    if (what === 'spikes' || what === 'strike' || what === 'ghost') navigator.vibrate?.(90);
    if (what === 'trap' || what === 'back') navigator.vibrate?.([60, 40, 160]);
  }
}

type RoundProps = Omit<Play, 'going'> & {
  card: GameCard;
  told: Told | null;
  /** Inside the maze, rather than above it. */
  lost: boolean;
  /** One of the players, rather than somebody who came in later. */
  mine: boolean;
  partner: string;
  flip: (() => void) | null;
  steer: Steer;
  onSteer: (to: Steer) => void;
  onSilent: () => void;
};

function Round({ card, told, lost, mine, partner, flip, steer, onSteer, onSilent, ...play }: RoundProps): JSX.Element {
  const text = useGameText();
  const { state, world, now } = play;
  const [clock, setClock] = useState(now);
  const nowRef = useRef(now);
  nowRef.current = now;
  useEffect(() => {
    const timer = setInterval(() => setClock(nowRef.current()), 200);
    return () => clearInterval(timer);
  }, []);
  const [heard, setHeard] = useState<Told | null>(null);
  const firstTold = useRef(told?.n ?? 0);
  useEffect(() => {
    if (!told || told.n === firstTold.current) return;
    setHeard(told);
    const timer = setTimeout(() => setHeard(null), SAY_MS);
    return () => clearTimeout(timer);
  }, [told]);

  const w = world.current!;
  const duo = state.duos[w.duo]!;
  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const going = mine && duo.outAt === null && !duo.left;
  const { coins } = w.side;

  const news: Partial<Record<Told['what'], string>> = {
    spikes: text({ en: 'Spikes! One coin lost', fr: 'Des pics ! Une pièce perdue' }),
    trap: text({ en: 'A trapdoor! Back to the start', fr: 'Une trappe ! Retour au départ' }),
    strike: text({ en: 'It hits! One coin lost', fr: 'Il frappe ! Une pièce perdue' }),
    back: text({ en: 'Back to the start', fr: 'Retour au départ' }),
    ghost: text({ en: 'A ghost took half the coins', fr: 'Un fantôme a pris la moitié des pièces' }),
    dead: text({ en: 'Monster beaten!', fr: 'Monstre vaincu !' }),
    silent: text({ en: 'No motion sensor here: joystick it is', fr: 'Pas de capteur de mouvement : place au joystick' }),
  };
  const say =
    countdown > 0 ? (
      !mine ? null
      : lost ? text({ en: `You are lost. Listen to ${partner}, and turn on the spot, feet still`, fr: `Vous êtes perdu. Écoutez ${partner}, et tournez sur place, sans marcher` })
      : text({ en: `Guide ${partner}: drag the light where to go`, fr: `Guidez ${partner} : faites glisser la lumière où aller` }))
    : duo.outAt !== null ? text({ en: `You are out! The others have ${left} s left`, fr: `Vous êtes sortis ! Il reste ${left} s aux autres` })
    : duo.left ? text({ en: 'Your partner has left', fr: 'Votre partenaire est parti' })
    : heard && news[heard.what] ? news[heard.what]
    : left <= 30 ? text({ en: `${left} s left to get out`, fr: `Plus que ${left} s pour sortir` })
    : !mine ? text({ en: 'You are in for the next round.', fr: 'Vous jouerez à la prochaine manche.' })
    : null;

  return (
    <div class={`maze${lost ? ' maze--lost' : ''}`} style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={`🪙 ${coins} · ${lost ? text({ en: 'Lost', fr: 'Perdu' }) : text({ en: 'Guide', fr: 'Guide' })}`} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="maze__stage">
        {lost ? <LostView {...play} going={going} steer={steer} onSteer={onSteer} onSilent={onSilent} /> : <MasterView {...play} going={going && countdown <= 0} holds={mine} />}
        {w.side.back > 0 && <div key={w.side.back} class="maze__fade" aria-hidden="true" />}
        {say && <p class="maze__say" role="status">{say}</p>}
        {countdown > 0 && <p class="maze__countdown" aria-live="assertive">{countdown}</p>}
        {flip && <button type="button" class="btn maze__flip" onClick={flip}>{lost ? text({ en: 'Map', fr: 'Carte' }) : text({ en: 'Inside', fr: 'Dedans' })}</button>}
      </div>
    </div>
  );
}
