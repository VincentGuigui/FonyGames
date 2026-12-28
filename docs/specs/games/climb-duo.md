# Climb Duo

| | |
| --- | --- |
| **Slug** | `climb-duo` |
| **Catchy sentence** | *One drops the blocks. The other climbs them* |
| **Illustration** | `www/src/games/climb-duo/art/card.png` — an avatar halfway up a staircase of blocks, a piece coming down beside it, the flag above |
| **Players** | 2–8, even numbers only |
| **Round length** | 1–3 min, 5 at most |
| **Inputs** | touch |
| **Accent colour** | `#5B8DEF` |
| **Status** | 🚧 building — board size and pace untested on real thumbs |

## 1. Pitch

A falling-block game where a clean stack is not the point: a friend stands on it. The
builder lays a staircase, the climber runs up it, and halfway they swap. The first duo at
the flag wins.

The name of the famous falling-block game is a trademark: no text, image or address of
this game uses it. The colours of the pieces are our own.

## 2. Core loop

1. The builder drops pieces of four blocks onto a board **8 wide**.
2. The climber, on the same board, steps up them **one block at a time**.
3. Halfway up, the two swap roles.
4. The first duo whose climber stands level with the flag, **16 rows** up, wins the round.

**Win condition:** first duo at the flag. If the time runs out, the duo that got highest.
Every duo gets the same pieces in the same order.

### 2.1 The climber

- Steps left or right; a step into a block climbs it when it is one high and there is room
  above both. Falls any distance unharmed. Starts at the foot of the right wall.
- Stands on the falling piece as on any other block.

### 2.2 A piece on the climber

What counts is how many blocks the piece has **in the climber's column**:

- **One:** the climber hops on top, and rides it down.
- **More, or no room to hop:** squashed. The piece is destroyed, and so is the whole row
  the climber stood in. They are back in the same place **1 s** later; meanwhile nothing
  touches them.

Both see where the piece will land, in red and crossed out if it would squash.

### 2.3 Stuck

A climber under an overhang, or down a narrow well, may have no way out. The **builder
alone** has a button, *Free them*, at the price of a squash: the piece and the climber's
row. It pulses when the climber cannot get anywhere.

### 2.4 Lines and attacks

- A full row is destroyed, and what is above comes down. **The flag does not move**, so a
  line costs its duo a row.
- **Two lines or more at once** cost every other duo as many rows, drawn at random among
  those they have. The rows flash for 1 s first. Two for two, three for three, four for
  four: with less, an attack would always lose ground.
- Blocks above the flag are cut off when a piece settles, so the board never locks up.

### 2.5 The swap

The first time the climber stands 8 rows up, on settled blocks, the roles swap, once. The
duo's board stops for 2.5 s: it turns over, the two names cross, the controls change. The
piece goes back to the top. **The character on the board stays the same**, the first
climber's avatar, whoever steers it.

## 3. Modes / variations

One: `classic`.

## 4. Screens

Lobby → countdown → round → results.

- **Lobby:** the duos as they will play, and *Change duos* for the host, which goes through
  every possible pairing. With an odd number of players, Start is off and says why.
- **Round:** the duo's board, the same on both phones; at its side the next piece and a
  small board per rival duo. At the bottom, the controls of one's role.
- **Results:** duos in order, by height.

## 5. Inputs & sensors

Touch only, no permission.

- **Builder:** left, turn, drop, right, in that order, and *Free them*. Or by swipe anywhere
  above the buttons: sideways to move, up (or a tap) to turn, down to drop.
- **Climber:** two large buttons, left and right, held to keep going; or a swipe sideways,
  one step per cell crossed.

Keyboard: arrows and space.

## 6. Networking

The referee owns the boards, the climbers and every rule. The builder's phone owns the
falling piece until it settles; the climber's phone runs its steps at once and again on
what the referee says. The rules are one file, `shared/climbDuo.ts`, run by all.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `climb-piece` | client → server | `{roundId, n, rev, x, y, r, lock}` | Where my piece is; `lock` to settle it |
| `climb-step` | client → server | `{roundId, k, dir}` | My `k`th step |
| `climb-free` | client → server | `{roundId}` | *Free them* |
| `climb-now` | server → clients | piece, climber, last `k` heard | What moved: the piece to its duo, the climber to all |
| `climb-board` | server → clients | one duo, whole | Its board changed |
| `climb` | server → clients | the round | At the start, on a return, at the end |

A lock the board refuses is answered with the whole board. A piece whose `n` or `rev` is not the referee's is ignored: the board changed under it, and
the phone is about to hear where its piece now is. The round lives in memory and is
written down every 5 s.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Odd number of players | No start |
| A player leaves | Their duo has 10 s to be whole again, then is out; the others play on |
| Every duo out | The round ends |
| Nobody reaches the flag | After 5 minutes the highest duo wins; equals share it |
| Joiner mid-round | Watches the first duo |

## 8. Anti-cheat

The referee refuses a piece that overlaps the board or rises, a drop that does not rest on
anything, and a step the board does not allow.

## 9. Safety

None required.

## 10. Data & privacy

Moves, relayed for the round and never stored beyond it.

## 11. Accessibility

Pieces differ by a mark as well as by colour, and danger by a pattern as well as red.
With reduced motion the swap is a fade.

## 12. Open questions

Board size, fall speed and attack strength, to be tuned on real thumbs. Simulated duos
reach the flag in 11 pieces when they aim well, 16 when three in ten fall anywhere.
