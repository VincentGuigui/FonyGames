import { fillAvatars } from '../../core/avatarArt';
import { BEACH_COLS, BEACH_ROWS, type BeachObject } from '../../../../shared/protocol';
import { HAMMER_TAPS, HAND_COINS, HINT, SCREW_TURNS, heightAt, uncovered } from '../../../../shared/beachHunt';

/**
 * Beach Hunt's canvas. Spec: docs/specs/games/beach-hunt.md §4
 *
 * The sand is shaded from its height map every frame — light on the tops, dark
 * and wet in the holes, lit from the top left — then everything on it: the
 * objects that are out, a ghost of those nearly out, coins, sand in flight, the
 * detector's pulse, and the map when it is open.
 */

export type Particle = { x: number; y: number; vx: number; vy: number; life: number };

export type Scene = {
  sand: readonly number[];
  objects: readonly BeachObject[];
  particles: readonly Particle[];
  /** An object being dragged to the bag, and where the finger is. */
  dragging: { id: number; x: number; y: number } | null;
  /** The detector's pulse under the finger: 0..1 how near, and the time for its rhythm. */
  pulse: { x: number; y: number; level: number } | null;
  /** The map, when it is open: where the gold chest is. */
  map: { x: number; y: number } | null;
  /** Objects in another player's hand: their avatar over it. */
  holders: ReadonlyMap<number, string>;
  /** Where the others are digging: their avatar, fading (0..1). */
  diggers: readonly { x: number; y: number; avatar: string; fade: number }[];
  /** The detector's head, wherever the finger last was while it is the tool. */
  detector: { x: number; y: number } | null;
  /** What to do to a chest with the tool in hand ("Tap ×23"), pulsing on it; null for nothing. */
  hint: (o: BeachObject) => string | null;
  ms: number;
};

const LOOK: Record<BeachObject['kind'], string> = {
  jewel: '💍',
  metalChest: '🧰',
  goldChest: '📦',
  jewelChest: '📦',
  ball: '🏐',
  screw: '🔩',
  shell: '🐚',
  coin: '🪙',
};

let sandCanvas: HTMLCanvasElement | null = null;

/** The board's rect on the canvas: the beach's own proportions, as big as fits. */
/** Where the open map sits on the canvas, in CSS pixels: its close button goes on its top-right corner. */
export function mapRect(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const b = boardRect(w, h);
  return { x: b.x + b.w * 0.08, y: b.y + b.h * 0.12, w: b.w * 0.84, h: b.h * 0.76 };
}

export function boardRect(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const ratio = BEACH_COLS / BEACH_ROWS;
  const bw = Math.min(w, h * ratio);
  const bh = bw / ratio;
  return { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh };
}

