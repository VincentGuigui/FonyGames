# Specifications index

Specs come **before** code (AGENTS.md §5). A game is not built until its spec is
written, registered here, and validated by the maintainer.

| Spec | What it covers | Status |
| --- | --- | --- |
| [hub.md](hub.md) | The entry point: game grid, cards, navigation | 📝 draft |
| [game-spec-template.md](game-spec-template.md) | Template to copy for a new game | ✅ stable |
| [join.md](join.md) | How players get into a room: link/code/QR, and the smart-join design | 📝 tier 1 built, tier 2 specced |
| [backoffice.md](backoffice.md) | Operator view: health, Cloudflare usage, aggregate activity, feature flags. **PHP on the web host** | 🚧 building |
| [seo.md](seo.md) | Link previews (`og:`/`twitter:`), and the hub's HTML rendered by PHP per request | 🚧 building |
| [i18n.md](i18n.md) | English + French: browser detection, the shared picker, translating a card | ✅ built |
| [analytics.md](analytics.md) | The Cloudflare beacon, the activity log, and the admin dashboard | ✅ built |

## Game catalogue

Each game is sold by **one illustration + one catchy sentence**. Status:
`💡 idea` (one-liner only) → `📝 draft` (spec written) → `✅ approved` →
`🚧 building` → `🎮 live`.

