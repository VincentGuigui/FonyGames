# Waterworld

| | |
| --- | --- |
| **Slug** | `waterworld` |
| **Catchy sentence** | *Swim out, drown, become the next island* |
| **Illustration** | `www/src/games/waterworld/art/card.svg` — a swimmer leaping off a tiny island made of piled-up avatars, a chest glinting far out |
| **Players** | 1–8 in a room, everybody in one world |
| **Round length** | 90 s at most |
| **Inputs** | touch |
| **Accent colour** | `#22D3EE` |
| **Status** | 📝 draft — spec only, no build scheduled |

## 1. Pitch

One ocean for every player on Earth, and one island in the middle of it. Jump in and
swim: breath runs out, the avatar drowns, and its body stays there as an islet anybody
can stand on. Every game lost lets somebody else go a little further, towards the
treasures. On Monday the sea takes it all back.

## 2. Core loop

1. Pick a start: the home island, or any **lighthouse** (§2.2).
2. Drag to steer. On land breath refills; in the water it drains.
3. Out of breath, the avatar drowns and **becomes an islet**, for everyone, all week.
4. A treasure belongs to the first to touch it, worldwide.
5. The round ends for a player when they drown or at 90 s; results when all are done.

**Win condition:** most treasure in the room; equal, the furthest from the start.
**Scoring:** a pearl 1, a chest 10. An islet that carries a stranger later is shown as a
count, never as points: they come after the round.

### 2.1 The world

- **1,000,000 × 1,000,000 cells**, the home island at the centre. The size costs nothing:
  the sea is empty and treasures are computed from the seed, chunk by chunk (32 × 32), so
  only islets and treasures *taken* are stored.
- **A new seed every Monday 00:00 UTC**, with new treasures and no islets.
- The edge is a promise, not a place: simulated, 100,000 games in a week reach about
  1,800 cells out, 0.4 % of the way.

### 2.2 Lighthouses: why the world keeps growing

A round is short, so a swimmer has a range: 90 s at 4 cells/s is 360 cells. Simulated
with players heading at random (breath 12 cells, a chest in one chunk of four):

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
  on known ground. The start picker offers the lighthouses nearest open water first.

## 3. Modes / variations

| Mode | Blurb | Difference from core |
| --- | --- | --- |
| `hunt` | Bring back the most treasure | baseline |
| `far` | Drown the furthest out | score is the distance from the start |

## 4. Screens

Lobby → start picker (a map of the week's islets) → countdown → round → results.

- **Round:** seen from above, about 15 cells across. Breath is a ring round the avatar.
  Islets show the avatar that made them. An arrow at the edge points to the nearest
  lighthouse.
- **Results:** the room's treasure, then the map with the room's new islets lit.
- **Hub card or lobby:** the week's islets, treasures and furthest point, and the time to
  the next tide.

## 5. Inputs & sensors

Touch: drag anywhere to steer. No permission, no fallback needed.

## 6. Networking

Each phone simulates its own swimmer; the room's referee checks it. The world is
stored once for all rooms (§12). A phone only ever talks to its room.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `water-look` | client → server | `{roundId, chunks[]}` | The chunks coming into view |
| `water-chunks` | server → client | `{chunks[]}` | Their islets and treasures left |
| `water-at` | client → server | `{roundId, x, y}` | Where I am, 5 a second, relayed to the room |
| `water-take` | client → server | `{roundId, x, y}` | I touch a treasure |
| `water-drown` | client → server | `{roundId, x, y}` | I drown here |
| `water-world` | server → clients | `{islets[], taken[]}` | What changed in sight, from any room |

- **The seed never leaves the server**: with it, a phone would know every treasure.
- Two rooms touching one treasure: the world's store decides, the later one sees it gone.
- **Load:** about one write per game and a few reads per chunk seen. An islet is some
  20 bytes, so 100,000 games are a few megabytes.
- **Reset:** the week is part of the world's key; the old one is erased a day later.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Player leaves or drops mid-round | They drown where last seen: an islet all the same |
| Drowning on an islet or beside one | It grows by a cell rather than stacking |
| The world's store is unreachable | The round is played on the chunks already seen, and leaves nothing |
| The week turns mid-round | The round ends on the old sea and leaves nothing |

## 8. Anti-cheat

- Speed and breath are checked by the referee between two `water-at`: a leap too far is
  refused, and the player stays where they were.
- An islet must be within a breath of land. **One per player per round**, so a script
  paves the sea no faster than people do.
- Nobody can wall others in: islets help, they never block.

## 9. Safety

None required: no motion, no movement. The drowning is a cartoon, a "glub" and a bubble.

## 10. Data & privacy

What outlives the room, until the week ends: for each islet its cell and avatar; for each
treasure taken, its cell. **No nickname, no visitor id, no time of day.** The hub's
privacy line has to say that an avatar stays in the sea for the week.

## 11. Accessibility

Land and water differ by texture as well as colour. Breath is a ring and a sound.
`prefers-reduced-motion` stills the waves.

## 12. Open questions

- Breath, speed and pearl density: to be tuned on real thumbs.
- **Where the world is stored**, either way behind the room, so the game is the same:

| | Durable Object (`Boards`, one per week) | MySQL, through a PHP endpoint |
| --- | --- | --- |
| New infrastructure | None: the class exists, a week is one more object of it | A table, a migration, an endpoint with the Worker's secret, as `api/played.php` |
| Two rooms on one treasure | One object answers in turn | A unique key on the cell |
| Islets from other rooms, live | Can be pushed to rooms in play | Seen at the next read |
| Reading a chunk mid-swim | Inside Cloudflare | HTTPS to the web host: chunks have to be fetched well ahead |
| When it is down | The rooms most likely are too | Rooms play on, on a sea that no longer updates |
| Looking at it, cleaning it | Needs an admin route of its own | The admin centre already reads this database |
| Rule to change | None | [../../database.md](../../database.md) §1 keeps game state out of MySQL |

## 13. Decided

- Everybody shares one sea; rooms play at the same time.
- Starts are the home island and the lighthouses (§2.2).
- The name stays Waterworld, knowing it is that of a 1995 film.
