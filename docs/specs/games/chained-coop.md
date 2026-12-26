# Chained Coop

| | |
| --- | --- |
| **Slug** | `chained-coop` |
| **Catchy sentence** | *Chained together. Get rich, or get dragged* |
| **Illustration** | `www/src/games/chained-coop/art/card.png` — a big avatar loaded with coins dragging two others along on a cable, a third one dangling off a ledge |
| **Players** | 2–8 |
| **Round length** | about 2 min, no timer |
| **Inputs** | touch |
| **Accent colour** | `#F0502E` |
| **Status** | 📝 draft — spec only, waiting for approval |

## 1. Pitch

A platform game where everybody is tied to everybody else by an elastic cable. Coins make
you rich, and heavy: the heaviest leads, the lightest get dragged, and whoever falls hangs
off their friends. Together you must reach the exit; apart you all want the coins.

## 2. Core loop

1. Players start side by side, tied **in a line**, each to the next.
2. Run and jump towards the exit, picking up coins. A coin belongs to whoever touches it.
3. Coins weigh: drag the others, hold them when they fall, or empty your pockets.
4. The round ends when everybody still in it stands on the exit.

**Win condition:** §12, open.
**Scoring:** the coins carried at the exit, shown above each avatar with a coin icon.

### 2.1 Weight and traction

One rule covers dragging, hanging and falling:

- **Weight** = 1 + coins ÷ 10. Ten coins weigh as much as a second player.
- A player on the ground pulls, or resists, with a force equal to their weight.
- When the cable is tight, the side with the greater total wins and the other slides.
- A player hanging in the air pulls down with their whole weight. Those on the ground hold
  them if together they weigh **at least as much**; otherwise they slide to the edge.

| Situation | Result |
| --- | --- |
| 0 coins against 0 coins | Nobody moves |
| 1 player with 21 coins (3.1) against 3 with none (3) | The rich one drags all three |
| 1 falls with 5 coins (1.5), 2 on the ground with none (2) | Held, and may swing back |
| 1 falls with 15 coins (2.5), 2 on the ground with none (2) | All three go, unless the faller drops 5 coins |

A fall also gives a jerk: the speed of the faller goes into the cable when it tightens, so
the others are pulled a step even when they hold.

**Weight never changes how high one jumps**, so no wealth can make the way impossible.

### 2.2 The cable

- Three cells between two neighbours at rest, stretching by **25 %** at most: past that it
  is a wall. It pulls back harder the longer it gets.
- It goes through platforms, or it would snag at every corner.
- A hanging player can swing with the stick, and climbs back with a jump when the feet or
  the cable's end reach a ledge.

### 2.3 Moving

- Run, jump (3 cells high, 4 across), and **stand on one another**: heads are solid from
  above only, so a stack is a ladder and a crowd is never a jam.
- **Springs** throw 7 cells up.
- **Moving platforms** go across, up and down, or at a slant, and carry whoever stands on
  them.
- **Spikes** bounce the player off and shake out 25 % of their coins, rounded up.
- **Pits** are gaps: one hangs in them, or falls.

### 2.4 Losing coins

Coins shaken or emptied out fly 2 or 3 cells to the left or right, at random, land on the
platforms, and belong to whoever picks them up. The player who dropped one cannot take it
back for a second. A coin that lands on nothing goes back to the nearest platform.

- **Empty** button: one coin a tap, as fast as one taps.
- **Boom** button (💥, the "start over" of the brief): lose 50 % of one's coins, rounded
  up, and reappear in the middle of the others, or on the safest platform within the
  cable's reach. It does nothing when there is no such place, and says so.

### 2.5 Bonuses

One at a time: the last one picked up replaces the one before.

