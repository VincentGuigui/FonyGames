import { fillAvatars } from '../../core/avatarArt';
import { useEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import { TILT_CAR_LENGTH, TILT_CAR_WIDTH, TILT_CRUISE_SPEED, TILT_SMOKE_VARIANTS } from '../../../../shared/protocol';
import { TRACK_HALF_WIDTH, atArc, type Track } from '../../../../shared/tiltTrack';
import { colorFor, loadAvatarColors } from '../../core/avatarColor';
import { tinted } from '../../core/art/tint';
import { carEnds, type Drive } from './drive';
import { newTrail, puffPose, stepSmoke, type Puff } from './smoke';
import carSprite from './art/car.png?url&no-inline';
import smokeSheet from './art/smoke.png?url&no-inline';
import roadTexture from './art/road.jpg?url&no-inline';

// Same "call at module scope" rule `core/art/sprites.ts` states for its own
// loads — starts the moment this game's chunk executes.
loadAvatarColors();

/**
 * Tilt Race's board. Spec: docs/specs/games/tilt-race.md §2.1, §4
 *
 * `TilesCanvas.tsx`'s pattern — a `latest` prop ref plus one
 * `requestAnimationFrame` loop, DPR-aware — and like that one the SIMULATION
 * runs in here too, because there is no referee tick to drive it from
 * anywhere else (spec §6).
 *
 * ## The one thing that makes this canvas different
 *
 * **The map never rotates. The car does.** The track is drawn in a fixed
 * orientation — north up, always — and the camera simply follows the car across
 * it (spec §2.1).
 *
 * That is two lines of `ctx` setup and it is the whole game:
 *
 *     translate(width / 2, height / 2)     put the camera on the car
 *     translate(-car.x, -car.y)            and centre it
 *
 * It was the other way round first: the car pinned upright and the world
 * turning under it. That is the conventional choice and it is wrong for *this*
 * control, because the steering is the phone's own rotation, 1:1 (`roll.ts`).
 * A map that turned with the phone would cancel the very rotation the player is
 * making — the car would sit still on screen no matter how far the wrist went,
 * and the one cue that the control is direct would be invisible. Fixed map,
 * turning car: the sprite on screen points wherever the phone points.
 *
 * The physics is untouched by any of it — `drive.ts` runs in track space, where
 * the car has a real heading. Simulating in screen space instead is the trap
 * Asteroid Race's own comments warn about, and it makes the handling depend on
 * the aspect ratio.
 */

type Props = {
  track: Track;
  /** Read fresh every frame: the simulation is stepped by the caller's loop. */
  car: () => Drive;
  /** Other players' arc lengths, for the ghosts on the road ahead. */
  rivals: () => { s: number; lap: number; avatar: string }[];
  /** This phone's own avatar — tints the car sprite (`docs/design/illustrations.md`
   *  §4) when `/avatar-colors.json` has an entry for it. Rivals stay their own
   *  emoji glyph (`rivals()` above), so only ever one colour to resolve here. */
  myAvatar: string;
  /**
   * How many world units fit across the screen. Smaller is more zoomed in.
   *
   * 460 puts the road (72 units wide) at about 60 px on a 390 px screen and
   * shows five or six tiles ahead. At the 900 this started as, the whole
   * circuit fitted on screen at once and the game read as a maze puzzle seen
   * from orbit rather than a car on a track — found by looking at the first
   * screenshot, not by measuring anything.
   */
  span?: number;
  /** Called once per drawn frame, so the room can step the car and report. */
  onFrame: (dtMs: number) => void;
};

/** Ground, rails and the road's own loading fallback, in literal hexes — a canvas
 *  cannot read CSS. The car and the road surface are `car.png`/`road.jpg`. */
const GRASS = '#16281c';
const ROAD = '#2b2f38';
const RAIL = '#e8eaf0';
const KERB = '#c0392b';

export function TrackCanvas({ track, car, rivals, myAvatar, span = 460, onFrame }: Props): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ track, car, rivals, myAvatar, span, onFrame });
  latest.current = { track, car, rivals, myAvatar, span, onFrame };

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    // Raw PNG/JPG, drawn directly rather than through `core/art/sprites.ts` — that
    // module rasterises a scalable SVG to size; these are already pixels, the same
    // reasoning `tap-fighter/FightCanvas.tsx`'s two sprite sheets use.
    const carImg = new Image();
    carImg.src = carSprite;
    const smokeImg = new Image();
    smokeImg.src = smokeSheet;
    let trail: Puff[] = newTrail();
    const roadImg = new Image();
    roadImg.src = roadTexture;
    // Built once the texture has loaded, not every frame — `createPattern` on a
    // still-loading `<img>` would cache a blank pattern forever.
    let roadPattern: CanvasPattern | null = null;
    // At most a dozen entries ever (`shared/names.ts`'s own `AVATARS`), so
    // unlike `core/art/sprites.ts`'s general-purpose cache this one never
    // needs an eviction rule.
    const tintedCars = new Map<string, HTMLCanvasElement>();
    let frame = 0;
    let last = performance.now();

    const draw = (): void => {
      const { track, car, rivals, myAvatar, span, onFrame } = latest.current;
      const now = performance.now();
      // Clamped: a backgrounded tab returns with a gap of seconds, and
      // stepping that in one go would teleport the car through a rail.
      const dt = Math.min(50, now - last);
      last = now;
      onFrame(dt);

      const ctx = element.getContext('2d');
      if (!ctx) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) {
        element.width = Math.round(width * dpr);
        element.height = Math.round(height * dpr);
      }

      const state = car();
      // Smoke comes off the back of the car, and only at the speeds the trail
      // is there to show (spec §4).
      const tail = carEnds(state.at, state.heading)[1];
      trail = stepSmoke(trail, now, tail, state.heading, Math.abs(state.speed) > TILT_CRUISE_SPEED, Math.random);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = GRASS;
      ctx.fillRect(0, 0, width, height);

      // World units to pixels, then the three transforms from the header.
      const scale = width / span;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-state.at.x, -state.at.y);

      // The road: one thick stroke down the centreline, so the drawn surface
      // and the drivable surface are the same shape by construction rather
      // than by two lists of points agreeing.
      ctx.beginPath();
      const first = track.points[0];
      if (first) ctx.moveTo(first.x, first.y);
      for (let i = 1; i < track.points.length; i++) {
        const p = track.points[i];
        if (p) ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Kerb first, then the road on top of it, so a thin red edge shows
      // through — the rails have to be the most readable thing at speed.
      ctx.strokeStyle = KERB;
      ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 10;
      ctx.stroke();
      // The road surface: `road.jpg`, tiled. Its own 1024 px are drawn 1:1 against
      // world units — no extra scale on the pattern — which lands one tile at about
      // a screen's height, the size it was made to be looked at.
      if (!roadPattern && roadImg.complete && roadImg.naturalWidth > 0) {
        roadPattern = ctx.createPattern(roadImg, 'repeat');
      }
      ctx.strokeStyle = roadPattern ?? ROAD;
      ctx.lineWidth = TRACK_HALF_WIDTH * 2;
      ctx.stroke();

      // The rails themselves, as two hairlines just inside the kerb.
      ctx.strokeStyle = RAIL;
      ctx.lineWidth = 2;
      ctx.setLineDash([18, 22]);
      ctx.stroke();
      ctx.setLineDash([]);

      // The start line.
      const line = atArc(track, 0);
      const lineNormal = { x: -line.tangent.y, y: line.tangent.x };
      ctx.beginPath();
      ctx.moveTo(line.at.x + lineNormal.x * TRACK_HALF_WIDTH, line.at.y + lineNormal.y * TRACK_HALF_WIDTH);
      ctx.lineTo(line.at.x - lineNormal.x * TRACK_HALF_WIDTH, line.at.y - lineNormal.y * TRACK_HALF_WIDTH);
      ctx.strokeStyle = RAIL;
      ctx.lineWidth = 8;
      ctx.stroke();

      /*
       * Smoke, in world space so it stays on the road the car drove over
       * rather than sliding with the camera. Drawn before the rivals so a
       * ghost is never lost behind a puff.
       */
      if (smokeImg.complete && smokeImg.naturalWidth > 0) {
        const cell = smokeImg.naturalWidth / TILT_SMOKE_VARIANTS;
        const size = TILT_CAR_WIDTH * 1.6;
        for (const puff of trail) {
          const pose = puffPose(puff, now);
          if (!pose) continue;
          ctx.save();
          ctx.globalAlpha = pose.alpha * 0.7;
          ctx.translate(pose.x, pose.y);
          ctx.rotate(pose.heading);
          const w = size * pose.scale;
          ctx.drawImage(smokeImg, puff.variant * cell, 0, cell, smokeImg.naturalHeight, -w / 2, -w / 2, w, w);
          ctx.restore();
        }
      }

      // Rivals as dots on the road. Positions rather than cars, because they
      // are scenery: nobody collides with anybody (spec §6).
      ctx.font = '34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const rival of rivals()) {
        const on = atArc(track, rival.s);
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.translate(on.at.x, on.at.y);
        // No counter-rotation needed any more: the world never turns, so an
        // avatar drawn upright stays upright.
        fillAvatars(ctx, rival.avatar, 0, 0);
        ctx.restore();
      }
      ctx.restore();

      /*
       * The car: always dead centre of the screen, and rotated to its own
       * heading. Drawn after `restore()` so it is sized in pixels rather than
       * world units — a car that scaled with the zoom would vanish at 460 span.
       *
       * `car.png` is authored nose-up (225×512, tall) and a heading of 0 is +x,
       * so the sprite is turned by `heading + PI/2` to point where the car goes
       * — the same convention the wedge it replaced already used.
       */
      /*
       * The drawn size IS the collision box (`TILT_CAR_LENGTH` x
       * `TILT_CAR_WIDTH`, world units, scaled to pixels here), rather than a
       * render-only number of its own. That is the whole point of the box
       * being the body: what the player sees touch a rail is what touched it.
       */
      const carLength = TILT_CAR_LENGTH * scale;
      const carWidth = TILT_CAR_WIDTH * scale;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.rotate(state.heading + Math.PI / 2);
      // Skipped while the sprite is still loading rather than drawn as a
      // placeholder shape — a gap of one or two frames on a local file, never
      // visible in practice (AGENTS.md §4).
      if (carImg.complete && carImg.naturalWidth > 0) {
        // Flat-recoloured to this phone's own avatar when the config file has
        // an entry for it (`core/avatarColor.ts`), at the sprite's own natural
        // size once per colour — `drawImage` below scales it down to
        // `carWidth`/`carLength` exactly as it already did for the plain art.
        const myColor = colorFor(myAvatar);
        let carSource: CanvasImageSource = carImg;
        if (myColor) {
          let t = tintedCars.get(myColor);
          if (!t) {
            t = tinted(carImg, carImg.naturalWidth, carImg.naturalHeight, myColor);
            tintedCars.set(myColor, t);
          }
          carSource = t;
        }
        ctx.drawImage(carSource, -carWidth / 2, -carLength / 2, carWidth, carLength);
      }

      ctx.restore();

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvas} class="tilt__canvas" />;
}
