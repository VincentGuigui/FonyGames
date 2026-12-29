import { renderToString } from 'preact-render-to-string';
import { AVATARS } from '../../../shared/names';
import { avatarUrl, avatarsIn } from './avatarArt';
import { Avatars } from './ui/Avatars';

/** Every avatar has its picture, and only avatars do. Rule: docs/design/illustrations.md §4 */

let failures = 0;
let checks = 0;
function check(what: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${ok || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}

check('every avatar has a picture of its own', new Set(AVATARS.map(avatarUrl)).size === AVATARS.length && AVATARS.every(avatarUrl));
check('with a size, which a canvas needs', AVATARS.every((a) => /<svg [^>]*viewBox="0 0 128 128" width="128" height="128">/.test(decodeURIComponent(avatarUrl(a) ?? ''))));
check('a text loses nothing', avatarsIn('🦩 Bob vs 🤖 Zoé 🐳').map((p) => p.text).join('') === '🦩 Bob vs 🤖 Zoé 🐳');
check('words are left as they are', renderToString(<Avatars text="🤖 Bob" />) === '🤖 Bob');
check('an avatar alone is one picture', /^<img class="avatar" src="[^"]*" alt="🦩"[^>]*>$/.test(renderToString(<Avatars text="🦩" />)), renderToString(<Avatars text="🦩" />));
check('with its name, in one box', /^<span><img class="avatar" src="[^"]*" alt="🦩"[^>]*> Bob<\/span>$/.test(renderToString(<Avatars text="🦩 Bob" />)));

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
