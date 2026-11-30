import { VORTEX_V0, VORTEX_VMAX } from '../../../../shared/protocol';
import { wrapAngle, type Obstacle, type Tunnel } from '../../../../shared/vortex';
import { FLIP_COOLDOWN_MS, FLIP_MS, FLOW_MAX, ORBIT_MAX, fresh, startAngle, step, type Input, type Pod } from './game';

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
const input = (over: Partial<Input> = {}): Input => ({ control: 'drag', down: null, drag: 0, jump: false, rivals: [], leader: 0, ...over });

/** Fly for `ms`, at 60 frames a second, from `start` ms. */
function fly(t: Tunnel, pod: Pod, ms: number, over: Partial<Input> | ((at: number) => Partial<Input>) = {}, start = 0) {
  let p = pod;
  const seen = { ring: 0, orb: 0, hits: 0, landed: 0 };
  for (let at = start; at < start + ms; at += 1000 / 60) {
    const r = step(t, p, input(typeof over === 'function' ? over(at) : over), 1 / 60, at + 1000 / 60);
    p = r.pod;
    seen.ring += r.events.ring;
    seen.orb += r.events.orb;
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

console.log('\nrings and Flow (§2.3)');
const rings = tunnel(Array.from({ length: 14 }, (_, i) => ob('ring', 60 + i * 15)));
const strung = fly(rings, fresh(), 10_000);
check('rings on its line are collected', strung.seen.ring === 14, strung.seen);
check(`Flow fills, up to ${FLOW_MAX}`, strung.p.flow === FLOW_MAX && strung.p.bestFlow === FLOW_MAX);
const missed = fly(rings, fresh(Math.PI), 10_000);
check('rings across the tunnel are not', missed.seen.ring === 0);
check('a full Flow bar is faster than none', fly(empty, { ...strung.p, s: 0 }, 3000, {}, 20_000).p.v > cruise.v * 1.1);

console.log('\nhits (§2.3)');
const fin = tunnel([ob('fin', 200)]);
const before = fly(fin, fresh(), 4000).p;
const after = fly(fin, before, 2000, {}, 4000);
check('a fin on its line is hit', after.seen.hits === 1);
check('the hit costs speed and empties Flow', after.p.v < before.v && after.p.flow === 0);
check('and it never stops', after.p.v > 0 && after.p.s > before.s);
const dodged = fly(fin, fresh(1.5), 6000);
check('a fin elsewhere is not', dodged.seen.hits === 0);

console.log('\norbit (§2.1)');
const dragged = fly(empty, fresh(), 1000, { drag: 1 });
check('drag orbits, no faster than its limit', Math.abs(wrapAngle(dragged.p.theta - ORBIT_MAX)) < 0.1, dragged.p.theta);
const steered = fly(empty, fresh(), 1000, { control: 'steer', down: 1.2 });
check('steer: the pod slides round to the wall that is down', Math.abs(steered.p.theta - 1.2) < 0.02, steered.p.theta);
const flat = fly(empty, fresh(0.4), 1000, { control: 'steer', down: null });
check('steer, phone flat: it holds its line', Math.abs(flat.p.theta - 0.4) < 1e-9);
const twister = tunnel([], [{ s0: 0, s1: 3000, rate: 1.5 }]);
const dragging = fly(twister, fresh(), 2000, { control: 'steer', down: 0 });
check('a twister drags a steering pod off the wall that is down', dragging.p.theta > 0.1 && dragging.p.theta < 0.5, dragging.p.theta);

console.log('\njump (§2.2)');
const flip = fly(empty, fresh(0.3), FLIP_MS + 100, (at) => ({ jump: at < 20 }));
check('drag: a flip lands on the far wall', Math.abs(Math.abs(flip.p.theta - 0.3) - Math.PI) < 1e-6 && flip.seen.landed === 1, flip.p.theta);
const hop = fly(empty, fresh(0.3), FLIP_MS + 100, (at) => ({ control: 'steer', down: 1.0, jump: at < 20 }));
check('steer: a hop lands where down is', Math.abs(hop.p.theta - 1.0) < 0.05, hop.p.theta);
const block = tunnel([ob('block', 30, 0, Math.PI / 2)]);
const over = fly(block, { ...fresh(), s: 20, v: 40 }, 1000, (at) => ({ jump: at < 20 }));
check('in the air, a wall is cleared', over.seen.hits === 0);
const into = fly(block, { ...fresh(), s: 20, v: 40 }, 1000);
check('on the wall, it is hit', into.seen.hits === 1);
const again = fly(empty, fresh(), 1000, () => ({ jump: true }));
check(`one jump per ${FLIP_COOLDOWN_MS / 1000} s`, again.seen.landed === 1);
const orbs = tunnel([ob('orb', 32)]);
const caught = fly(orbs, { ...fresh(), s: 20, v: 40 }, 1000, (at) => ({ jump: at < 20 }));
check('mid-jump, an orb in the eye is caught', caught.seen.orb === 1);
check('on the wall, it is out of reach', fly(orbs, { ...fresh(), s: 20, v: 40 }, 1000).seen.orb === 0);

console.log('\nthe core');
const short = tunnel([], [], 100);
const home = fly(short, fresh(), 6000).p;
check('through the core, it is finished and stays there', home.finished && home.s === 100);
check('never faster than top speed', fly(rings, fresh(), 10_000, { leader: 2000, rivals: [] }).p.v <= VORTEX_VMAX);
check('pods start spread round the wall', new Set([0, 1, 2, 3].map((i) => startAngle(i, 4).toFixed(2))).size === 4 && startAngle(0, 1) === 0);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall ${checks} passed`);
