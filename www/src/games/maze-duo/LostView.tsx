import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { MONSTER_HP, PACE, START, cellAt, facing, shows, walk, whereIs } from '../../../../shared/mazeDuo';
import { Avatars } from '../../core/ui/Avatars';
import { useGameText } from '../../core/i18n/gameText';
import { orientationSupport, requestOrientation, trackOrientation, type OrientationTracker } from '../../core/sensors/orientation';
import phoneUrl from './art/phone.svg?url&no-inline';
import stickUrl from './art/stick.svg?url&no-inline';
import * as sfx from './sfx';
import type { View } from './view3d';
import { HURT_MS, TELL_MS, foeOf, tapping, type Play } from './world';

/**
 * Inside the maze, in first person. Spec: docs/specs/games/maze-duo.md §4, §5
 *
 * This phone moves its own player and tells the referee where they are.
 */

export type Steer = 'phone' | 'stick';
const DEG = Math.PI / 180;
/** Thumb all the way to the side, in radians a second. */
const TURN = 2.3;
const BACKWARDS = 0.6;
const HIGHEST = 80 * DEG;
/** Without a reading by then, the phone has no sensor to speak of. */
const SILENT_MS = 1000;
const SEEN_MS = 300;
/** A step on the ground, in cells. */
const STRIDE = 0.42;

const dead = (v: number): number => (Math.abs(v) < 0.1 ? 0 : (v - Math.sign(v) * 0.1) / 0.9);

