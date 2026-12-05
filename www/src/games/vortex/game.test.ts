import { VORTEX_V0, VORTEX_VMAX } from '../../../../shared/protocol';
import { wrapAngle, type Obstacle, type Tunnel } from '../../../../shared/vortex';
import { BOOST_MS, CHARGE_RINGS, FOLLOW_MAX, JUMP_MS, ORBIT_MAX, RING_BONUS, boostReady, depthOf, fresh, jumpReady, rushOf, startAngle, step, type Input, type Pod } from './game';
import { DOUBLE_TAP_MS, noTaps, onTap, onWait } from './taps';

/** One phone's pod. Module: vortex/game.ts · spec §2 */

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

const ob = (kind: Obstacle['kind'], s: number, theta = 0, span = 0): Obstacle => ({ kind, s, theta, span, phase: 0 });
const tunnel = (obstacles: Obstacle[], twisters: Tunnel['twisters'] = [], length = 3000): Tunnel => ({ length, obstacles, twisters });
const input = (over: Partial<Input> = {}): Input => ({ control: 'drag', down: null, drag: 0, aim: null, jump: false, boost: false, rivals: [], leader: 0, ...over });

/** Fly for `ms`, at 60 frames a second, from `start` ms. */
function fly(t: Tunnel, pod: Pod, ms: number, over: Partial<Input> | ((at: number) => Partial<Input>) = {}, start = 0) {
  let p = pod;
  const seen = { ring: 0, hits: 0, landed: 0, boosted: 0, jumped: 0 };
  for (let at = start; at < start + ms; at += 1000 / 60) {
    const r = step(t, p, input(typeof over === 'function' ? over(at) : over), 1 / 60, at + 1000 / 60);
    p = r.pod;
    seen.ring += r.events.ring;
    seen.boosted += r.events.boosted ? 1 : 0;
    seen.jumped += r.events.jumped ? 1 : 0;
    seen.hits += r.events.hit ? 1 : 0;
    seen.landed += r.events.landed ? 1 : 0;
  }
  return { p, seen };
}

console.log('\nspeed (§2.3)');
const empty = tunnel([]);
const cruise = fly(empty, fresh(), 6000).p;
check(`it reaches cruise on its own (${cruise.v.toFixed(1)} m/s)`, Math.abs(cruise.v - VORTEX_V0) < 1);
const pulled = fly(empty, fresh(), 6000, { leader: 400 }).p;
check('far behind the leader, the vortex pulls it a little faster', pulled.v > cruise.v * 1.08 && pulled.v < cruise.v * 1.11);
const slip = fly(empty, fresh(), 6000, (at) => ({ rivals: [{ s: (VORTEX_V0 * at) / 1000 + 10, theta: 0.1 }] })).p;
check('tucked in behind a rival, the slipstream pushes', slip.v > cruise.v * 1.05);
const wide = fly(empty, fresh(), 6000, (at) => ({ rivals: [{ s: (VORTEX_V0 * at) / 1000 + 10, theta: 2 }] })).p;
check('off to one side, it does not', Math.abs(wide.v - cruise.v) < 0.5);

console.log('\nrings (§2.3)');
const rings = (n: number, gap = 15) => tunnel(Array.from({ length: n }, (_, i) => ob('ring', 60 + i * gap)));
const four = fly(rings(4), fresh(), 6000).p;
check('each ring touched is +5 % speed', four.streak === 4 && Math.abs(four.v / VORTEX_V0 - (1 + 4 * RING_BONUS)) < 0.03, four.v / VORTEX_V0);
const many = fly(rings(30, 12), fresh(), 14_000).p;
check('and no more than +50 %', many.v / VORTEX_V0 < 1.52 && many.v / VORTEX_V0 > 1.45, many.v / VORTEX_V0);
check('rings across the tunnel are not touched', fly(rings(14), fresh(Math.PI), 10_000).seen.ring === 0);

