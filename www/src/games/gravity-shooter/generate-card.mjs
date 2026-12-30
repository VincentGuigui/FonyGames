/**
 * Regenerate Gravity Shooter's hub card from the game's own art and the game's
 * own physics. Contract: docs/design/illustrations.md
 *
 * ## Why generated rather than hand-drawn
 *
 * This game already owns everything the card is a picture of: two ship sprites,
 * three planet sprites, a missile sprite, and — the part that matters — the
 * function that decides where a missile actually goes. The hand-drawn card this
 * replaces was an *approximation* of all four, and approximations of authored
 * pixel art read worse at card size (the same reasoning illustrations.md already
 * records for Tap Fighter, Aliens Love Cows and Random Game).
 *
 * The trail is the real point. It is not a curve somebody liked the look of: it
 * is `simulateShot` from `game.ts`, run over a posed board, with the missile
 * drawn at a real point on the path and rotated to that point's real tangent.
 * Retune `GRAVITY_G` or the launch speed and this card's curve changes with the
 * game, because it is the same code.
 *
 * ## Why the board is posed rather than rolled
 *
 * A card is a promise about the game, so the shot it shows has to be a good one
 * every time — not whatever `rollBoard` happened to produce. `BOARD` and `SHOT`
 * below are hand-picked and legal under the spec's own placement rules (§2.1);
 * the physics that flies through them is not hand-picked at all.
 *
 * ## Staleness is a content hash, never a timestamp
 *
 * Same reasoning as `random-game/generate-card.mjs` and `og.mjs`: git does not
 * preserve mtimes. `art/.card-manifest.json` is committed and holds a hash of
 * every input — the five PNGs, `game.ts` and the shared protocol it reads its
 * constants from, the posed board, and this script's own `GENERATOR` version.
 *
 * `--check` exits 1 when the committed card is stale, and runs as part of
 * `npm test`.
 *
 * Usage:
 *   node www/src/games/gravity-shooter/generate-card.mjs           regenerate if stale
 *   node www/src/games/gravity-shooter/generate-card.mjs --check   exit 1 if stale
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

/** Bump when the composition changes, so the card regenerates even if no input did. */
const GENERATOR = 1;

// `process.cwd()`, not `import.meta.url`: npm scripts run from the repo root.
const ROOT = resolve(process.cwd());
const GAME = join(ROOT, 'www/src/games/gravity-shooter');
const ART = join(GAME, 'art');
const OUT_SVG = join(ART, 'card.svg');
const MANIFEST = join(ART, '.card-manifest.json');
const CACHE = join(ROOT, 'node_modules/.cache');

const check = process.argv.includes('--check');

/** This card's own accent (card.ts). The trail is drawn in it, so the file
 *  carries it literally — `cards.test.mjs` checks every card.svg contains its
 *  own game's accent hex. */
const OWN_ACCENT = '#818CF8';

/**
 * The posed board — and not posed by hand: it is the board
 * `rollBoard(seeded(1265))` actually deals, copied out verbatim. Three planets
 * split two/one across the centre line (spec §2.1) is fiddly enough to place
 * by eye that hand-writing one risks advertising a board the game would never
 * produce; taking a real roll makes that impossible, and `assertLegal` below
 * still checks it against every rule independently.
 *
 * **Chosen for being the SMALLEST board the roller deals.** The previous pose
 * (`seeded(16)`) came out near the top of every legal range — a star of 0.1454
 * against a 0.15 maximum, and a 0.19 planet — and between them they filled the
 * frame, so the one thing the card exists to show, a shot curving *round*
 * something, had nowhere to be seen. Of 4000 rolls this is the lowest total
 * radius on screen (0.300 against the old 0.463): the star is at its legal
 * minimum of 0.075, and the planets are 0.072 / 0.103 / 0.050 against a 0.25
 * cap. Same rules, same roller — just the end of the range that leaves room
 * for the trajectory.
 */
const BOARD = {
  starRadius: 0.0750,
  planets: [
    { x: 0.1586, y: 0.6757, r: 0.0718, art: 0 },
    { x: 0.2463, y: 0.3637, r: 0.1030, art: 1 },
    { x: 0.6993, y: 0.6649, r: 0.0500, art: 0 },
  ],
};

