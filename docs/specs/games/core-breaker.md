# Core Breaker

| | |
| --- | --- |
| **Slug** | `core-breaker` |
| **Catchy sentence** | *Smash through the spinning rings, crack the core* (FR: *Traversez les anneaux qui tournent, brisez le noyau*) |
| **Illustration** | `www/src/games/core-breaker/art/card.svg` — a glowing core at the centre of concentric rings of bricks, some gaps, a few grey steel and gold bricks; three launchers around the edge, balls with short trails flying in |
| **Players** | 1–8 |
| **Round length** | 1–3 min (ends when the core breaks, capped at 3 min) |
| **Inputs** | touch |
| **Accent colour** | `#FF6B00` |
| **Status** | 🚧 building |

## 1. Pitch

Everyone sits around one round arena, each with a ball launcher on its edge; every
phone shows its own launcher at the bottom. In the middle, a core hides behind five
rings of turning bricks. Fire, watch the balls ricochet for ten seconds, break a way in, and land the hits that crack
the core.

## 2. Core loop

How to play (`card.ts`): concept *"Break a way through the spinning rings and hit
the core."* — aim and let go to fire; gold bricks give you a bonus; grey bricks
never break.

1. The host starts; the referee draws one seed. Every phone builds the same arena
   from it (`shared/coreBreaker.ts`): five rings, each a ring of bricks of three
   kinds, and the players' seats, evenly spaced around the edge. 3·2·1.
2. **Tap to fire**: a touch anywhere fires at once, from the launcher towards
   the finger (no waiting for it to lift; several fingers, several shots); while
   the finger stays down, a dotted guide follows it. Up to **3 balls** in flight
   per player, **0.2 s** between shots; the balls still in hand are
   stacked beside the launcher (no number). Once **no breakable brick is left**,
   balls are unlimited — the stack turns gold.
3. **A ball lives 10 s**, bouncing without limit — off bricks and off the arena's
   outer wall — then fades out.
4. **The rings turn**, slower and slower from the centre out, the outermost the
   other way (§2.2); the same on every phone (they turn with the round's clock).
5. **Bricks**:
   - **breakable** (most): one hit breaks it, the ball bounces;
   - **steel** (grey): never breaks, the ball bounces;
   - **gold**: breaks on a hit and gives its ball's owner a bonus (§2.1).
   A broken brick is broken for everyone.
6. **The core** at the centre: a ball that touches it lands **1 hit** and bursts.
   The core cracks visibly as its hits add up; at **30 hits** in all it breaks.

**Win condition:** whoever lands the hit that breaks the core. At the 3 min cap,
the most hits on the core wins; equal at the top is a draw.
**Solo:** break the core alone; the time it took is the score.
**Scoring:** hits on the core, per player, shown on the edge of the arena by each
launcher.

### 2.1 Bonuses (gold bricks)

| Bonus | Effect |
| --- | --- |
| **Triple** | Your next shot fires three balls in a fan |
| **Fireball** | Your next ball goes straight through breakable bricks (bounces off steel) |
| **Long life** | Your balls live 16 s instead of 10, for 10 s |
| **Rapid fire** | No wait between shots, and 5 in flight, for 8 s |

Drawn by the referee, announced with a toast to everyone ("Fireball for Ana!").

### 2.2 The arena

The rings fill a circle of radius 1; the arena's wall stands further out, at
1.6, and the launchers just inside it, at 1.52. Every phone turns the arena so
that its own seat is at the bottom, and scales it so that its launcher sits at
the bottom of the screen and the rings span the width — the wall's sides may run
off screen; a seat off screen keeps its name and hits held at the edge.

- Core radius 0.1. Five rings from 0.16 to 0.78, each 0.06 thick with a wide
  gap between rings; ring *k* (0 inside, 4 outside) has `10 + 4k` bricks.
- Kinds, drawn from the seed per ring: steel from about 22 % (innermost) down
  to 11 % (outermost), 10 % gold, the rest breakable — more steel inside, so the
  last stretch is the hardest.
- Rings turn along a curve: the innermost at 36° a second, each ring out a third
  slower (down to about 11° a second), and the outermost the other way, at 20°.
- Balls start at their launcher and fly at 1.1 a second. They do not collide
  with each other, and pass over other launchers.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | *Balls come back. The last hit wins.* | baseline |
| `quota` | *50 balls each, never back, never fading.* | Each player has **50 shots** for the round, shown as small balls in columns of ten beside the launcher; no limit in flight, and balls **never fade** — they bounce until they reach the core or the round ends. No Long life bonus (it would do nothing). |

## 4. Screens

Lobby → countdown → round → results. Portrait, the arena fills the width; the
status bar shows the clock and the core's hits left. Each player's balls,
launcher and hits are in **their avatar's colour** (the seat's own when the
avatar has none); a colour too close to one already taken is turned a little
round the colour wheel, so no two players look alike (`colours.ts`). Every sound is glass and
crystal: a high ping to fire, a tinkle for a brick, a ring off steel, a chime for
gold, a bell on the core, a shatter when it breaks. Results: the winner (or the
solo time) and every player's hits on the core.

