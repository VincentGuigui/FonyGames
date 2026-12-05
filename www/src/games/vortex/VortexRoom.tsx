import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import {
  VORTEX_MAX_PLAYERS,
  VORTEX_MIN_PLAYERS,
  VORTEX_MODES,
  VORTEX_REPORT_MS,
  VORTEX_V0,
  collapseAt,
  type ServerMessage,
  type VortexMode,
  type VortexState,
} from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { buildTunnel, normaliseVortexMode } from '../../../../shared/vortex';
import { useGameRoom } from '../../core/room/useRoom';
import { useLobbyOptions } from '../../core/room/useLobbyOptions';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { PermissionPrimer } from '../../core/ui/PermissionPrimer';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { downVector } from '../../core/sensors/gravity';
import { orientationSupport, requestOrientation, type OrientationSupport } from '../../core/sensors/orientation';
import { BOOST_RINGS, JUMP_RINGS, boostReady, depthOf, fresh, jumpProgress, jumpReady, rushOf, startAngle, step, type Control, type Pod } from './game';
import { noTaps, onTap, onWait, type Tap, type Tapper } from './taps';
import { BURST_MS, createRenderer, downAngle, rgb, ringKey, type Burst, type PodView, type Renderer } from './render';
import './vortex.css';

/**
 * Vortex's room screen. Spec: docs/specs/games/vortex.md §4
 *
 * The pod flies here (game.ts) and is drawn by WebGL2 (render.ts); four times
 * a second it says where it is, and the referee's state says where everyone else is.
 */
export function VortexRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <Inner game={card} code={code} />}</RoomGate>;
}

loadAvatarColors();

type Options = { mode: VortexMode };
const DEFAULT_OPTIONS: Options = { mode: 'race' };
const normaliseOptions = (raw: unknown): Options => ({ mode: normaliseVortexMode(raw) });

const MODE_TEXT: Record<VortexMode, { name: { en: string; fr: string }; blurb: { en: string; fr: string } }> = {
  race: { name: { en: 'Race', fr: 'Course' }, blurb: { en: 'First to the core wins', fr: 'Le premier au cœur gagne' } },
  collapse: { name: { en: 'Collapse', fr: 'Effondrement' }, blurb: { en: 'The tunnel caves in behind you. Beat the wall to the line', fr: 'Le tunnel s’effondre derrière vous. Battez le mur jusqu’à la ligne' } },
};

const CONTROL_KEY = 'vortex.control';
const BEST_KEY = 'vortex.best';
const ACCENT = '#D946EF';
/** A tap: a touch that hardly moves and soon lifts. */
const TAP_PX = 14;
const TAP_MS = 300;

/** A computer: the main pointer is a mouse that can hover. */
function hasMouse(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function readControl(): Control {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(CONTROL_KEY);
  } catch {
    saved = null;
  }
  if (saved === 'mouse' && hasMouse()) return 'mouse';
  if (saved === 'drag' || saved === 'steer') return saved;
  return hasMouse() ? 'mouse' : 'steer';
}

function Options({ value, onChange, editable }: { value: Options; onChange: (o: Options) => void; editable: boolean }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="vortex-options" disabled={!editable}>
      <legend class="vortex-options__legend">{text({ en: 'Mode', fr: 'Mode' })}</legend>
      {VORTEX_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value.mode === mode}
          class={`vortex-options__pick${value.mode === mode ? ' vortex-options__pick--on' : ''}`}
          disabled={!editable}
          onClick={() => onChange({ mode })}
        >
          <b>{text(MODE_TEXT[mode].name)}</b>
          <span>{text(MODE_TEXT[mode].blurb)}</span>
        </button>
      ))}
      {!editable && <p class="howto__aside">{text({ en: 'The host picks the mode.', fr: 'L’hôte choisit le mode.' })}</p>}
    </fieldset>
  );
}

