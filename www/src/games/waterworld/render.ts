import { fillAvatars } from '../../core/avatarArt';
import { art } from '../../core/art/sprites';
import { HOME_RADIUS, ISLET_RADIUS, LIGHT_RADIUS, type SeaChart, type SeaChunk, TILE } from '../../../../shared/waterworld';
import chestUrl from './art/chest.svg?url&no-inline';
import pearlUrl from './art/pearl.svg?url&no-inline';
import lightUrl from './art/lighthouse.svg?url&no-inline';
import palmUrl from './art/palm.svg?url&no-inline';

/** Waterworld on canvas: the sea seen from above, and the week's chart. Spec: docs/specs/games/waterworld.md §4 */

const chestArt = art(chestUrl);
const pearlArt = art(pearlUrl);
const lightArt = art(lightUrl);
const palmArt = art(palmUrl);

/** Cells across the screen. */
export const VIEW = 15;

export type Head = { x: number; y: number; avatar: string; colour: string; name: string };
export type Scene = {
  chunks: Iterable<SeaChunk>;
  cam: { x: number; y: number };
  me: Head & { breath: number; dry: boolean; /** 0 afloat, 1 gone under. */ sunk: number };
  others: Head[];
  /** The nearest chest known, wherever it is. */
  chest: { x: number; y: number } | null;
  stick: { x: number; y: number; dx: number; dy: number } | null;
  t: number;
  reduced: boolean;
};

const TAU = Math.PI * 2;
const hash = (x: number, y: number): number => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function sprite(g: CanvasRenderingContext2D, sheet: ReturnType<typeof art>, x: number, y: number, w: number, dpr: number): void {
  const s = sheet.at(w, dpr);
  if (s) g.drawImage(s.source, x - w / 2, y - (w * s.h) / s.w / 2, w, (w * s.h) / s.w);
}

function label(g: CanvasRenderingContext2D, words: string, x: number, y: number, size: number): void {
  g.font = `700 ${size}px system-ui, sans-serif`;
  g.lineWidth = size * 0.28;
  g.lineJoin = 'round';
  g.strokeStyle = '#073B57';
  g.strokeText(words, x, y);
  g.fillStyle = '#fff';
  g.fillText(words, x, y);
}

