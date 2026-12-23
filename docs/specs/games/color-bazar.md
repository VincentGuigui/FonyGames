# Color Bazar

| | |
| --- | --- |
| **Slug** | `color-bazar` |
| **Catchy sentence** | *Phones on the table. Grab your colour, on any of them* |
| **Illustration** | `www/src/games/color-bazar/art/card.svg` — phones flat on a table, two coloured squares each, hands reaching in |
| **Players** | 2–8, one phone each, round one table |
| **Round length** | 1 min |
| **Inputs** | touch |
| **Accent colour** | `#F43F5E` |
| **Status** | building |

## 1. Pitch

Every phone lies flat in the middle of the table and belongs to everyone. Your
colour lights up here, there, on the far side — so do the others'. A minute of
crossed arms and stolen squares.

## 2. Core loop

How to play (`card.ts`): concept *"Tap your colour as soon as it shows, on any
phone on the table."* — phones flat in the middle; a tap scores for the colour's
owner; some colours belong to nobody.

1. The host starts. Each player is given a **colour and its shape**, filling their
   phone for a **6 s** countdown: time to learn it and lay the phone down.
2. Each phone, on its own random rhythm, shows **two squares of different
   colours**, then goes dark for 0.5–1.7 s. A pair stays 2.2 s at the start of the
   round and 1.4 s by the end.
3. **A tap takes the square**: it vanishes and its colour's player scores 1,
   whoever's finger it was — a phone cannot tell fingers apart, so tapping another
   colour is a gift. The pair's other square stays until its time is up.
4. After **1 min**, the results.

**Win condition:** most points; equal at the top is a draw.
**Fairness:** squares are dealt from a shuffled bag holding every colour once,
refilled when empty, so each colour shows as often as the others (one apart at most).
**Decoys:** below four players, colours nobody owns fill the bag up to four — with
two players, both squares would otherwise always be theirs.

## 3. Modes / variations

One mode, `classic`.

## 4. Screens

Lobby → countdown (your colour, full screen) → round → results. In the round, two
large squares stacked on black, each with its shape; a line at the bottom recalls
the phone owner's colour. A taken square leaves its owner's avatar for a moment
(a cross for a decoy) with a pop. Scores stay hidden until the end.

## 5. Inputs & sensors

Touch only, on any phone. Nothing to fall back from.

## 6. Networking

The deal comes from the round's seed (`shared/colorBazar.ts`): every phone and the
referee compute the same one, on the room's clock. The referee owns the scores.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `bazar-tap` | client → server | `{roundId, index, side}` | On this phone, square `side` of pair `index` was tapped |
| `color-bazar` | server → all | `BazarState` | Seed, colours, clock, squares taken, scores, phase, winner |

Two hands never race over the network: a square is on one phone only, which
settles it at once.

## 7. Failure & edge cases

- **A phone drops out or locks:** its squares are missed; its owner plays on the
  others and keeps their points. On return it picks the deal up where it is.
- **Too few players:** two are needed to start.

## 8. Anti-cheat

A tap counts once per square, only while the pair shows (0.4 s of slack), and only
from the phone showing it. Whose finger it was is settled round the table.

## 9. Safety

Hands meet over glass: the countdown says *"Gentle hands"*. Nothing is thrown or lifted.

## 10. Data & privacy

Taps, relayed within the room for the round. Nothing stored.

## 11. Accessibility

Every colour has its own shape, readable from any side of the table. No sound is needed.

## 12. Decisions

Taken while building, to confirm at playtest: the timings of §2, the decoys, a
wrong tap giving the point away rather than costing one, scores hidden until the end.
