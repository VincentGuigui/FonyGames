# Puff Up

| | |
| --- | --- |
| **Slug** | `puff-up` |
| **Catchy sentence** | *Pump it up. Don't let it pop* |
| **Illustration** | `www/src/games/puff-up/art/card.svg` — a big glossy balloon swelling over a finger pressed on the screen, a smaller one bursting into confetti beside it, a gold one waiting |
| **Players** | 1–8 |
| **Round length** | 60 s (12 balloons) |
| **Inputs** | touch (hold) |
| **Accent colour** | `#FF5C8A` |
| **Status** | building |

## 1. Pitch

A reflex game, twelve balloons in a row. Press and the balloon swells; let go
and it empties; press again as often as you like. The **knot** at
its bottom right ties it off and banks its points — and the fuller, the more it
pays, the last stretch most of all. Fill it past its hidden limit and it
bursts: nothing. While it swells, a warning pulse — a tick, a flash, and a buzz
on phones that can — comes faster and faster as the burst nears, and the
balloon slows and trembles at the brink. Everyone gets **the same twelve
balloons**, so the bar shows how the others did on the one you are about to
blow. Go fast, or wait and learn — the clock runs for everyone.

## 2. Core loop

How to play (`card.ts`): concept *"Pump to inflate, tie it off to bank the
points before it bursts."* — the more it swells, the more it is worth; stay
alert and stop before it bursts. The colours are not explained.

1. The host starts; the referee draws one seed. Every phone builds the same 12
   balloons from it (`shared/puffUp.ts`): a colour and a hidden burst level
   (0–100) each. 3·2·1, then **60 s**.
2. **Pump**: a pump stands under the balloon; swiping its handle **down** fills
   it, by how far the finger goes — a full stroke is worth 1.2 s of the
   colour's filling speed (`pumped`). A stroke can stop anywhere for a partial
   fill; moving back up only lifts the handle. Within 12 levels of its burst it
   fills slower (down to 45 % at the brink) and trembles.
3. **Finger still on the pump**: nothing moves — no filling, no leaking.
4. **Let go of the pump**: it holds its air for 0.35 s — time to reach the knot
   — then the air runs out with a "pfff", all the way down to empty, at 18
   levels a second, unless the pump is taken again.
5. **The warning pulse** beats while a finger is on the pump — a tick and a flash on every
   device, a buzz where the phone can — 650 ms apart at first, closing to 70 ms
   at the burst, in proportion to how far the level still is from it.
6. **Tie it** with the knot button: its points are banked — the colour's full
   points × (level / 100)² — and it floats away. The knot works with a second
   finger while the first still presses the balloon (multi-touch). Above the
   balloon a gauge reads, in points, **what it would bank now / what it would
   bank at its max** — the max being the last whole level before its burst
   (`maxOf`): the target is shown; the level itself is never shown. Tied right at the max — "**At the max!**" —
   it banks **+30** on top (`MAX_BONUS`), with a fanfare.
7. If a stroke takes it to its burst level, it **bursts**: 0.
8. The next balloon comes up after a short beat. After the 12th the player waits
   for the others. The round ends when everyone is through, or at 60 s.

| Colour | Share | Bursts from | Full points | Drawn | Fills at |
| --- | --- | --- | --- | --- | --- |
| 🟢 green | 40 % | 55 | 40 | smallest | 16 / s |
| 🟡 yellow | 30 % | 45 | 70 | | 20 / s |
| 🔴 red | 20 % | 35 | 110 | | 25 / s |
| 🟣 violet | 10 % | 30 | 160 | biggest | 31 / s |

**Win condition:** the highest total; a tie at the top has no winner.
**Scoring:** the sum of the balloons tied off.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | — | the only mode |

## 4. Screens

Lobby → 3·2·1 → round → results, portrait. The colours of all twelve are
shown from the start, so a player can plan. The round: a sky; the balloon in the
middle, drawn bigger for a richer colour, swelling with the finger, flashing
with each warning pulse and trembling at the brink; above it, one slot of fixed height for the gauge `points now / points at the
max` — or, for a beat, *At the max! +N*, *+N* or *Burst!*; under the balloon,
the pump, its handle following the finger; the **knot button** at its bottom right (a photo of a tied balloon knot,
`art/knot.webp`); a strip of twelve
slots at the top (the points banked, 💥 burst, the current one ringed); under
the balloon, the other players' avatars with how they did on **this** balloon
(✓ or 💥, no number). Status bar: time left and my total. Sounds: an airy
stretch rising while pressed, the tick, a "pfff" when let go, a knot's squeak
and a pluck when tied off, a pop on a burst.

## 5. Inputs & sensors

Downward swipes on the pump, as many as wanted; a tap on the knot button, with a second finger if the first is still on the pump.

## 6. Networking

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `puff-result` | client → server | `{roundId, index, size}` | I tied it off (or it burst) at this level |
| `puff-up` | server → all | state | Seed, clock, every player's results so far, phase, winner |

The phones know the bursts from the seed and play on their own; the referee
recomputes every result from the seed.

## 7. Failure & edge cases

- **Leaving**: the results so far stay and can still win.
- **Backgrounded / network drop**: a held balloon is let go; on return the
  clock has moved on.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

The referee takes results only in order (balloon `index` = the next one) and
scores them from the seed itself (a level at or past the burst point is a
burst). **The filling time is the phone's own** — presses, let-gos, the slowing
near the burst are played and timed on the phone, by maintainer decision; the
referee only caps a level at what the time since the previous result allows at
the fastest colour's speed (31 / s), a loose bound against a crude forgery.

## 9. Safety

Nothing to add.

## 10. Data & privacy

Results per player, for the room's lifetime.

## 11. Accessibility

Presses and one button, no aiming. The points are in digits as well as drawn;
the colour is named in the balloon's label; the warning is heard and seen as
well as felt. Reduced motion: no trembling, no confetti.

## 12. Open questions

- Burst levels, speeds, full points and the pulse's pace are first guesses.