export function draw(g: CanvasRenderingContext2D, w: number, h: number, s: Scene): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const u = w / VIEW;
  const sx = (x: number): number => w / 2 + (x - s.cam.x) * u;
  const sy = (y: number): number => h / 2 + (y - s.cam.y) * u;
  const seen = (x: number, y: number, r: number): boolean => Math.abs(sx(x) - w / 2) < w / 2 + r * u && Math.abs(sy(y) - h / 2) < h / 2 + r * u;
  const beat = s.reduced ? 0 : s.t / 1000;

  const water = g.createLinearGradient(0, 0, 0, h);
  water.addColorStop(0, '#1FB5DA');
  water.addColorStop(1, '#0E7FB0');
  g.fillStyle = water;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineCap = 'round';

  // Waves, one in some cells, always the same ones: they show one is moving.
  g.strokeStyle = 'rgb(255 255 255 / 28%)';
  g.lineWidth = u * 0.09;
  g.beginPath();
  const [left, top] = [Math.floor(s.cam.x - VIEW / 2) - 1, Math.floor(s.cam.y - h / u / 2) - 1];
  for (let i = 0; i < VIEW + 3; i++) {
    for (let j = 0; j < h / u + 3; j++) {
      const n = hash(left + i, top + j);
      if (n > 0.16) continue;
      const x = sx(left + i + n * 3 + Math.sin(beat + n * 40) * 0.25);
      const y = sy(top + j + 0.5);
      g.moveTo(x - u * 0.45, y);
      g.quadraticCurveTo(x - u * 0.22, y - u * 0.26, x, y);
      g.quadraticCurveTo(x + u * 0.22, y + u * 0.26, x + u * 0.45, y);
    }
  }
  g.stroke();

  const isles: { x: number; y: number; r: number; avatar?: string; name?: string; light?: boolean }[] = [{ x: 0, y: 0, r: HOME_RADIUS }];
  const loot: [number, number, number][] = [];
  for (const c of s.chunks) {
    for (const [x, y, avatar, name] of c.islets) if (seen(x, y, 3)) isles.push({ x, y, r: ISLET_RADIUS, ...(avatar ? { avatar } : {}), ...(name ? { name } : {}) });
    for (const [x, y] of c.lights) if (seen(x, y, 6)) isles.push({ x, y, r: LIGHT_RADIUS, light: true });
    for (const l of c.loot) if (seen(l[0], l[1], 2)) loot.push(l);
  }
  const foam = 0.42 + Math.sin(beat * 1.6) * 0.1;
  // All the foam, then all the sand: islands side by side join into one.
  for (const i of isles) disc(g, sx(i.x), sy(i.y), (i.r + foam) * u, 'rgb(255 255 255 / 45%)');
  for (const i of isles) disc(g, sx(i.x), sy(i.y), i.r * u, '#D9AE63');
  for (const i of isles) disc(g, sx(i.x), sy(i.y) - u * 0.08, (i.r - 0.14) * u, '#F5D79A');
  for (const i of isles) {
    if (i.light) sprite(g, lightArt, sx(i.x), sy(i.y) - u * 1.1, u * 2.4, dpr);
    else if (i.r === HOME_RADIUS) for (const [dx, dy, k] of [[-2.2, -1.9, 3], [2.4, -0.9, 2.6], [-0.4, 2.6, 2.4]] as const) sprite(g, palmArt, sx(dx), sy(dy) - u * 0.6, u * k, dpr);
    else if (i.avatar) {
      g.save();
      g.translate(sx(i.x), sy(i.y) - u * 0.1);
      g.rotate((hash(i.x, i.y) - 0.5) * 1.4);
      g.font = `${u * 1.35}px system-ui, sans-serif`;
      g.fillStyle = '#000';
      fillAvatars(g, i.avatar, 0, u * 0.06);
      g.restore();
      if (i.name) label(g, i.name, sx(i.x), sy(i.y) + u * 1.55, Math.max(9, u * 0.42));
    } else {
      // A bare islet: nobody signed it.
      disc(g, sx(i.x) - u * 0.3, sy(i.y) + u * 0.1, u * 0.2, '#C99C55');
      disc(g, sx(i.x) + u * 0.35, sy(i.y) - u * 0.25, u * 0.14, '#C99C55');
    }
  }

  for (const [x, y, kind] of loot) {
    const bob = Math.sin(beat * 2 + hash(x, y) * 9) * u * 0.1;
    if (kind === 1) {
      disc(g, sx(x), sy(y), u * (1.5 + Math.sin(beat * 3) * 0.12), 'rgb(255 226 122 / 35%)');
      sprite(g, chestArt, sx(x), sy(y) + bob, u * 1.8, dpr);
    } else {
      disc(g, sx(x), sy(y), u * 0.8, 'rgb(255 255 255 / 20%)');
      sprite(g, pearlArt, sx(x), sy(y) + bob, u * 1.05, dpr);
    }
  }

  const head = (p: Head, size: number, sunk: number): void => {
    g.save();
    g.globalAlpha = 1 - sunk;
    g.translate(sx(p.x), sy(p.y));
    g.scale(1 - sunk * 0.6, 1 - sunk * 0.6);
    g.rotate(sunk * 2);
    disc(g, 0, 0, size * u, p.colour);
    g.strokeStyle = '#073B57';
    g.lineWidth = u * 0.1;
    g.stroke();
    g.font = `${size * u * 1.45}px system-ui, sans-serif`;
    g.fillStyle = '#000';
    fillAvatars(g, p.avatar, 0, size * u * 0.08);
    g.restore();
  };
  for (const o of s.others) if (seen(o.x, o.y, 2)) {
    head(o, 0.72, 0);
    // Side by side, a name would lie across the other's face.
    if (Math.hypot(o.x - s.me.x, o.y - s.me.y) > 2) label(g, o.name, sx(o.x), sy(o.y) + u * 1.15, Math.max(9, u * 0.42));
  }
  if (!s.me.dry && s.me.sunk === 0) {
    // Ripples: in the water, and spending breath.
    const k = (beat * 1.2) % 1;
    g.strokeStyle = `rgb(255 255 255 / ${Math.round((1 - k) * 50)}%)`;
    g.lineWidth = u * 0.08;
    g.beginPath();
    g.arc(sx(s.me.x), sy(s.me.y), u * (0.9 + k * 0.9), 0, TAU);
    g.stroke();
  }
  head(s.me, 0.85, s.me.sunk);
  if (s.me.sunk === 0) {
    const low = s.me.breath < 0.35;
    g.lineWidth = u * 0.26;
    g.strokeStyle = 'rgb(7 59 87 / 55%)';
    g.beginPath();
    g.arc(sx(s.me.x), sy(s.me.y), u * 1.2, 0, TAU);
    g.stroke();
    g.strokeStyle = low ? '#FF5A5F' : '#fff';
    g.beginPath();
    g.arc(sx(s.me.x), sy(s.me.y), u * 1.2, -TAU / 4, -TAU / 4 + TAU * s.me.breath);
    g.stroke();
  }

  if (s.chest && !seen(s.chest.x, s.chest.y, -0.5)) {
    // A glint from a chest further off, at the edge it lies past.
    const a = Math.atan2(s.chest.y - s.cam.y, s.chest.x - s.cam.x);
    const k = Math.min((w / 2 - u * 1.9) / Math.max(1e-6, Math.abs(Math.cos(a))), (h / 2 - u * 2.2) / Math.max(1e-6, Math.abs(Math.sin(a))));
    const [x, y] = [w / 2 + Math.cos(a) * k, h / 2 + Math.sin(a) * k];
    disc(g, x, y, u * 0.95, 'rgb(7 59 87 / 65%)');
    sprite(g, chestArt, x, y, u * 1.1, dpr);
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = '#FFE27A';
    g.beginPath();
    g.moveTo(u * 1.55, 0);
    g.lineTo(u * 1.05, -u * 0.4);
    g.lineTo(u * 1.05, u * 0.4);
    g.fill();
    g.restore();
  }

  if (s.stick) {
    disc(g, s.stick.x, s.stick.y, 44, 'rgb(255 255 255 / 14%)');
    disc(g, s.stick.x + s.stick.dx * 44, s.stick.y + s.stick.dy * 44, 18, 'rgb(255 255 255 / 45%)');
  }
}

