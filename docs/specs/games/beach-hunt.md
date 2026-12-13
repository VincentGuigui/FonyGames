# Beach Hunt

| | |
| --- | --- |
| **Slug** | `beach-hunt` |
| **Catchy sentence** | *Detect, dig, pry it open. The beach pays the fastest* |
| **Illustration** | `www/src/games/beach-hunt/art/card.svg` — a beach seen from above, rippled sand with mounds and hollows, a metal detector sweeping over a half-dug hole where a chest's corner shows, a beach ball and a gold coin nearby |
| **Players** | 1–8 |
| **Round length** | 3 min |
| **Inputs** | touch (+ sound for the detector, + vibration) |
| **Accent colour** | `#F2B544` |
| **Status** | building |

## 1. Pitch

The same beach on every phone, seen from above: mounds and hollows of sand, and
treasures buried at random spots and depths. Sweep the metal detector and
listen to its radar ping faster, dig with your hand or the shovel, pry chests open with
the screwdriver or smash them with the hammer — and drag what you find into your
bag before someone else does. Every object can be won or ruined by the tool you
use on it. Three minutes, the biggest bag wins.

## 2. Core loop

How to play (`card.ts`, [game-chrome.md](../../design/game-chrome.md) §2):
concept *"Dig up the treasures and bag them before the others."* — sweep the
detector to find metal; swipe to dig; the wrong tool breaks things.

1. The host starts; the referee draws **one seed**. Every phone builds the same
   beach from it (`shared/beachHunt/`): the sand's height map and every buried
   object, with its spot and depth. 3·2·1, then **3 min** (`BEACH_ROUND_MS`).
2. A **toolbar** at the top: 🔍 detector, 🪣 shovel, 🪛 screwdriver, 🔨 hammer,
   ✋ hand, 👜 bag. One tool is active at a time; the gesture on the beach means
   what the tool does (§2.3).
3. **Detect**: with the detector, its coil sits under the finger and stays where
   the finger last was; it pings like a radar (a struck tone with its echo) all
   the while, faster and higher the nearer the
   closest **detectable** (metal) object still in the sand — it hears nothing
   further than about a fifth of the beach's width (`DETECT_RANGE`) — and right on top
   goes *bip-bip-biiip* with a vibration. It says nothing of non-metal objects.
4. **Dig**: swipe on the sand. The sand under the swipe goes down and is
   **thrown in the swipe's direction**, where it piles up — so dig one way and
   you bury what is on that side. The hand digs a little; the shovel a lot.
5. An object becomes **uncovered** when the sand over it is dug down to its
   depth. It is then drawn on the beach and anyone can act on it.
6. **Bag**: with the hand, drag an uncovered object onto 👜 to bank its value.
   It leaves the beach for everyone. **Only what lies on the sand can be
   taken**: an object in a player's hand is theirs until they let go (or 4 s
   without news, `BEACH_HOLD_MS`); revealed coins are anyone's.
7. At 3 min the round ends: the biggest bag wins.

**Win condition:** highest bag value at 3 min; a tie at the top is shared.
**Scoring:** the sum of the values of everything in the bag. Everyone's total
shows live at the bottom of the screen.

### 2.1 The beach

- A **height map** of 64 × 112 cells over the whole portrait screen (`x` 0..1,
  `y` 0..1). Heights 0..1, a smooth noise of mounds and hollows (base 0.5,
  ±0.25). Drawn as shaded sand: lighter on the tops, darker in the hollows,
  ripples, a little wet sand at the deep end.
- Every object has a **spot** (`x`, `y`), a **footprint** (radius) and a
  **depth**: the height its top sits at. It is uncovered once the sand over its
  centre is at or below its depth.
- **Shared**: digging is shared — the referee applies every dig in order and
  relays it, so the beach is the same on every phone and a hole one player
  digs is there for everyone.

### 2.2 The objects

Values and counts per beach (to tune):