export function LostView({ state, world, avatar, now, send, going, steer, onSteer, onSilent }: Play & {
  steer: Steer;
  onSteer: (to: Steer) => void;
  /** The phone does not say how it is held. */
  onSilent: () => void;
}): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no');
  const view = useRef<View | null>(null);
  /** The monster within reach. */
  const [foe, setFoe] = useState<number | null>(null);
  const live = useRef({ now, send, going, onSilent });
  live.current = { now, send, going, onSilent };
  const tap = useRef(tapping((id, n) => live.current.send({ t: 'maze-hit', d: { roundId: state.roundId, id, n } })));
  /** How far the thumb is pushed, each way from -1 to 1; and the arrow keys. */
  const thumb = useRef({ x: 0, y: 0 });
  const keys = useRef({ x: 0, y: 0 });
  const me = useRef({ x: 0, y: 0, a: 0, tilt: 0, back: -1 });
  const phone = useRef<{ on: OrientationTracker; from: number; since: number } | null>(null);

  useEffect(() => {
    let raf = 0;
    let stopped = false;
    void import('./view3d').then(({ openView }) => {
      const w = world.current;
      if (stopped || !canvas.current || !w) return;
      view.current = openView(canvas.current, state.grid, w.things);
      setLoaded('yes');
    }).catch(() => !stopped && setLoaded('failed'));

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = performance.now();
    let toldAt = 0;
    let seenAt = 0;
    let gone = 0;
    let growledAt = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const w = world.current;
      const el = canvas.current;
      if (!w || !el) return;
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const p = me.current;
      const time = live.current.now();
      const waiting = time < state.startsAt;

      // Put somewhere by the referee: at the start, or where they last knew us.
      const moved = p.back !== w.side.back;
      if (moved) Object.assign(p, { x: w.side.at.x, y: w.side.at.y, back: w.side.back });
      const begins = waiting || (moved && cellAt(p) === START);
      if (begins) p.a = facing(state.grid, START);

      const held = phone.current;
      if (held?.on.ready()) {
        const { aim } = held.on.read();
        if (begins || Number.isNaN(held.from)) held.from = p.a - aim.azimuth * DEG;
        const to = held.from + aim.azimuth * DEG;
        const ease = 1 - Math.exp(-dt * 22);
        p.a += Math.atan2(Math.sin(to - p.a), Math.cos(to - p.a)) * ease;
        p.tilt += (Math.max(-HIGHEST, Math.min(HIGHEST, aim.elevation * DEG)) - p.tilt) * ease;
      } else {
        if (held && t - held.since > SILENT_MS) {
          held.on.stop();
          phone.current = null;
          live.current.onSilent();
        }
        p.tilt *= Math.exp(-dt * 6);
      }

      const pushX = keys.current.x || dead(thumb.current.x);
      const pushY = keys.current.y || dead(thumb.current.y);
      const upright = el.clientHeight > el.clientWidth;
      if (live.current.going && !waiting && !upright) {
        const turn = pushX * TURN * dt;
        p.a += turn;
        if (phone.current) phone.current.from += turn;
        const far = pushY * PACE * (pushY < 0 ? BACKWARDS : 1) * dt;
        if (far !== 0) {
          const monsters = w.things.filter((q) => q.kind === 'monster' && !w.side.gone.includes(q.id));
          const to = walk(state.grid, p, Math.sin(p.a) * far, -Math.cos(p.a) * far, monsters);
          const before = Math.floor(gone / STRIDE);
          gone += Math.hypot(to.x - p.x, to.y - p.y);
          if (Math.floor(gone / STRIDE) !== before) sfx.foot(before % 2 === 0);
          p.x = to.x;
          p.y = to.y;
        }
        if (t - toldAt >= TELL_MS) {
          toldAt = t;
          const round = (v: number): number => Math.round(v * 1000) / 1000;
          live.current.send({ t: 'maze-at', d: { roundId: state.roundId, back: p.back, x: round(p.x), y: round(p.y), a: round(Math.atan2(Math.sin(p.a), Math.cos(p.a))) } });
        }
        if (view.current && t - seenAt > SEEN_MS) {
          seenAt = t;
          const half = view.current.half();
          const ids = w.things.filter((q) => {
            if (w.side.met.includes(q.id) || w.side.gone.includes(q.id)) return false;
            const at = whereIs(q, time - state.startsAt);
            const off = Math.atan2(at.x - p.x, -(at.y - p.y)) - p.a;
            return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < half && shows(state.grid, p, at, w.lamp);
          }).map((q) => q.id);
          if (ids.length > 0) live.current.send({ t: 'maze-seen', d: { roundId: state.roundId, ids } });
          if (foeOf(w, state.grid, p) && t - growledAt > 2000) {
            growledAt = t;
            sfx.growl();
          }
        }
      }

      setFoe(live.current.going ? foeOf(w, state.grid, p)?.id ?? null : null);
      const ache = w.hurt ? 1 - (t - w.hurt.at) / HURT_MS : 0;
      view.current?.draw({
        eye: { x: p.x, y: p.y, a: p.a, tilt: p.tilt, bob: reduced ? 0 : 0.018 * Math.sin((gone / STRIDE) * Math.PI) },
        lamp: w.lamp, landed: t - w.landedAt, gone: new Set(w.side.gone), ms: time - state.startsAt, hurt: w.hurt && ache > 0 ? { id: w.hurt.id, k: ache } : null, reduced,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      view.current?.stop();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    if (steer !== 'phone') return;
    phone.current = { on: trackOrientation(), from: NaN, since: performance.now() };
    return () => {
      phone.current?.on.stop();
      phone.current = null;
    };
  }, [steer]);

  useEffect(() => {
    const ways: Record<string, ['x' | 'y', number]> = { ArrowUp: ['y', 1], ArrowDown: ['y', -1], ArrowLeft: ['x', -1], ArrowRight: ['x', 1] };
    const key = (e: KeyboardEvent): void => {
      const way = ways[e.code];
      if (!way) return;
      e.preventDefault();
      const [axis, to] = way;
      if (e.type === 'keydown') keys.current[axis] = to;
      else if (keys.current[axis] === to) keys.current[axis] = 0;
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, []);

  const finger = useRef<number | null>(null);
  const push = (e: PointerEvent): void => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const size = knob.current?.offsetWidth ?? 60;
    const part = (at: number, from: number, long: number): number => Math.max(-1, Math.min(1, (at - from - long / 2) / Math.max(1, (long - size) / 2)));
    thumb.current = { x: steer === 'stick' ? part(e.clientX, box.left, box.width) : 0, y: -part(e.clientY, box.top, box.height) };
    if (knob.current) knob.current.style.transform = `translate(${(thumb.current.x * (box.width - size)) / 2}px, ${(-thumb.current.y * (box.height - size)) / 2}px)`;
  };
  const press = (e: PointerEvent): void => {
    e.preventDefault();
    if (finger.current !== null) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    finger.current = e.pointerId;
    push(e);
  };
  const release = (e: PointerEvent): void => {
    if (finger.current !== e.pointerId) return;
    finger.current = null;
    thumb.current = { x: 0, y: 0 };
    if (knob.current) knob.current.style.transform = '';
  };

  const strike = (e: PointerEvent): void => {
    const w = world.current;
    if (!w || !going) return;
    const near = foeOf(w, state.grid, me.current);
    const at = near && view.current?.onScreen(near);
    if (!near || !at) return;
    const box = canvas.current!.getBoundingClientRect();
    if (Math.hypot(e.clientX - box.left - at.x, e.clientY - box.top - at.y) > Math.max(60, at.size * 0.55)) return;
    w.hurt = { id: near.id, at: performance.now() };
    sfx.hit();
    tap.current(near.id);
  };

  const w = world.current;
  const other = steer === 'phone' ? 'stick' : 'phone';
  return (
    <div class="maze__inside">
      <canvas ref={canvas} class="maze__eyes" onPointerDown={strike} onContextMenu={(e) => e.preventDefault()} aria-label={text({ en: 'Inside the maze', fr: 'Dans le labyrinthe' })} />
      {loaded === 'no' && <p class="maze__say" role="status">{text({ en: 'Going down…', fr: 'On descend…' })}</p>}
      {loaded === 'failed' && <p class="maze__say" role="alert">{text({ en: 'This phone cannot show the maze in 3D. Swap roles next round.', fr: 'Ce téléphone ne peut pas afficher le labyrinthe en 3D. Échangez les rôles à la prochaine manche.' })}</p>}
      {foe !== null && (
        <div class="maze__foe" role="status">
          <span>{text({ en: 'Tap it, both of you!', fr: 'Tapez dessus, tous les deux !' })}</span>
          <meter min={0} max={MONSTER_HP} value={w?.side.hp[foe] ?? MONSTER_HP} />
        </div>
      )}
      <button
        type="button"
        class="maze__steer"
        aria-label={other === 'phone' ? text({ en: 'Look around by moving the phone', fr: 'Regarder en bougeant le téléphone' }) : text({ en: 'Use the joystick instead', fr: 'Utiliser plutôt le joystick' })}
        onClick={() => {
          if (other === 'stick') return onSteer('stick');
          if (orientationSupport() === 'unsupported') return onSilent();
          void requestOrientation().then((ok) => (ok ? onSteer('phone') : onSilent()));
        }}
      >
        <img src={other === 'phone' ? phoneUrl : stickUrl} alt="" width="34" height="34" />
      </button>
      <div
        class={`maze__track maze__track--${steer}`}
        role="group"
        aria-label={text({ en: 'Slide up to walk, down to back away', fr: 'Glissez vers le haut pour avancer, vers le bas pour reculer' })}
        onPointerDown={press}
        onPointerMove={(e) => finger.current === e.pointerId && push(e)}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <i class="maze__arrow maze__arrow--up" aria-hidden="true" />
        <i class="maze__arrow maze__arrow--down" aria-hidden="true" />
        {steer === 'stick' && <i class="maze__arrow maze__arrow--left" aria-hidden="true" />}
        {steer === 'stick' && <i class="maze__arrow maze__arrow--right" aria-hidden="true" />}
        <span ref={knob} class="maze__knob"><Avatars text={avatar} /></span>
      </div>
    </div>
  );
}
