/**
 * The hub cards that are pictures of their game: a posed scene of its own
 * sprites and avatars, drawn as its `render.ts` draws them, into `art/card.png`.
 * Contract: docs/design/illustrations.md §4
 *
 * Avatars are drawn with the emoji font of the machine that runs this, so the
 * committed picture is the one that ships: `--check`, part of `npm test`, only
 * compares hashes of the scene and its sprites.
 *
 * Usage:
 *   node www/src/games/png-cards.mjs           regenerate what is stale
 *   node www/src/games/png-cards.mjs --check   exit 1 if any is
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const GAMES = join(process.cwd(), 'www/src/games');
const W = 120;
const H = 90;
/** Pixels to a unit: sharp on the widest card of a 3× phone. */
const SCALE = 5;

/** A sprite of the game, `w` wide, its middle at (x, y). */
function sprite(game, name, x, y, w) {
  const svg = readFileSync(join(GAMES, game, 'art', `${name}.svg`), 'utf8').replace(/\r\n?/g, '\n');
  const [, sw, sh] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const k = w / Number(sw);
  const inner = svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'));
  return `<g transform="translate(${x - w / 2} ${y - (k * Number(sh)) / 2}) scale(${k})">${inner}</g>`;
}
const disc = (x, y, r, fill, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
/** An avatar, `size` high, its middle at (x, y): marked here, and drawn in by `withAvatars` once the scene is hashed. */
const emoji = (e, x, y, size, more = '') => `<image data-avatar="${e}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" ${more}/>`;

/** The scene with its avatars as pictures: an SVG's own text has no colour emoji here. */
async function withAvatars(svg) {
  const seen = [...new Set([...svg.matchAll(/data-avatar="([^"]+)"/g)].map((m) => m[1]))];
  let out = svg;
  for (const e of seen) {
    const drawn = await sharp({ text: { text: e, font: 'Noto Color Emoji', rgba: true, dpi: 600 } }).trim().png().toBuffer();
    const square = await sharp(drawn).resize(128, 128, { fit: 'contain', background: '#0000' }).png().toBuffer();
    out = out.replaceAll(`data-avatar="${e}"`, `href="data:image/png;base64,${square.toString('base64')}"`);
  }
  return out;
}

function waterworld() {
  const isle = (x, y, r) => [disc(x, y, r + 3, '#fff', 'opacity="0.45"'), disc(x, y, r, '#D9AE63'), disc(x, y - 0.6, r - 1.2, '#F5D79A')];
  const drowned = (e, x, y, turn) => [...isle(x, y, 12), `<g transform="rotate(${turn} ${x} ${y})">${emoji(e, x, y, 16)}</g>`];
  const wave = (x, y) => `<path d="M${x - 5} ${y} q2.500 -3 5 0 t5 0" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="1.200" stroke-linecap="round"/>`;
  return [
    '<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1FB5DA"/><stop offset="1" stop-color="#0E7FB0"/></linearGradient></defs>',
    `<rect width="${W}" height="${H}" fill="url(#sea)"/>`,
    ...[[62, 8], [80, 20], [10, 56], [44, 82], [68, 74], [112, 40], [12, 84], [60, 58]].map(([x, y]) => wave(x, y)),
    ...isle(8, 8, 28),
    sprite('waterworld', 'palm', 14, 10, 30),
    ...drowned('🐸', 47, 37, -18),
    ...drowned('🐙', 27, 62, 14),
    ...isle(104, 20, 13),
    sprite('waterworld', 'lighthouse', 104, 15, 15),
    // The swimmer, two thirds of a breath left.
    disc(73, 46, 15, 'none', 'stroke="#fff" stroke-opacity="0.35" stroke-width="1"'),
    disc(73, 46, 9.5, '#FF8A3D', 'stroke="#073B57" stroke-width="1.200"'),
    emoji('🦊', 73, 46, 14),
    disc(73, 46, 12.5, 'none', 'stroke="#073B57" stroke-opacity="0.55" stroke-width="3"'),
    '<path d="M73 33.500 A12.500 12.500 0 1 1 62.200 52.300" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
    disc(98, 69, 19, '#FFE27A', 'opacity="0.4"'),
    sprite('waterworld', 'chest', 98, 69, 28),
    sprite('waterworld', 'pearl', 55, 74, 11),
  ].join('\n');
}

function jumpOnMe() {
  const bricks = [];
  for (let row = 0; row * 15 < H; row++) {
    bricks.push(`M0 ${row * 15} H${W}`);
    for (let x = row % 2 ? 12 : 27; x < W; x += 30) bricks.push(`M${x} ${row * 15} v15`);
  }
  // As `statue` in jump-on-me/render.ts: the avatar under a wash of stone.
  const stone = (pose, half, e, x, y) => {
    const w = half * 2 * 16;
    const tall = { step: 60 / 88, spring: 60 / 72, trap: 60 / 72 }[pose] * w;
    return [sprite('jump-on-me', pose, x, y + tall / 2, w), emoji(e, x, y + 15, 18, 'filter="url(#stone)"')];
  };
  return [
    '<defs><filter id="stone" color-interpolation-filters="sRGB"><feColorMatrix values="0.38 0 0 0 0.418  0 0.38 0 0 0.389  0 0 0.38 0 0.345  0 0 0 1 0"/></filter></defs>',
    `<rect width="${W}" height="${H}" fill="#8A6238"/>`,
    `<path d="${bricks.join(' ')}" fill="none" stroke="#6B4925" stroke-width="1"/>`,
    ...stone('step', 1.1, '🐼', 23, 57),
    ...stone('spring', 0.9, '🐙', 63, 63),
    ...stone('trap', 0.9, '🐸', 100, 45),
    ...stone('step', 1.1, '🐧', 22, 10),
    '<path d="M64 60 V55" stroke="#fff" stroke-width="1.500" stroke-dasharray="0.100 4" stroke-linecap="round"/>',
    // The climber, on a spring of their own.
    // The sheet's fifth drawing, the spring at rest (jump-on-me/coil.ts).
    `<svg x="58.500" y="26" width="11" height="25.200" viewBox="555 392 108 247"><image width="1344" height="756" href="data:image/png;base64,${readFileSync(join(GAMES, 'jump-on-me/art/coil.png')).toString('base64')}"/></svg>`,
    emoji('🦊', 64, 15, 27),
  ].join('\n');
}

function chainedCoop() {
  const box = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" shape-rendering="crispEdges"/>`;
  // Two units to a pixel of the game: `draw` in chained-coop/render.ts, seen close.
  const ledge = (x, y, w, top, body, dark) => [box(x, y, w, 9, body), box(x, y, w, 2, top), box(x, y + 8, w, 1, dark), ...Array.from({ length: Math.floor(w / 12) }, (_, i) => box(x + 8 + i * 12, y + 2, 1.5, 6, dark))];
  const cable = (points) => points.slice(1).flatMap(([x, y], k) => {
    const [px, py] = points[k];
    const n = Math.round(Math.hypot(x - px, y - py) / 3);
    return Array.from({ length: n + 1 }, (_, i) => box(Math.round(px + ((x - px) * i) / n) - 1, Math.round(py + ((y - py) * i) / n) - 1, 2.5, 2.5, i % 2 ? '#404858' : '#F8B030'));
  });
  const purse = (x, y, n) => [box(x - 9, y - 4, 18, 8, '#000'), sprite('chained-coop', 'coin', x - 5, y, 6), `<g fill="${n > 9 ? '#F8D038' : '#fff'}" shape-rendering="crispEdges">${digits(n, x - 0.5, y - 2.5)}</g>`];
  return [
    ...['#101040', '#181858', '#282070', '#402880', '#603088', '#883878', '#B04858', '#D06840'].map((c, i) => box(0, i * 11, W, 12, c)),
    ...[[10, 34, 14], [30, 26, 12], [52, 40, 16], [76, 30, 13], [98, 44, 16]].map(([x, h, w]) => box(x, H - h, w, h, '#301858')),
    box(0, 82, W, 8, '#B02818'),
    ...[[14, 8], [44, 14], [70, 6], [96, 18], [112, 7]].map(([x, y]) => box(x, y, 1, 1, '#fff')),
    ...ledge(0, 52, 74, '#78E060', '#A85820', '#582808'),
    ...ledge(94, 40, 30, '#80D8F8', '#3878D8', '#183878'),
    ...cable([[20, 42], [50, 41]]),
    ...cable([[50, 41], [74, 51], [80, 68]]),
    sprite('chained-coop', 'coin', 100, 32, 8),
    sprite('chained-coop', 'coin', 111, 32, 8),
    sprite('chained-coop', 'coin', 84, 26, 8),
    emoji('🐸', 14, 43, 17),
    emoji('🦊', 50, 40, 24),
    emoji('🐼', 81, 70, 17),
    ...purse(14, 28, 2),
    ...purse(50, 21, 21),
    ...purse(98, 66, 0),
  ].join('\n');
}
function climbDuo() {
  // As `block` in climb-duo/render.ts.
  const c = 11;
  const block = (col, row, fill) => `<g transform="translate(${16 + col * c} ${H - (row + 1) * c})"><rect x="0.400" y="0.400" width="${c - 0.8}" height="${c - 0.8}" rx="1.600" fill="${fill}"/><path d="M1.600 1.600 H${c - 1.6}" stroke="#fff" stroke-opacity="0.5" stroke-width="1.200" stroke-linecap="round"/></g>`;
  const at = (fill, ...cells) => cells.map(([x, y]) => block(x, y, fill));
  return [
    `<rect width="${W}" height="${H}" fill="#14182B"/>`,
    `<rect x="16" width="${8 * c}" height="${H}" fill="#1E2440"/>`,
    ...Array.from({ length: 7 }, (_, i) => `<path d="M${16 + (i + 1) * c} 0 V${H}" stroke="#fff" stroke-opacity="0.06" stroke-width="0.500"/>`),
    ...at('#35C4DC', [0, 0], [1, 0], [2, 0], [3, 0]),
    ...at('#F2A33A', [4, 0], [5, 0], [6, 0], [6, 1]),
    ...at('#5BC27A', [2, 1], [3, 1], [3, 2], [4, 2]),
    ...at('#B27BE8', [4, 1], [5, 1], [5, 2], [5, 3]),
    ...at('#F0637A', [6, 2], [6, 3], [6, 4], [7, 4]),
    ...at('#F4D24A', [0, 5], [1, 5], [0, 6], [1, 6]),
    `<path d="M16 9 H${16 + 8 * c}" stroke="#fff" stroke-width="1" stroke-dasharray="3 2.500"/>`,
    sprite('climb-duo', 'flag', 98, 13, 15),
    emoji('🦊', 16 + 4.5 * c, H - 3.5 * c - 1.5, 15),
  ].join('\n');
}

function mazeDuo() {
  // A crossing seen from inside, as view3d.ts lights it: walls of stone running off to a vanishing point.
  const [vx, vy] = [60, 36];
  const to = (x, y, k) => `${(vx + (x - vx) * k).toFixed(2)} ${(vy + (y - vy) * k).toFixed(2)}`;
  const slab = (points, fill) => `<path d="M${points.join('L')}z" fill="${fill}"/>`;
  /** A side wall from depth `a` to depth `b`, courses and joints drawn in. */
  const side = (x, a, b, fill, dark) => [
    slab([to(x, -34, a), to(x, -34, b), to(x, 96, b), to(x, 96, a)], fill),
    ...[0, 1, 2, 3, 4].map((r) => `<path d="M${to(x, -34 + r * 32.5, a)}L${to(x, -34 + r * 32.5, b)}" stroke="${dark}" stroke-width="1.200"/>`),
    ...[0, 1, 2, 3].flatMap((r) => [0.25, 0.75].map((q) => a + (b - a) * (r % 2 ? q : 1 - q * 0.8)).map((k) => `<path d="M${to(x, -34 + r * 32.5, k)}L${to(x, -34 + (r + 1) * 32.5, k)}" stroke="${dark}" stroke-width="1.200"/>`)),
  ];
  const face = (x0, x1, k, fill, dark) => [
    slab([to(x0, -34, k), to(x1, -34, k), to(x1, 96, k), to(x0, 96, k)], fill),
    ...[1, 2, 3].map((r) => `<path d="M${to(x0, -34 + r * 32.5, k)}L${to(x1, -34 + r * 32.5, k)}" stroke="${dark}" stroke-width="1"/>`),
    ...[0, 1, 2, 3].flatMap((r) => [0.33, 0.8].map((q) => x0 + (x1 - x0) * (r % 2 ? q : 1 - q)).map((x) => `<path d="M${to(x, -34 + r * 32.5, k)}L${to(x, -34 + (r + 1) * 32.5, k)}" stroke="${dark}" stroke-width="1"/>`)),
  ];
  return [
    '<defs><radialGradient id="pool" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFD890"/><stop offset="0.45" stop-color="#D9985A" stop-opacity="0.75"/><stop offset="1" stop-color="#6B4A5A" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE9B0" stop-opacity="0.75"/><stop offset="1" stop-color="#FFC858" stop-opacity="0.12"/></linearGradient></defs>',
    `<rect width="${W}" height="${H}" fill="#070817"/>`,
    ...[[12, 6], [33, 4], [52, 9], [70, 3], [109, 5], [58, 18], [40, 14]].map(([x, y]) => disc(x, y, 0.5, '#AAB6FF')),
    `<rect y="${vy}" width="${W}" height="${H - vy}" fill="#14142A"/>`,
    // The dark corridor on the left, two eyes in it.
    ...face(-60, 60, 0.32, '#1B1B3C', '#0D0D22'),
    ...side(-26, 1.6, 0.5, '#22224A', '#101028'),
    // The lit one on the right.
    ...side(150, 1.6, 0.34, '#C99A86', '#6B4A4E'),
    ...face(64, 150, 0.34, '#B98A78', '#6B4A4E'),
    '<ellipse cx="86" cy="66" rx="42" ry="24" fill="url(#pool)"/>',
    // What parts them.
    ...side(60, 0.62, 0.33, '#E0B098', '#7A565A'),
    slab([to(52, -34, 0.62), to(68, -34, 0.62), to(68, 96, 0.62), to(52, 96, 0.62)], '#8A6A78'),
    '<path d="M83 14 L89 14 L98 66 L74 66z" fill="url(#beam)"/>',
    sprite('maze-duo', 'lamp', 86, 14, 34),
    sprite('maze-duo', 'coin', 92, 61, 10),
    sprite('maze-duo', 'coin', 80, 56, 7),
    sprite('maze-duo', 'eyes', 29, 47, 34),
    emoji('🦊', 57, 70, 32),
  ].join('\n');
}

/** Figures of three pixels by five. */
function digits(n, x, y) {
  const shape = { 0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'] };
  return [...String(n)].map((d, k) => shape[d].map((r, j) => [...r].map((c, i) => (c === '1' ? `<rect x="${x + k * 4 + i}" y="${y + j}" width="1" height="1"/>` : '')).join('')).join('')).join('');
}

const check = process.argv.includes('--check');
const stale = [];
for (const [game, scene] of Object.entries({ waterworld, 'jump-on-me': jumpOnMe, 'chained-coop': chainedCoop, 'climb-duo': climbDuo, 'maze-duo': mazeDuo })) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}">${scene()}</svg>`;
  const hash = createHash('sha256').update(svg).digest('hex').slice(0, 32);
  const png = join(GAMES, game, 'art/card.png');
  const manifest = join(GAMES, game, 'art/.card-manifest.json');
  if (existsSync(png) && existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).hash === hash) continue;
  stale.push(game);
  if (check) continue;
  const bytes = await sharp(Buffer.from(await withAvatars(svg))).png({ palette: true, compressionLevel: 9 }).toBuffer();
  writeFileSync(png, bytes);
  writeFileSync(manifest, `${JSON.stringify({ hash }, null, 2)}\n`);
  console.log(`png-cards: ${game} ${(bytes.length / 1024).toFixed(1)} KB`);
}
if (check && stale.length > 0) {
  console.error(`png-cards: stale: ${stale.join(', ')} — run \`npm run art:png-cards\` and commit`);
  process.exit(1);
}
if (stale.length === 0) console.log('png-cards: up to date');
