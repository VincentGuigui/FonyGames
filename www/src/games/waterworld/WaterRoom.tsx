import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { WATER_MAX_PLAYERS, WATER_MIN_PLAYERS, type ServerMessage, type WaterState } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import {
  CHEST_POINTS,
  PEARL_POINTS,
  REACH,
  WATER_LIVES,
  WATER_MODES,
  chunkOf,
  landsOf,
  normaliseWaterOptions,
  swim,
  type Land,
  type SeaChart,
  type SeaChunk,
  type Swimmer,
  type WaterMode,
  type WaterOptions,
} from '../../../../shared/waterworld';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { Scoreboard } from '../../core/ui/Scoreboard';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { VIEW, chartView, draw, drawChart } from './render';
import { ashore, chest as chestSound, glub, pearl as pearlSound, prepareSounds, splash, thump } from './sfx';
import './waterworld.css';

/**
 * Waterworld's room screen. Spec: docs/specs/games/waterworld.md §4
 *
 * This phone swims its own swimmer over the chunks of sea it has been sent, and
 * tells the referee where it is, what it touches and where it drowns.
 */

loadAvatarColors();

const DEFAULT_OPTIONS: WaterOptions = { mode: 'hunt', start: 'auto' };
const MODE_TEXT: Record<WaterMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  hunt: { name: { en: 'Treasure hunt', fr: 'Chasse au trésor' }, blurb: { en: 'Bring back the most treasure.', fr: 'Rapportez le plus de trésors.' } },
  far: { name: { en: 'Far out', fr: 'Au large' }, blurb: { en: 'Drown the furthest from the start.', fr: 'Noyez-vous le plus loin du départ.' } },
};

const scoreIn = (s: WaterState, id: string): number => (s.mode === 'far' ? (s.far[id] ?? 0) : (s.pearls[id] ?? 0) * PEARL_POINTS + (s.chests[id] ?? 0) * CHEST_POINTS);

/** The week's sea at a glance, and where to start from. `chart` is undefined while asked for, null if out of reach. */
function OptionsPicker({ value, onChange, editable, chart }: { value: WaterOptions; onChange: (o: WaterOptions) => void; editable: boolean; chart: SeaChart | null | undefined }): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const at = Array.isArray(value.start) ? value.start : null;
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g || !chart) return;
    const paint = (): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(el.clientWidth * dpr);
      el.height = Math.round(el.clientHeight * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawChart(g, el.clientWidth, el.clientHeight, chart, value.start === 'home' ? [0, 0] : at);
    };
    paint();
    // Again once the sprites are in.
    const later = setTimeout(paint, 400);
    return () => clearTimeout(later);
  }, [chart, value.start]);
  const pick = (e: MouseEvent): void => {
    const el = canvas.current;
    if (!el || !chart || !editable) return;
    const box = el.getBoundingClientRect();
    const view = chartView(box.width, box.height, chart);
    let best: [number, number] | null = null;
    let near = 32;
    for (const l of [[0, 0], ...chart.lights] as [number, number][]) {
      const [x, y] = view.at(l[0], l[1]);
      const d = Math.hypot(x - (e.clientX - box.left), y - 6 - (e.clientY - box.top));
      if (d < near) [near, best] = [d, l];
    }
    if (best) onChange({ ...value, start: best[0] === 0 && best[1] === 0 ? 'home' : best });
  };
  const days = chart ? Math.max(1, Math.ceil((chart.ends - Date.now()) / 86_400_000)) : 0;
  return (
    <fieldset class="water-options" disabled={!editable}>
      <legend class="water-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {WATER_MODES.map((mode) => (
        <button key={mode} type="button" role="radio" aria-checked={value.mode === mode} class={`water-options__mode${value.mode === mode ? ' water-options__mode--on' : ''}`} onClick={() => onChange({ ...value, mode })}>
          <b>{text(MODE_TEXT[mode].name)}</b>
          <span>{text(MODE_TEXT[mode].blurb)}</span>
        </button>
      ))}
      <p class="water-options__legend">{text({ en: 'Start', fr: 'Départ' })}</p>
      <div class="water-options__row">
        <button type="button" role="radio" aria-checked={value.start === 'auto'} class={`water-options__mode${value.start === 'auto' ? ' water-options__mode--on' : ''}`} onClick={() => onChange({ ...value, start: 'auto' })}>
          <b>{text({ en: 'Least explored', fr: 'Moins exploré' })}</b>
        </button>
        <button type="button" role="radio" aria-checked={value.start === 'home'} class={`water-options__mode${value.start === 'home' ? ' water-options__mode--on' : ''}`} onClick={() => onChange({ ...value, start: 'home' })}>
          <b>{text({ en: 'Home island', fr: 'Île d’accueil' })}</b>
        </button>
      </div>
      {chart && (
        <>
          <canvas ref={canvas} class="water-options__chart" onClick={pick} role="img" aria-label={text({ en: 'This week’s sea', fr: 'La mer de la semaine' })} />
          <p class="water-options__note">
            {text({
              en: `This week: islands ${chart.islets} · pearls ${chart.pearls} · chests ${chart.chests}. High tide in ${days} d.`,
              fr: `Cette semaine : îles ${chart.islets} · perles ${chart.pearls} · coffres ${chart.chests}. Grande marée dans ${days} j.`,
            })}
            {editable && chart.lights.length > 0 && text({ en: ' Tap a lighthouse to start from it.', fr: ' Touchez un phare pour en partir.' })}
          </p>
        </>
      )}
      {chart === null && <p class="water-options__note">{text({ en: 'The shared sea is out of reach. You can still play.', fr: 'La mer partagée est injoignable. Vous pouvez jouer quand même.' })}</p>}
      {!editable && <p class="howto__aside">{text({ en: 'The host picks the mode and the start.', fr: 'L’hôte choisit le mode et le départ.' })}</p>}
    </fieldset>
  );
}