| Object | Detectable | Count | Value | Notes |
| --- | --- | --- | --- | --- |
| 💍 Jewel | ✅ metal | 2 | 30 | Broken (10) if a screwdriver or hammer touches it |
| 🧰 Metal chest | ✅ metal | 1 | — | Holds the map. Opens with 30 hammer taps, or 10 screwdriver circles |
| 🗺️ Map | — | in the metal chest | 0 | Hand: shows the beach with a hand-drawn ✗ on the gold chest, until its ✕ button. Seen once by anyone, the gold chest exists (below) |
| 🪙 Gold chest (wood) | ❌ | 1 | 50 × 1 | Not there until someone has seen the map; it then appears at its spot **under the sand as it is then**. Screwdriver: 10 circles open it — 50 coins, 1 point each, shown in piles on top of it (one pile per hand's take). It cannot be dragged. Hand takes 4 at a time, shovel 8. Hammer: it **breaks** and the coins scatter wider; then any tool's touch takes the coins under it |
| 📦 Jewel chest (wood) | ✅ (the jewel in it) | 1 | 30 | Opens with exactly 30 hammer taps or 10 screwdriver circles. **One tap or one circle too many** breaks the jewel inside (10) |
| 🏐 Beach ball | ❌ | 2 | 10 | Deflated (1) if a shovel, screwdriver or hammer touches it — never by the hand |
| 🔩 Screw | ✅ metal | 4 | 2 | |
| 🐚 Shell *(proposed)* | ❌ | 4 | 3 | Cracked (1) by the hammer |
| 🪙 Old coin *(proposed)* | ✅ metal | 3 | 15 | Bagged with the hand only; the shovel flips it away a little |

### 2.3 The rules engine

Every interaction is **one table**, `shared/beachHunt/rules.ts`: for an object
in a given **state**, what a **tool action** does — the next state, and what
happens (a coin count taken, a value lost, a sound). The phones use it to draw
and to predict; the **referee** applies it, so two players acting on the same
object at once resolve in the order the referee hears them.

Tool actions, recognised on the phone from the gesture:

| Tool | Gesture | Action |
| --- | --- | --- |
| 🔍 Detector | slide | `detect` — beeps only, never changes anything |
| 🪣 Shovel | swipe on sand | `dig` (strong); on an object: `touch` |
| ✋ Hand | swipe on sand | `dig` (weak); drag object → 👜: `bag`; tap the map: `read` |
| 🪛 Screwdriver | one circle drawn on an object | `turn` |
| 🔨 Hammer | tap on an object | `hit` |
| 👜 Bag | — | the drop target, shows the bag's value |

States and transitions (excerpt; the table is the source of truth):

| Object | State | Action → result |
| --- | --- | --- |
| Jewel | `whole` | `bag` → banked 30 · `turn`/`hit` → `broken` |
| Jewel | `broken` | `bag` → banked 10 |
| Metal chest | `closed(hits, turns)` | `hit` → hits+1, at 30 `open` · `turn` → turns+1, at 10 `open` |
| Metal chest | `open` | the map lies in it: `read` → shows it, `mapSeen` |
| Gold chest | `closed(turns)` | `turn` → at 10 `open(50)` · `hit` → `broken(50)`, coins scattered |
| Gold chest | `open(n)` | `bag` by hand → n−4, +4 · by shovel (`touch`) → n−8, +8 |
| Gold chest | `broken` | each scattered coin: any tool's touch over it → +1 |
| Jewel chest | `closed(hits, turns)` | like the metal chest; once `open`, one more `hit`/`turn` → jewel `broken` |
| Beach ball | `full` | `bag` → banked 10 · `touch`/`turn`/`hit` → `flat` |
| Beach ball | `flat` | `bag` → banked 1 |
| Screw | — | `bag` → banked 2 |

A tool on an object it has no rule for does nothing. A covered object takes no
action at all — only the sand over it does.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` | *Biggest bag in a minute* | baseline, the only mode |

## 4. Screens

Lobby → 3·2·1 → round → results, portrait, the standard flow.

```
 ┌──────────────────────────┐
 │ 🔍 🪣 🪛 🔨 ✋   👜 42    │  toolbar · my bag
 │                          │
 │   sand, mounds, hollows  │  the beach (canvas):
 │        ◌  hole           │  height-shaded sand,
 │     🏐      ▒ 🧰 corner   │  uncovered objects,
 │                          │  sand thrown by swipes
 │                          │
 │ 0:42  🦊 30 · 🐸 12 · 🐳 8│  time · everyone's score
 └──────────────────────────┘
```

- **Rendering**: one `<canvas>` for the beach and everything on it — the sand
  re-shaded from the height map each frame, objects as sprites (`art/*.svg`),
  dug sand as particles that settle where they land. Only the toolbar and the
  score strip are DOM (buttons the player taps, and live text).
- An object **nearly uncovered** (sand within a little of its depth) shows a
  corner first, growing as the sand goes down.
- **The others**: where each is digging, their avatar shows for a moment; an
  object in someone's hand carries their avatar.
- **An open chest**'s treasure (🗺️, 💍, 🪙 and the count) rises out of it,
  drawn over the chest and over everything; a chest's touch area is wider than
  its drawing, so a finger on the treasure takes it.
- **What a chest asks**, a verb pulsing under it, for the tool in hand: *Tap
  ×23* with the hammer, *Turn ×7* with the screwdriver, both counts with any
  other tool; *Smash it!* on the gold chest with the hammer; *Read the map*,
  *Tap: 4 coins* / *Shovel: 8 coins* once open; *Careful: it breaks!* on an
  open jewel chest with the hammer or the screwdriver; and *Put in the bag* on
  anything small (jewel, screw, shell, coin, ball, the open jewel chest's jewel)
  the moment it can be picked up.
- **News for everyone**, in a banner: a chest opened, the gold chest smashed,
  the map read (not shown to its reader, whose map it would cover), a find
  worth 15 or more bagged (not shown to the finder, who sees their bag).
- **Feedback** for each action: dig spray, hammer clang and shake, screwdriver
  creak and a progress ring (circles so far / 10), coins flying to the bag, the
  ball's hiss when it deflates, a crack for a broken jewel.
- **The map** fills the screen until its ✕ button (top right of the map): the
  beach in sepia with a hand-drawn ✗. Nothing is dug under it while it is open.

## 5. Inputs & sensors

Touch only. The detector's beeps use Web Audio: a beep every 600 ms far away
down to every 60 ms on top of the object, pitch rising with it; also a short
vibration per beep where supported. Sound off: the detector shows a pulsing
ring whose speed tells the same.

**Fallbacks:** none needed (touch only). Without sound, the visual pulse.

## 6. Networking

The referee owns the beach after the seed: the height map, every object's
state, every bag.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `beach-dig` | client → server | `{roundId, x, y, dx, dy, tool}` | One swipe segment: dig there, throw that way |
| `beach-act` | client → server | `{roundId, object, action}` | A tool action on an uncovered object (`bag`, `hit`, `turn`, `touch`, `read`) |
| `beach-hunt` | server → all | state | Seed, clock, every object's state, bags, phase, winner |
| `beach-dug` | server → all | `{from, digs, by}` | The digs applied since the last, in order, for every phone to replay, and who dug them |
| `beach-act` `grab` / `drop` | client → server | `{roundId, object}` | The hand closes on an object / lets it go |

Digs are batched (sent every 150 ms, so with the coin sweeps a player stays well inside the room's 20 messages a second); the
dig itself is a pure function in `shared/`, so every phone replays the same
digs and lands on the same beach. A phone predicts its own dig at once and
reconciles when the referee's batch arrives.

## 7. Failure & edge cases

- **Two players act on one object at once**: the referee applies both, in the
  order it hears them; the loser of a race to the bag sees it vanish.
- **Leaving**: the bag stays and can still win.
- **Rejoining**: the state and the digs so far bring the beach back.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

Actions are checked against the rules table and the object's state on the
referee (an object must be uncovered, the tool must apply); a phone cannot bank
what it cannot reach. Dig rate is capped per player.

## 9. Safety

Nothing to add.

## 10. Data & privacy

Digs and actions, relayed in the room for the round, never stored.

## 11. Accessibility

The detector has a visual pulse as well as sound. Objects differ by shape, not
colour alone. Reduced motion: no screen shake, sand settles without flying.

## 12. Decisions (taken at build, open to playtest)

- **3 min**, with the counts as asked (30 taps, 10 turns); a progress ring on a
  chest shows how far it is.
- **The jewel chest** opens on its count; one more tap or turn breaks the jewel.
- **The map** shows the ✗ only to whoever reads it; the gold chest exists for
  everyone from then on.
- **Shell and old coin** are in; no crab or bottle yet.
- Counts and values in §2.2 are first guesses.
- The phone draws the sand as the referee's digs come back (no local
  prediction), with sand thrown at once under the finger, so a swipe answers
  immediately and every beach stays the same.