/** Each player's own way to steer, on their own phone (spec §2.1). */
function Controls({
  value,
  onChange,
  support,
  on,
  asked,
}: {
  value: Control;
  onChange: (c: Control) => void;
  support: OrientationSupport;
  on: boolean;
  asked: boolean;
}): JSX.Element {
  const text = useGameText();
  const mouse = hasMouse();
  const steerNote =
    support === 'unsupported'
      ? text({ en: 'This phone has no tilt sensor: pick Drag.', fr: 'Ce téléphone n’a pas de capteur d’inclinaison : choisissez Glisser.' })
      : asked && !on
        ? text({ en: 'Tilt was turned down: pick Drag, or tap Ready to be asked again.', fr: 'L’inclinaison a été refusée : choisissez Glisser, ou touchez Prêt pour qu’on vous redemande.' })
        : null;
  return (
    <fieldset class="vortex-options">
      <legend class="vortex-options__legend">{text({ en: 'Your controls', fr: 'Vos commandes' })}</legend>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'steer'}
        class={`vortex-options__pick${value === 'steer' ? ' vortex-options__pick--on' : ''}`}
        onClick={() => onChange('steer')}
      >
        <b>{text({ en: 'Steer 📱', fr: 'Volant 📱' })}</b>
        <span>{text({ en: 'Tilt the phone to slide the pod along the wall', fr: 'Inclinez le téléphone pour faire glisser le pod sur la paroi' })}</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'drag'}
        class={`vortex-options__pick${value === 'drag' ? ' vortex-options__pick--on' : ''}`}
        onClick={() => onChange('drag')}
      >
        <b>{text({ en: 'Drag 👆', fr: 'Glisser 👆' })}</b>
        <span>{text({ en: 'Slide a finger left or right to slide along the wall', fr: 'Glissez le doigt à gauche ou à droite pour glisser sur la paroi' })}</span>
      </button>
      {mouse && (
        <button
          type="button"
          role="radio"
          aria-checked={value === 'mouse'}
          class={`vortex-options__pick${value === 'mouse' ? ' vortex-options__pick--on' : ''}`}
          onClick={() => onChange('mouse')}
        >
          <b>{text({ en: 'Mouse 🖱️', fr: 'Souris 🖱️' })}</b>
          <span>{text({ en: 'The pod follows your pointer round the tunnel; click to tap', fr: 'Le pod suit le pointeur autour du tunnel ; cliquez pour taper' })}</span>
        </button>
      )}
      {value === 'steer' && steerNote !== null && <p class="howto__aside">{steerNote}</p>}
      <div class="howto__aside">
        <p>{text({ en: 'Follow the rings to gain speed and unlock bonuses.', fr: 'Suivez les anneaux pour gagner de la vitesse et débloquer des bonus.' })}</p>
        <ul class="vortex-options__tips">
          <li>{text({ en: 'Tap for a speed boost.', fr: 'Tap pour un boost de vitesse.' })}</li>
          <li>{text({ en: 'Double tap to fly through the safe zone.', fr: 'Double tap pour voler en zone sécurisée.' })}</li>
        </ul>
      </div>
    </fieldset>
  );
}

type Hud = { place: number; total: number; s: number; jump: number; boost: number; boosting: boolean; wall: number | null; caught: boolean };