/** What this phone knows of the sea and of the others, kept out of the renders. */
type World = { roundId: number; chunks: Map<string, SeaChunk>; lands: Land[]; others: Map<string, { x: number; y: number; tx: number; ty: number }>; gone: Set<string> };
const newWorld = (roundId: number): World => ({ roundId, chunks: new Map(), lands: landsOf([]), others: new Map(), gone: new Set() });
const chunkKey = (x: number, y: number): string => `${chunkOf(x)},${chunkOf(y)}`;
/** The chunk a cell is in, begun empty if this phone was never sent it (the sea out of reach). */
function chunkAt(world: World, x: number, y: number): SeaChunk {
  const key = chunkKey(x, y);
  const c = world.chunks.get(key) ?? { cx: chunkOf(x), cy: chunkOf(y), v: -1, islets: [], lights: [], loot: [] };
  world.chunks.set(key, c);
  return c;
}

type Toast = { words: string; at: number };

export function WaterRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <WaterRoomInner game={card} code={code} />}</RoomGate>;
}

function WaterRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<WaterState | null>(null);
  const [chart, setChart] = useState<SeaChart | null | undefined>(undefined);
  const [toast, setToast] = useState<Toast | null>(null);
  const world = useRef<World>(newWorld(-1));
  const meRef = useRef<string | undefined>(undefined);
  const textRef = useRef(text);
  textRef.current = text;
  const onGame = useCallback((msg: ServerMessage) => {
    const w = world.current;
    if (msg.t === 'waterworld') {
      if (msg.d.roundId !== w.roundId) world.current = newWorld(msg.d.roundId);
      setState(msg.d);
    }
    if (msg.t === 'water-map') setChart(msg.d.chart);
    if (msg.t === 'water-chunks' && msg.d.roundId === w.roundId) {
      for (const c of msg.d.chunks) {
        const key = `${c.cx},${c.cy}`;
        if ((w.chunks.get(key)?.v ?? -1) <= c.v) w.chunks.set(key, c);
      }
      w.lands = landsOf(w.chunks.values());
    }
    if (msg.t === 'water-at' && msg.d.roundId === w.roundId && msg.d.id !== meRef.current) {
      const o = w.others.get(msg.d.id);
      if (o && Math.hypot(o.tx - msg.d.x, o.ty - msg.d.y) < 8) [o.tx, o.ty] = [msg.d.x, msg.d.y];
      else w.others.set(msg.d.id, { x: msg.d.x, y: msg.d.y, tx: msg.d.x, ty: msg.d.y });
    }
    if (msg.t === 'water-islet' && msg.d.roundId === w.roundId) {
      const [x, y] = msg.d.islet;
      const c = chunkAt(w, x, y);
      if (!c.islets.some((i) => i[0] === x && i[1] === y)) c.islets = [...c.islets, msg.d.islet];
      w.lands = landsOf(w.chunks.values());
    }
    if (msg.t === 'water-taken' && msg.d.roundId === w.roundId) {
      const { x, y, kind, by } = msg.d;
      const c = chunkAt(w, x, y);
      c.loot = c.loot.filter((l) => l[0] !== x || l[1] !== y);
      if (kind === 1) {
        if (!c.lights.some((l) => l[0] === x && l[1] === y)) c.lights = [...c.lights, [x, y]];
        w.lands = landsOf(w.chunks.values());
      }
      if (by === meRef.current) {
        if (kind === 1) {
          chestSound();
          navigator.vibrate?.([20, 30, 60]);
          setToast({ words: textRef.current({ en: `Chest! +${CHEST_POINTS}, and a new lighthouse`, fr: `Coffre ! +${CHEST_POINTS}, et un nouveau phare` }), at: Date.now() });
        } else {
          pearlSound();
          navigator.vibrate?.(12);
        }
      } else if (by === null) setToast({ words: textRef.current({ en: 'Someone was quicker!', fr: 'Quelqu’un est passé avant !' }), at: Date.now() });
    }
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  useEffect(() => prepareSounds(), []);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  meRef.current = myId;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const inLobby = state === null;
  useEffect(() => {
    if (inLobby && myId !== undefined) clientRef.current?.send({ t: 'water-map', d: {} });
  }, [inLobby, myId]);

  const [options, setOptions] = useLobbyOptions<WaterOptions>(room, normaliseWaterOptions, DEFAULT_OPTIONS);
  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'water', solo, water: { ...options } } });
  }, [solo, options]);
  const canStart = room.isHost && enoughToStart(room.connected, [WATER_MIN_PLAYERS, WATER_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const left = Object.values(state.islets).reduce((a, b) => a + b, 0);
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={Object.keys(state.lives)
          .sort((a, b) => scoreIn(state, b) - scoreIn(state, a) || (state.far[b] ?? 0) - (state.far[a] ?? 0))
          .map((id) => ({
            id,
            avatar: avatarOf(id),
            name: nameOf(id),
            value: state.mode === 'far' ? text({ en: `${scoreIn(state, id)} cells`, fr: `${scoreIn(state, id)} cases` }) : `🐚 ${state.pearls[id] ?? 0} · 🧰 ${state.chests[id] ?? 0}`,
            out: false,
          }))}
        me={myId}
        winner={state.winner}
        note={left === 0 ? '' : text({ en: `Your room left ${left} new island${left === 1 ? '' : 's'} to the whole world.`, fr: `Votre salle laisse ${left} nouvelle${left === 1 ? '' : 's'} île${left === 1 ? '' : 's'} au monde entier.` })}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Sea
        key={state.roundId}
        card={card}
        state={state}
        me={myId}
        world={world}
        toast={toast}
        avatarOf={avatarOf}
        nameOf={nameOf}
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
      extras={<OptionsPicker value={options} onChange={setOptions} editable={room.isHost} chart={chart} />}
    />
  );
}

