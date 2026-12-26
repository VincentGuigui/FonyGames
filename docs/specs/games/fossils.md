# Fossils

| | |
| --- | --- |
| **Slug** | `fossils` |
| **Catchy sentence** | *Climb, fall, turn to stone. Others will step on you* |
| **Illustration** | `www/src/games/fossils/art/card.svg` — a climber leaping up a tower of petrified avatars, each in a different pose |
| **Players** | 1–8 in a room, everybody on one tower |
| **Round length** | 45–60 s |
| **Inputs** | touch |
| **Accent colour** | `#D6A35C` |
| **Status** | 📝 draft — awaiting approval |

## 1. Pitch

One tower for every player on Earth, almost bare on Monday morning. Climb as high as you
can; where you fall, you turn to stone, in the pose you choose. The next climbers step on
you, bounce off you, or curse you.

## 2. Core loop

1. The room climbs together, each player on their own phone.
2. The avatar jumps by itself; a thumb slides it left and right.
3. Falling, one has two seconds to **choose a pose**, and sets into the wall.
4. The fossils of a round stand for everyone from the next round on.

| Pose | What it is to the next climbers |
| --- | --- |
| Arms out | A step |
| Curled up | A springboard |
| Spikes | A trap, which crumbles after catching one climber |

**Win condition:** the highest in the room.
**Scoring:** the height reached.

### 2.1 The tower

- **Shared by all players**, a new one every Monday 00:00 UTC.
- **By floors.** A round only has time for so much height, so a tower climbed from the
  ground would stop growing within days. The first player to reach the top of a floor
  opens the next, and everybody then starts from there.
- Each floor has a few steps of its own, too far apart to climb without fossils.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `climb` | Highest one wins | baseline |

## 4. Screens

Lobby → countdown → round → pose → results. The round is a side view that follows the
climber; the others of the room are ghosts. Results show the floor with the room's new
fossils lit.

## 5. Inputs & sensors

Touch: slide to steer. No permission, no fallback needed.

## 6. Networking

Each phone simulates its own climber. The tower is a Durable Object shared by all rooms,
one per week, on the same footing as [Waterworld](waterworld.md) §6.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `fossil-floor` | server → clients | `{floor, stones[]}` | The floor as it stands, sent before the round |
| `fossil-at` | client → server | `{roundId, x, y}` | Where I am, 5 a second, relayed to the room |
| `fossil-set` | client → server | `{roundId, x, y, pose}` | I turn to stone here |

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| No pose chosen in time | Arms out |
| Player leaves mid-round | No fossil |
| No room left where one falls | The oldest fossil there crumbles |
| The tower is unreachable | The round is played on the bare floor and leaves nothing |

## 8. Anti-cheat

- Height gained between two `fossil-at` is checked against the jump's own limit.
- **Traps are the risk of a shared tower**: at most one fossil in five on a floor is a
  trap, past which the pose is not offered, and a way up always stays free of them.

## 9. Safety

None required: no motion, no movement.

## 10. Data & privacy

Outlives the room until the week ends: each fossil's place, pose and avatar. No nickname,
no visitor id. The hub's privacy line has to say so.

## 11. Accessibility

Poses differ by shape, not only colour. The jump is automatic, so one slow thumb is
enough.

## 12. Open questions

- Floor height, jump height and the share of traps: to be simulated before any build.
- Same new Durable Object class as Waterworld: the first of the two built pays for it.
