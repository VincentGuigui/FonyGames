# Jump on Me

| | |
| --- | --- |
| **Slug** | `jump-on-me` (`fossils` in the code: modules, messages, storage) |
| **Catchy sentence** | *Climb, fall, turn to stone. Others will step on you* |
| **Illustration** | `www/src/games/jump-on-me/art/card.png` — a fox bouncing up a tower among players turned to stone: two with arms out, one a springboard, one all spikes |
| **Players** | 1–8 in a room, everybody on one tower |
| **Round length** | 60 s at most |
| **Inputs** | touch |
| **Accent colour** | `#D6A35C` |
| **Status** | 🚧 building — lobby, countdown, round and results work |

## 1. Pitch

One tower for every player on Earth, almost bare on Monday morning. Climb as high as you
can; where you fall, you turn to stone, in the pose you choose. The next climbers step on
you, bounce off you, or curse you.

## 2. Core loop

1. The room climbs together, each player on their own phone.
2. The avatar jumps by itself; a thumb slides it left and right.
3. **Three pose buttons are always on screen**: one tap turns the climber to stone right
   there, mid-air, for a life. Whoever falls out of sight becomes a step where their last
   jump was highest.
4. A fossil stands at once, for the whole world, and the next life starts from the foot of
   the floor: **five lives**.

Turning to stone is therefore a move, not only an ending: on a bare floor the first
climbers build their own staircase, one life at a time. A choice offered only after a fall
would leave them jumping on the ground, with nothing to fall from.

| Pose | What it is to the next climbers |
| --- | --- |
| Arms out | A step |
| Curled up | A springboard, which crumbles after 5 bounces |
| Spikes | A trap: it costs a life, and whoever it caught stands in its place as a step |

**Win condition:** the highest in the room; equal, the first there.
**Scoring:** the height reached.

### 2.1 The tower

- **Shared by all players**, a new one every Monday 00:00 UTC.
- **By floors.** A round only has time for so much height, so a tower climbed from the
  ground would stop growing within days. The first player to reach the top of a floor
  opens the next, and everybody then starts from there.
- A floor is 60 units high for a jump of 4 (11 off a springboard), and has a few ledges of
  its own: six on the ground floor, down to two, too far apart to climb without fossils.
- **A ledge is solid all round**: one goes round it to land on it. Fossils and the foot of
  a floor let climbers up through them, so nobody can wall the tower off.
- Simulated, one climber alone opens a bare floor in 12 to 16 lives, three or four rounds.
- **A fossil lasts until Monday 00:00 UTC**, unless it wears out first (the table above) or
  its floor fills up: 60 at most, past which the oldest crumbles.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `climb` | Highest one wins | baseline |

## 4. Screens

Lobby → countdown → round → results. The lobby says how high the week's tower stands. The
round is a side view of avatars on a spring (`art/coil.png`, ten drawings), squashed at each
landing then flung open, that follows the climber upwards only; the others of the room are
ghosts, and whoever is out of lives follows the highest. A signed fossil shows its maker's
avatar in stone and their name in small print. Results say how many fossils the room leaves.

## 5. Inputs & sensors

Touch: slide anywhere to steer, tap a pose. No permission, no fallback needed.

## 6. Networking

Each phone simulates its own climber. The tower is stored once for all rooms,
one per week, as [Waterworld](waterworld.md) §6.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `fossil-map` | both ways | `{chart}` | How the tower stands, for the lobby |
| `fossil-look` | client → server | `{roundId, floors[]}` | The floors coming into view |
| `fossil-floors` | server → client(s) | `{floors[]}` | Those floors whole; again when they change |
| `fossil-at` | both ways | `{roundId, x, y}` | Where I am, 5 a second, relayed to the room |
| `fossil-set` | client → server | `{roundId, x, y, pose}` | I turn to stone here |
| `fossil-use` | client → server | `{roundId, floor, stone, caught}` | I bounced off it, or it caught me |
| `fossils` | server → clients | the round | Lives, heights, winner |

What other rooms change on the floors in view shows up within 6 seconds.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Fallen without choosing | Arms out |
| A pose where another fossil is | The button does nothing, and costs nothing |
| Player leaves mid-round | No fossil |
| No room left where one falls | The oldest fossil there crumbles |
| The tower is unreachable | The round is played on the bare floor and leaves nothing |

## 8. Anti-cheat

- Height gained between two `fossil-at` is checked against the jump's own limit.
- **Traps are the risk of a shared tower**: at most one fossil in five on a floor is a
  trap, and only with something safe within 1.5 units of its height. Otherwise the button
  is greyed out.

## 9. Safety

None required: no motion, no movement.

## 10. Data & privacy

As [Waterworld](waterworld.md) §10: until the week ends, each fossil's place and pose,
and its maker's avatar and name only if they chose a name themselves. No visitor id.

## 11. Accessibility

Poses differ by shape, not only colour. The jump is automatic, so one slow thumb is
enough.

## 12. Open questions

- Floor height, lives and the share of traps: to be tuned on real thumbs.