console.log('\nrings explode when touched');
const touched = fly(rings(3), fresh(), 5000);
check('the rings touched are reported, in order, with their place', touched.seen.ring === 3);
const rep = step(tunnel([ob('ring', 5), ob('fin', 6)]), { ...fresh(), v: 40 }, input(), 0.5, 500).events;
check('and only those: a fin is a hit, not a ring', rep.touched.length === 1 && rep.touched[0]?.kind === 'ring' && rep.hit);
check('in the eye, none are touched', step(tunnel([ob('ring', 5)]), { ...fresh(), v: 40, jump: { at: 0 } }, input(), 0.5, 500).events.touched.length === 0);

console.log('\nhits (§2.3)');
const fin = tunnel([ob('fin', 200)]);
const before = fly(fin, fresh(), 4000).p;
const after = fly(fin, before, 2000, {}, 4000);
check('a fin on its line is hit', after.seen.hits === 1);
check('the hit costs speed', after.p.v < before.v && after.p.s > before.s);
const slowed = fly(fin, fresh(), 5000, {}).p;
check('and the speed comes back after it, to what it was', Math.abs(fly(fin, fresh(), 12_000, {}).p.v - slowed.v) < 1.5 && Math.abs(fly(fin, fresh(), 12_000, {}).p.v - VORTEX_V0) < 1.5, fly(fin, fresh(), 12_000, {}).p.v);
const keeps = fly(tunnel([...rings(5).obstacles, ob('fin', 300)]), fresh(), 20_000).p;
check('ring bonus survives a hit: ten seconds on it is back to the speed the rings earned', keeps.streak === 5 && Math.abs(keeps.v / VORTEX_V0 - 1.25) < 0.04, [keeps.streak, keeps.v / VORTEX_V0]);
check('a fin elsewhere is not hit', fly(fin, fresh(1.5), 6000).seen.hits === 0);

console.log('\norbit (§2.1)');
const dragged = fly(empty, fresh(), 1000, { drag: 1 });
check('drag orbits, no faster than its limit', Math.abs(wrapAngle(dragged.p.theta - ORBIT_MAX)) < 0.1, dragged.p.theta);
const steered = fly(empty, fresh(), 1000, { control: 'steer', down: 1.2 });
check('steer: the pod slides round to the wall that is down', Math.abs(steered.p.theta - 1.2) < 0.02, steered.p.theta);
check('steer, phone flat: it holds its line', Math.abs(fly(empty, fresh(0.4), 1000, { control: 'steer', down: null }).p.theta - 0.4) < 1e-9);
const twister = tunnel([], [{ s0: 0, s1: 3000, rate: 1.5 }]);
const dragging = fly(twister, fresh(), 2000, { control: 'steer', down: 0 });
check('a twister drags a steering pod off the wall that is down', dragging.p.theta > 0.1 && dragging.p.theta < 0.5, dragging.p.theta);

console.log('\nthe mouse');
const chased = fly(empty, fresh(), 200, { control: 'mouse', aim: 2 });
check('the pod chases the pointer along its circle, at no more than its top turn rate', chased.p.theta > 0.2 && chased.p.theta <= FOLLOW_MAX * (13 / 60) + 1e-6, chased.p.theta);
const caught = fly(empty, fresh(), 2000, { control: 'mouse', aim: 2 });
check('and gets there', Math.abs(caught.p.theta - 2) < 1e-6);
const back = fly(empty, fresh(3), 2000, { control: 'mouse', aim: -3 });
check('the short way round, across the top', Math.abs(Math.abs(wrapAngle(back.p.theta - -3)) ) < 1e-6 && back.p.theta !== 3);
check('before the pointer has moved, it holds its line', Math.abs(fly(empty, fresh(0.4), 500, { control: 'mouse', aim: null }).p.theta - 0.4) < 1e-9);
const mouseHop = fly(empty, { ...fresh(0.3), charge: CHARGE_RINGS }, JUMP_MS + 200, (at) => ({ control: 'mouse', aim: 1.0, jump: at < 20 }));
check('after a jump it comes down where the pointer is', Math.abs(mouseHop.p.theta - 1.0) < 1e-6, mouseHop.p.theta);

