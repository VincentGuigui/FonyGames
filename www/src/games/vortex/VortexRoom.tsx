import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import {
  VORTEX_MAX_PLAYERS,
  VORTEX_MIN_PLAYERS,
  VORTEX_MODES,
  VORTEX_REPORT_MS,
  VORTEX_VMAX,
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
import { FLIP_COOLDOWN_MS, FLOW_MAX, fresh, jumpProgress, startAngle, step, type Control, type Pod } from './game';
import { createRenderer, downAngle, rgb, type PodView, type Renderer } from './render';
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
  collapse: { name: { en: 'Collapse', fr: 'Effondrement' }, blurb: { en: 'The tunnel caves in behind you. Last pod flying wins', fr: 'Le tunnel s’effondre derrière vous. Le dernier en vol gagne' } },
};

const CONTROL_KEY = 'vortex.control';
const BEST_KEY = 'vortex.best';
const ACCENT = '#D946EF';
/** A swipe up: this far, this fast. */
const SWIPE_PX = 60;
const SWIPE_MS = 300;

function readControl(): Control {
  try {
    return localStorage.getItem(CONTROL_KEY) === 'drag' ? 'drag' : 'steer';
  } catch {
    return 'steer';
  }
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
  const steerNote =
    support === 'unsupported'
      ? text({ en: 'This phone has no tilt sensor: pick Drag.', fr: 'Ce téléphone n’a pas de capteur d’inclinaison : choisissez Glisser.' })
      : asked && !on
        ? text({ en: 'Tilt was turned down: pick Drag, or tap Ready to be asked again.', fr: 'L’inclinaison a été refusée : choisissez Glisser, ou touchez Prêt pour qu’on vous redemande.' })
        : text({ en: 'Turn the phone gently, sitting or standing still. No need to swing your arms.', fr: 'Tournez le téléphone doucement, assis ou immobile. Inutile de bouger les bras.' });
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
        <span>{text({ en: 'Turn your phone: the pod rides the wall that is down', fr: 'Tournez le téléphone : le pod roule sur la paroi du bas' })}</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === 'drag'}
        class={`vortex-options__pick${value === 'drag' ? ' vortex-options__pick--on' : ''}`}
        onClick={() => onChange('drag')}
      >
        <b>{text({ en: 'Drag 👆', fr: 'Glisser 👆' })}</b>
        <span>{text({ en: 'Slide a finger left or right to ride round the wall', fr: 'Glissez le doigt à gauche ou à droite pour tourner sur la paroi' })}</span>
      </button>
      {value === 'steer' && <p class="howto__aside">{steerNote}</p>}
      <p class="howto__aside">{text({ en: 'Both: swipe up to jump.', fr: 'Dans les deux cas : balayez vers le haut pour sauter.' })}</p>
    </fieldset>
  );
}

type Hud = { place: number; total: number; s: number; flow: number; wall: number | null; caught: boolean };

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
    if (control === 'drag' || tiltOn) return true;
    if (support === 'unsupported') return false;
    return enableTilt();
  }, [control, tiltOn, support, enableTilt]);
  const readyBlocked = control === 'steer' && support === 'unsupported';

  const tunnel = useMemo(() => (state ? buildTunnel(state.seed, state.length) : null), [state?.seed, state?.length]);

  /* The pod and everything the frame loop reads, in refs. */
  const pod = useRef<Pod>(fresh());
  const down = useRef<number | null>(null);
  const dragged = useRef(0);
  const jumpAsked = useRef(false);
  const gesture = useRef<{ x: number; y: number; at: number; swiped: boolean } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [noGl, setNoGl] = useState(false);
  const [hud, setHud] = useState<Hud>({ place: 1, total: 1, s: 0, flow: 0, wall: null, caught: false });
  const [countdown, setCountdown] = useState(0);
  const [best, setBest] = useState<number | null>(null);

  const running = state !== null && state.phase !== 'done';

  // A new round: a fresh pod at the mouth, spread round the wall by place in the room.
  const builtFor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state || myId === undefined || state.phase === 'done' || builtFor.current === state.roundId) return;
    builtFor.current = state.roundId;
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

      if (ms >= 0 && !caught) {
        const r = step(tn, pod.current, { control: controlRef.current, down: down.current, drag: dragged.current, jump: jumpAsked.current, rivals, leader }, dt, ms);
        pod.current = r.pod;
        if (r.events.hit && 'vibrate' in navigator) navigator.vibrate?.(60);
      }
      dragged.current = 0;
      jumpAsked.current = false;
      const p = pod.current;

      if (st.mode === 'collapse' && ms > 0 && !caught && p.s < collapseAt(ms)) caught = true;
      if (ms >= 0 && st.phase === 'running' && at - lastReport >= VORTEX_REPORT_MS) {
        lastReport = at;
        clientRef.current?.send({ t: 'vortex-pos', d: { roundId: st.roundId, s: p.s, theta: p.theta, v: caught ? 0 : p.v, flip: p.jump !== null } });
      }
      if (p.finished && !finished && st.mode === 'race') {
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
      const jp = jumpProgress(p, ms);
      const landing = controlRef.current === 'drag' && p.jump ? p.jump.from + Math.PI : (down.current ?? p.theta);
      const meView: PodView = {
        s: p.s,
        theta: p.jump ? p.jump.from : p.theta,
        jump: jp,
        landing,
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
        cooldown: Math.max(0, Math.min(1, (p.readyAt - ms) / FLIP_COOLDOWN_MS)),
        rivals: rivals.map((r) => ({ s: r.s, theta: r.theta, jump: r.flip ? 0.5 : null, landing: r.theta, tint: rgb(r.tint), wobble: false })),
        roll: controlRef.current === 'drag' && !reduced,
        speed: p.v / VORTEX_VMAX,
        reduced,
      });

      if (at - lastHud > 200) {
        lastHud = at;
        const others = Object.entries(st.pods).filter(([id]) => id !== me);
        const place = 1 + others.filter(([, q]) => (q.finishedMs !== null ? st.length : q.s) > p.s).length;
        setHud({ place, total: others.length + 1, s: p.s, flow: p.flow, wall: st.mode === 'collapse' ? Math.max(0, p.s - collapseAt(ms)) : null, caught });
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

  /* Input: drag to orbit (Drag), swipe up to jump (both). */
  const onDown = (e: PointerEvent): void => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture.current = { x: e.clientX, y: e.clientY, at: performance.now(), swiped: false };
  };
  const onMove = (e: PointerEvent): void => {
    const g = gesture.current;
    const el = canvas.current;
    if (!g || !el) return;
    if (!g.swiped && g.y - e.clientY >= SWIPE_PX && performance.now() - g.at <= SWIPE_MS) {
      g.swiped = true;
      jumpAsked.current = true;
    }
    if (controlRef.current === 'drag' && !g.swiped) dragged.current += ((e.clientX - g.x) / el.clientWidth) * Math.PI;
    g.x = e.clientX;
    g.y = e.clientY;
  };
  const onUp = (): void => {
    gesture.current = null;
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
          score={{ value: String(Math.round(hud.s)), label: state.mode === 'race' ? `/ ${state.length} m` : 'm' }}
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
        <div class="vortex__flow" aria-hidden="true">
          <span class="vortex__flow-fill" style={{ width: `${(hud.flow / FLOW_MAX) * 100}%` }} />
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