```
┌──────────────────────┐
│ ⏱ 2:41 · core 18/30  │
│      ·  Ana 4  ·     │
│    ◯◯◯◯◯◯◯◯◯◯◯◯      │
│  ◯ ◯◯◯◯◯◯◯◯◯ ◯       │  rings turning, the core in the middle
│  ◯ ◯   ◉   ◯ ◯       │
│  ◯ ◯◯◯◯◯◯◯◯◯ ◯       │
│    ◯◯◯◯◯◯◯◯◯◯◯◯      │
│  Léo 2 ·    · Max 7  │
│        ⤴ you 5       │
└──────────────────────┘
```

Drawn on one plain `<canvas>` (as Neon Fall): no engine.

## 5. Inputs & sensors

Touch only: drag to aim, release to fire. Nothing to fall back from.

## 6. Networking

Each phone runs its own balls against the arena it has; the referee owns the
bricks, the core, the bonuses, the clock and the winner. Other players' balls are
replayed from their shots for show: they may differ slightly from their owner's,
and only the owner's counts.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `core-shot` | client → server | `{roundId, angle, at}` | I fired; relayed so every phone shows the ball |
| `core-brick` | client → server | `{roundId, ring, slot}` | My ball broke this brick (first report wins; gold pays its owner) |
| `core-hit` | client → server | `{roundId}` | My ball touched the core |
| `core-breaker` | server → all | `CoreState` | Seats, broken bricks, hits per player, bonuses running, shots to replay, phase, winner |

A few messages a second per player at most, only when something happens. A brick
another phone broke a moment ago may still stand on mine for 100–300 ms; a ball of
mine that hits it bounces, which is fair enough at this pace.

## 7. Failure & edge cases

- **A player leaves:** their seat empties and their launcher goes; the round goes
  on. Alone in a multi-player round, the last one plays on as solo.
- **Network drop / screen lock:** that phone's balls stop; on return it rebuilds
  the arena from the referee's state.
- **Clock runs out** with the core whole: the most hits wins.

## 8. Anti-cheat

The referee takes a brick only if it stands, and a core hit only if the player
has a ball that could be alive (one hit per ball fired and still alive). A party game, between people sitting round one table.

## 9. Safety

Nothing to add.

## 10. Data & privacy

Shots and game events, relayed within the room for the round. Nothing stored.

## 11. Accessibility

- Brick kinds differ by look as well as colour: steel has a light line along it, gold a white spark.
- Every bonus is announced as text (a toast and a live region).
- Reduced motion: the core does not pulse when hit.

## 12. Decisions

Taken with the maintainer: one shared core, the last hit wins; a ball bursts on
the core; launchers are fixed, aim only; broken bricks stay broken; the four
bonuses of §2.1, no malus. Numbers to tune at playtest: speeds, ring shares, the
30 hits, the 3 min cap.