console.log('\nthe two bonuses (§2.2)');
const full = (over: Partial<Pod>): Pod => ({ ...fresh(0.3), ...over });
check(`not ready before ${CHARGE_RINGS} rings`, !jumpReady(full({ charge: CHARGE_RINGS - 1 })) && !boostReady(full({ charge: CHARGE_RINGS - 1 }), 0));
check('both ready once the rings are in', jumpReady(full({ charge: CHARGE_RINGS })) && boostReady(full({ charge: CHARGE_RINGS }), 0));
const early = fly(empty, full({ charge: CHARGE_RINGS - 1 }), 500, { jump: true, boost: true });
check('asked for too early, nothing happens', early.seen.jumped === 0 && early.seen.boosted === 0);
const filled = fly(rings(CHARGE_RINGS + 5, 12), fresh(), 12_000).p;
check(`${CHARGE_RINGS} rings charge both, and no more`, filled.charge === CHARGE_RINGS);
const spentBoth = fly(empty, full({ charge: CHARGE_RINGS }), 400, (at) => ({ boost: at < 20, jump: at > 200 && at < 240 }));
check('spending one empties both: a boost leaves no jump', spentBoth.seen.boosted === 1 && spentBoth.seen.jumped === 0 && spentBoth.p.charge === 0);
const jumped = fly(empty, full({ charge: CHARGE_RINGS }), JUMP_MS + 200, (at) => ({ jump: at < 20 }));
check('a jump spends its charge and lands after 3 s', jumped.seen.jumped === 1 && jumped.p.charge === 0 && jumped.seen.landed === 1 && jumped.p.jump === null, jumped.p);
check('with nothing to turn it, it lands where it left', Math.abs(jumped.p.theta - 0.3) < 1e-9, jumped.p.theta);
const turning = fly(empty, full({ charge: CHARGE_RINGS }), JUMP_MS / 2, (at) => ({ control: 'steer', down: 1.0, jump: at < 20 }));
check('in the eye it keeps turning with the controls, so the ship still rotates', turning.p.jump !== null && Math.abs(turning.p.theta - 1.0) < 0.05, turning.p.theta);
const dragTurn = fly(empty, full({ charge: CHARGE_RINGS }), 1000, (at) => ({ jump: at < 20, drag: at > 100 ? 0.02 : 0 }));
check('and in Drag too', dragTurn.p.jump !== null && Math.abs(wrapAngle(dragTurn.p.theta - 0.3)) > 0.2, dragTurn.p.theta);
check('and with the mouse', Math.abs(fly(empty, full({ charge: CHARGE_RINGS }), JUMP_MS / 2, (at) => ({ control: 'mouse', aim: 2, jump: at < 20 })).p.theta - 2) < 1e-6);
const hop = fly(empty, full({ charge: CHARGE_RINGS }), JUMP_MS + 200, (at) => ({ control: 'steer', down: 1.0, jump: at < 20 }));
check('steer: it comes down on the wall that is down', Math.abs(hop.p.theta - 1.0) < 0.05, hop.p.theta);
const block = tunnel([ob('block', 40, 0, Math.PI / 2), ob('block', 90, 0.2, Math.PI / 2)]);
const over = fly(block, { ...full({ charge: CHARGE_RINGS }), theta: 0, s: 20, v: 40 }, 3000, (at) => ({ jump: at < 20 }));
check('in the eye, the walls are cleared', over.seen.hits === 0);
check('on the wall, they are hit', fly(block, { ...fresh(), s: 20, v: 40 }, 3000).seen.hits >= 1);
const ringsInAir = fly(rings(6, 20), full({ charge: CHARGE_RINGS, s: 50 }), 2500, (at) => ({ jump: at < 20 }));
check('rings are not touched in the air', ringsInAir.seen.ring === 0);
check('depth: out to the eye, a long hold, and back', depthOf(0) === 0 && depthOf(0.5) === 1 && depthOf(1) === 0 && depthOf(0.075) === 0.5);

