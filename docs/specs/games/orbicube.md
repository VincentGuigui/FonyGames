# Orbicube

| | |
| --- | --- |
| **Slug** | `orbicube` |
| **Catchy sentence** | *Turn the rings. Bring every colour back together* |
| **Illustration** | `www/src/games/orbicube/art/card.svg` — nine crossing rings strung with coloured beads, one ring dark and turning under a finger |
| **Players** | 1–8 (`coop`: 2–8) |
| **Round length** | 5 min, or no limit |
| **Inputs** | touch |
| **Accent colour** | `#F59E0B` |
| **Status** | building |

## 1. Pitch

The famous cube, flattened: six groups of beads where nine rings cross. No cube is
ever shown. The first puzzles are solved at a glance, the next ones make you think,
and nobody has to know how to solve a cube.

## 2. Core loop

How to play (`card.ts`): concept *"Turn the rings to bring every bead back to the
zone of its colour."* — drag a ring to turn it; use hints with care.

**The figure.** Three families of three concentric rings, their centres on a
triangle. Rings of two families cross twice, which makes **54 beads in six groups of
nine**, twelve beads on each ring, three in each group it crosses.

1. A puzzle is the solved figure after N turns of its rings.
2. Dragging a ring carries its twelve beads along. Let go, it settles on the nearest
   quarter: each bead then sits three places on.
3. The puzzle is solved when **every colour is back in its own zone**, the same for
   every puzzle. The next one comes up at once.
4. Puzzles are 2 turns from solved, then 3, 4, 5, and so on, two of each.

**Only the ring held moves.** A cube's face also spins its own nine stickers; here it
does not, so what moves is exactly what the finger holds.

**Win condition:** most puzzles solved in 5 min; equal, the fewest turns spent on
them; equal again, a draw.

**The mix.** Two turns in a row are never of the same family, as those merge or
cancel out. Simulated, such a mix of N turns is truly N from solved in 238 cases of
240 (N = 2 to 5).

## 3. Modes / variations

| Mode | Blurb (one line, shown in the lobby) | Difference from core |
| --- | --- | --- |
| `race` | Solve the most Orbicubes. | baseline |
| `coop` | Work together: each player turns only their own rings. | see below |

**Length.** Picked in the lobby for either mode: **5 min**, the default, or **no time
limit**. The clock then counts up and the host ends the round, with a second tap to
confirm; the scoring is the same.

**Coop.** One shared figure; the three families are dealt round the players in turn.
With two, the third family is anyone's; with four or more, some share one. Your own
rings are bright, the others' dim and still under your finger. Everyone wins
together: the result is the puzzles solved, beside the room's best so far.

## 4. Screens

Lobby → countdown → round → results. In the round: the figure, as wide as the
screen; above it the clock, the puzzle's number and *"Can be done in N turns"*, with
the turns made; below it a line of text, then the hint, **Undo** and **Start over**, in that order. In `race`,
a strip at the foot shows which puzzle each other player is on.

- **Undo** takes back the last turn, one after another; in `coop`, only if it was on a
  ring of one's own; the turn still counts. **Start over** puts the puzzle back as it
  came, its turns back to 0 and the hint back to its first wait, for everyone in `coop`.
- Each group's zone is tinted with a pale shade of the colour it wants.
- The rings one may turn carry a **handle** on their far side, a pill with an arrow each
  way, a gap between them: it follows the finger, then goes back to its place. The ring swells around it.
- The ring held turns dark and thick, the others stay thin and pale.
- A group with its colour back glows, with a note and a short buzz; six notes make a
  chord, and the solved figure spins once before the next puzzle.
- The results name the puzzles solved and the turns spent.

**Hints.** One button, used as often as wanted. It shows the next turn: its ring in amber,
arrows running the way to turn it, a quarter or half a turn.

It is earned by hammering: its lamp is **caught in a block of ice**, more cracked every
few taps, which shatters on the **20th** and lights the lamp. The next one is in fresh ice;
a new puzzle and Start over freeze it again. The line above it says *"↙ Tap to unlock a
hint"*, except as `coop` opens, when it says whose rings are whose. Each player has their own.

The `HINT_UNLOCK` switch (`OrbiRoom.tsx`) keeps two other ways, a gauge filling with time:
`fixed`, 15 s each; `growing`, 10 s then 10 s more after each use, back to 10 s with each
puzzle or Start over.

A hint stays until a ring turns.
It is the first turn of the shortest way out from the figure as it stands,
up to six turns away; further, it takes back what was done. In `coop` it may be another
player's ring, and says whose.

## 5. Inputs & sensors

Touch only. At 390 px wide, neighbouring beads and neighbouring rings are 25 px
apart: too close to demand precision, so the choice of ring is forgiving.

- A touch takes the **nearest ring**. Near a crossing, both rings light up and the
  first 8 px of the drag decide, by which of the two it follows.
- Among the beads, they stay under the finger; on the bare far side, a sixth of the way
  round makes a quarter turn, about the same reach. Under half of that, the ring springs
  back and costs nothing.
- One ring at a time per phone; a second finger is ignored.

## 6. Networking

The puzzles come from the round's seed, so every phone and the referee compute the
same ones. The referee replays each turn and alone says a puzzle is solved.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `orbi-turn` | client → server | `{roundId, n, puzzle, ring, quarters}` | My `n`th move: a ring turned 1–3 quarters clockwise |
| `orbi-reset` | client → server | `{roundId, n, puzzle}` | My `n`th move: this puzzle started over |
| `orbi-undo` | client → server | `{roundId, n, puzzle}` | My `n`th move: the last turn taken back |
| `orbi-end` | host → server | `{roundId}` | End a round without a time limit |
| `orbicube` | server → all | state | Seed, clock, mode, families, each player's puzzle and turns (`coop`: the shared ones), phase, winner |

A turn shows at once on the phone that made it, which sends it again if it stays
unanswered for 1.5 s; its number makes it count once. In `coop` the referee applies turns in
the order they arrive and every phone follows; one landing under a finger already
dragging moves the beads and leaves the ring in hand.

## 7. Failure & edge cases

- **Stuck:** Start over, always there. The puzzle is never skipped.
- **A phone drops out:** it finds its puzzle as it left it. In `coop`, the families of
  a player gone become anyone's until they return.
- **The clock ends mid-puzzle:** it does not count.
- **`coop` with one player:** cannot start.

## 8. Anti-cheat

The referee holds every puzzle and replays the turns, so a solved one cannot be
claimed. In `coop` it refuses a ring that is not the player's.

## 9. Safety

Nothing moves but a finger.

## 10. Data & privacy

Turns, within the room, for the round. Nothing stored.

## 11. Accessibility

Each colour has its own shape inside its beads. Reduced motion drops the solved spin
and the glow's pulse. No sound is needed.

## 12. Open questions

- Does +1 turn per puzzle climb too fast? To settle at playtest.
- In `coop` with four or more, is sharing a family fun or a scramble?