function Inner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<VortexState | null>(null);
  const stateRef = useRef<VortexState | null>(null);
  const heardAt = useRef(0);

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'vortex') {
      stateRef.current = msg.d;
      heardAt.current = performance.now();
      setState(msg.d);
    }
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const [options, setOptions] = useLobbyOptions<Options>(room, normaliseOptions, DEFAULT_OPTIONS);
  const players = room.room?.players ?? [];
  const playersRef = useRef(players);
  playersRef.current = players;
  const now = (): number => clientRef.current?.now() ?? Date.now();

  /* Controls: each player's own, remembered on the phone. */
  const [control, setControlState] = useState<Control>(readControl);
  const controlRef = useRef(control);
  controlRef.current = control;
  const setControl = (c: Control): void => {
    setControlState(c);
    try {
      localStorage.setItem(CONTROL_KEY, c);
    } catch {
      /* private mode: it is only remembered for this visit */
    }
  };
  const [support] = useState<OrientationSupport>(() => orientationSupport());
  const [tiltOn, setTiltOn] = useState(false);
  const [tiltAsked, setTiltAsked] = useState(false);
  const enableTilt = useCallback(async (): Promise<boolean> => {
    setTiltAsked(true);
    const granted = await requestOrientation();
    setTiltOn(granted);
    return granted;
  }, []);
  /** Steer has no fallback of its own (spec §5): Ready waits on the sensor. Drag needs nothing. */
  const ensureTilt = useCallback(async (): Promise<boolean> => {
    if (control !== 'steer' || tiltOn) return true;
    if (support === 'unsupported') return false;
    return enableTilt();
  }, [control, tiltOn, support, enableTilt]);
  const readyBlocked = control === 'steer' && support === 'unsupported';

  const tunnel = useMemo(() => (state ? buildTunnel(state.seed, state.length) : null), [state?.seed, state?.length]);

  /* The pod and everything the frame loop reads, in refs. */
  const pod = useRef<Pod>(fresh());
  const down = useRef<number | null>(null);
  const dragged = useRef(0);
  /** Mouse: the angle round the wall the pointer is at. */
  const aim = useRef<number | null>(null);
  /** Rings the pod has touched lately, for their explosions. */
  const bursts = useRef<{ s: number; theta: number; at: number }[]>([]);
  const gone = useRef(new Set<string>());
  const jumpAsked = useRef(false);
  const boostAsked = useRef(false);
  const tapper = useRef<Tapper>(noTaps);
  const gesture = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  /** How far sideways the phone is turned, 0 upright to 1 on its side, for the camera. */
  const sideways = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [noGl, setNoGl] = useState(false);
  const [hud, setHud] = useState<Hud>({ place: 1, total: 1, s: 0, jump: 0, boost: 0, boosting: false, wall: null, caught: false });
  const [countdown, setCountdown] = useState(0);
  const [best, setBest] = useState<number | null>(null);

  const running = state !== null && state.phase !== 'done';

  // A new round: a fresh pod at the mouth, spread round the wall by place in the room.
  const builtFor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state || myId === undefined || state.phase === 'done' || builtFor.current === state.roundId) return;
    builtFor.current = state.roundId;
    bursts.current = [];
    gone.current = new Set();
    const ids = Object.keys(state.pods);
    const mine = state.pods[myId];
    pod.current = { ...fresh(mine?.theta ?? startAngle(Math.max(0, ids.indexOf(myId)), ids.length)), s: mine?.s ?? 0 };
  }, [state, myId]);

  // Gravity, for Steer.
  useEffect(() => {
    if (!running) return;
    const onOrient = (e: DeviceOrientationEvent): void => {
      const g = downVector(e.gamma, e.beta);
      down.current = downAngle(g.x, g.y);
      const flat = Math.hypot(g.x, g.y);
      if (flat > 0.25) sideways.current = Math.abs(g.x) / flat;
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [running]);

  // The frame loop: fly, report, draw.
  useEffect(() => {
    if (!running) return;
    const el = canvas.current;
    if (!el) return;
    const renderer: Renderer | null = createRenderer(el);
    if (!renderer) {
      setNoGl(true);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let lastReport = 0;
    let lastHud = 0;
    let finished = false;
    let caught = false;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const st = stateRef.current;
      const tn = tunnel;
      if (!st || !tn || st.phase === 'done') return;
      const tp = performance.now();
      const dt = Math.min(0.05, (tp - last) / 1000);
      last = tp;
      const at = now();
      const ms = at - st.startsAt;
      const me = myIdRef.current;

      // Rivals, carried forward from their last report by their own speed.
      const ahead = Math.min(1, (tp - heardAt.current) / 1000);
      const rivals = Object.entries(st.pods)
        .filter(([id, p]) => id !== me && !p.left)
        .map(([id, p]) => {
          const avatar = playersRef.current.find((q) => q.id === id)?.avatar ?? '';
          return { id, s: p.finishedMs !== null ? st.length : p.s + (p.out ? 0 : p.v * ahead), theta: p.theta, flip: p.flip, tint: colorFor(avatar) ?? '#8892A6' };
        });
      const leader = Math.max(pod.current.s, ...rivals.map((r) => r.s));

      // A lone tap is a boost only once the wait for a second one is over.
      const waited = onWait(tapper.current, performance.now(), boostReady(pod.current, ms));
      tapper.current = waited.state;
      if (waited.action === 'boost') boostAsked.current = true;
      if (ms >= 0 && !caught) {
        const r = step(tn, pod.current, { control: controlRef.current, down: down.current, drag: dragged.current, aim: aim.current, jump: jumpAsked.current, boost: boostAsked.current, rivals, leader }, dt, ms);
        pod.current = r.pod;
        for (const o of r.events.touched) {
          bursts.current.push({ s: o.s, theta: o.theta, at: ms });
          gone.current.add(ringKey(o));
        }
        if (r.events.hit && 'vibrate' in navigator) navigator.vibrate?.(60);
      }
      dragged.current = 0;
      jumpAsked.current = false;
      boostAsked.current = false;
      const p = pod.current;

      if (st.mode === 'collapse' && ms > 0 && !caught && p.s < collapseAt(ms)) caught = true;
      if (ms >= 0 && st.phase === 'running' && at - lastReport >= VORTEX_REPORT_MS) {
        lastReport = at;
        clientRef.current?.send({ t: 'vortex-pos', d: { roundId: st.roundId, s: p.s, theta: p.theta, v: caught ? 0 : p.v, flip: p.jump !== null } });
      }
      if (p.finished && !finished) {
        finished = true;
        clientRef.current?.send({ t: 'vortex-pos', d: { roundId: st.roundId, s: p.s, theta: p.theta, v: p.v, flip: false } });
        clientRef.current?.send({ t: 'vortex-finish', d: { roundId: st.roundId } });
      }

      // Size the canvas to its box, in device pixels.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(el.clientWidth * dpr);
      const h = Math.round(el.clientHeight * dpr);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      const myAvatar = playersRef.current.find((q) => q.id === me)?.avatar ?? '';
      bursts.current = bursts.current.filter((b) => ms - b.at < BURST_MS);
      const liveBursts: Burst[] = bursts.current.map((b) => ({ s: b.s, theta: b.theta, age: ms - b.at }));
      const jp = jumpProgress(p, ms);
      const meView: PodView = {
        s: p.s,
        theta: p.theta,
        depth: jp === null ? 0 : depthOf(jp),
        tint: rgb(colorFor(myAvatar) ?? ACCENT),
        wobble: ms < p.wobbleUntil,
      };
      renderer.draw({
        width: w,
        height: h,
        ms,
        seed: st.seed,
        tunnel: tn,
        me: meView,
        gauge: Math.max(0, Math.min(1, p.v / (2 * VORTEX_V0))),
        pull: controlRef.current === 'steer' ? sideways.current : 0,
        rivals: rivals.map((r) => ({ s: r.s, theta: r.theta, depth: r.flip ? 1 : 0, tint: rgb(r.tint), wobble: false })),
        roll: controlRef.current === 'drag' && !reduced,
        speed: p.v / (2 * VORTEX_V0),
        rush: rushOf(p.v),
        far: st.mode === 'collapse',
        bursts: liveBursts,
        gone: gone.current,
        reduced,
      });

      if (at - lastHud > 200) {
        lastHud = at;
        const others = Object.entries(st.pods).filter(([id]) => id !== me);
        const place = 1 + others.filter(([, q]) => (q.finishedMs !== null ? st.length : q.s) > p.s).length;
        setHud({ place, total: others.length + 1, s: p.s, jump: p.jumpCharge, boost: p.boostCharge, boosting: ms < p.boostUntil, wall: st.mode === 'collapse' ? Math.max(0, p.s - collapseAt(ms)) : null, caught });
        setCountdown(ms < 0 ? Math.ceil(-ms / 1000) : 0);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, [running, tunnel]);

  // Solo: the best time on this phone.
  useEffect(() => {
    if (!state || state.phase !== 'done' || !state.solo || myId === undefined) return;
    const mine = state.pods[myId];
    let prev: number | null = null;
    try {
      const raw = localStorage.getItem(BEST_KEY);
      prev = raw === null ? null : Number(raw);
    } catch {
      prev = null;
    }
    if (mine?.finishedMs !== null && mine?.finishedMs !== undefined && (prev === null || mine.finishedMs < prev)) {
      try {
        localStorage.setItem(BEST_KEY, String(mine.finishedMs));
      } catch {
        /* not remembered */
      }
    }
    setBest(prev);
  }, [state?.phase, state?.roundId]);

  /* Input: drag to orbit (Drag), the pointer's angle (Mouse); a tap or click is the boost, a double one the jump. */
  const onDown = (e: PointerEvent): void => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture.current = { x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
  };
  const onMove = (e: PointerEvent): void => {
    const el = canvas.current;
    if (!el) return;
    if (controlRef.current === 'mouse') {
      // Where the pointer is round the tunnel's centre, as an angle on the wall: straight below it is 0.
      const box = el.getBoundingClientRect();
      aim.current = Math.atan2(e.clientX - (box.left + box.width / 2), e.clientY - (box.top + box.height / 2));
    }
    const g = gesture.current;
    if (!g) return;
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > TAP_PX) g.moved = true;
    if (controlRef.current === 'drag') {
      dragged.current += ((e.clientX - g.x) / el.clientWidth) * Math.PI;
      g.x = e.clientX;
      g.y = e.clientY;
    }
  };
  const onUp = (): void => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.moved || performance.now() - g.at > TAP_MS) return;
    const ms = now() - (stateRef.current?.startsAt ?? Infinity);
    const r = onTap(tapper.current, performance.now(), jumpReady(pod.current), boostReady(pod.current, ms));
    tapper.current = r.state;
    const act: Tap = r.action;
    if (act === 'jump') jumpAsked.current = true;
    if (act === 'boost') boostAsked.current = true;
  };

  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🛸';

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'vortex', solo, vortex: { ...options } } });
  }, [solo, options]);
  const canStart = room.isHost && enoughToStart(room.connected, [VORTEX_MIN_PLAYERS, VORTEX_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = state.order.map((id) => {
      const p = state.pods[id];
      const done = p?.finishedMs !== null && p?.finishedMs !== undefined;
      return {
        id,
        avatar: avatarOf(id),
        name: nameOf(id),
        value: done ? `${((p?.finishedMs ?? 0) / 1000).toFixed(2)} s` : `${Math.round(p?.s ?? 0)} m`,
        ...(p?.out ? { detail: text({ en: 'Caught by the collapse', fr: 'Rattrapé par l’effondrement' }) } : {}),
        out: p?.left ?? false,
      };
    });
    const mine = myId !== undefined ? state.pods[myId] : undefined;
    const record = state.solo && mine?.finishedMs != null && (best === null || mine.finishedMs < best);
    return (
      <GameOverScreen
        room={room}
        readyBlocked={readyBlocked}
        onReadySetup={() => void enableTilt()}
        onBeforeReady={ensureTilt}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        status={text(MODE_TEXT[state.mode].name)}
        headline={state.solo ? (record ? text({ en: 'New best run!', fr: 'Nouveau record !' }) : text({ en: 'Run over', fr: 'Course terminée' })) : undefined}
        note={state.solo && best !== null ? text({ en: `Best on this phone: ${(best / 1000).toFixed(2)} s`, fr: `Record sur ce téléphone : ${(best / 1000).toFixed(2)} s` }) : undefined}
        rows={rows}
        me={myId}
        winner={state.winner}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state) {
    if (noGl) {
      return (
        <div class="vortex" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
          <PermissionPrimer
            heading={text({ en: 'No 3D on this phone', fr: 'Pas de 3D sur ce téléphone' })}
            body={text({ en: 'Vortex needs WebGL2, which this browser does not offer. It cannot run here.', fr: 'Vortex a besoin de WebGL2, que ce navigateur ne propose pas. Il ne peut pas fonctionner ici.' })}
          />
        </div>
      );
    }
    return (
      <div class="vortex" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
        <StatusBar
          score={{ value: String(Math.round(hud.s)), label: `/ ${state.length} m` }}
          status={state.solo ? text(MODE_TEXT[state.mode].name) : text({ en: `${hud.place} of ${hud.total}`, fr: `${hud.place} sur ${hud.total}` })}
          title={card.title}
          concept={card.concept}
          rules={card.rules}
          screen={card.screen}
        />
        <canvas
          ref={canvas}
          class={`vortex__view${countdown > 0 ? ' vortex__view--wait' : ''}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-label={text({ en: 'The tunnel', fr: 'Le tunnel' })}
        />
        <div class="vortex__bonuses">
          <p class={`vortex__bonus${hud.jump >= JUMP_RINGS ? ' vortex__bonus--ready' : ''}`}>
            <b>{text({ en: 'Jump', fr: 'Saut' })}</b>
            <span class="vortex__bonus-bar"><i style={{ width: `${(hud.jump / JUMP_RINGS) * 100}%` }} /></span>
            <small>{hud.jump >= JUMP_RINGS ? text({ en: 'double tap', fr: 'double tap' }) : `${hud.jump}/${JUMP_RINGS}`}</small>
          </p>
          <p class={`vortex__bonus${hud.boost >= BOOST_RINGS ? ' vortex__bonus--ready' : ''}${hud.boosting ? ' vortex__bonus--on' : ''}`}>
            <b>{text({ en: 'Boost', fr: 'Boost' })}</b>
            <span class="vortex__bonus-bar"><i style={{ width: `${(hud.boost / BOOST_RINGS) * 100}%` }} /></span>
            <small>{hud.boost >= BOOST_RINGS ? text({ en: 'tap', fr: 'tap' }) : `${hud.boost}/${BOOST_RINGS}`}</small>
          </p>
        </div>
        {hud.wall !== null && !hud.caught && (
          <p class={`vortex__wall${hud.wall < 80 ? ' vortex__wall--near' : ''}`}>
            {text({ en: `Collapse ${Math.round(hud.wall)} m behind`, fr: `Effondrement à ${Math.round(hud.wall)} m` })}
          </p>
        )}
        {hud.caught && <p class="vortex__overlay vortex__overlay--small">{text({ en: 'Caught!', fr: 'Rattrapé !' })}</p>}
        {countdown > 0 && <p class="vortex__overlay" aria-live="assertive">{countdown}</p>}
        <p class="visually-hidden" aria-live="polite">
          {text({ en: `${hud.place} of ${hud.total}, ${Math.round(hud.s)} metres`, fr: `${hud.place} sur ${hud.total}, ${Math.round(hud.s)} mètres` })}
        </p>
      </div>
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
      readyBlocked={readyBlocked}
      onBeforeReady={ensureTilt}
      extras={
        <>
          <Options value={options} onChange={setOptions} editable={room.isHost} />
          <Controls value={control} onChange={setControl} support={support} on={tiltOn} asked={tiltAsked} />
        </>
      }
    />
  );
}
