import { TALE_ATTACKS_BUDGET_MS, TALE_ATTACK_MIN_MS, TALE_ATTACK_MS } from './protocol';
import { HEROES, attackMs, beats, leaders, outAfter, revealLength, scoreTurn } from './taleClash';

/** Tale Clash's rules. Module: shared/taleClash.ts · spec §2 */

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

console.log('\nthe pentacle (§2.1)');
check('each hero beats exactly two and loses to two', HEROES.every((a) => HEROES.filter((b) => beats(a, b)).length === 2 && HEROES.filter((b) => beats(b, a)).length === 2));
check('no hero beats itself, and no pair beats both ways', HEROES.every((a) => !beats(a, a) && HEROES.every((b) => !(beats(a, b) && beats(b, a)))));
check('the fairy lulls the dragon and undoes the wizard', beats('fairy', 'dragon') && beats('fairy', 'wizard'));
check('the troll flattens the fairy, the knight traps her', beats('troll', 'fairy') && beats('knight', 'fairy'));
check('the knight slays the dragon, the wizard toads the knight', beats('knight', 'dragon') && beats('wizard', 'knight'));

console.log('\nscoring a turn (§2)');
const one = scoreTurn({ a: 'fairy', b: 'dragon', c: 'dragon', d: 'troll' });
check('a point for every player beaten', one.gained['a'] === 2 && one.gained['d'] === 1 && one.gained['b'] === 1 && one.gained['c'] === 1, one.gained);
check('every attack is one player beating another, played round the star', JSON.stringify(one.attacks) === JSON.stringify([
  { winner: 'a', loser: 'b', hero: 'fairy', victim: 'dragon' },
  { winner: 'a', loser: 'c', hero: 'fairy', victim: 'dragon' },
  { winner: 'b', loser: 'd', hero: 'dragon', victim: 'troll' },
  { winner: 'c', loser: 'd', hero: 'dragon', victim: 'troll' },
  { winner: 'd', loser: 'a', hero: 'troll', victim: 'fairy' },
]), one.attacks);
const same = scoreTurn({ a: 'dragon', b: 'dragon', c: 'dragon' });
check('everyone on one hero: nobody scores', Object.values(same.gained).every((n) => n === 0) && same.attacks.length === 0);
check('a player who did not pick is not in it', !('z' in scoreTurn({ a: 'fairy', b: 'troll' }).gained));

console.log('\nthe reveal\'s pace (§2)');
check('a few attacks each get the full time', attackMs(3) === TALE_ATTACK_MS);
check(`many share the budget, never below ${TALE_ATTACK_MIN_MS} ms each`, attackMs(20) === Math.max(TALE_ATTACK_MIN_MS, TALE_ATTACKS_BUDGET_MS / 20) && attackMs(56) === TALE_ATTACK_MIN_MS);
check('a reveal with no attack still shows the turn', revealLength(0) > 0 && revealLength(4) > 4 * TALE_ATTACK_MS);

console.log('\nsurvival and ties (§3, §2)');
check('the fewest beaten are out', outAfter({ a: 2, b: 0, c: 1, d: 0 }, ['a', 'b', 'c', 'd']).join() === 'b,d');
check('nobody when everyone beat as many', outAfter({ a: 1, b: 1, c: 1 }, ['a', 'b', 'c']).length === 0);
check('a player with no pick counts as none beaten', outAfter({ a: 1, b: 1 }, ['a', 'b', 'c']).join() === 'c');
check('the leaders, several on a tie', leaders({ a: 3, b: 5, c: 5 }, ['a', 'b', 'c']).join() === 'b,c' && leaders({ a: 3, b: 5 }, ['a', 'b']).join() === 'b');

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
