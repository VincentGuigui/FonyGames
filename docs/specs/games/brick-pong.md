# Brick Pong

| | |
| --- | --- |
| **Slug** | `brick-pong` |
| **Catchy sentence** | *Pong meets brick breaker, phone to phone* (FR: *Le pong rencontre le casse-briques, téléphone contre téléphone*) |
| **Illustration** | `www/src/games/brick-pong/art/card.svg` — two phones held sideways, top to top, one field across both: a paddle at each end, two walls of bricks back to back in the middle, balls flying across the gap |
| **Players** | 2 |
| **Round length** | 2–5 min (ends at 0 lives, capped at 5 min) |
| **Inputs** | touch (drag) · orientation (turn), picked by each player in the lobby |
| **Accent colour** | `#60A5FA` |
| **Status** | 🚧 building |

## 1. Pitch

Two phones held sideways, top edge to top edge: together they are one Pong
table. Each screen is one player's half, with their paddle at the bottom and four
rows of bricks at the top, against the other phone. Balls bash through the bricks
and fly from one phone to the other. A ball that hits a gift brick earns its
player a bonus — or the other player a malus. Lose your last ball behind your
paddle and you lose a life; ten lives each.

## 2. Core loop

How to play (`card.ts`): *"Your two phones make one table, with one wall of
bricks between you."* — break through the bricks to reach your opponent's side;
hit a 🎁 brick for a bonus; lose your last ball and you lose a life. The control
picker and the "hold your phone sideways, top against your opponent's" line are
the lobby's own.

1. Both phones go fullscreen and sideways (Ready / Start, §4). 3·2·1, and each
   player's phone serves one ball from their paddle, at the same time.
2. A ball bounces off the side edges, the bricks and the paddles. A paddle sends
   it back at an angle that depends on where it hit (the classic Pong rule).
3. The two walls of bricks are **one wall** across both screens: a ball that
   leaves the **top** of a screen passes to the other phone, entering at its top,
   mirrored (the phones face each other: my left is their right), and meets that
   screen's bricks from behind.
4. A brick a ball touches breaks and the ball bounces. A ball's **owner** is the
   player whose paddle last sent it; it is who a gift brick pays.
5. A ball past a paddle is lost. If it was the last ball on that screen (a serve
   already on its way counts), that player loses a **life** and serves a new ball a
   second later; if others remain, nothing else happens to that player — but
   a ball of the **other** player's lost this way goes back to them, served
   again from their paddle a second later, so a ball never just vanishes from
   the table.
6. A screen whose breakable bricks are all gone fills up again after 3 s.

**Win condition:** the other player reaches 0 lives. At the 5 min cap, more lives
wins; equal is a draw.
**Scoring:** lives only (10 each).

### 2.1 The field

Each phone draws the same logical half-field, **1 wide and 0.5 tall**,
letterboxed into its screen: so a ball crosses from one phone to the other at the
same place and speed whatever the two screens are.

- Bricks: 4 rows × 10 columns at the top, two of them **gift bricks** (§2.3).
- Paddle near the bottom, white, 0.2 wide; ball radius 0.012.
- Ball speed starts at 0.55 field-widths a second and creeps up by 0.01 a second,
  to 0.9.

### 2.2 Bonus and malus

A gift brick (§2.3) makes the referee draw one of six, at random:

| Draw | Who it touches | Effect |
| --- | --- | --- |
| **Multi-ball** | the earner | A new ball is served from their paddle (at most 4 served by one phone at once) |
| **Extended bar** | the earner | Their paddle 1.5× wider for 5 s |
| **Reduced bar** | **the other player** (the one malus) | Their paddle 0.6× as wide for 5 s |
| **Wall** | the earner | A wall behind their paddle for 5 s, or until their next bonus: nothing gets past |
| **Silver ball** | the earner | Every ball they own goes silver, on both screens: it goes through every brick on its way (gift bricks too, still paying) and bounces only off the sides, until a paddle sends it back or it is lost |
| **Rocket 🚀** | the earner | The next ball their paddle hits is a rocket: when it reaches the middle of the other screen it flies a full loop, then carries on |

Who it touches is decided by the draw, not by a choice: the reduced bar is the one
malus, and it always lands on the other player.

### 2.3 The two bonus bricks

