/**
 * Each seat's colour: its avatar's own tint, or the seat's fallback, and a
 * player whose colour is too close to one already taken gets it turned a
 * little round the wheel, so no two players' balls look alike.
 * Spec: docs/specs/games/core-breaker.md §4
 */

/** Hues closer than this, in degrees, count as the same colour. */
const CLOSE = 14;
/** How far a clash is turned each time. */
const TURN = 28;

type Hsl = { h: number; s: number; l: number };

function toHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1] as string, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function toHex({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const byte = (v: number): string => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

const apart = (a: Hsl, b: Hsl): number => {
  const d = Math.abs(a.h - b.h) % 360;
  return Math.min(d, 360 - d);
};

/** The colours of the seats in order: `wanted[i]` (an avatar's tint) or `fallback[i]`, nudged apart. */
export function seatColours(wanted: readonly (string | null)[], fallback: readonly string[]): string[] {
  const taken: Hsl[] = [];
  return wanted.map((w, i) => {
    const base = toHsl(w ?? '') ?? toHsl(fallback[i % fallback.length] as string) ?? { h: 0, s: 0.8, l: 0.6 };
    const c = { ...base, s: Math.max(base.s, 0.45), l: Math.min(0.72, Math.max(0.45, base.l)) };
    for (let n = 0; n < 12 && taken.some((t) => apart(t, c) < CLOSE); n++) c.h = (c.h + TURN) % 360;
    taken.push(c);
    return toHex(c);
  });
}
