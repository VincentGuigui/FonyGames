/**
 * Point the built pages' link previews at the site they are deployed to.
 * Spec: docs/specs/seo.md §3
 *
 * The committed heads name prod. A game not there yet has neither page nor picture on
 * prod, so its dev link would preview as nothing. The canonical link stays on prod.
 *
 * Runs after `build:ssr`, which moves the hub to `_hub/page.html`. Without `FONY_ENV`,
 * on a local build, nothing changes.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = join(process.cwd(), 'dist');
const { environments } = JSON.parse(readFileSync(join(process.cwd(), 'shared/hosts.json'), 'utf8'));

function fail(message) {
  console.error(`previews: ${message}`);
  process.exit(1);
}

const env = process.env.FONY_ENV ?? '';
if (env === '') {
  console.log('previews: no FONY_ENV, left as committed — local build.');
  process.exit(0);
}
if (!environments[env]) fail(`FONY_ENV="${env}" is not in shared/hosts.json`);

const origin = `https://${environments[env].site}`;
const known = Object.values(environments).map((e) => `https://${e.site}`);
const pages = readdirSync(DIST)
  .filter((name) => name !== 'ops-placeholder' && existsSync(join(DIST, name, 'index.html')))
  .map((name) => join(DIST, name, 'index.html'));

for (const file of [join(DIST, '_hub/page.html'), ...pages]) {
  let html = readFileSync(file, 'utf8');
  for (const property of ['og:url', 'og:image']) {
    const tag = new RegExp(`(<meta property="${property}" content=")(https://[^/"]+)(/[^"]*")`);
    const [, , from, path] = tag.exec(html) ?? fail(`${file} has no absolute ${property}`);
    if (!known.includes(from)) fail(`${file}: ${property} is on ${from}`);
    if (property === 'og:image' && !existsSync(join(DIST, path.slice(0, -1)))) fail(`${file}: no picture at ${path}`);
    html = html.replace(tag, `$1${origin}$3`);
  }
  writeFileSync(file, html);
}
console.log(`previews: ${pages.length + 1} pages point at ${origin}`);
