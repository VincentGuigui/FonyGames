# Orbit Hop

| | |
| --- | --- |
| **Slug** | `orbit-hop` |
| **Catchy sentence** | *Tap to let go. Catch the next planet. Climb* |
| **Illustration** | `www/src/games/orbit-hop/art/card.svg` — a column of glowing planets climbing into a starry sky, a bright ball leaving one orbit on a dotted straight line towards the next |
| **Players** | 1–8 |
| **Round length** | 60 s |
| **Inputs** | touch (one tap) |
| **Accent colour** | `#7C5CFF` |
| **Status** | building |

## 1. Pitch

Your ball circles a planet. Tap, and it lets go — flying straight on along the
line it was travelling. Pass close enough to the next planet and its gravity
catches you: you are in orbit, one planet higher. Miss and you drift off into
space, back on your last planet a second later. Everyone climbs the same chain
of planets, which tightens and speeds up the higher it goes; the bar on the
side shows who is where. Sixty seconds, highest wins. One gesture, one
decision — *when* — and a miss costs a second, never the round.

## 2. Core loop

How to play (`card.ts`, [game-chrome.md](../../design/game-chrome.md) §2):
concept *"Let go at the right moment to reach the next planet."* — tap to fly
straight on; pass close to the next planet to be caught; climb higher than the
others.

1. The host starts; the referee draws **one seed**. Every phone builds the same
   chain of planets from it (`shared/orbitHop.ts`). 3·2·1, then **60 s**.
2. My ball **orbits** my current planet at its orbit radius, at the planet's
   own speed and direction.
3. **Tap**: the ball leaves along its tangent at a fixed speed, in a straight
   line.
4. If the line passes within the **next** planet's orbit radius, the ball is
   **caught**: it orbits that planet from where it arrived, and my height is one
   more. Only the next planet catches — no skipping.
5. If the flight ends without a catch (it leaves the view, or flies 1.6 s), the
   ball is **lost**: 1 s later it is back orbiting the planet it left.
6. At 60 s the round ends.

**Win condition:** highest planet reached at 60 s; a tie goes to whoever got
there first.
**Scoring:** planets reached.

### 2.1 The chain

- Positions in **world units**: `x` 0..1 across the screen, `y` upwards, one
  unit being the screen's width. Planet 0 sits at the bottom centre.
- Planet `n+1` is placed `0.34 + 0.18·d` above planet `n` (`d` the difficulty,
  0 → 1 over the first 40 planets) and sideways at random within the screen.
- Orbit radius `0.11 − 0.04·d`; angular speed `2.2 + 2.6·d` rad/s, direction
  at random; ball speed 1.6 units/s.
- From planet 25 on, one planet in three **drifts** sideways (a slow sine), so
  the target moves.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | *Highest planet in a minute* | baseline, the only mode |

## 4. Screens

Lobby → 3·2·1 → round → results, portrait. The round is one canvas: a starry
sky scrolling up with me, the planets as glowing discs with a faint orbit ring,
my ball with a short trail, a dotted line of my last flight. A **height bar** on
the right shows every player's avatar at their height. The status bar shows the
time and my height. A miss flashes the screen edge red.

## 5. Inputs & sensors

One tap anywhere on the canvas. Nothing else.

## 6. Networking

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `orbit-height` | client → server | `{roundId, height}` | My height after a catch |
| `orbit-hop` | server → all | state | Seed, clock, every player's height and when they reached it, phase, winner |

Everything about the chain is built on every phone from the seed; flights are
the phone's own. The referee only keeps heights.

## 7. Failure & edge cases

- **Leaving**: the height stays on the board and can still win.
- **Backgrounded / network drop**: the ball waits on its planet; on return the
  clock has moved on.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

A height only goes up, one planet at a time or more, and never faster than one
planet every 0.25 s since the start (the quickest honest hop). A phone could
still claim a height it did not fly; between friends in one room, the bar shows
it.

## 9. Safety

Nothing to add.

## 10. Data & privacy

One number per player, for the room's lifetime.

## 11. Accessibility

One tap, no precision of position. Reduced motion: no screen flash, no trail.
Height is text in the status bar.
