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

A reflex game, twelve times in a row. Hold your thumb down and the balloon
swells; let go and its size is banked as points. Hold one moment too long and it
bursts — nothing. While it swells the phone **buzzes in steady pulses that
come faster and faster as the burst nears**: feel the rhythm, let go at the
last safe beat. Everyone gets **the same twelve balloons**, burst points
included, so the bar at the top shows how the others did on the balloon you are
about to blow: who banked it, who burst it. Go fast and blind, or wait and learn
— the clock runs for everyone.

## 2. Core loop

How to play (`card.ts`): concept *"Hold to inflate, let go to bank — before it
bursts."* — hold to blow it up, let go to bank; it buzzes faster as it nears
bursting; burst, it scores nothing, gold pays triple.

1. The host starts; the referee draws one seed. Every phone builds the same 12
   balloons from it (`shared/puffUp.ts`): a colour and a hidden burst size each.
   3·2·1, then **60 s**.
2. **Hold** anywhere: the balloon grows from 0 at 22 units/s. A **warning
   pulse** beats all the while — a buzz, a dry tick and a throb of the balloon
   (the tick and throb for phones that cannot buzz) — 650 ms apart at first,
   closing to 70 ms right at the burst point, in proportion to how far the size
   still is from it (`pulseGap`).
3. **Let go**: its size (rounded down) is banked — ×3 for a gold balloon.
4. If its size reaches the burst point while held, it **bursts**: 0.
5. Either way the next balloon comes up after a short beat. After the 12th, the
   player waits for the others.
6. The round ends when everyone has done all 12, or at 60 s.

| Colour | Share | Bursts between | Points |
| --- | --- | --- | --- |
| 🟢 green | 45 % | 55 – 99 | size |
| 🟡 yellow | 35 % | 30 – 99 | size |
| 🔴 red | 15 % | 12 – 99 | size |
| 🌟 gold | 5 % | 40 – 99 | size × 3 |

**Win condition:** the highest total; a tie at the top has no winner.
**Scoring:** the sum of banked balloons.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | — | the only mode |

## 4. Screens

Lobby → 3·2·1 → round → results, portrait. The colours of all twelve are
shown from the start, so a player can plan. The round: a sky, the balloon in the
middle swelling with the finger and wobbling more the bigger it gets, throbbing
with each warning pulse, its size in big digits; a strip of twelve slots at the top (✓ banked with the points, 💥
burst, the current one ringed); under the balloon, the other players' avatars
with how they did on **this** balloon (✓ or 💥, no number). Status bar: time
left and my total. Sounds: a rising airy stretch while holding, a pluck on a
bank, a pop on a burst.

## 5. Inputs & sensors

One finger held anywhere on the play area. Nothing else.

## 6. Networking

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `puff-result` | client → server | `{roundId, index, size}` | I let go (or it burst) at this size |
| `puff-up` | server → all | state | Seed, clock, every player's results so far, phase, winner |

The phones know the bursts from the seed and play on their own; the referee
recomputes every result from the seed.

## 7. Failure & edge cases

- **Leaving**: the results so far stay and can still win.
- **Backgrounded / network drop**: a held balloon is let go; on return the
  clock has moved on.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

The referee takes results only in order (balloon `index` = the next one), scores
them from the seed itself (a size at or past the burst point is a burst), and
caps a size at what the time since the previous result allows at 22 units/s.

## 9. Safety

Nothing to add.

## 10. Data & privacy

Results per player, for the room's lifetime.

## 11. Accessibility

One held press, no aiming. The size is in digits as well as drawn; the colour
is named in the balloon's label. Reduced motion: no wobble, no confetti.

## 12. Open questions

- Burst ranges, the growth speed and the pulse's pace are first guesses.