const boosted = fly(empty, full({ charge: CHARGE_RINGS }), BOOST_MS - 300, (at) => ({ boost: at < 20 }));
check('a boost spends its charge and doubles the speed', boosted.seen.boosted === 1 && boosted.p.charge === 0 && boosted.p.v > VORTEX_V0 * 1.85 && boosted.p.v <= VORTEX_V0 * 2.05, boosted.p.v);
const spent = fly(empty, full({ charge: CHARGE_RINGS }), BOOST_MS + 3500, (at) => ({ boost: at < 20 }));
check('after 3 s it is over, and the pod is back to normal', Math.abs(spent.p.v - VORTEX_V0) < 1.5, spent.p.v);
check('a boost cannot be re-fired while it runs', fly(empty, full({ charge: CHARGE_RINGS }), 500, () => ({ boost: true })).seen.boosted === 1);

console.log('\ntaps: double is the jump, single is the boost');
let st = noTaps;
let r = onTap(st, 1000, true, true);
check('both ready: the first tap waits', r.action === null && r.state.at === 1000);
r = onTap(r.state, 1000 + DOUBLE_TAP_MS - 10, true, true);
check('a second tap in time is the jump', r.action === 'jump' && r.state.at === null);
r = onTap(noTaps, 1000, true, true);
const w = onWait(r.state, 1000 + DOUBLE_TAP_MS + 1, true);
check('no second tap: it was a boost', w.action === 'boost' && w.state.at === null);
check('not before the wait is over', onWait(r.state, 1000 + DOUBLE_TAP_MS - 1, true).action === null);
check('only the boost ready: a tap boosts at once', onTap(noTaps, 0, false, true).action === 'boost');
r = onTap(noTaps, 0, true, false);
check('only the jump ready: a tap waits, and alone does nothing', r.action === null && onWait(r.state, DOUBLE_TAP_MS + 1, false).action === null);
check('only the jump ready: a double tap flies', onTap(r.state, 100, true, false).action === 'jump');
check('nothing ready: nothing happens', onTap(noTaps, 0, false, false).action === null);
r = onTap(onTap(noTaps, 0, true, true).state, DOUBLE_TAP_MS + 50, true, true);
check('a second tap too late starts a new wait', r.action === null && r.state.at === DOUBLE_TAP_MS + 50);

console.log('\nthe rush: pull-back and shake near top speed');
check('none up to 1.5× normal speed', rushOf(0) === 0 && rushOf(VORTEX_V0) === 0 && rushOf(VORTEX_V0 * 1.5) === 0);
check('full at 2×, and no more beyond it', rushOf(VORTEX_V0 * 2) === 1 && rushOf(VORTEX_V0 * 3) === 1);
check('rising in between', Math.abs(rushOf(VORTEX_V0 * 1.75) - 0.5) < 1e-9);
check('a boost brings it on, the ring bonus alone does not', fly(empty, { ...fresh(), charge: CHARGE_RINGS }, 2500, (at) => ({ boost: at < 20 })).p.v / VORTEX_V0 > 1.9 && rushOf(many.v) === 0);

console.log('\nthe core');
const short = tunnel([], [], 100);
const home = fly(short, fresh(), 6000).p;
check('through the core, it is finished and stays there', home.finished && home.s === 100);
check('never faster than top speed', fly(rings(30, 12), { ...fresh(), charge: CHARGE_RINGS }, 12_000, () => ({ leader: 2000, boost: true })).p.v <= VORTEX_VMAX);
check('pods start spread round the wall', new Set([0, 1, 2, 3].map((i) => startAngle(i, 4).toFixed(2))).size === 4 && startAngle(0, 1) === 0);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall ${checks} passed`);