/**
 * The shot: 29° off straight up, at a fifth of full strength — lobbed gently
 * across, so the star has time to bend it.
 *
 * Swept over every angle and strength on the board above, scored on how far the
 * *drawn* trail turns while still landing, and required to pass close to the
 * STAR rather than merely close to something: the picture the card sells is a
 * shot going round the sun. This one turns 1.43 rad (82°) and clears the star's
 * surface by 0.045 — about half a star-radius, near enough to read as a
 * deliberate swerve, far enough not to read as a hit. Nothing else on the board
 * comes within 0.06.
 *
 * **Re-sweep this whenever the physics under it moves, and check `hit` first.**
 * The pose before this one had stopped landing altogether — it was being
 * swallowed by a planet, 0.002 inside the surface, so the card was advertising
 * a shot the game eats. That is the second time a physics change has quietly
 * invalidated the pose (the first was the launch point moving to the ship's
 * nose, issue #37), which is why `assertFlight` below now fails the build on it
 * rather than leaving it to the eye.
 */
const SHOT = { angleDeg: 29, strength: 0.21 };

/** How far along its own flight the missile is caught, 0..1. Late, so the whole
 *  hook is behind it and reads as something that already happened. */
const MISSILE_AT = 0.85;

/**
 * Where the framing starts, as a fraction of the flight. Not zero: fitting the
 * whole board into 4:3 shrinks a 256px ship sprite to about 30 device pixels on
 * a real hub card, and a detailed sprite that small is mush. Cropping to the
 * back half of the flight is what buys the sprites their size — the trail
 * simply enters from the bottom edge, which reads as "fired from down there"
 * without having to show it.
 */
const FIT_FROM = 0.42;

const CARD_W = 120;
const CARD_H = 90;

/**
 * The posed board has to be a board the game could actually deal (spec §2.1),
 * or the card is advertising something that never happens. Cheap to check, and
 * the one thing about a hand-posed board that can quietly rot.
 */