| Bonus | Effect | Lasts |
| --- | --- | --- |
| 💪 Strength | 50 % bigger, and as heavy as all the others together, plus one | Until another bonus |
| 🎈 Balloon | Light, floats above the others, and can hold **one** falling player | 30 s |
| 🧲 Magnet | Coins within 5 cells come to the player | 30 s |
| 🪢 Elastic | Their cables may be twice as long | Until another bonus |

Two players with Strength cancel out: each counts the others without theirs.

### 2.6 The map

- Built from the seed, the same on every phone, and different every round.
- **The way through is laid first**: a string of platforms, each within a single player's
  jump of the last, empty-handed and with no bonus. Dangers, moving platforms, coins and
  detours are then added around it.
- **Then it is checked**: a search over the real physics must reach the exit, or another
  seed is drawn. No map that fails it is ever played.
- Rich coins and most bonuses sit off the way, some of them only within reach of a stack.
- Its length is set so that a searching player takes about 2 minutes, by simulation.
- The direction it runs in: §12, open.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | Reach the exit together, with the most coins | baseline |

## 4. Screens

Lobby → countdown → round → results.

- **Round:** the platforms from the side, drawn as an early console would: a small canvas
  of fat pixels blown up without smoothing, few flat colours, square-wave beeps. The view
  follows one's own avatar. Above each avatar, their coins; at the edges, an arrow to
  the exit.
- **Bottom of the screen:** two buttons, 🪙 *Empty* and 💥 *Boom*, clear of the thumb that
  steers.
- **Results:** everybody's coins, and who dragged, saved and dropped the most.

## 5. Inputs & sensors

Touch: a thumb set anywhere on the board is a stick, left and right to run, up to jump;
held up, it jumps again at each landing. No permission, no fallback needed.

## 6. Networking

**The room's referee runs the physics.** The cable makes everybody's movement depend on
everybody else's, so no phone can own its player as in the other platform games: two phones
would each be right and the cable would tear.

- The same step (`shared/chained.ts`, 60 a second) runs on the referee and on every phone.
- Phones send their stick; the referee sends the bodies 15 times a second.
- Each phone runs ahead with its own stick, so its jump is immediate, then slides to what
  the referee says. Others are seen some 100 ms late.
- Coins, bonuses and the exit are decided by the referee alone.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `chain-stick` | client → server | `{roundId, x, up, n}` | My stick, when it changes; `n` numbers it |
| `chain-empty` · `chain-boom` | client → server | `{roundId}` | The two buttons |
| `chain-bodies` | server → clients | `{at, bodies[], n}` | Where everybody is |
| `chain-coins` | server → clients | `{taken[], dropped[]}` | What changed on the ground |
| `chained` | server → clients | the round | Seed, coins, bonuses, phase, winner |

**Cost:** the referee stays awake for the round only, and writes its state every 5 s rather
than at every step, to spare Cloudflare's daily write allowance.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Everybody falls | §12, open |
| Player drops out | Their body stands still for 5 s, then leaves the chain; their neighbours are tied together |
| One player left | The round goes on, untied |
| Someone refuses to move on | Lighter, they get dragged; heavier, the others can wait them out: no timer, but the host may end the round |
| A joiner mid-round | Watches, and plays the next one |
| The room wakes from sleep | It starts again from the last state written, 5 s old at most |

## 8. Anti-cheat

A phone sends a stick and two buttons, never a position or a coin. Nothing else to check
but the pace of *Empty*: 12 a second at most.

## 9. Safety

None required: no motion, no movement.

## 10. Data & privacy

The stick, relayed to the referee for the round and never stored.

## 11. Accessibility

Bonuses and dangers differ by shape as well as colour. Beeps are never the only sign.
`prefers-reduced-motion` stops the screen shaking on a jerk. The 💥 button is not called by
the brief's word, *suicide*: the card is public and read by children.

## 12. Open questions

- **Which way the map runs**: across, up, or both.
- **Who wins**: the richest, the room, or both.
- **What happens when everybody falls.**
- Weight per coin, stretch and jerk: to be tuned on real thumbs.
