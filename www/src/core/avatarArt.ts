import { art, type SpriteSheet } from './art/sprites';
import bee from './art/avatars/bee.svg?url&no-inline';
import dino from './art/avatars/dino.svg?url&no-inline';
import flamingo from './art/avatars/flamingo.svg?url&no-inline';
import fox from './art/avatars/fox.svg?url&no-inline';
import frog from './art/avatars/frog.svg?url&no-inline';
import hedgehog from './art/avatars/hedgehog.svg?url&no-inline';
import octopus from './art/avatars/octopus.svg?url&no-inline';
import owl from './art/avatars/owl.svg?url&no-inline';
import panda from './art/avatars/panda.svg?url&no-inline';
import penguin from './art/avatars/penguin.svg?url&no-inline';
import unicorn from './art/avatars/unicorn.svg?url&no-inline';
import whale from './art/avatars/whale.svg?url&no-inline';

/**
 * The avatars' pictures, the same in every game. An avatar stays an emoji on the
 * wire and in the code, and becomes its picture where it is shown.
 * Contract: docs/design/illustrations.md §4
 */
const PICTURES: Readonly<Record<string, string>> = {
  '🦊': fox, '🐙': octopus, '🐸': frog, '🦉': owl, '🐼': panda, '🦕': dino,
  '🐝': bee, '🦩': flamingo, '🐧': penguin, '🦔': hedgehog, '🐳': whale, '🦄': unicorn,
};

/** Beside the letters of its size: what an emoji takes. */
const EM = 1.2;

export const avatarUrl = (avatar: string): string | null => PICTURES[avatar] ?? null;

/** A text cut around the avatars in it. */
export function avatarsIn(text: string): { text: string; url: string | null }[] {
  const out: { text: string; url: string | null }[] = [];
  for (const c of text) {
    const url = avatarUrl(c);
    const last = out.at(-1);
    if (url === null && last && last.url === null) last.text += c;
    else out.push({ text: c, url });
  }
  return out;
}

const settled = new Set<string>();
const sheets = new Map<string, SpriteSheet>();
function sheetOf(url: string): SpriteSheet {
  let sheet = sheets.get(url);
  if (!sheet) {
    sheet = art(url);
    sheets.set(url, sheet);
    void sheet.loaded().then(() => settled.add(url));
  }
  return sheet;
}

/** Whether what is drawn now is what will be drawn from now on, and so may be kept. */
export function avatarSettled(avatar: string): boolean {
  const url = avatarUrl(avatar);
  if (url === null) return true;
  sheetOf(url);
  return settled.has(url);
}

/** `fillText`, with the avatars' pictures; the emoji until one is there. */
export function fillAvatars(g: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  const parts = avatarsIn(text);
  if (!parts.some((p) => p.url)) return g.fillText(text, x, y);
  const size = Number(/([\d.]+)px/.exec(g.font)?.[1] ?? 16);
  const side = size * EM;
  const { a, b } = g.getTransform();
  const scale = Math.hypot(a, b) || 1;
  const wide = parts.map((p) => (p.url ? side : g.measureText(p.text).width));
  const total = wide.reduce((sum, w) => sum + w, 0);
  const align = g.textAlign;
  // Letters stand on the line; a picture goes a little under it.
  const middle = g.textBaseline === 'middle' ? y : y - size * 0.35;
  let at = x - (align === 'center' ? total / 2 : align === 'right' || align === 'end' ? total : 0);
  g.textAlign = 'left';
  parts.forEach((p, i) => {
    const pic = p.url ? sheetOf(p.url).at(side, scale) : null;
    if (pic) g.drawImage(pic.source, at, middle - side / 2, side, side);
    else g.fillText(p.text, at, y);
    at += wide[i]!;
  });
  g.textAlign = align;
}
