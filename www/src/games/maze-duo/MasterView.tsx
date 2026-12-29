import { useEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import { SIDE, cellAt, middle } from '../../../../shared/mazeDuo';
import { useGameText } from '../../core/i18n/gameText';
import { EDGE, drawMap } from './map';
import * as sfx from './sfx';
import { HURT_MS, TELL_MS, foeOf, tapping, type Play } from './world';

/** The maze from above, and the lamp to carry. Spec: docs/specs/games/maze-duo.md §4 */
export function MasterView({ state, world, avatar, now, send, going, holds }: Play & { holds: boolean }): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ now, send, going, avatar });
  live.current = { now, send, going, avatar };
  const finger = useRef<number | null>(null);
  const told = useRef(0);
  const tap = useRef(tapping((id, n) => live.current.send({ t: 'maze-hit', d: { roundId: state.roundId, id, n } })));

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const g = el?.getContext('2d');
      const w = world.current;
      if (!el || !g || !w || el.clientWidth === 0) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const side = Math.round(el.clientWidth * dpr);
      if (el.width !== side) el.width = el.height = side;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const t = performance.now();
      drawMap(g, el.clientWidth, {
        grid: state.grid, things: w.things, gone: w.side.gone, hp: w.side.hp, lost: w.lost, avatar: live.current.avatar, lamp: w.lamp, landed: t - w.landedAt,
        foe: foeOf(w, state.grid, w.lost)?.id ?? null, hurt: w.hurt && t - w.hurt.at < HURT_MS ? w.hurt.id : null, ms: live.current.now() - state.startsAt, t, reduced,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const spot = (e: PointerEvent): { x: number; y: number } => {
    const box = canvas.current!.getBoundingClientRect();
    const c = box.width / (SIDE + 2 * EDGE);
    const inside = (v: number): number => Math.max(0.01, Math.min(SIDE - 0.01, v / c - EDGE));
    return { x: inside(e.clientX - box.left), y: inside(e.clientY - box.top) };
  };
  const tell = (up: boolean): void => {
    const w = world.current!;
    told.current = performance.now();
    live.current.send({ t: 'maze-light', d: { roundId: state.roundId, x: w.lamp.x, y: w.lamp.y, up } });
  };
  const down = (e: PointerEvent): void => {
    const w = world.current;
    if (!w || !holds || !live.current.going) return;
    e.preventDefault();
    const at = spot(e);
    const foe = foeOf(w, state.grid, w.lost);
    if (foe && Math.hypot(foe.x - at.x, foe.y - at.y) < 0.8) {
      w.hurt = { id: foe.id, at: performance.now() };
      sfx.hit();
      return tap.current(foe.id);
    }
    if (finger.current !== null) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    finger.current = e.pointerId;
    w.lamp = { ...at, up: true };
    tell(true);
  };
  const move = (e: PointerEvent): void => {
    const w = world.current;
    if (!w || finger.current !== e.pointerId) return;
    w.lamp = { ...spot(e), up: true };
    if (performance.now() - told.current >= TELL_MS) tell(true);
  };
  const up = (e: PointerEvent): void => {
    const w = world.current;
    if (!w || finger.current !== e.pointerId) return;
    finger.current = null;
    w.lamp = { ...middle(cellAt(w.lamp)), up: false };
    w.landedAt = performance.now();
    sfx.land();
    tell(false);
  };

  return (
    <canvas
      ref={canvas}
      class="maze__map"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={text({ en: 'The maze from above. Drag the light to where your partner should go', fr: 'Le labyrinthe vu du dessus. Faites glisser la lumière là où votre partenaire doit aller' })}
    />
  );
}
