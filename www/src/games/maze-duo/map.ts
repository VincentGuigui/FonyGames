import { fillAvatars } from '../../core/avatarArt';
import { EXIT, FAR, LAND_MS, LIGHT, MONSTER_HP, SIDE, START, clear, middle, waysFrom, whereIs, type Grid, type Kind, type Lamp, type Spot, type Thing } from '../../../../shared/mazeDuo';
import coinUrl from './art/coin.svg?url&no-inline';
import exitUrl from './art/exit.svg?url&no-inline';
import ghostUrl from './art/ghost.svg?url&no-inline';
import lampUrl from './art/lamp.svg?url&no-inline';
import monsterUrl from './art/monster.svg?url&no-inline';
import spikesUrl from './art/spikes.svg?url&no-inline';
import trapUrl from './art/trap.svg?url&no-inline';

/** Master's map, on a canvas. Spec: docs/specs/games/maze-duo.md §4 */

const load = (url: string): HTMLImageElement => Object.assign(new Image(), { src: url });
const PICTURES: Record<Kind | 'exit' | 'lamp', HTMLImageElement> = {
  coin: load(coinUrl), spikes: load(spikesUrl), trap: load(trapUrl), monster: load(monsterUrl), ghost: load(ghostUrl), exit: load(exitUrl), lamp: load(lampUrl),
};
/** Around the maze, in cells. */
export const EDGE = 0.2;

export type Scene = {
  grid: Grid;
  things: readonly Thing[];
  gone: readonly number[];
  hp: Readonly<Record<number, number>>;
  lost: Spot & { a: number };
  avatar: string;
  lamp: Lamp;
  landed: number;
  /** The monster that can be hit now, and the one just hit. */
  foe: number | null;
  hurt: number | null;
  ms: number;
  t: number;
  reduced: boolean;
};

export function drawMap(g: CanvasRenderingContext2D, w: number, s: Scene): void {
  const c = w / (SIDE + 2 * EDGE);
  const at = (v: number): number => (v + EDGE) * c;
  const picture = (img: HTMLImageElement, p: Spot, size: number, up = 0): void => {
    if (img.complete && img.naturalWidth > 0) g.drawImage(img, at(p.x) - (size * c) / 2, at(p.y) - (size * c) / 2 - up * c, size * c, size * c);
  };
  g.clearRect(0, 0, w, w);
  g.fillStyle = '#181b36';
  g.fillRect(at(0), at(0), SIDE * c, SIDE * c);

  // What the lamp reaches, walls in its way included.
  const lit = s.lamp.up ? 0 : Math.min(1, s.landed / LAND_MS);
  if (lit > 0) {
    for (let y = 0; y < SIDE * 2; y++) {
      for (let x = 0; x < SIDE * 2; x++) {
        const p = { x: x / 2 + 0.25, y: y / 2 + 0.25 };
        const far = Math.hypot(p.x - s.lamp.x, p.y - s.lamp.y);
        if (far > LIGHT || !clear(s.grid, s.lamp, p)) continue;
        g.fillStyle = `rgb(255 196 92 / ${(lit * (0.62 - (0.5 * far) / LIGHT)).toFixed(3)})`;
        g.fillRect(at(x / 2), at(y / 2), c / 2 + 0.5, c / 2 + 0.5);
      }
    }
  }
  g.fillStyle = 'rgb(255 255 255 / 14%)';
  g.beginPath();
  g.arc(at(middle(START).x), at(middle(START).y), c * 0.3, 0, 7);
  g.fill();
  picture(PICTURES.exit, middle(EXIT), 0.8);

  g.strokeStyle = '#b9aefc';
  g.lineWidth = Math.max(2, c * 0.1);
  g.lineCap = 'round';
  g.beginPath();
  for (let y = 0; y <= SIDE; y++) {
    for (let x = 0; x <= SIDE; x++) {
      const cell = y * SIDE + x;
      const ways = x < SIDE && y < SIDE ? waysFrom(s.grid, cell) : [];
      if (x < SIDE && !ways.includes(cell - SIDE)) {
        g.moveTo(at(x), at(y));
        g.lineTo(at(x + 1), at(y));
      }
      if (y < SIDE && !(x > 0 && x < SIDE && ways.includes(cell - 1))) {
        g.moveTo(at(x), at(y));
        g.lineTo(at(x), at(y + 1));
      }
    }
  }
  g.stroke();

  for (const t of s.things) {
    if (s.gone.includes(t.id)) continue;
    const p = whereIs(t, s.ms);
    if (t.kind !== 'monster') {
      picture(PICTURES[t.kind], p, t.kind === 'coin' ? 0.46 : t.kind === 'ghost' ? 0.72 : 0.62);
      continue;
    }
    if (s.foe === t.id) {
      g.strokeStyle = '#ff4654';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(at(p.x), at(p.y), c * (0.62 + (s.reduced ? 0 : 0.08 * Math.sin(s.t / 90))), 0, 7);
      g.stroke();
    }
    picture(PICTURES.monster, p, s.hurt === t.id ? 0.66 : 0.82);
    const hp = s.hp[t.id] ?? MONSTER_HP;
    if (hp < MONSTER_HP || s.foe === t.id) {
      g.fillStyle = '#000';
      g.fillRect(at(p.x - 0.45), at(p.y - 0.62), c * 0.9, c * 0.16);
      g.fillStyle = '#ff4654';
      g.fillRect(at(p.x - 0.43), at(p.y - 0.6), (c * 0.86 * hp) / MONSTER_HP, c * 0.12);
    }
  }

  const lamp = (): void => {
    // The lamp up in the sky, and the cell it would come down on.
    if (s.lamp.up) {
      g.setLineDash([4, 4]);
      g.strokeStyle = '#ffc858';
      g.lineWidth = 2;
      g.strokeRect(at(Math.floor(s.lamp.x)) + 3, at(Math.floor(s.lamp.y)) + 3, c - 6, c - 6);
      g.setLineDash([]);
    }
    const high = s.lamp.up ? 1 : 1 - lit;
    picture(PICTURES.lamp, s.lamp, 0.7 + 0.75 * high, 0.9 * high);
  };
  if (!s.lamp.up && lit === 1) lamp();

  // Where Lost looks, then Lost.
  const [x, y] = [at(s.lost.x), at(s.lost.y)];
  const cone = g.createRadialGradient(x, y, 0, x, y, c * (FAR / 4));
  cone.addColorStop(0, 'rgb(255 255 255 / 60%)');
  cone.addColorStop(1, 'rgb(255 255 255 / 0%)');
  g.fillStyle = cone;
  g.beginPath();
  g.moveTo(x, y);
  g.arc(x, y, c * (FAR / 4), s.lost.a - Math.PI / 2 - 0.55, s.lost.a - Math.PI / 2 + 0.55);
  g.fill();
  g.font = `${c * 0.62}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fillAvatars(g, s.avatar, x, y);
  if (s.lamp.up || lit < 1) lamp();
}
