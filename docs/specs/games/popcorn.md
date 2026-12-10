# Popcorn

| | |
| --- | --- |
| **Slug** | `popcorn` |
| **Catchy sentence** | *A hundred kernels pop. Catch them in mid-air* |
| **Illustration** | `www/src/games/popcorn/art/card.svg` — the game's sprites: a heap of golden kernels at the bottom, one cracking, one bursting, popcorn flying up out of it on curved trails |
| **Players** | 1–8 |
| **Round length** | ~45 s |
| **Inputs** | touch |
| **Accent colour** | `#F5B82E` |
| **Status** | building |

## 1. Pitch

A hundred corn kernels sit at the bottom of every screen. One by one, then by
the handful, they pop and leap off the screen on a curve. Tap a popcorn while it
flies to catch it: one point each. Everyone gets the same pops at the same
moments, so the room hears the same burst — and the fastest thumbs take it.

## 2. Core loop

How to play (`card.ts`, [game-chrome.md](../../design/game-chrome.md) §2):
concept *"Catch the popcorn before it leaves the screen."* — tap a popcorn
while it flies; be the quickest; most popcorn wins.

1. The host starts; the referee draws **one seed** and the start time
   (3·2·1). Every phone builds the whole schedule from that seed **before** the
   first pop (`shared/popcorn.ts`): which kernel pops, when, and its flight.
2. **100 kernels** (`POPCORN_KERNELS`) lie at the bottom of the screen. Over
   **40 s** (`POPCORN_POP_MS`) they pop: a few at first, a burst in the
   middle, the last stragglers at the end, as in a real pan.
3. A popped kernel becomes a popcorn that leaps up on a **curve** (thrown up
   and sideways, pulled down by gravity, spinning) and **leaves the screen** —
   over the top, off a side, or falling back past the bottom.
4. **Tap** a popcorn in flight to catch it: **+1**. Each popcorn is caught once,
   on this phone; a miss costs nothing.
5. The round ends when the last popcorn is gone (pops + flight, about 45 s).

**Win condition:** most popcorn caught. A tie at the top has no single winner.
**Scoring:** 1 point per popcorn; everyone's count is shown live.

### 2.1 The field and the flights

Positions are fractions of the screen: `x` 0..1 across, `y` 0..1 down. A kernel
sits at `y` 0.86–0.96. A flight starts at its kernel with `vx` ±0.55 widths/s
and `vy` −1.35 to −1.95 heights/s, under gravity 1.6 heights/s², so it climbs
between half and the whole of the screen and is gone in 1–2.5 s. The catch
radius is 13 % of the width, at least 48 px. Late in the round, that is; see §2.2.

Pop times: each is the mean of two uniform draws over the 40 s, so they bunch
in the middle like a real pan.

### 2.2 Progression

Those are the flights of the **last third** of the round. Before it, they grow
into them: a pop at the start leaps 75 % as fast (so a little over half as
high) and its whole flight plays at 60 % speed; both climb linearly to full by
two thirds of the popping time (`RAMP_SHARE`, `EARLY`).

### 2.3 Sound

Every kernel that bursts **pops** — a synthesised, low click of noise (450–1000 Hz) over a deep
thump, pitched a little differently each time, at most four in one frame so a
rush stays a crackle. Played on every phone, whether or not anyone catches it.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | *Most popcorn wins* | baseline, the only mode |

## 4. Screens

Lobby → 3·2·1 → round → results, portrait. The round is the screen: the kernel
heap at the bottom, the popcorn flying, my count at the top and everyone's as a
row of avatars with their counts.

## 5. Inputs & sensors

Touch only, on a canvas (no buttons, so no text selection on a fast tap).

## 6. Networking

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `popcorn-count` | client → server | `{roundId, caught}` | My total so far; sent on each catch, at most 4 a second |
| `popcorn` | server → all | state | Seed, start, end, everyone's count, phase, winner |

Everything about the pops is built on every phone from the seed, so nothing about
them crosses the wire.

## 7. Failure & edge cases

- **A player leaves**: their count stays on the board and can still win.
- **Backgrounded / network drop**: popcorn flying meanwhile is lost to that
  phone; on return it picks the schedule back up from the start time.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

A count is clamped to the number of kernels popped by the time it arrives, and
it only goes up. A phone could still claim every popcorn; between friends at one
table, that shows.

## 9. Safety

Nothing to add.

## 10. Data & privacy

One number per player, for the room's lifetime.

## 11. Accessibility

Reduced motion: no spin. Counts are text, in a live region.

## 12. Art

One sprite sheet, `art/sheet.webp`: five rows (variants) of four poses — the
kernel, it cracks, it bursts, the popcorn — in square cells of 272 px, each
sprite centred in its own cell with room to spare, so a cell never shows a
piece of its neighbour. Each kernel draws one row, chosen
from the seed; the game draws cells straight from the sheet, never cut up. The
kernel lies in the heap; as it pops it cracks then bursts where it lay
(`POP_MS`, 0.22 s), and the popcorn (a little cluster, caught as one) flies. The
card embeds a small copy of the sheet.
