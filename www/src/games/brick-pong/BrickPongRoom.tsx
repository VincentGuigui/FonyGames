import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { PONG_LIVES, PONG_MAX_PLAYERS, PONG_MIN_PLAYERS, type PongBonusKind, type PongState, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { useGameOrientation } from '../../core/screen';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { downVector } from '../../core/sensors/gravity';
import { orientationSupport, requestOrientation, type OrientationSupport } from '../../core/sensors/orientation';
import { MAX_OWN_BALLS, costsALife, returnsOf, SERVE_DELAY_MS, freshField, ownBalls, paddleWidth, receive, serve, silverFor, step, type Field } from './physics';
import { draw, fieldX } from './render';
import './brick-pong.css';

/**
 * Brick Pong's room screen. Spec: docs/specs/games/brick-pong.md §4
 *
 * This phone runs the balls on its own half (physics.ts) and draws them
 * (render.ts); a ball leaving the top goes to the other phone through the
 * referee, which keeps the lives and draws the bonuses.
 */
export function BrickPongRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <Inner game={card} code={code} />}</RoomGate>;
}

loadAvatarColors();

type Control = 'drag' | 'turn';
const CONTROL_KEY = 'brick-pong.control';
/** Turning the phone this far either way reaches the edge of the field (§5). */
const TURN_FULL = (25 * Math.PI) / 180;

function readControl(): Control {
  try {
    return localStorage.getItem(CONTROL_KEY) === 'turn' ? 'turn' : 'drag';
  } catch {
    return 'drag';
  }
}