async function assertLegal(rules) {
  const planets = BOARD.planets;
  const problems = [];

  if (planets.length !== 3) problems.push(`the board has ${planets.length} planets, not 3`);
  const onLeft = planets.filter((p) => p.x < 0.5).length;
  if (onLeft !== 1 && onLeft !== 2) problems.push(`${onLeft} planets on the left — the split must be two/one`);

  for (let i = 0; i < planets.length; i++) {
    for (let j = i + 1; j < planets.length; j++) {
      const a = planets[i];
      const b = planets[j];
      const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
      const sizeDiff = Math.abs(a.r - b.r) / Math.max(a.r, b.r);
      if (gap < rules.GRAVITY_PLANET_MIN_GAP) problems.push(`planets ${i}/${j}: surfaces are ${gap.toFixed(3)} apart, under ${rules.GRAVITY_PLANET_MIN_GAP}`);
      if (sizeDiff < rules.GRAVITY_PLANET_MIN_SIZE_DIFF_RATIO) problems.push(`planets ${i}/${j}: radii differ by ${(sizeDiff * 100).toFixed(0)}%, under ${rules.GRAVITY_PLANET_MIN_SIZE_DIFF_RATIO * 100}%`);
    }
  }

  // The vertical rule is owed by the two that share a side, same as the roll.
  const crowded = onLeft === 2 ? planets.filter((p) => p.x < 0.5) : planets.filter((p) => p.x >= 0.5);
  if (crowded.length === 2 && Math.abs(crowded[0].y - crowded[1].y) < rules.GRAVITY_PLANET_MIN_Y_DIFF) {
    problems.push(`the two sharing a side are ${Math.abs(crowded[0].y - crowded[1].y).toFixed(3)} apart vertically, under ${rules.GRAVITY_PLANET_MIN_Y_DIFF}`);
  }

  for (const p of planets) {
    if (p.r < rules.GRAVITY_PLANET_R_MIN || p.r > rules.GRAVITY_PLANET_R_MAX) problems.push(`radius ${p.r} is outside the rolled range`);
    if (p.y < rules.GRAVITY_PLANET_Y_MIN || p.y > rules.GRAVITY_PLANET_Y_MAX) problems.push(`y ${p.y} is outside the middle band`);
    if (p.x < rules.GRAVITY_PLANET_X_MARGIN || p.x > 1 - rules.GRAVITY_PLANET_X_MARGIN) problems.push(`x ${p.x} is inside the edge margin`);
  }
  if (BOARD.starRadius < rules.GRAVITY_STAR_R_MIN || BOARD.starRadius > rules.GRAVITY_STAR_R_MAX) problems.push('the star is outside its own size range');

  if (problems.length > 0) {
    console.error(`gravity-card: the posed board is not one this game would deal —\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
}

function sha(parts) {
  const hash = createHash('sha256');
  for (const p of parts) hash.update(p);
  return hash.digest('hex').slice(0, 32);
}

/**
 * The game's own physics, bundled for node.
 *
 * `game.ts` is TypeScript and imports the shared protocol, so node cannot load
 * it directly — the same bundle-then-run step every `test:*` script in
 * package.json already uses, through esbuild's JS API rather than its CLI so
 * this does not depend on where npm put the binary.
 */
async function gamePhysics() {
  const esbuild = await import('esbuild');
  mkdirSync(CACHE, { recursive: true });
  const entry = join(CACHE, 'gravity-card-entry.ts');
  const out = join(CACHE, 'gravity-card-physics.mjs');
  writeFileSync(entry, [
    `export { simulateShot, shipPosition, GRAVITY_SHIP_WIDTH } from ${JSON.stringify(join(ROOT, 'shared/gravityFlight.ts'))};`,
    `export { headingBetween } from ${JSON.stringify(join(GAME, 'game.ts'))};`,
    `export { gravityBodies, GRAVITY_PLANET_MIN_GAP, GRAVITY_PLANET_MIN_Y_DIFF, GRAVITY_PLANET_MIN_SIZE_DIFF_RATIO, GRAVITY_PLANET_R_MIN, GRAVITY_PLANET_R_MAX, GRAVITY_PLANET_X_MARGIN, GRAVITY_PLANET_Y_MIN, GRAVITY_PLANET_Y_MAX, GRAVITY_STAR_R_MIN, GRAVITY_STAR_R_MAX } from ${JSON.stringify(join(ROOT, 'shared/protocol.ts'))};`,
  ].join('\n'));
  await esbuild.build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
  return import(`${pathToFileURL(out).href}?v=${Date.now()}`);
}

/** A sprite, trimmed to its own content and downscaled, as a base64 PNG plus
 *  the aspect ratio the trim left it with. */
async function sprite(file, renderWidth) {
  const trimmed = await sharp(join(ART, file)).trim().png().toBuffer();
  const meta = await sharp(trimmed).metadata();
  const height = Math.max(1, Math.round((renderWidth * meta.height) / meta.width));
  const resized = await sharp(trimmed)
    .resize(renderWidth, height)
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();
  return { href: `data:image/png;base64,${resized.toString('base64')}`, aspect: meta.width / meta.height, bytes: resized.length };
}

/** `<image>` centred on (cx, cy) at `w` card units wide, keeping the sprite's
 *  own aspect, optionally rotated (degrees, clockwise) or flipped vertically. */
function place(sprite, cx, cy, w, { rotate = 0, flip = false } = {}) {
  const h = w / sprite.aspect;
  const x = (cx - w / 2).toFixed(2);
  const y = (cy - h / 2).toFixed(2);
  const transforms = [];
  if (rotate) transforms.push(`rotate(${rotate.toFixed(1)} ${cx.toFixed(2)} ${cy.toFixed(2)})`);
  if (flip) transforms.push(`translate(0 ${(2 * cy).toFixed(2)}) scale(1 -1)`);
  const attr = transforms.length ? ` transform="${transforms.join(' ')}"` : '';
  return `  <image x="${x}" y="${y}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" href="${sprite.href}"${attr}/>`;
}

/* ── Staleness ───────────────────────────────────────────────────────────── */

const SPRITE_FILES = ['ship-a.png', 'ship-b.png', 'planet-a.png', 'planet-b.png', 'planet-c.png', 'missile.png'];
// Normalised to LF: git checks these three text files out as CRLF on Windows
// (core.autocrlf) and LF on the Linux CI runner that deploys `dev`/`prod`, so
// hashing the raw bytes made the very same commit "current" on the machine
// that generated it and "stale" the moment CI checked it out — `og.mjs`'s
// `innerArt()` already carries this fix for the same reason.
const text = (path) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
const inputs = [
  Buffer.from(String(GENERATOR)),
  // This script's own source, which covers the posed board, the shot, the
  // framing and every line of the composition in one input. Random Game's
  // generator hashes a hand-listed set instead and relies on bumping
  // GENERATOR when the composition moves; the first change made here proved
  // how easy that is to forget — a new framing constant left the card
  // "already current" and unchanged.
  Buffer.from(text(fileURLToPath(import.meta.url))),
  // The physics itself: a retuned G or launch speed is a different curve, and
  // the card has to know that without anybody remembering to say so.
  Buffer.from(text(join(ROOT, 'shared/gravityFlight.ts'))),
  Buffer.from(text(join(ROOT, 'shared/protocol.ts'))),
];
for (const file of SPRITE_FILES) inputs.push(readFileSync(join(ART, file)));
const hash = sha(inputs);

const previous = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
const stale = previous.hash !== hash || !existsSync(OUT_SVG);

if (check) {
  if (!stale) {
    console.log('gravity-card: art/card.svg up to date');
    process.exit(0);
  }
  console.error('gravity-card: art/card.svg is stale. Run `npm run art:gravity-card`.');
  process.exit(1);
}

if (!stale) {
  console.log('gravity-card: nothing changed, art/card.svg already current');
  process.exit(0);
}

/* ── The shot ────────────────────────────────────────────────────────────── */

const physics = await gamePhysics();
await assertLegal(physics);
const bodies = physics.gravityBodies(BOARD.starRadius, BOARD.planets);
const shot = physics.simulateShot(bodies, 0, (SHOT.angleDeg * Math.PI) / 180, SHOT.strength);

/**
 * The posed shot must still be a shot that WORKS.
 *
 * `assertLegal` proves the board is one the game deals; nothing proved the same
 * of the flight, and it drifted twice — most recently to a pose absorbed by a
 * planet 0.002 inside its surface, so the card was selling a shot the game
 * swallows. A card advertising an impossible shot is worse than an ugly one, and
 * this is two lines.
 */
function assertFlight() {
  const problems = [];
  if (!shot.hit) problems.push('the posed shot does not hit — re-sweep SHOT over the board above');
  if (shot.absorbedAt) problems.push(`a planet swallowed it at ${shot.absorbedAt.x.toFixed(3)},${shot.absorbedAt.y.toFixed(3)}`);
  // A trail that barely turns is a straight line in a still picture, which is
  // the one thing this card cannot be.
  let turn = 0;
  for (let i = 2; i < shot.path.length; i++) {
    const a = Math.atan2(shot.path[i - 1].y - shot.path[i - 2].y, shot.path[i - 1].x - shot.path[i - 2].x);
    const b = Math.atan2(shot.path[i].y - shot.path[i - 1].y, shot.path[i].x - shot.path[i - 1].x);
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turn += Math.abs(d);
  }
  if (turn < 1.0) problems.push(`the trail only turns ${turn.toFixed(2)} rad — it will read as a straight line`);
  if (problems.length > 0) {
    console.error(`gravity-card: the posed shot is not one worth advertising —\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  return turn;
}
const turned = assertFlight();
const shooter = physics.shipPosition(0);
const target = physics.shipPosition(1);
const shipW = physics.GRAVITY_SHIP_WIDTH;

/* ── The camera ──────────────────────────────────────────────────────────── */

/**
 * Framed on the flight rather than on the board: the path, the planets, the
 * star and the ship being shot at. The shooter's own ship is deliberately left
 * out of the fit, so it sits low in frame and half out of it — the card is a
 * view down your own shot, not a screenshot of the whole match.
 */
function camera() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (x, y, pad = 0) => {
    minX = Math.min(minX, x - pad);
    maxX = Math.max(maxX, x + pad);
    minY = Math.min(minY, y - pad);
    maxY = Math.max(maxY, y + pad);
  };
  const first = Math.floor(FIT_FROM * (shot.path.length - 1));
  const last = Math.floor(MISSILE_AT * (shot.path.length - 1));
  for (let i = first; i <= last; i++) include(shot.path[i].x, shot.path[i].y);
  include(target.x, target.y, shipW / 2);
  // Only bodies the crop already reaches — one falling half outside the frame
  // is depth, but one dragging the whole frame open to fit it is not.
  for (const p of BOARD.planets) if (p.x > minX && p.x < maxX && p.y > minY && p.y < maxY) include(p.x, p.y, p.r);

  const margin = 0.04;
  minX -= margin;
  maxX += margin;
  minY -= margin;
  maxY += margin;

  // Grow the short side to 4:3 rather than stretching either — a squashed
  // planet is the one thing a sprite-based card cannot get away with.
  const aspect = CARD_W / CARD_H;
  let w = maxX - minX;
  let h = maxY - minY;
  if (w / h < aspect) {
    const grow = h * aspect - w;
    minX -= grow / 2;
    maxX += grow / 2;
    w = maxX - minX;
  } else {
    const grow = w / aspect - h;
    minY -= grow / 2;
    maxY += grow / 2;
    h = maxY - minY;
  }
  const scale = CARD_W / w;
  return {
    scale,
    x: (wx) => (wx - minX) * scale,
    y: (wy) => (wy - minY) * scale,
  };
}

const cam = camera();
const at = (p) => ({ x: cam.x(p.x), y: cam.y(p.y) });

/* ── Render ──────────────────────────────────────────────────────────────── */

const [shipA, shipB, planetA, planetB, planetC, missile] = await Promise.all([
  sprite('ship-a.png', 128),
  sprite('ship-b.png', 112),
  sprite('planet-a.png', 96),
  sprite('planet-b.png', 72),
  sprite('planet-c.png', 88),
  sprite('missile.png', 40),
]);
/** Indexed by `GravityPlanet.art`, exactly as `GravityCanvas` indexes its own
 *  `PLANET_ART` — the card draws each planet with the sprite the game would. */
const PLANET_SPRITES = [planetA, planetB, planetC];

/** The star, drawn rather than sprited — exactly what `GravityCanvas`'s own
 *  `drawStar` does, and for the same reason it gives: its radius changes every
 *  couple of shots, so it has never been a file. Same two gradients. */
function star() {
  const c = at({ x: 0.5, y: 0.5 });
  const r = BOARD.starRadius * cam.scale;
  return `  <circle cx="${c.x.toFixed(2)}" cy="${c.y.toFixed(2)}" r="${(r * 2).toFixed(2)}" fill="url(#gs-corona)"/>
  <circle cx="${c.x.toFixed(2)}" cy="${c.y.toFixed(2)}" r="${r.toFixed(2)}" fill="url(#gs-star)"/>`;
}

/** The flight, dashed in the game's own accent. Sampled rather than drawn point
 *  by point: 240 path points is 240 coordinate pairs of file for a curve that
 *  reads identically at a dozen. */
function trail() {
  const step = Math.max(1, Math.floor(shot.path.length / 22));
  const points = [];
  for (let i = 0; i <= Math.floor(MISSILE_AT * (shot.path.length - 1)); i += step) {
    const p = at(shot.path[i]);
    points.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
  }
  return `  <polyline points="${points.join(' ')}" fill="none" stroke="${OWN_ACCENT}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="3.2 3.2" opacity="0.9"/>`;
}

const noseIndex = Math.floor(MISSILE_AT * (shot.path.length - 1));
const nose = at(shot.path[noseIndex]);
const prev = at(shot.path[Math.max(0, noseIndex - 6)]);
// The same convention the game draws the missile with: 0 is straight up the
// screen, growing clockwise — which is also what an SVG rotate() wants.
const heading = (physics.headingBetween(prev, { x: nose.x, y: nose.y }) * 180) / Math.PI;

const shooterAt = at(shooter);
const targetAt = at(target);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_W} ${CARD_H}" width="${CARD_W}" height="${CARD_H}">
  <!--
    Gravity Shooter — hub card illustration. GENERATED, do not edit by hand:
    www/src/games/gravity-shooter/generate-card.mjs composes it from this game's
    own sprites, and the dashed curve is this game's own simulateShot flying a
    posed board. Run \`npm run art:gravity-card\` after changing either; \`npm test\`
    fails if the committed file is stale.

    Transparent: the accent tint behind it is painted by CSS, so it is both the
    placeholder before this file loads and the backdrop after.

    Style: docs/design/ui-guidelines.md §6 · mechanics: docs/design/illustrations.md
  -->
  <defs>
    <radialGradient id="gs-corona">
      <stop offset="0.3" stop-color="#FDE047" stop-opacity="0.42"/>
      <stop offset="0.5" stop-color="#F97316" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#F97316" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gs-star" cx="0.35" cy="0.35" r="0.75">
      <stop offset="0" stop-color="#FFFBEB"/>
      <stop offset="0.45" stop-color="#FDE047"/>
      <stop offset="1" stop-color="#F97316"/>
    </radialGradient>
  </defs>
${star()}
${BOARD.planets.map((p) => place(PLANET_SPRITES[p.art] ?? planetA, cam.x(p.x), cam.y(p.y), p.r * 2 * cam.scale)).join('\n')}
${trail()}
${place(shipB, targetAt.x, targetAt.y, shipW * cam.scale, { flip: true })}
${place(missile, nose.x, nose.y, 0.05 * cam.scale * 1.6, { rotate: heading })}
${place(shipA, shooterAt.x, shooterAt.y, shipW * cam.scale)}
</svg>
`;

const bytes = Buffer.byteLength(svg, 'utf8');
if (bytes > 40 * 1024) {
  console.error(`gravity-card: card.svg would be ${(bytes / 1024).toFixed(1)} KB, over the 40 KB cap`);
  process.exit(1);
}

writeFileSync(OUT_SVG, svg);
writeFileSync(MANIFEST, `${JSON.stringify({ generator: GENERATOR, hash }, null, 2)}\n`);
console.log(
  `gravity-card: card.svg regenerated (${(bytes / 1024).toFixed(1)} KB total, `
  + `${shot.path.length} path points, hit=${shot.hit}, trail turns ${turned.toFixed(2)} rad)`,
);
