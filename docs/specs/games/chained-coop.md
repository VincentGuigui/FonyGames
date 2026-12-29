# Chained Coop

| | |
| --- | --- |
| **Slug** | `chained-coop` |
| **Catchy sentence** | *Chained together. Get rich, or get dragged* |
| **Illustration** | `www/src/games/chained-coop/art/card.png` — a big avatar loaded with coins dragging two others along on a cable, a third one dangling off a ledge |
| **Players** | 2–8 |
| **Round length** | about 2 min, no timer |
| **Inputs** | touch, phone held sideways |
| **Accent colour** | `#F0502E` |
| **Status** | 🚧 building — weights, stretch and length untested on real thumbs |

## 1. Pitch

A platform game where everybody is tied to everybody else by an elastic cable. Coins make
you rich, and heavy: the heaviest leads, the lightest get dragged, and whoever falls hangs
off their friends. Together you must reach the exit; apart you all want the coins.

## 2. Core loop

1. Players start side by side, tied **in a line**, each to the next.
2. Run and jump towards the exit, picking up coins. A coin belongs to whoever touches it.
3. Coins weigh: drag the others, hold them when they fall, or empty your pockets.
4. The round ends when everybody still in it stands on the exit.

**Win condition:** none. Nobody is called the winner: the results list everybody by wealth.
**Scoring:** the coins carried at the exit, shown above each avatar with a coin icon.

### 2.1 Weight and traction

One rule covers dragging, hanging and falling:

- **Weight** = 1 + coins ÷ 10. Ten coins weigh as much as a second player.
- A player on the ground pulls, or resists, with a force equal to their weight.
- When the cable is tight, the side with the greater total wins and the other slides. Equals
  come to a stop.
- A player hanging in the air pulls down with their whole weight. Those on the ground hold
  them if together they weigh **at least as much**; otherwise they slide to the edge, and over it.

| Situation | Result |
| --- | --- |
| 0 coins against 0 coins | Nobody moves |
| 1 player with 21 coins (3.1) against 3 with none (3) | The rich one drags all three |
| 1 falls with 5 coins (1.5), 2 on the ground with none (2) | Held, and may swing back |
| 1 falls with 15 coins (2.5), 2 on the ground with none (2) | All three go, unless the faller drops 5 coins |

A fall also gives a jerk: the speed of the faller goes into the cable when it tightens, so
the others are pulled a step even when they hold.

**Weight never changes how high one jumps**, so no wealth can make the way impossible.

**Weight shows**: an avatar is drawn √weight times its size, twice at most (30 coins). Only
the picture grows: what it bumps into, its jump and the balloon stay the same. Whoever
stands on a big one is drawn on top of the picture.

### 2.2 The cable

- Three cells between two neighbours at rest, stretching by **25 %** at most: past that it
  is a wall. It pulls back harder the longer it gets.
- It bends over the edge of the platform its holder stands on, and goes through the others,
  or it would snag at every corner.
- A hanging player swings with the stick, and **climbs the cable by holding up**, onto the
  platform once at its height, whatever hangs below.

### 2.3 Moving

- Run, jump (3 cells high, 4 across), and **stand on one another**: heads and platforms are
  solid from above only, so a stack is a ladder and a crowd is never a jam. A head that
  itself hangs in the air is no step.
- **Springs** throw 7 cells up.
- **Moving platforms** go across, up and down, or at a slant, and carry whoever stands on
  them.
- **Spikes** bounce the player off and shake out 25 % of their coins, rounded up.
- **Pits** are gaps: one hangs in them, or falls. When everybody falls, everybody comes back
  on the last safe platform and loses 25 % of their coins, which land by the pit.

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
| 💪 Strength | As heavy as all the others together, plus one | Until another bonus |
| 🎈 Balloon | Light, floats above the others, and can hold **one** falling player. Up to rise; down, held, to come to the ground, or below the edge of a pit | 30 s |
| 🧲 Magnet | Coins within 5 cells come to the player | 30 s |
| 🪢 Elastic | Their cables may be twice as long | Until another bonus |