Two gold 🎁 bricks sit in the second brick row from the top of each screen and **cannot be
broken**. A ball that hits one bounces off it and earns its owner a draw straight
away. Each then rests for 4 s (drawn dimmed) before
it pays out again.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | *10 lives each* | baseline, the only mode |

## 4. Screens

Lobby → Ready/Start → (fullscreen, landscape lock, §5) → countdown → round →
results. Sideways only during the round: the lobby is portrait like every other,
and the round turns the "turn your phone" notice round (`useGameOrientation`, as
Grid Attack).

**Round screen** (landscape, full screen):

```
┌──────────────────────────────────────────────┐
│ ▆▆▆▆▆▆▆▆▆▆  bricks (4 rows) against the other phone │
│ ▆▆🎁▆▆▆▆🎁▆▆                                 │
│                 ●   ●                        │
│ ❤️ 7     5/7 🧱      ❤️ 9 (them)              │
│               ▬▬▬▬ paddle                    │
└──────────────────────────────────────────────┘
```

A toast names every draw for both players ("Multi-ball for Ana!", "Your bar
shrinks!"). The lives read ❤️ for mine, the other player's name and ❤️ for theirs. Results: the winner and both players' lives.

## 5. Inputs & sensors

- **Drag** (default): the paddle follows the finger's x anywhere on the screen.
- **Turn**: the phone is a steering wheel. Its in-plane rotation, from gravity
  (`core/sensors/gravity.ts`), measured from how it was held at the countdown;
  25° either way reaches the edge of the field. Turning clockwise moves the paddle
  right.

**Fallbacks:** each player picks. Turn asks for the sensor from the Ready / Start
tap; a phone without it, or a refusal, can play Drag, which needs nothing, and the
lobby says so.

## 6. Networking

Each phone runs the balls that are on its own screen; the referee owns the lives,
the draws, the clock and the winner.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `pong-pass` | client → server | `{roundId, ball}` | A ball left my top. `ball` is already in the other phone's frame (mirrored) |
| `brick-pong-ball` | server → all | `{roundId, to, ball}` | Relayed: only `to` takes it |
| `pong-special` | client → server | `{roundId, owner}` | A ball of `owner`'s hit a bonus brick on my screen |
| `pong-miss` | client → server | `{roundId}` | The last ball on my screen got past my paddle |
| `pong-lost` | client → server | `{roundId, owner}` | A ball of the other player's got past my paddle (and cost me no life) |
| `brick-pong-serve` | server → all | `{roundId, to}` | Relayed: `to` serves one of theirs again |
| `brick-pong` | server → all | `PongState` | Seats, lives, effect deadlines, the draws so far, phase, winner |

Profile A: a handful of messages a second at most, only when something happens. A
ball takes 100–300 ms to cross the gap between the phones — the gap the players
can see between the screens.

## 7. Failure & edge cases

- **A player leaves:** the other wins.
- **Network drop:** balls in flight to the dropped phone are lost to it; on
  return, the referee's state puts its lives and effects back, and its phone serves
  a fresh ball.
- **Screen lock / backgrounded:** that phone's balls stop; nothing is lost on the
  wire.
- **Solo test** (`backoffice.md` §6): one phone; the top of the screen is a wall
  instead of the other phone.

## 8. Anti-cheat

A party game across one table, between two people looking at each other's phones:
the referee checks shapes and ranges (a draw from a gift brick at most once every
2 s per player) and draws every bonus itself.
A phone that hides its own misses is a phone its owner is holding in front of
their friend.

## 9. Safety

Turning is a gentle turn of the wrists, phones held, never swung.

## 10. Data & privacy

Ball positions and game events, relayed within the room for the round. Nothing
stored.

## 11. Accessibility

- Drag needs no sensor and one thumb.
- Bonus bricks differ by shape and the 🎁 mark, not by colour alone; a silver ball
  has a ring, a rocket a 🚀.
- Every draw is announced as text (a toast, and a live region).

## 12. Decisions (taken at build, open to playtest)

- Reduced bar is the only malus and lands on the other player; everything else
  helps the earner.
- A ball lost while others remain just disappears; the last one lost costs a life and is served again.
- The bonus bricks pay out on a hit, with a 4 s rest.
- "Until next bonus" for the wall means the earner's next draw.
- Numbers to tune: speeds, paddle sizes, 5 s, the cap.