/** The phone's in-plane rotation, clockwise positive, or null when it is too flat to say. */
function rollOf(gamma: number | null, beta: number | null): number | null {
  const d = downVector(gamma, beta);
  if (Math.hypot(d.x, d.y) < 0.25) return null;
  return Math.atan2(-d.x, d.y);
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const DRAW_TEXT: Record<PongBonusKind, { en: string; fr: string }> = {
  multi: { en: 'Multi-ball', fr: 'Multi-balle' },
  wide: { en: 'Wide bar', fr: 'Barre élargie' },
  narrow: { en: 'Short bar', fr: 'Barre réduite' },
  wall: { en: 'Wall', fr: 'Mur' },
  silver: { en: 'Silver ball', fr: 'Balle d’argent' },
  rocket: { en: 'Rocket 🚀', fr: 'Fusée 🚀' },
};

function Controls({ value, onChange, support }: { value: Control; onChange: (c: Control) => void; support: OrientationSupport }): JSX.Element {
  const text = useGameText();
  return (
    <fieldset class="pong-options">
      <legend class="pong-options__legend">{text({ en: 'Your paddle', fr: 'Votre raquette' })}</legend>
      <button type="button" role="radio" aria-checked={value === 'drag'} class={`pong-options__pick${value === 'drag' ? ' pong-options__pick--on' : ''}`} onClick={() => onChange('drag')}>
        <b>{text({ en: 'Drag 👆', fr: 'Glisser 👆' })}</b>
        <span>{text({ en: 'The paddle follows your finger', fr: 'La raquette suit votre doigt' })}</span>
      </button>
      <button type="button" role="radio" aria-checked={value === 'turn'} class={`pong-options__pick${value === 'turn' ? ' pong-options__pick--on' : ''}`} onClick={() => onChange('turn')}>
        <b>{text({ en: 'Turn 🔄', fr: 'Tourner 🔄' })}</b>
        <span>{text({ en: 'Turn the phone like a wheel', fr: 'Tournez le téléphone comme un volant' })}</span>
      </button>
      {value === 'turn' && support === 'unsupported' && (
        <p class="howto__aside">{text({ en: 'This phone has no tilt sensor: pick Drag.', fr: 'Ce téléphone n’a pas de capteur d’inclinaison : choisissez Glisser.' })}</p>
      )}
      <p class="howto__aside">
        {text({
          en: 'Hold your phone sideways, its top against your opponent’s.',
          fr: 'Tenez votre téléphone à l’horizontale, son haut contre celui de votre adversaire.',
        })}
      </p>
    </fieldset>
  );
}

type Hud = { mine: number; theirs: number; countdown: number };

function Inner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<PongState | null>(null);
  const stateRef = useRef<PongState | null>(null);
  const field = useRef<Field>(freshField());
  const inbox = useRef<Parameters<typeof receive>[1][]>([]);
  /** My balls the other phone lost, to serve again. */
  const returned = useRef(0);

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'brick-pong') {
      stateRef.current = msg.d;
      setState(msg.d);
    } else if (msg.t === 'brick-pong-ball' && msg.d.to === myIdRef.current && msg.d.roundId === stateRef.current?.roundId) {
      inbox.current.push(msg.d.ball);
    } else if (msg.t === 'brick-pong-serve' && msg.d.to === myIdRef.current && msg.d.roundId === stateRef.current?.roundId) {
      returned.current += 1;
    }
  }, []);
  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const players = room.room?.players ?? [];
  const playersRef = useRef(players);
  playersRef.current = players;
  const now = (): number => clientRef.current?.now() ?? Date.now();

  // Sideways from the moment a round exists until the player leaves the game, results included (as Grid Attack).
  useGameOrientation(card.screen?.orientation, state !== null);

  /* Controls: each player's own, remembered on the phone. */
  const [control, setControlState] = useState<Control>(readControl);
  const controlRef = useRef(control);
  controlRef.current = control;
  const setControl = (c: Control): void => {
    setControlState(c);
    try {
      localStorage.setItem(CONTROL_KEY, c);
    } catch {
      /* remembered for this visit only */
    }
  };
  const [support] = useState<OrientationSupport>(() => orientationSupport());
  const [tiltOn, setTiltOn] = useState(false);
  const ensureTilt = useCallback(async (): Promise<boolean> => {
    if (control !== 'turn' || tiltOn) return true;
    if (support === 'unsupported') return false;
    const granted = await requestOrientation();
    setTiltOn(granted);
    return granted;
  }, [control, tiltOn, support]);
  const readyBlocked = control === 'turn' && support === 'unsupported';

  /* What the frame loop reads. */
  const paddleX = useRef(0.5);
  const roll = useRef<number | null>(null);
  const rollZero = useRef<number | null>(null);
  const rocketArmed = useRef(false);
  const seenDraws = useRef(0);
  const serveAt = useRef<number[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<Hud>({ mine: PONG_LIVES, theirs: PONG_LIVES, countdown: 0 });
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const toastSeq = useRef(0);
  const say = useCallback((msg: string) => {
    const id = ++toastSeq.current;
    setToast({ id, text: msg });
    window.setTimeout(() => setToast((x) => (x?.id === id ? null : x)), 1600);
  }, []);

  const playing = state?.phase === 'playing';
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  // A new round: an empty half with fresh bricks, one ball served at the start.
  const builtFor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state || state.phase !== 'playing' || builtFor.current === state.roundId) return;
    builtFor.current = state.roundId;
    field.current = freshField();
    inbox.current = [];
    seenDraws.current = state.draws.length;
    rocketArmed.current = false;
    rollZero.current = null;
    serveAt.current = [state.startsAt];
    returned.current = 0;
  }, [state]);

  // The draws: act on the ones this phone has not seen yet, and say them.
  useEffect(() => {
    if (!state || myId === undefined) return;
    for (const d of state.draws.slice(seenDraws.current)) {
      if (d.kind === 'multi' && d.to === myId && ownBalls(field.current, myId) < MAX_OWN_BALLS) serveAt.current.push(now());
      if (d.kind === 'silver') field.current = silverFor(field.current, d.to);
      if (d.kind === 'rocket' && d.to === myId) rocketArmed.current = true;
      const what = text(DRAW_TEXT[d.kind]);
      say(
        d.kind === 'narrow'
          ? d.to === myId
            ? text({ en: `${what}: yours shrinks!`, fr: `${what} : la vôtre rétrécit !` })
            : text({ en: `${what} for ${nameOf(d.to)}!`, fr: `${what} pour ${nameOf(d.to)} !` })
          : d.to === myId
            ? text({ en: `${what}!`, fr: `${what} !` })
            : text({ en: `${what} for ${nameOf(d.to)}`, fr: `${what} pour ${nameOf(d.to)}` }),
      );
    }
    seenDraws.current = state.draws.length;
  }, [state?.draws.length, myId]);

  // Turning, for the Turn control.
  useEffect(() => {
    if (!playing) return;
    const onOrient = (e: DeviceOrientationEvent): void => {
      roll.current = rollOf(e.gamma, e.beta);
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [playing]);

  // The frame loop: move the paddle, run the half, tell the referee, draw.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const st = stateRef.current;
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      const me = myIdRef.current;
      if (!st || !el || !ctx || st.phase !== 'playing' || me === undefined) return;
      const tp = performance.now();
      const dt = Math.min(0.05, (tp - last) / 1000);
      last = tp;
      const at = now();
      const ms = at - st.startsAt;
      const mine = st.players[me];

      if (controlRef.current === 'turn' && roll.current !== null) {
        // Measured from how the phone was held when the round began.
        if (rollZero.current === null || ms < 0) rollZero.current = roll.current;
        paddleX.current = Math.max(0, Math.min(1, 0.5 + (wrap(roll.current - rollZero.current) / TURN_FULL) * 0.5));
      }
      const wide = (mine?.wideUntil ?? 0) > at;
      const narrow = (mine?.narrowUntil ?? 0) > at;
      const wall = (mine?.wallUntil ?? 0) > at;
      const paddleW = paddleWidth(wide, narrow);

      if (ms >= 0) {
        let f = field.current;
        for (const b of inbox.current) f = receive(f, b);
        inbox.current = [];
        for (; returned.current > 0; returned.current--) serveAt.current.push(at + SERVE_DELAY_MS);
        const due = serveAt.current.filter((x) => x <= at);
        serveAt.current = serveAt.current.filter((x) => x > at);
        for (let i = 0; i < due.length; i++) f = serve(f, paddleX.current, me, ms);
        const r = step(f, { me, paddleX: paddleX.current, paddleW, wall, solo: st.solo, rocketArmed: rocketArmed.current }, dt, ms);
        field.current = r.field;
        if (r.out.rocketUsed) rocketArmed.current = false;
        const c = clientRef.current;
        for (const ball of r.out.passed) c?.send({ t: 'pong-pass', d: { roundId: st.roundId, ball } });
        for (const owner of r.out.specials) c?.send({ t: 'pong-special', d: { roundId: st.roundId, owner } });
        // A ball lost costs a life only when it was the last one on this screen (a serve on its way counts).
        const life = costsALife(r.out.missed, r.field.balls.length + serveAt.current.length);
        if (life) {
          c?.send({ t: 'pong-miss', d: { roundId: st.roundId } });
          serveAt.current.push(at + SERVE_DELAY_MS);
          if ('vibrate' in navigator) navigator.vibrate?.(80);
        }
        if (!st.solo) for (const owner of returnsOf(r.out.lost, me, life)) c?.send({ t: 'pong-lost', d: { roundId: st.roundId, owner } });
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const myAvatar = playersRef.current.find((q) => q.id === me)?.avatar ?? '';
      const them = st.seats.find((x) => x !== me);
      const theirAvatar = playersRef.current.find((q) => q.id === them)?.avatar ?? '';
      draw(ctx, {
        w,
        h,
        dpr,
        ms,
        field: field.current,
        me,
        paddleX: paddleX.current,
        paddleW,
        wall,
        accent: colorFor(myAvatar) ?? card.accent,
        rival: colorFor(theirAvatar) ?? '#F87171',
        rocketArmed: rocketArmed.current,
        reduced,
      });

      const hudNow = { mine: mine?.lives ?? 0, theirs: them ? (st.players[them]?.lives ?? 0) : 0, countdown: ms < 0 ? Math.ceil(-ms / 1000) : 0 };
      setHud((p) => (p.mine === hudNow.mine && p.theirs === hudNow.theirs && p.countdown === hudNow.countdown ? p : hudNow));
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  /* Drag: the paddle follows the finger. */
  const onPointer = (e: PointerEvent): void => {
    if (controlRef.current !== 'drag') return;
    const el = canvas.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    paddleX.current = Math.max(0, Math.min(1, fieldX(e.clientX - box.left, box.width, box.height)));
  };

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'pong', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [PONG_MIN_PLAYERS, PONG_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = [...state.seats]
      .sort((a, b) => (a === state.winner ? -1 : b === state.winner ? 1 : (state.players[b]?.lives ?? 0) - (state.players[a]?.lives ?? 0)))
      .map((id) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: `${'❤️'} ${state.players[id]?.lives ?? 0}`, out: (state.players[id]?.lives ?? 0) === 0 }));
    return (
      <GameOverScreen
        room={room}
        readyBlocked={readyBlocked}
        onBeforeReady={ensureTilt}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        headline={state.winner === null && !state.solo ? text({ en: 'A draw!', fr: 'Match nul !' }) : undefined}
        rows={rows}
        me={myId}
        winner={state.winner}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state) {
    return (
      <div class="pong" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
        <canvas
          ref={canvas}
          class={`pong__table${hud.countdown > 0 ? ' pong__table--wait' : ''}`}
          onPointerDown={onPointer}
          onPointerMove={onPointer}
          aria-label={text({ en: 'Your half of the table', fr: 'Votre moitié de la table' })}
        />
        <div class="pong__hud">
          <span class="pong__lives">❤️ {hud.mine}</span>
          {!state.solo && <span class="pong__lives pong__lives--them">{`${nameOf(state.seats.find((x) => x !== myId) ?? '')} ❤️ ${hud.theirs}`}</span>}
        </div>
        {hud.countdown > 0 && <p class="pong__overlay" aria-live="assertive">{hud.countdown}</p>}
        {toast && (
          <p key={toast.id} class="pong__toast" aria-live="polite">
            {toast.text}
          </p>
        )}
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
      extras={<Controls value={control} onChange={setControl} support={support} />}
    />
  );
}
