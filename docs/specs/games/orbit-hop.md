# Orbit Hop

| | |
| --- | --- |
| **Slug** | `orbit-hop` |
| **Catchy sentence** | *Travel from planet to planet, as high as you can* |
| **Illustration** | `www/src/games/orbit-hop/art/card.svg` — a column of glowing planets climbing into a starry sky, a bright ball leaving one orbit on a dotted straight line towards the next |
| **Players** | 1–8 |
| **Round length** | 3 min (Normal) · open-ended (Infinite) |
| **Inputs** | touch (one tap) |
| **Accent colour** | `#7C5CFF` |
| **Status** | building |

## 1. Pitch

Your avatar circles a planet. Tap, and it lets go along the line it was
travelling — then every planet on the screen pulls on it, bending its flight.
Cross a planet's orbit and you are caught: higher up if you aimed well, two
planets higher on a lucky slingshot, back down if you fell short. Lost in space,
you are back on your last planet at once. Everyone climbs the same chain
of planets, which tightens and speeds up the higher it goes; the bar on the
side shows who is where. Three minutes, highest wins — or the endless Infinite map. One gesture, one
decision — *when* — and a miss costs a moment, never the round.

## 2. Core loop

How to play (`card.ts`, [game-chrome.md](../../design/game-chrome.md) §2):
concept *"Hop from planet to planet, to infinity and beyond."* — one tap to
take off; planets pull you in; watch out for barren moons and black
holes.

1. The host starts; the referee draws **one seed**. Every phone builds the same
   chain of planets from it (`shared/orbitHop.ts`). 3·2·1, then **3 min** (Infinite: no clock).
2. My satellite — **my avatar** — **orbits** my current planet at its orbit
   radius, at the planet's own speed, sped up over the round (×1.7 after 3 min; Infinite does not speed up with time).
   Its turning direction flips after every try, caught or lost.
3. **Tap**: it leaves along its tangent at a fixed speed.
4. In flight, **every planet within about a screen's height pulls on it**
   (`G·M = 0.8 × orbit radius`, inverse square, integrated in 4 ms steps), so the
   path is ballistic, never a straight line.
5. The first planet whose orbit radius it crosses **catches** it — any planet: it
   can skip one, or fall back onto a lower one or the one it left (not within
   0.3 s of leaving). It then orbits that planet from where it arrived.
6. If the flight ends without a catch (it leaves the screen on any side — top included — or flies 2.4 s), the
   ball is **lost**: 0.15 s later it is back orbiting the planet it left.
7. At 3 min the round ends. Infinite never ends: each player leaves with
   Settings → Quit, and the room clears once the last one has gone.

**Win condition:** highest planet reached when the round ends (falling back does not lower
it); a tie goes to whoever got there first.
**Scoring:** planets reached.

### 2.1 The chain

- Positions in **world units**: `x` 0..1 across the screen, `y` upwards, one
  unit being the screen's width. Planet 0 sits at the bottom centre.
- Planet `n+1` is placed `0.34 + 0.18·d` above planet `n` (`d` the difficulty,
  0 → 1 over the first 40 planets) and sideways at random within the screen.
- Orbit radius `0.11 − 0.04·d`; angular speed `2.8 + 3.2·d` rad/s; ball speed 1.6 units/s.
- From planet 25 on, one planet in three **drifts** sideways (a slow sine), so
  the target moves.
- From planet 15 on, one planet in three has a **guard moon** (two in three from
  planet 50): a small rock circling at 1.75× the orbit radius, at its own speed.
  A flight that touches it is **lost**, like a miss. Drawn as a barren grey moon, cracked.
- From planet 60 on, one guarded planet in two has **two moons**: opposite on
  the same ring, crossing on the same ring (opposite ways), or on two rings
  (1.75× and 2.4× the orbit radius).