type Sending = Parameters<NonNullable<ReturnType<typeof useGameRoom>['room']['client']>['send']>[0];
type SeaProps = {
  card: GameCard;
  state: WaterState;
  me: string;
  world: { current: World };
  toast: Toast | null;
  avatarOf: (id: string) => string;
  nameOf: (id: string) => string;
  now: () => number;
  send: (msg: Sending) => void;
};

/** How long a drowning is watched before the next life. */
const SINK_MS = 1500;
const SEND_MS = 200;
/** Cells around the screen kept loaded. */
const MARGIN = 12;
const TOAST_MS = 2000;
/** A thumb this far from where it landed pushes at full speed, in pixels. */
const FULL_PUSH = 34;

function Sea({ card, state, me, world, toast, avatarOf, nameOf, now, send }: SeaProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [clock, setClock] = useState(now);
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  /** The loop's own view of the props, which change under it. */
  const live = useRef({ state, now, send, avatarOf, nameOf });
  live.current = { state, now, send, avatarOf, nameOf };
  const stick = useRef<{ id: number; x: number; y: number; dx: number; dy: number } | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const ashoreAt = ([x, y]: readonly [number, number]): Swimmer => ({ x, y, breath: 1, dry: true });
    let mine = ashoreAt(state.back[me] ?? state.start);
    let land: [number, number] = [mine.x, mine.y];
    const cam = { x: mine.x, y: mine.y };
    /** When I went under, and the lives I had then. */
    let under: { at: number; lives: number } | null = null;
    let sentAt = 0;
    let lookedAt = 0;
    let looked = '';
    let beatAt = 0;
    let clockAt = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (!el || !g) return;
      const t = performance.now();
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const { state: s, now: time, send: say } = live.current;
      const w = world.current;
      const ms = time() - s.startsAt;
      if (t - clockAt > 200) {
        clockAt = t;
        setClock(time());
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const [cw, ch] = [el.clientWidth, el.clientHeight];
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) {
        el.width = Math.round(cw * dpr);
        el.height = Math.round(ch * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tall = (ch / cw) * VIEW;
      const { roundId } = s;
      const lives = s.lives[me] ?? 0;

      if (under && t - under.at > SINK_MS && lives > 0 && (lives < under.lives || t - under.at > SINK_MS * 2)) {
        under = null;
        mine = ashoreAt(s.back[me] ?? s.start);
        land = [mine.x, mine.y];
        [cam.x, cam.y] = [mine.x, mine.y];
      }
      const playing = ms >= 0 && time() < s.endsAt && lives > 0 && !under;
      if (playing) {
        const push = stick.current;
        const was = mine.dry;
        mine = swim(mine, push?.dx ?? 0, push?.dy ?? 0, dt, w.lands);
        if (mine.dry) land = [mine.x, mine.y];
        if (was && !mine.dry) splash();
        if (!was && mine.dry) ashore();
        if (mine.breath < 0.35 && !mine.dry && t - beatAt > 480) {
          beatAt = t;
          thump();
        }
        for (const key of [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${chunkOf(mine.x) + i},${chunkOf(mine.y) + j}`))) {
          for (const [x, y] of w.chunks.get(key)?.loot ?? []) {
            if (Math.hypot(x - mine.x, y - mine.y) > REACH || w.gone.has(`${x},${y}`)) continue;
            w.gone.add(`${x},${y}`);
            say({ t: 'water-at', d: { roundId, x: mine.x, y: mine.y } });
            say({ t: 'water-take', d: { roundId, x, y } });
          }
        }
        if (mine.breath <= 0) {
          under = { at: t, lives };
          glub();
          navigator.vibrate?.([60, 40, 90]);
          say({ t: 'water-drown', d: { roundId, x: mine.x, y: mine.y, back: land } });
        } else if (t - sentAt > SEND_MS) {
          sentAt = t;
          say({ t: 'water-at', d: { roundId, x: mine.x, y: mine.y } });
        }
      }
      cam.x += (mine.x - cam.x) * Math.min(1, dt * 7);
      cam.y += (mine.y - cam.y) * Math.min(1, dt * 7);

      // The chunks in sight, asked for as they come, and again if unanswered.
      if (t - lookedAt > 250) {
        const view: [number, number][] = [];
        for (let cx = chunkOf(mine.x - VIEW / 2 - MARGIN); cx <= chunkOf(mine.x + VIEW / 2 + MARGIN); cx++) for (let cy = chunkOf(mine.y - tall / 2 - MARGIN); cy <= chunkOf(mine.y + tall / 2 + MARGIN); cy++) view.push([cx, cy]);
        const key = view.join(' ');
        if (key !== looked || (t - lookedAt > 3000 && view.some(([cx, cy]) => !w.chunks.has(`${cx},${cy}`)))) {
          looked = key;
          lookedAt = t;
          say({ t: 'water-look', d: { roundId, chunks: view.map(([cx, cy]) => { const v = w.chunks.get(`${cx},${cy}`)?.v; return v === undefined || v < 0 ? [cx, cy] : [cx, cy, v]; }) } });
        }
      }

      const headOf = (id: string, x: number, y: number) => ({ x, y, avatar: live.current.avatarOf(id), name: live.current.nameOf(id), colour: colorFor(live.current.avatarOf(id)) ?? card.accent });
      const others = [];
      for (const [id, o] of w.others) {
        o.x += (o.tx - o.x) * Math.min(1, dt * 8);
        o.y += (o.ty - o.y) * Math.min(1, dt * 8);
        if ((s.lives[id] ?? 0) > 0) others.push(headOf(id, o.x, o.y));
      }
      let chest: { x: number; y: number } | null = null;
      let near = Infinity;
      for (const c of w.chunks.values()) for (const [x, y, kind] of c.loot) {
        const d = Math.hypot(x - mine.x, y - mine.y);
        if (kind === 1 && d < near) [near, chest] = [d, { x, y }];
      }
      draw(g, cw, ch, {
        chunks: w.chunks.values(),
        cam,
        me: { ...headOf(me, mine.x, mine.y), breath: mine.breath, dry: mine.dry, sunk: under ? Math.min(1, (t - under.at) / 700) : lives > 0 ? 0 : 1 },
        others,
        chest: playing ? chest : null,
        stick: playing ? stick.current : null,
        t,
        reduced,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const place = (e: PointerEvent): [number, number] => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const down = (e: PointerEvent): void => {
    e.preventDefault();
    if (stick.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const [x, y] = place(e);
    stick.current = { id: e.pointerId, x, y, dx: 0, dy: 0 };
    setTouched(true);
  };
  const move = (e: PointerEvent): void => {
    const s = stick.current;
    if (!s || s.id !== e.pointerId) return;
    const [x, y] = place(e);
    const far = Math.hypot(x - s.x, y - s.y);
    const k = far < 6 ? 0 : 1 / Math.max(FULL_PUSH, far);
    [s.dx, s.dy] = [(x - s.x) * k, (y - s.y) * k];
  };
  const up = (e: PointerEvent): void => {
    if (stick.current?.id === e.pointerId) stick.current = null;
  };

  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const secs = Math.max(0, Math.min(90, Math.ceil((state.endsAt - clock) / 1000)));
  const lives = state.lives[me] ?? 0;
  const mineSoFar = state.mode === 'far' ? `📏 ${state.far[me] ?? 0}` : `🐚 ${state.pearls[me] ?? 0} · 🧰 ${state.chests[me] ?? 0}`;
  const status = `⏱ ${secs} s · ${mineSoFar} · ${'❤️'.repeat(lives)}${'🖤'.repeat(Math.max(0, WATER_LIVES - lives))}`;
  const say =
    countdown > 0 ? null
    : !(me in state.lives) ? text({ en: 'You are in for the next round.', fr: 'Vous jouerez à la prochaine manche.' })
    : lives === 0 ? text({ en: 'Your islands stay. Waiting for the others…', fr: 'Vos îles restent. En attente des autres…' })
    : toast && Date.now() - toast.at < TOAST_MS ? toast.words
    : !touched ? text({ en: 'Drag anywhere to swim', fr: 'Glissez n’importe où pour nager' })
    : null;

  return (
    <div class="water" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={text({ en: status, fr: status })} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <canvas ref={canvas} class="water__sea" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} aria-label={text({ en: 'The sea. Drag to swim', fr: 'La mer. Glissez pour nager' })} />
      {Object.keys(state.lives).length > 1 && (
        <Scoreboard
          rows={Object.keys(state.lives).map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: scoreIn(state, id) }))}
          me={me}
          unit={state.mode === 'far' ? text({ en: 'cells', fr: 'cases' }) : text({ en: 'points', fr: 'points' })}
        />
      )}
      {say && <p class="water__say" role="status">{say}</p>}
      {countdown > 0 && <p class="water__countdown" aria-live="assertive">{countdown}</p>}
    </div>
  );
}