| Game | Catchy sentence | Input | Players | Status |
| --- | --- | --- | --- | --- |
| Random game | *Can't decide? Let the dice choose for you* | touch | 1–10 | 🎮 built — a redirector, not a spec'd game; picks any built game at random |
| [Pass the Bomb](games/pass-the-bomb.md) | *Bump phones to pass the bomb before it blows* | bump / motion | 3–8 | 🎮 beta — untested on real phones bumping |
| [Shake Rush](games/shake-rush.md) | *Shake like your life depends on it — first to the finish wins* | motion | 2–8 | 🎮 beta — distance and threshold untested on real arms |
| [Steady Hand](games/steady-hand.md) | *Hold your phone perfectly still. Longer than everyone else* | motion | 2–8 | 🎮 beta — tolerance curve untested on real hands |
| [Tap Duel](games/tap-duel.md) | *The fastest thumb in the room takes the round* | touch | 2–8 | 🎮 `pistol` live · `sprint`/`simon` to come |
| [Tap Fighter](games/tap-fighter.md) | *Pick six moves, then watch the fight unfold* | touch | 2 | 🎮 beta — balance and animation timing untested on two real phones |
| [Ghost Hunt](games/ghost-hunt.md) | *Sweep the room for ghosts only your phone can see* | orientation + camera | 2–10 | 🎮 beta — cone and dwell untested in a real room |
| [Spill](games/spill.md) | *Fling your water at the neighbours before they flood you* | touch | 2–4 | 🎮 `ring` beta — numbers untested on a real table |
| [Goat Siege](games/goat-siege.md) | *Shoo the neighbours' goats before they eat your cabbages* | touch | 2–4 | 🎮 beta — balance untested |
| [Sling Puck](games/sling-puck.md) | *Sling every puck onto their side before they sling them back* | touch | 2 | 🎮 `classic` beta — puck count and gap width untested |
| [Cat and Mouse](games/cat-and-mouse.md) | *One cat, a floor full of mice, and nowhere to hide* | touch | 2–6 | ✅ `chase` built · beta |
| [Grid Attack](games/grid-attack.md) | *Break their grid before they break yours* | touch | 2 | 🎮 beta — the **only landscape board**; two-second fuse untested by two people in a room |
| [Squash Mosquitoes](games/squash-mosquitoes.md) | *Squash all 66 before anyone else does* | touch | 2–8 | 🚧 building |
| [Neon Fall](games/neon-fall.md) | *Dodge five lanes of neon fire, or shoot down what falls* | orientation + touch | 2 | 🎮 beta — plain `<canvas>`; numbers untested on real phones tilting |
| [Tap Tap Music](games/tap-tap-music.md) | *Switch off every lamp as fast as you can* | touch | 2–8 | 🎮 beta — checkpoint and window size untested on real thumbs |
| [Tic-Tac-Tic-Tac-Toe](games/tic-tac-tic-tac-toe.md) | *Win the little boards to conquer the big one* | touch | 2 | 📝 draft — awaiting approval |
| [100 Taps](games/hundred-taps.md) | *Find them in order. Fastest fingers win* | touch | 2–8 | 🎮 beta — checkpoint size, window size and pitch curve untested on real thumbs |
| [UFO Hunt](games/ufo-hunt.md) | *One saucer, everyone's lasers. Highest score wins* | orientation + camera | 2–10 | 🎮 beta — scope, cooldown and round-length numbers untested on real thumbs |
| [Aliens love cows](games/aliens-love-cows.md) | *Pick a barn. Dodge the beam* | touch | 2–8 | 🎮 beta — the hover/transit/abduction timing and a full 8-cow pileup on one barn untested on real thumbs |
| [Tiles Surfer](games/tiles-surfer.md) | *Tap the tile the instant it hits the line* | touch | 1–8 | 🎮 beta — spawn cadence, safety cap and difficulty curve untested on real thumbs |
| [Gravity Shooter](games/gravity-shooter.md) | *Leverage the planets’ gravity to destroy the enemy* | touch | 2 | 🎮 beta — gravity strength and hit radius untested on real thumbs |
| [Asteroid Race](games/asteroid-race.md) | *Dodge the rocks, blast the rest, get there first* | orientation + touch | 1–8 | 🎮 beta — the field's own numbers untested on real thumbs ([#24](https://github.com/VincentGuigui/FonyGames/issues/24)) |
| [Color Match](games/color-match.md) | *Match the colour. Three seconds. No second guesses* | touch | 1–8 | 🎮 beta — the ladder's own numbers untested on real thumbs ([#26](https://github.com/VincentGuigui/FonyGames/issues/26)) |
| [Color Hunt](games/color-hunt.md) | *Hunt that exact colour down in the room around you* | camera | 2–8 | 🎮 beta — camera-only, no fallback (AGENTS.md §4); the miss threshold untested in a real room ([#27](https://github.com/VincentGuigui/FonyGames/issues/27)) |
| [Math-o-matic](games/math-o-matic.md) | *Four answers, one is right, three lives* | touch | 2–8 | 🎮 beta — the answer window and the distractor mix untested on real thumbs ([#5](https://github.com/VincentGuigui/FonyGames/issues/5)) |
| [Tilt Race](games/tilt-race.md) | *The car holds still. Tilt the world around it* | orientation + touch | 2–8 | 🎮 beta — the skid, the turn rate and the circuit's own length untested on real phones ([#14](https://github.com/VincentGuigui/FonyGames/issues/14)) |
| [Scream Meter](games/scream-meter.md) | *Ten rounds. Loudest total wins. Mind the neighbours* | mic | 2–8 | 🎮 beta — the catalogue's first mic game; the sustain window and the per-round floor untested in a real room ([#15](https://github.com/VincentGuigui/FonyGames/issues/15)) |
| [Together in the Dark](games/together-in-the-dark.md) | *One match at a time, guide him out of the woods* | touch | 1–8 co-op | 🎮 beta — the turn timer and the terrain-memory rule untested in a real room ([#20](https://github.com/VincentGuigui/FonyGames/issues/20)) |
| [Ball Bounce](games/ball-bounce.md) | *Bank it off two walls and through the hoop* | touch | 2 | 📝 draft — awaiting approval ([#21](https://github.com/VincentGuigui/FonyGames/issues/21)) |
| [Crowd Race](games/crowd-race.md) | *Tilt through the crowd. First up the street wins* | orientation | 1–8 | 🎮 beta — the bounce impulse, obstacle density and course length untested on real thumbs ([#25](https://github.com/VincentGuigui/FonyGames/issues/25)) |
| [Rhino Spin](games/rhino-spin.md) | *Throw your phone. Count the spins. Mind the ceiling* | motion | 1–8 | 🎮 beta — motion-only, no fallback, and the one throwing mechanic in the catalogue (AGENTS.md §7); the spin count untested on a real throw ([#49](https://github.com/VincentGuigui/FonyGames/issues/49)) |
| [Maximum Jump](games/maximum-jump.md) | *Sprint, hit the line, fly. Longest jump wins* | touch | 1–8 | 🎮 beta — the run-up rhythm, the take-off band and the drag term untested on real thumbs ([#48](https://github.com/VincentGuigui/FonyGames/issues/48)) |
| [Blink Tapper](games/blink-tapper.md) | *Catch the blink. The quicker, the more points* | touch | 1–8 | 🎮 beta — flashes past the 3 Hz ceiling by explicit exception ([ui-guidelines.md](../design/ui-guidelines.md) §7); the ramp and the on-fraction untested on real thumbs |
| [Double Fusion](games/double-fusion.md) | *Swipe, merge, double and win!* | touch | 1–8 | 🎮 beta — Crescendo, Race and Highlander modes; round lengths, spawn mix and puzzle difficulty untested on real thumbs |
| [Tentacules](games/tentacules.md) | *Climb a wall of pegs, one tentacle at a time* | touch | 1–8 | 🎮 beta — reach, leap and gap spacing untested on real thumbs |
| [Vortex](games/vortex.md) | *Ride the vortex walls. First to the core wins* | orientation · touch | 1–8 | 🚧 building — the first 3D game, hand-written WebGL2 |
| [Brick Pong](games/brick-pong.md) | *Pong meets brick breaker, phone to phone* | touch · orientation | 2 | 🚧 building — two phones held top to top as one table |
| [Tale Clash](games/tale-clash.md) | *Fairy beats dragon. Troll beats fairy. Pick your hero* | touch | 2–8 | 🚧 building — turn and reveal timings untested in a real room |
| [Popcorn](games/popcorn.md) | *A hundred kernels pop. Catch them in mid-air* | touch | 1–8 | 🚧 building — sprite sheet; flight numbers untested on real thumbs |
| [Beach Hunt](games/beach-hunt.md) | *Detect, dig, pry it open. The beach pays the fastest* | touch | 1–8 | 🚧 building — counts, values and dig strength untested on real thumbs |
| [Orbit Hop](games/orbit-hop.md) | *Travel from planet to planet, as high as you can* | touch | 1–8 | 🚧 building — chain spacing and orbit speeds untested on real thumbs |
| [Puff Up](games/puff-up.md) | *Pump it up. Don't let it pop* | touch | 1–8 | 🚧 building — burst ranges and growth speed untested on real thumbs |
| [Core Breaker](games/core-breaker.md) | *Smash through the spinning rings, crack the core* | touch | 1–8 | 🚧 building — speeds and ring shares untested on real thumbs |
| [Color Bazar](games/color-bazar.md) | *Phones on the table. Grab your colour, on any of them* | touch | 2–8 | 🚧 building — timings and decoys untested round a real table |
| [Orbicube](games/orbicube.md) | *Turn the rings. Bring every colour back together* | touch | 1–8 | 🚧 building — ring gesture and difficulty climb untested on real thumbs |
| [Waterworld](games/waterworld.md) | *Swim out, drown, become the next island* | touch | 1–8 | 🚧 building — one sea shared by all players, new every week |
| [Jump on Me](games/jump-on-me.md) | *Climb, fall, turn to stone. Others will step on you* | touch | 1–8 | 🚧 building — one tower shared by all players, new every week |
| [Chained Coop](games/chained-coop.md) | *Chained together. Get rich, or get dragged* | touch | 2–8 | 🚧 building — weights, stretch and length untested on real thumbs |
| [Climb Duo](games/climb-duo.md) | *One drops the blocks. The other climbs them* | touch | 2–8, even | 🚧 building — board size and pace untested on real thumbs |
| [Maze Duo](games/maze-duo.md) | *One is lost in the dark. The other holds the light* | touch · orientation | 2–8, even | 🚧 building — maze size, pace and darkness untested on real thumbs |

### Idea notes (not yet specs)

- **Tap Duel** — reaction and rhythm duels; modes: pistol duel (tap on the
  signal, false start = loss), tap sprint, Simon-style sequence.
- **Spill** — phones flat in a ring; flick your water onto a neighbour's phone,
  aiming by their real position on the table. Empty to win, 40 drops to lose.
  Rendering is split behind a `Theme` interface, with water the one look shipped.
  Full spec written.
- **Goat Siege** — lob goats into a neighbour's vegetable patch; shooing one
  splits it into two kids that scatter. Last cabbage standing wins. Full spec
  written.
- **Cat and Mouse** — one player is the cat, the rest are mice on one shared
  floor; drag your own icon and it stops the moment you let go. Three lives each.
  The **first Profile B game** in the catalogue — the cat and the mice have to see
  each other, so positions genuinely go on the wire. Full spec written; awaiting a
  go-ahead before any code.
- **Sling Puck** — *passe-trappe* on two phones nose to nose. Each phone
  simulates its own half of the board locally at 60 fps; the only thing on the
  wire is a puck crossing the gap, which is what keeps continuous physics inside
  the cheap cost profile. Full spec written.
- **Neon Fall** — one player tilts a glowing glider smoothly across five
  unmarked lanes as it falls; the other has five lane-aligned triggers and a
  three-shot burst to shoot it down before it lands. No score, win or lose.
  Full spec written and approved; a PixiJS spike measured ~221 KB gzipped
  for the minimal import, over the whole per-game budget on its own, so it
  builds on a plain `<canvas>` instead, same as Goat Siege and Spill. Built
  and verified end to end in the browser.
- **Tap Tap Music** — 100 circles, **five live at once, tappable in
  any order**, from a shared, server-dealt order; a correct tap clears it
  and plays the next note of Shake Rush's own melody (which is already
  exactly 100 notes long, keyed to tap count rather than grid position), a
  wrong tap rewinds to the last checkpoint of ten rather than resetting
  the whole board — the softer of the two ideas §12 originally recorded,
  shipped as the base rule instead of the harsher full-reset the draft
  proposed. A timeline above the grid — a hundred accent-coloured marks,
  every tenth larger, passed ones turning green — makes a player's
  position and any rewind legible at a glance, even with clearing now
  happening out of order. First to clear all 100 wins, no score, just the
  clock. Built and verified end to end in the browser.
- **100 Taps** — Tap Tap Music's sibling, with the reveal mechanic removed:
  all 100 numbers are shuffled onto the grid and visible from the start, so
  a player already knows what's next (their own cleared count plus one) and
  the task is finding where it landed, rather than watching a moving window
  of live cells. A later pass added a window back in a different form
  (games/hundred-taps.md's own 2026-08-25 note): every number is still
  always visible, but only the next ten due are ever tappable at once,
  everything else a real disabled button — bounding the search without
  hiding anything. No music track — each tap plays a note a little higher
  than the last, from a formula rather than a fixed melody, so a checkpoint
  rewind naturally drops the pitch back down with it. The same checkpoint-
  of-ten rewind rule is reused unchanged. Cells are coloured by a computed
  gradient, pink (top-right) to violet (bottom-left), pure decoration —
  every cell always shows its own number regardless of state. Built and
  verified end to end in the browser: shared shuffle, gradient rendering,
  correct-tap advance, the tappable window sliding with progress and with a
  rewind, checkpoint rewind, and first-to-100 win all confirmed against a
  real Worker with two players.
- **UFO Hunt** — Ghost Hunt's own aiming and permission model (phone-aim,
  camera as scenery, per-player calibration, no compass) reused directly,
  with a new core loop: the invisible ghost becomes a visible, animated
  saucer, and instead of racing each other to separate targets, everyone
  fires at the **same shared health bar** — co-op damage, competitive
  scoring. A fixed center crosshair replaces the dial; tap anywhere to fire,
  and the closer the saucer was to center at that instant, the more damage
  (10 dead-center, linear down to 0 at the edge of the scope). A saucer's
  health starts at 50 and the next one is always 50 tougher. Camera and
  orientation are both hard-required with no fallback this time — a
  deliberate departure from Ghost Hunt's own "every denial has a landing
  place" design, argued in the spec. Built and verified end to end against a
  real Worker: solo mode, the permission primer granting both sensors from one
  tap, repeated dead-centre shots dropping the shared health bar and crediting
  score at the rate the impact formula predicts, and a kill spawning the next,
  tougher wave. Caught and fixed one real bug this way — the camera's video
  element was never receiving its stream on the round screen, because the
  effect attaching it depended only on the permission being granted, which
  happens in the lobby before that element even exists.

- **Color Match** — a target colour, three seconds, a quantised colour wheel and
  a luminance slider. The difficulty ladder from the issue is a table the
  generator reads rather than a staircase of `if`s, and past level 45 it is a
  formula that doubles the palette every five levels until the colour space runs
  out. The run ends when nobody in the room scores for three levels running, so
  the stopping point is a property of the room rather than a number. Scoring is
  redmean weighted-RGB distance — no dependency — shared with Color Hunt in
  `shared/color.ts`. Specced, approved and built; driven end to end in a browser.
- **Color Hunt** — the same scoring with the room you are sitting in as the
  palette: point the rear camera at something red, and a magnifier over the
  centre 10×10 pixels tells you what you have actually found. No pixel leaves
  the phone — one RGB triple per round does. Full spec written, but it would be
  the sixth game with no fallback — which settled the rule rather than the
  list: §4 now says a fallback is a recommendation, not a gate. Built, and
  driven end to end against a synthetic camera feed.

- **Sound Match** ([#28](https://github.com/VincentGuigui/FonyGames/issues/28))
  — a target spectrum, five seconds, your own voice, three lives. **No spec
  yet**: a feasibility study came first
  ([../audio-voice-matching.md](../audio-voice-matching.md)) and moved the
  design before a line of it was written. A random spectrum is not singable —
  a voice is a source–filter system whose output is fixed by about five
  numbers, so the generator has to make a pitch and a vowel and synthesise the
  spectrum from them. And a raw FFT is the wrong picture: a linear axis gives
  everything below 1 kHz 4.2% of the screen width. Two open risks decide
  whether it is worth building — whether reading a spectrum is fun at all, and
  whether four phones in one room can hear four singers without scoring each
  other's.

- **Math-o-matic** ([#5](https://github.com/VincentGuigui/FonyGames/issues/5))
  — four answers, one right, three lives, last one standing. The only pure
  *knowledge* race in the catalogue. Spec written; it departs from the issue on
  one point deliberately — the **referee** rolls the question, not the host's
  phone, because a host who holds the correct index before anyone has seen the
  question can both know and choose it.
- **Tilt Race** ([#14](https://github.com/VincentGuigui/FonyGames/issues/14))
  — the car never turns; tilting rotates the whole track around it. Spec
  written. Reports progress as one arc length rather than a position, since
  nobody collides with anybody, and reads the issue's "every 0.25 ms" as
  250 ms.
- **Scream Meter** ([#15](https://github.com/VincentGuigui/FonyGames/issues/15))
  — ten seconds, loudest wins. Spec written. Two decisions carry it: the score
  is the loudest *sustained* three seconds rather than the peak (a knuckle on
  the mic cannot fake three seconds), and the vowel or pitch a player is told
  to scream is **never checked** — it is a costume, because checking it would
  punish every accent in the room.
- **Together in the Dark** ([#20](https://github.com/VincentGuigui/FonyGames/issues/20))
  — one action per turn: step blind, or spend the turn on light. Spec written,
  and it settles the three things the issue left open — explored terrain is
  remembered dimly but monsters never are, a woken monster walks toward where
  it was lit (so it can be baited), and traps cost a turn rather than a life.
  The map's finishability is a **real** guarantee here rather than a sampled
  one, because a breadth-first search on a grid is exact. The one thing that
  would be painful to retrofit is decided up front: only lit cells go on the
  wire, never the whole map. Overlaps #18, which this spec proposes folding in
  as a `vote` mode.
- **Ball Bounce** ([#21](https://github.com/VincentGuigui/FonyGames/issues/21))
  — the issue specs a physics core and leaves the game TBD; the spec proposes a
  turn-based duel on one shared court, best of five, scoring **× the walls the
  ball banked off first**, so the rebound is the game rather than the aim.
  Deformation is squash-and-stretch on a drawn circle, not soft-body physics —
  canvas sprites cannot change shape.
- **Maximum Jump** ([#48](https://github.com/VincentGuigui/FonyGames/issues/48))
  — the Apple IIe decathlon long jump, in landscape: alternate two leg buttons
  to build speed, hit the line at step fifty exactly, then hammer the jump
  button in the air to hold off the drag. The whole attempt runs on the phone;
  the wire carries a speed and a distance, bounded by what the game's own
  physics could produce.
- **Rhino Spin** ([#49](https://github.com/VincentGuigui/FonyGames/issues/49))
  — throw the phone so it spins, catch it, score a point per rotation. The one
  game in the catalogue that asks for a phone to leave a hand, allowed by
  explicit maintainer decision and carved out of AGENTS.md §7 rather than
  setting a precedent. A spin is `2π` of unwrapped sweep in gravity's own
  screen angle, counted entirely on the phone; the wire carries one integer.
- **Crowd Race** ([#25](https://github.com/VincentGuigui/FonyGames/issues/25))
  — walk up a crowded street, tilt to weave, and bounce off everyone who gets
  in the way, cascading. Built. The obstacles are **not** on the wire: every
  phone deals the identical street from the round id alone and simulates its
  own bounces privately, so only the players' own positions travel, at 4 Hz.
  Movement turned out to read literally rather than via a calibrated steer:
  the walking direction *is* gravity's own down, every frame, with no
  Ready-time zero to make "upside down" relative to.

Promote an idea by copying [game-spec-template.md](game-spec-template.md) to
`games/<slug>.md`, filling it, and updating the row above in a `spec:` commit.