| 🚀 Jetpack | Flies everybody forward, more than a screen's width | Until it lands |

Two players with Strength cancel out: each counts the others without theirs.

**The jetpack** goes to the first still, harmless platform at least 26 cells on, more than
the widest phone shows; none is laid in the last 60 cells, where there might be no such
platform. The flyer stays between 1/5 and 2/5 down the screen. Weights, sticks and dangers
count for nothing: everybody else, however heavy, flies in a line behind on the shortest
cable, and all land together. No other bonus is picked up on the way, and 💥 does nothing.
Drawn with flames, smoke and streaks of wind; no streaks or smoke with
`prefers-reduced-motion`.

### 2.6 The map

- Built from the seed, the same on every phone, and different every round.
- **The way through is laid first**: a string of platforms, each within a single player's
  jump of the last, empty-handed and with no bonus. Dangers, moving platforms, coins and
  detours are then added around it.
- **Then it is checked**: a search over the real physics must reach the exit, or another
  seed is drawn. No map that fails it is ever played.
- Rich coins and most bonuses sit off the way, some of them only within reach of a stack.
- It runs across, 240 cells of it. Simulated teams that never hesitate or go back for a coin
  take about a minute; people are expected to take two.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | Reach the exit together, with the most coins | baseline |

## 4. Screens

Lobby → countdown → round → results. The lobby is upright; the round is held sideways.

- **Round:** the platforms from the side, drawn as an early console would: a small canvas
  of fat pixels blown up without smoothing, few flat colours, square-wave beeps. The view
  follows one's own avatar. Above each avatar, their coins and bonus; in the bar, one's own coins and how far the
  flag is. The cable reddens as it stretches.
- **Bottom of the screen:** two buttons, 🪙 *Empty* and 💥 *Boom*, clear of the thumb that
  steers.
- **Results:** everybody by wealth, with their coins.

## 5. Inputs & sensors

Touch: a thumb set anywhere on the board is a stick, left and right to run, up to jump;
held up, it jumps again at each landing. Down is for the balloon only. No permission, no fallback needed.

## 6. Networking

**The room's referee runs the physics.** The cable makes everybody's movement depend on
everybody else's, so no phone can own its player as in the other platform games: two phones
would each be right and the cable would tear.

- The same step (`shared/chained.ts`, 60 a second) runs on the referee and on every phone.
- Phones send their stick when it changes, with the tick it is for; the referee sends the
  bodies 15 times a second, with how early each stick came.
- Each phone runs just far enough ahead for its stick to arrive in time, so its jump is
  immediate. What the referee says is put back in place and run again up to now; what that
  moves slides. Measured with 120 ms of round trip and three players: half the corrections
  are nil, 95 % under a tenth of a cell.
- Coins, bonuses and the exit are decided by the referee alone.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `chain-stick` | client → server | `{roundId, tick, x, up, down}` | My stick, from that tick on |
| `chain-empty` · `chain-boom` | client → server | `{roundId}` | The two buttons |
| `chain-bodies` | server → clients | `{tick, bodies[], sticks[]}` | Where everybody is |
| `chain-things` | server → clients | `{got, prizes, loose, boom, fell}` | Coins and bonuses taken, coins thrown, who came back |
| `chained` | server → clients | `ChainState` | The whole round: at the start, on a return, at the end |

**Cost:** a timer, not alarms, drives the physics, and the round is written down every 5 s:
each alarm set is a billed write. The room stays awake for the round only. About 7 KB/s to
each phone with three players.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Everybody falls | Back on the last safe platform, a quarter of the coins lost (§2.3) |
| Player drops out | Their body stays tied but weighs next to nothing, and the exit no longer waits for it; they play on when they are back |
| One player left | The round goes on, untied |
| Someone refuses to move on | Lighter, they get dragged; heavier, the others can wait them out: no timer. Three minutes without anybody touching a stick end the round |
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

- Weight per coin, stretch, jerk and length: to be tuned on real thumbs.