function shadeSand(sand: readonly number[]): HTMLCanvasElement {
  sandCanvas ??= document.createElement('canvas');
  sandCanvas.width = BEACH_COLS;
  sandCanvas.height = BEACH_ROWS;
  const ctx = sandCanvas.getContext('2d') as CanvasRenderingContext2D;
  const img = ctx.createImageData(BEACH_COLS, BEACH_ROWS);
  for (let row = 0; row < BEACH_ROWS; row++) {
    for (let col = 0; col < BEACH_COLS; col++) {
      const i = row * BEACH_COLS + col;
      const h = sand[i] ?? 0.5;
      // Lit from the top left: a slope facing it is brighter.
      const left = sand[row * BEACH_COLS + Math.max(0, col - 1)] ?? h;
      const up = sand[Math.max(0, row - 1) * BEACH_COLS + col] ?? h;
      const light = Math.max(-0.12, Math.min(0.12, (h - left + h - up) * 5));
      const tone = 0.8 + (h - 0.5) * 0.45 + light;
      // Deep holes are wet: darker and browner.
      const wet = Math.max(0, Math.min(1, (0.3 - h) / 0.25));
      const r = (232 - 90 * wet) * tone;
      const g = (200 - 85 * wet) * tone;
      const b = (140 - 50 * wet) * tone;
      const k = i * 4;
      img.data[k] = Math.min(255, r);
      img.data[k + 1] = Math.min(255, g);
      img.data[k + 2] = Math.min(255, b);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return sandCanvas;
}

export function draw(ctx: CanvasRenderingContext2D, w: number, h: number, s: Scene): void {
  const b = boardRect(w, h);
  const px = (x: number): number => b.x + x * b.w;
  const py = (y: number): number => b.y + y * b.h;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(shadeSand(s.sand), b.x, b.y, b.w, b.h);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /** Drawn after every object, so nothing covers them: an open chest's treasure, a chest's hint. */
  const over: (() => void)[] = [];
  for (const o of s.objects) {
    if (o.by !== null || o.state === 'hidden') continue;
    const out = uncovered(s.sand, o);
    const above = heightAt(s.sand, o.x, o.y) - o.depth;
    if (!out && above > HINT) continue;
    const dragged = s.dragging?.id === o.id;
    const cx = dragged ? (s.dragging as { x: number }).x * w : px(o.x);
    const cy = dragged ? (s.dragging as { y: number }).y * h : py(o.y);
    const size = o.r * 2 * b.w * (o.kind === 'ball' && o.state === 'flat' ? 0.7 : 1);
    ctx.save();
    // Nearly out: a corner shows first, and grows as the sand goes down.
    if (!out) {
      const f = Math.max(0, Math.min(1, 1 - above / HINT));
      ctx.beginPath();
      ctx.arc(cx - size * 0.35, cy - size * 0.35, size * (0.2 + 0.7 * f), 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = 0.55 + 0.45 * f;
    }
    if (o.kind === 'goldChest') {
      ctx.shadowColor = '#FFD54A';
      ctx.shadowBlur = out ? 14 : 0;
    }
    ctx.font = `${Math.round(size)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.translate(cx, cy);
    // A flat ball is squashed.
    if (o.kind === 'ball' && o.state === 'flat') ctx.scale(1, 0.55);
    ctx.fillText(LOOK[o.kind], 0, 0);
    ctx.restore();
    if (!out) continue;

    // What the object's state shows.
    if ((o.kind === 'jewel' || o.kind === 'shell' || o.kind === 'jewelChest') && o.state === 'broken') {
      ctx.strokeStyle = '#3b2a1a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.3, cy - size * 0.3);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx - size * 0.1, cy + size * 0.3);
      ctx.stroke();
    }
    if (o.state === 'closed' && (o.hits > 0 || o.turns > 0)) {
      const done = Math.max(o.hits / HAMMER_TAPS, o.turns / SCREW_TURNS);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.62, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2);
      ctx.stroke();
    }
    const badge = o.kind === 'metalChest' && o.state === 'open' ? '🗺️' : o.kind === 'jewelChest' && o.state !== 'closed' ? '💍' : '';
    if (badge) {
      // An open chest's treasure rises out of it, over the chest and over everything.
      over.push(() => {
        ctx.save();
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 10;
        ctx.font = `bold ${Math.round(size * 0.75)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.fillStyle = '#fff';
        ctx.fillText(badge, cx, cy - size * 0.35);
        ctx.restore();
      });
    }
    if (o.kind === 'goldChest' && o.state === 'open' && o.coins > 0) {
      // Its coins sit on it in piles, one per handful the hand takes.
      over.push(() => {
        const piles = Math.ceil(o.coins / HAND_COINS);
        const coin = Math.max(10, size * 0.22);
        ctx.save();
        ctx.font = `${Math.round(coin)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let k = 0; k < piles; k++) {
          const inPile = Math.min(HAND_COINS, o.coins - k * HAND_COINS);
          const col = k % 5;
          const row = Math.floor(k / 5);
          const px0 = cx + (col - 2) * coin * 0.8;
          const py0 = cy - size * 0.1 + (row - 1) * coin * 0.55;
          for (let c = 0; c < inPile; c++) ctx.fillText('🪙', px0, py0 - c * coin * 0.18);
        }
        ctx.restore();
      });
    }
    const hint = s.hint(o);
    if (hint) {
      // The verb pulses under the chest.
      over.push(() => {
        const k = 1 + 0.08 * Math.sin(s.ms / 180);
        ctx.save();
        ctx.translate(cx, cy + size * 0.72);
        ctx.scale(k, k);
        ctx.font = `800 ${Math.max(12, Math.round(size * 0.3))}px system-ui, sans-serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#2b1d0e';
        ctx.fillStyle = '#fff';
        ctx.strokeText(hint, 0, 0);
        ctx.fillText(hint, 0, 0);
        ctx.restore();
      });
    }
    if (o.kind === 'goldChest' && o.state === 'broken') {
      for (const [x, y] of o.scattered) {
        ctx.fillStyle = '#F5C542';
        ctx.strokeStyle = '#9a6b12';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px(x), py(y), b.w * 0.012, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  for (const f of over) f();

  ctx.font = `${Math.round(b.w * 0.06)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  for (const o of s.objects) {
    const who = s.holders.get(o.id);
    if (who && o.by === null) fillAvatars(ctx, who, px(o.x), py(o.y) - o.r * b.w * 1.2);
  }
  for (const d of s.diggers) {
    ctx.globalAlpha = d.fade;
    fillAvatars(ctx, d.avatar, px(d.x), py(d.y) - b.w * 0.05);
  }
  ctx.globalAlpha = 1;

  for (const p of s.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    ctx.fillStyle = '#d9b77a';
    ctx.fillRect(px(p.x) - 1.5, py(p.y) - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;

  if (s.detector) {
    // The detector's coil under the finger, its handle off to the side.
    const dx = s.detector.x * w;
    const dy = s.detector.y * h;
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(dx + 10, dy - 8);
    ctx.lineTo(dx + 46, dy - 60);
    ctx.stroke();
    ctx.fillStyle = 'rgba(40, 40, 40, 0.75)';
    ctx.strokeStyle = '#F2B544';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(dx, dy, 22, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (s.pulse) {
    const period = 600 - 540 * s.pulse.level;
    const k = (s.ms % period) / period;
    ctx.strokeStyle = `rgba(80, 200, 255, ${1 - k})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.pulse.x * w, s.pulse.y * h, 18 + k * 30, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (s.map) {
    // The map: the beach in sepia, a hand-drawn cross on the gold chest.
    ctx.save();
    ctx.fillStyle = 'rgba(20, 12, 4, 0.55)';
    ctx.fillRect(0, 0, w, h);
    const m = mapRect(w, h);
    ctx.filter = 'sepia(1) contrast(0.9) brightness(1.05)';
    ctx.drawImage(shadeSand(s.sand), m.x, m.y, m.w, m.h);
    ctx.filter = 'none';
    ctx.strokeStyle = '#5a3a18';
    ctx.lineWidth = 6;
    ctx.strokeRect(m.x, m.y, m.w, m.h);
    const cx = m.x + s.map.x * m.w;
    const cy = m.y + s.map.y * m.h;
    ctx.strokeStyle = '#b3261e';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy - 14);
    ctx.quadraticCurveTo(cx, cy - 2, cx + 15, cy + 16);
    ctx.moveTo(cx + 14, cy - 15);
    ctx.quadraticCurveTo(cx + 2, cy, cx - 15, cy + 14);
    ctx.stroke();
    ctx.restore();
  }
}