- From planet 28 on, one planet in four has a **black hole** half-way up to the
  next, on the far side of the screen from the straight path; half of them drift
  sideways like the drifting planets. It pulls like a planet but harder
  (`G·M = 0.11`, above any planet's) and a flight that touches it (radius 0.03)
  is **lost**. Drawn as a black core in an orange-to-violet swirl.

### 2.3 Bonuses and maluses

From planet 8 (24 in Infinite), about one planet in six carries a **bonus**
(green ring) or a **malus** (red ring) — 55 % bonuses, 45 % maluses, then a kind
at random within the family — drawn from the seed like everything else. It
triggers when my ball reaches that planet — caught, or arriving by rocket,
grapple, portal or fall, so two portals can chain — **once per player**; its
badge then disappears for me. An announcement names it; what I hold or suffer
shows under the status bar.

| | Kind | Lasts | Effect | Taken again |
| --- | --- | --- | --- | --- |
| 🪝 | Grapple (bonus) | until used, one charge | My next tap **on a planet** — any one on screen, higher or lower — fires a beam that reels my satellite straight to it at 2.4 units/s, ignoring gravity, moons, black holes and other planets. A tap elsewhere is a normal let-go. | charges add up |
| 🤖 | Autopilot (bonus) | 10 hops | Lets go by itself, only when the flight lands higher. The **maluses** of the planets its hops land on do nothing (used up); bonuses still count. My own taps still work. | +10 hops |
| 💫 | Gravity+ (bonus) | 14 s | Counted from the planet I am on, all along: it pulls **nothing**, the next one ×2, then ×4, ×8, ×16 (the fourth, when on screen); the others as usual. The moons and black holes disappear. | the end restarts |
| 🚀 | Rocket (bonus) | 4.5 s (15 planets × 0.3 s) | +15 planets: flies in a **straight line** to the target planet, ignoring everything, and lands on its orbit. | — |
| 🌀 | Portal (bonus) | 4.5 s | +20 planets: the satellite bursts into sparks (0.9 s), the sky scrolls up to the far planet (3 s), the sparks gather and it reappears in orbit there (0.6 s). | — |
| ⬇️ | Fall (malus) | instant | −5 planets; the best height is kept, only time is lost. | — |
| 🌪️ | Spin (malus) | 5 s | My orbit turns twice as fast: half the window to let go. | the end restarts, no stacking |
| 🧲 | Heavy (malus) | 5 s | Gravity (planets and black holes) ×1.8 on my flights. | the end restarts |
| 🌚 | Moons (malus) | 10 s | One extra guard moon on every planet, 2.1× the orbit radius. | the end restarts |
| ☄️ | Asteroid (malus) | 3 s, then 20 s broken | A drawn asteroid (a cratered rock with a glowing tail) closes in slowly on the planet it was taken on, then breaks it: for me it is gone — no pull, no catch, a few fragments — and it grows back 20 s later. Still orbiting it at impact, I drop to the planet below. | — |

Effects are the player's own and played on their phone; the others see the
result through the ball messages. The referee allows one portal's jump on top
of the quickest honest climb (§8).

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `classic` (Normal) | *3 minutes to get as high as you can.* | baseline: a random seed, 3 min |
| `infinite` (Infinite) | *An endless map. Beat the world record.* | the fixed seed `INFINITE_SEED` — every room, every game is the same map; 5 000 planets; every difficulty threshold (in planets) ×3, so it hardens three times slower; orbits start half as fast again (4.2 rad/s, rising to the same 6 rad/s); no spin-up with time; no clock and no end — each player leaves with Settings → Quit; a player gone for good drops out of the crowd other rooms see |

### 3.1 Infinite: the crowd and the milestones

Every Infinite game is on the same map, so players can see each other across
rooms — anonymously, as counts.

- **Crowd.** Every `ORBIT_SYNC_MS` (2 s) a playing room tells **Boards** (one
  shared object, `worker/boards.ts`) which planet each of its players is on
  now (from their last ball), and gets back how many players **from other
  rooms** are on each planet. Players in my own room are already drawn as
  avatars. Each planet draws its crowd as a **spiral of dots**: white at 50 %,
  one CSS pixel each, a pixel apart along the spiral and between turns, ten
  turns at most (about 1 000–1 600 dots, more is drawn full), starting just
  outside the orbit. The whole spiral turns slowly, **alternating direction
  from one planet to the next**; it stays still under reduced motion.
- **Milestones.** Every 50 planets (`MILESTONE`), Boards counts how many
  players have ever reached it. A player counts once per milestone per game
  (there are no accounts, so the same person in two games counts twice). The
  map draws a **dashed line** across the screen at that planet's height,
  labelled `🏁 50 · 37 players`.
- **Data flow** (sizes are JSON as sent, for a full 8-player room):

  | # | Step | From → to | Transport | When | Content | Size |
  | --- | --- | --- | --- | --- | --- | --- |
  | 1 | New height | phone → room | WebSocket | each catch that beats my best | `orbit-height {roundId, height}` | ~50 B |
  | 2 | Where I am | phone → room → room's phones | WebSocket | each launch, catch, loss | `orbit-ball {roundId, ball}` | ~150 B |
  | 3 | Milestone crossed | kept in the room's state | Room DO storage | with step 1, when the height passes a multiple of 50 | one level per player per milestone, until the next sync | ~4 B per level |
  | 4 | Sync | room → Boards | Durable Object RPC, inside Cloudflare | every 2 s while an Infinite round plays | game slug, room code, each player's planet, levels just crossed | ~60–120 B |
  | 5 | Tally | Boards | Boards' storage (SQLite, Cloudflare), one record per game | only when a sync brings levels | `{50: n, 100: n, …}` | ~10 B per level |
  | 6 | Live places | Boards | memory only, dropped after 6 s of silence | every sync | each room's player planets | ~8 B per player |
  | 7 | Answer | Boards → room | RPC return | every sync | `[planet, players]` from other rooms, `[level, players]` | ~8 B per occupied planet + ~10 B per level |
  | 8 | Shown | room → each of its phones | WebSocket | every 2 s | `orbit-crowd {roundId, crowd, milestones}` | ~0.1–2 KB |

  A milestone reached is on every map within about 4 s: up to 2 s for the
  player's room to sync, up to 2 s for each other room's next sync.
- Boards is generic, keyed by game slug, for leaderboards other games will
  share. A named leaderboard waits for accounts: without one, attaching a name
  to a score would be wrong.

## 4. Screens

Lobby → 3·2·1 → round → results, portrait. The round is one canvas: a starry
sky scrolling up with me, the planets as glowing discs (no orbit ring),
the other players' satellites, smaller and fainter, my avatar as the satellite, glowing in its colour, with a trail in its colour that fades out over about 100 px. A **height bar** (not in Infinite) on
the right shows every player's avatar at their height. The status bar shows the
time and my height. A miss flashes the screen edge red.

Sounds, synthesised, all from one hollow, spatial voice (two soft tones through
a short comb filter and an echo, no vibrato): a **0.45 s glide up** at each
take-off; caught, the same voice **gliding down and settling** into orbit over
a soft low "whum" (0.35 s, a semitone higher per planet, wrapping every
octave); on a loss the glide fades while its **echo** falls away (about 1 s) —
swallowed by a black hole, a deep swirl sinks and slows instead; a chime up
for a bonus, a buzz down for a malus, a zap for the grapple's beam.

## 5. Inputs & sensors

One tap anywhere on the canvas. Nothing else.

## 6. Networking

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `orbit-height` | client → server | `{roundId, height}` | My height after a catch |
| `orbit-ball` | client → server | `{roundId, ball}` | My ball after a launch, a catch or a loss |
| `orbit-crowd` | server → all | `{roundId, crowd, milestones}` | Infinite, every 2 s: `[planet, players]` from other rooms, `[level, players]` ever |
| `orbit-hop` | server → all | state | Seed, clock, every player's height and when they reached it, phase, winner |
| `orbit-ball` | server → all | `{roundId, id, ball}` | A player's ball, checked and relayed |

Everything about the chain is built on every phone from the seed; flights are
the phone's own. Each phone flies the others' balls on from the last one they
sent, on the room's clock, so they are seen orbiting and flying; their next
message corrects any drift. The referee keeps only heights.

## 7. Failure & edge cases

- **Leaving**: the height stays on the board and can still win.
- **Backgrounded / network drop**: the ball waits on its planet; on return the
  clock has moved on.
- **Solo test**: one phone, no ranking.

## 8. Anti-cheat

A height only goes up, and never faster than one
planet every 0.25 s since the start (the quickest honest hop) plus one portal's 20. A phone could
still claim a height it did not fly; between friends in one room, the bar shows
it.

## 9. Safety

Nothing to add.

## 10. Data & privacy

One number per player, for the room's lifetime.

## 11. Accessibility

One tap, no precision of position. Reduced motion: no screen flash, no trail.
Height is text in the status bar.