/** The chart's scale, and where a cell falls on it. */
export function chartView(w: number, h: number, chart: SeaChart): { k: number; at: (x: number, y: number) => [number, number] } {
  const reach = Math.max(60, chart.far, ...chart.lights.map(([x, y]) => Math.hypot(x, y))) * 1.15;
  const k = Math.min(w, h) / 2 / reach;
  return { k, at: (x, y) => [w / 2 + x * k, h / 2 + y * k] };
}

export function drawChart(g: CanvasRenderingContext2D, w: number, h: number, chart: SeaChart, start: readonly [number, number] | null): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const { k, at } = chartView(w, h, chart);
  g.fillStyle = '#0B5C8A';
  g.fillRect(0, 0, w, h);
  const most = Math.max(1, ...chart.tiles.map((t) => t[2]));
  for (const [tx, ty, n] of chart.tiles) {
    const [x, y] = at((tx + 0.5) * TILE, (ty + 0.5) * TILE);
    disc(g, x, y, Math.max(3, (TILE * k) / 2) * (0.6 + 0.6 * Math.sqrt(n / most)), `rgb(245 215 154 / ${Math.round(25 + 50 * Math.sqrt(n / most))}%)`);
  }
  const [hx, hy] = at(0, 0);
  sprite(g, palmArt, hx, hy - 6, 24, dpr);
  for (const [x, y] of chart.lights) {
    const [px, py] = at(x, y);
    sprite(g, lightArt, px, py - 8, 14, dpr);
  }
  if (start) {
    const [x, y] = at(start[0], start[1]);
    g.strokeStyle = '#FFE27A';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y - 6, 17, 0, TAU);
    g.stroke();
  }
}
