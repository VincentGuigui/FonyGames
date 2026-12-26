# Waterworld

| | |
| --- | --- |
| **Slug** | `waterworld` |
| **Catchy sentence** | *Swim out, drown, become the next island* |
| **Illustration** | `www/src/games/waterworld/art/card.png` — a fox swimming between tiny islands made of drowned players, towards a treasure chest, a lighthouse in the distance |
| **Players** | 1–8 in a room, everybody in one world |
| **Round length** | 90 s at most |
| **Inputs** | touch |
| **Accent colour** | `#22D3EE` |
| **Status** | 🚧 building — lobby, countdown, round and results work |

## 1. Pitch

One ocean for every player on Earth, and one island in the middle of it. Jump in and
swim: breath runs out, the avatar drowns, and its body stays there as an islet anybody
can stand on. Every game lost lets somebody else go a little further, towards the
treasures. On Monday the sea takes it all back.

## 2. Core loop

1. Pick a start: the home island, or any **lighthouse** (§2.2).
2. Drag to steer. On land breath refills; in the water it drains (4 s at 5 cells/s: 20 cells).
3. Out of breath, the avatar drowns and **becomes an islet**, for everyone, all week.
4. A treasure belongs to the first to touch it, worldwide.
5. **Five lives**: the next one starts on the last island the player stood on, so each
   carries on from where the last one got to.
6. Results at 90 s, or once everybody is out of lives.

**Win condition:** most treasure in the room; equal, the furthest drowning from the start.
**Scoring:** a pearl 1, a chest 10.

### 2.1 The world

- **1,000,000 × 1,000,000 cells**, the home island at the centre. The size costs nothing:
  the sea is empty and treasures are computed from the seed, chunk by chunk (32 × 32), so
  only islets and treasures *taken* are stored.
- **A new seed every Monday 00:00 UTC**, with new treasures and no islets.
- The edge is a promise, not a place: simulated, 100,000 games in a week reach about
  1,800 cells out, 0.4 % of the way.

### 2.2 Lighthouses: why the world keeps growing

A round is short, so a swimmer has a range: 90 s at 5 cells/s is 450 cells, 360 at the 4 simulated here. Simulated
with players heading at random (breath 12 cells, a chest in one chunk of four, one life each):

| Games in the week | Furthest, start at the centre only | Furthest, with lighthouses |
| --- | --- | --- |
| 100 | 239 | 164 |
| 1,000 | 355 | 520 |
| 10,000 | 355 | 962 |
| 100,000 | 355 | 1,770 |

Starting only from the centre, the world is finished after a few hundred games: nobody
has time to swim past the last islet. So **a chest found becomes a lighthouse**, a small
island anybody may start from. A treasure hunt that opens the map is also the reason to
go far.

Two consequences:

- Chests that far apart are found in 1–4 games of a hundred. **Pearls**, far more common,
  are what most rounds are about.
- Even with lighthouses, up to two thirds of random starts in a busy week run out of time
  on known ground. So the start offered by default is the one with the fewest islets
  around it, the latest lighthouse among equals.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `hunt` | Bring back the most treasure | baseline |
| `far` | Drown the furthest out | score is the distance from the start |

## 4. Screens

Lobby → countdown → round → results.

- **Lobby:** the host picks the mode and the room's start: least explored, home, or a
  lighthouse tapped on the map. The map shows where the week's islets are, with the count
  of islets, pearls and chests and the days left.

- **Round:** seen from above, about 15 cells across. Breath is a ring round the avatar.
  A signed islet (§10) shows its maker's avatar, and their name in small print; the others
  are bare. A chest at the edge points to the nearest one known.
- **Results:** the room's treasure, and how many islets it leaves to the world.
- **Changing one's name**, in any lobby, says that other players will see it.

## 5. Inputs & sensors

Touch: drag anywhere to steer. No permission, no fallback needed.

## 6. Networking

Each phone simulates its own swimmer; the room's referee checks it. The world is one
`Boards` object per week, the Durable Object class all rooms already share
([../../realtime-server.md](../../realtime-server.md)). A phone only ever talks to its room.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `water-map` | both ways | `{chart}` | The lobby's map; null when the sea is out of reach |
| `water-look` | client → server | `{roundId, chunks[]}` | The chunks in view, with the version held |
| `water-chunks` | server → client(s) | `{chunks[]}` | Those that changed: islets, lighthouses, treasures left |
| `water-at` | both ways | `{roundId, x, y}` | Where I am, 5 a second, relayed to the room |
| `water-take` | client → server | `{roundId, x, y}` | I touch a treasure |
| `water-drown` | client → server | `{roundId, x, y, back}` | I drown here; `back`, the land I left, is where I start again |
| `water-taken` · `water-islet` | server → clients | `{x, y, kind, by}` · `{islet, by}` | What the room itself just did |
| `waterworld` | server → clients | the round | Lives, treasure, distances, winner |

- **Other rooms** show up within 6 seconds: the room asks for what changed where its
  players are looking. Positions are kept in memory, not stored.
- **The seed never leaves the server**: with it, a phone would know every treasure.
- Two rooms touching one treasure: the world's store decides, the later one sees it gone.
- **Load:** a few writes per life and a few reads per chunk seen. An islet is some
  20 bytes, or 60 when signed, so 100,000 games are a few megabytes.
- **Reset:** a new week is a new object; the old one empties itself a day later.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Player leaves or drops mid-round | They leave nothing, and no longer hold the round |
| Drowning against a shore | A life lost, but no islet: they never stack |
| The world's store is unreachable | The round is played on open water and leaves nothing |
| The week turns mid-round | The round ends on the old sea |

## 8. Anti-cheat

- Speed is checked by the referee between two `water-at`: a leap too far is refused, and
  the player drowns where they were last.
- The land one starts again from must be within a breath of the drowning.
- A treasure is only given to a player beside it.
- An islet must be within a breath of land. **Five per player per round**, so a script
  paves the sea no faster than people do.
- Nobody can wall others in: islets help, they never block.

## 9. Safety

None required: no motion, no movement. The drowning is a cartoon, a "glub" and a bubble.

## 10. Data & privacy

What outlives the room, until the week ends:

- for each islet, its cell;
- **its maker's avatar and name, only if they chose a name themselves** (it is then in
  `core/profile.ts` on their phone). A player under a dealt name leaves a bare islet;
- for each treasure taken, its cell.

No visitor id, no time of day. Whoever changes their name is told that other players will
see it. Names are not filtered, by the maintainer's decision.

## 11. Accessibility

Land and water differ by texture as well as colour. Breath is a ring and a sound.
`prefers-reduced-motion` stills the waves.

## 12. Open questions

- Breath, speed and pearl density: to be tuned on real thumbs.

## 13. Decided

- Everybody shares one sea; rooms play at the same time.
- Starts are the home island and the lighthouses (§2.2).
- The name stays Waterworld, knowing it is that of a 1995 film.
- The sea is stored on Cloudflare rather than in MySQL: islets from other rooms can appear
  live, no chunk waits on the web host, and game state stays out of the database
  ([../../database.md](../../database.md) §1).
- An islet is signed with avatar and name if its maker chose a name (§10).
