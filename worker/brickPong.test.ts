import { PONG_BRICKS_PER_BONUS, PONG_CAP_MS, PONG_COUNTDOWN_MS, PONG_EFFECT_MS, PONG_LIVES, PONG_SPECIAL_MIN_GAP_MS, type PongBall, type ServerMessage } from '../shared/protocol';
import { FIELD_W, cleanBall, drawKind, mirror, targetOf } from '../shared/brickPong';
import { onBricks, onMiss, onPass, onPlayerGone, onSpecial, startBrickPong, tick, type BrickPong, type Ctx } from './brickPong';

/** Brick Pong's referee and shared rules. Spec: docs/specs/games/brick-pong.md §2, §6–§8 */

let failures = 0;
let checks = 0;
function check(label: string, cond: boolean, extra?: unknown): void {
  checks++;
  if (cond) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

const A = 'p-a';
const B = 'p-b';

function harness(randoms: number[] = [0.1]) {
  let clock = 5_000_000;
  let seq = 0;
  let r = 0;
  let stored: BrickPong | null = null;
  const sent: ServerMessage[] = [];
  const ctx: Ctx = {
    now: () => clock,
    nextSeq: () => ++seq,
    broadcast: (m) => void sent.push(m),
    load: async () => (stored ? (JSON.parse(JSON.stringify(stored)) as BrickPong) : null),
    save: async (s) => {
      stored = JSON.parse(JSON.stringify(s)) as BrickPong;
    },
    setAlarm: async () => {},
    random: () => randoms[r++ % randoms.length] as number,
  };
  return { ctx, sent, advance: (ms: number) => void (clock += ms), state: () => stored as BrickPong, now: () => clock };
}

async function playing(randoms?: number[]) {
  const h = harness(randoms);
  await startBrickPong(h.ctx, 1, [A, B]);
  h.advance(PONG_COUNTDOWN_MS);
  return h;
}

console.log('\nshared rules (§2, §6)');
const ball: PongBall = { id: 'a1', x: 0.2, vx: 0.3, vy: -0.4, owner: A, silver: false, rocket: false };
const across = mirror(ball, 0.2);
check('a ball crossing the net comes in mirrored: my left is their right, going down their screen', Math.abs(across.x - (FIELD_W - 0.2)) < 1e-9 && across.vx === -0.3 && across.vy === 0.4);
check('a clean ball is kept', JSON.stringify(cleanBall(across, [A, B])) === JSON.stringify(across));
check('junk is not a ball', cleanBall({ x: 'a' }, [A, B]) === null && cleanBall({ ...across, owner: 'stranger' }, [A, B]) === null);
const wild = cleanBall({ ...across, x: 5, vx: 50, vy: -50 }, [A, B]);
check('a wild one is clamped: in the field, moving down, not too fast', wild !== null && wild.x === 1 && wild.vy > 0 && Math.hypot(wild.vx, wild.vy) <= 2 + 1e-9);
check('every kind comes up', new Set([0, 0.2, 0.4, 0.55, 0.7, 0.9, 0.999].map(drawKind)).size === 6);
check('the reduced bar lands on the other player, the rest on the earner', targetOf('narrow', A, B) === B && targetOf('multi', A, B) === A && targetOf('wall', A, B) === A);

console.log('\nstarting (§2)');
const h0 = harness();
check('two players start; one only in solo', !(await startBrickPong(h0.ctx, 1, [A])) && (await startBrickPong(h0.ctx, 1, [A], true)) && h0.state().solo);
const h = await playing();
check(`${PONG_LIVES} lives each`, h.state().players[A]?.lives === PONG_LIVES && h.state().players[B]?.lives === PONG_LIVES);

console.log('\na ball across (§6)');
h.sent.length = 0;
await onPass(h.ctx, A, 1, across);
const relayed = h.sent[0];
check('a ball leaving A is handed to B', relayed?.t === 'brick-pong-ball' && relayed.d.to === B && relayed.d.ball.id === 'a1');
h.sent.length = 0;
await onPass(h.ctx, A, 1, { x: 'junk' });
await onPass(h.ctx, 'stranger', 1, across);
await onPass(h.ctx, A, 9, across);
check('junk, a stranger and a stale round are not relayed', h.sent.length === 0);

console.log('\nbricks and draws (§2.2)');
const d = await playing([0.1]);
await onBricks(d.ctx, B, 1, A, PONG_BRICKS_PER_BONUS - 1);
check('six bricks, no draw yet', d.state().draws.length === 0 && d.state().players[A]?.bricks === PONG_BRICKS_PER_BONUS - 1);
await onBricks(d.ctx, B, 1, A, 2);
check('the seventh draws, credited to the ball owner whichever phone saw it', d.state().draws.length === 1 && d.state().draws[0]?.from === A && d.state().players[A]?.bricks === 1);
await onBricks(d.ctx, A, 1, A, 14);
check('fourteen at once are two draws', d.state().draws.length === 3);
await onBricks(d.ctx, A, 1, A, 999);
await onBricks(d.ctx, A, 1, 'stranger', 3);
await onBricks(d.ctx, A, 1, A, 1.5);
check('absurd counts and strangers are ignored', d.state().draws.length === 3 && d.state().players[A]?.bricks === 1);
const narrow = await playing([0.45]);
await onBricks(narrow.ctx, A, 1, A, PONG_BRICKS_PER_BONUS);
check('a reduced bar shrinks the other player for 5 s', narrow.state().draws[0]?.kind === 'narrow' && narrow.state().draws[0]?.to === B && narrow.state().players[B]?.narrowUntil === narrow.now() + PONG_EFFECT_MS);
const wall = await playing([0.55, 0.1]);
await onBricks(wall.ctx, A, 1, A, PONG_BRICKS_PER_BONUS);
check('a wall stands behind the earner', wall.state().players[A]?.wallUntil === wall.now() + PONG_EFFECT_MS);
await onMiss(wall.ctx, A, 1);
check('nothing gets past it', wall.state().players[A]?.lives === PONG_LIVES);
await onBricks(wall.ctx, A, 1, A, PONG_BRICKS_PER_BONUS);
check('until the earner draws again', wall.state().players[A]?.wallUntil === 0 && wall.state().draws[1]?.kind === 'multi');

console.log('\nbonus bricks (§2.3)');
const sp = await playing();
await onSpecial(sp.ctx, A, 1, B);
check('a bonus brick draws for the ball owner at once', sp.state().draws.length === 1 && sp.state().draws[0]?.from === B);
sp.advance(PONG_SPECIAL_MIN_GAP_MS - 1);
await onSpecial(sp.ctx, A, 1, B);
check(`no more than once every ${PONG_SPECIAL_MIN_GAP_MS / 1000} s per player`, sp.state().draws.length === 1);
sp.advance(1);
await onSpecial(sp.ctx, A, 1, B);
check('then again', sp.state().draws.length === 2);

console.log('\nlives and the end (§2)');
const m = await playing();
for (let i = 0; i < PONG_LIVES - 1; i++) await onMiss(m.ctx, B, 1);
check('a ball past the paddle costs a life', m.state().players[B]?.lives === 1 && m.state().phase === 'playing');
await onMiss(m.ctx, B, 1);
check('at 0 the other player wins', m.state().phase === 'done' && m.state().winner === A);
const early = harness();
await startBrickPong(early.ctx, 1, [A, B]);
await onMiss(early.ctx, A, 1);
check('nothing is lost during the countdown', early.state().players[A]?.lives === PONG_LIVES);
const cap = await playing();
await onMiss(cap.ctx, A, 1);
cap.advance(PONG_CAP_MS);
await tick(cap.ctx);
check('at the cap, more lives wins', cap.state().phase === 'done' && cap.state().winner === B);
const level = await playing();
level.advance(PONG_CAP_MS);
await tick(level.ctx);
check('level at the cap is a draw', level.state().phase === 'done' && level.state().winner === null);
const gone = await playing();
await onPlayerGone(gone.ctx, A);
check('a player who leaves hands the game to the other', gone.state().phase === 'done' && gone.state().winner === B);

if (failures > 0) throw new Error(`${failures} of ${checks} check(s) failed`);
console.log(`\nall passed (${checks} checks)`);
