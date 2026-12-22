import { seatColours } from './colours';

/** Core Breaker's seat colours. Module: colours.ts · spec §4 */

let failures = 0;
let checks = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  checks++;
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`, detail === undefined ? '' : JSON.stringify(detail));
  }
}

const hue = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return Math.round((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
};

console.log('\nseat colours (§4)');
const one = seatColours(['#3b82f6'], ['#ff0000']);
check('a player takes their avatar\'s colour', one[0] === '#3b82f6', one);
check('no avatar colour: the seat\'s own', seatColours([null], ['#ff6b00'])[0] === '#ff6b00');
const two = seatColours(['#3b82f6', '#3b82f6'], ['#ff0000', '#00ff00']);
const d = Math.abs(hue(two[0]!) - hue(two[1]!));
check('the same colour twice: the second turns a little round the wheel', two[0] !== two[1] && d > 10 && d < 60, two);
const eight = seatColours(Array.from({ length: 8 }, () => '#3b82f6'), ['#ff0000']);
check('even eight alike all come out different', new Set(eight).size === 8, eight);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
