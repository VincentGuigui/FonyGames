# Maze Duo

| | |
| --- | --- |
| **Slug** | `maze-duo` |
| **Catchy sentence** | *One is lost in the dark. The other holds the light* |
| **Illustration** | `www/src/games/maze-duo/art/card.png` — a small avatar at a dark crossing, a floating light coming down over one of the corridors, two eyes in the other |
| **Players** | 2–8, even numbers only |
| **Round length** | 2–4 min, 5 at most |
| **Inputs** | touch · orientation, with a joystick instead |
| **Accent colour** | `#8B7CF6` |
| **Status** | 🚧 building — maze size, walking speed and darkness untested on real thumbs |

## 1. Pitch

Two phones, one maze. **Lost** is inside it, in first person and nearly blind. **Master**
sees it from above but not what hides in it, and holds the only light. They have to talk.

Not [Together in the Dark](together-in-the-dark.md): that one is turn-based, seen from above
by everybody, and all play one character.

## 2. Core loop

1. Each duo has one Lost and one Master. Every duo gets **the same maze**, each in its own.
2. Master sets the light down where Lost should go. Lost walks to it.
3. Lost picks up coins and meets monsters, ghosts and traps. Once met, they show on
   Master's map.
4. Lost reaches the exit. The first duo out leaves the others **30 s** to follow.

**Win condition:** the most coins among the duos that got out; equal, the first out. If
nobody gets out in 5 minutes, the duo nearest the exit; a duo playing alone has to get out.
**Scoring:** the coins carried out, plus 5 for the first duo out.
**The next round swaps the roles** of each duo.

### 2.1 The maze

- 9 × 9 cells, drawn from the round's seed: corridors one cell wide, a few loops so that a
  blocked way has another.
- **Proved before it is played**: the exit can be reached without stepping on a trap. A
  monster may stand on the way, a trapdoor never.
- Start and exit in opposite corners. Coins mostly in the dead ends: the detour is the choice.

### 2.2 The light

- One per duo, held by Master alone, one cell ahead of Lost at the start. **Set down**, it lies on the ground of a cell and
  lights the corridors around it, walls casting their shadows.
- **Dragged**, it rises into the sky and follows the finger. Lost sees it over the walls, as
  a star: a direction to walk in, but the ground goes dark until it lands, in half a second.
- Without it, Lost makes out the walls about a cell away, no more.

### 2.3 What is in there

| | What it does | Known to Master |
| --- | --- | --- |
| 🪙 Coin | +1 when walked on | Once in Lost's sight |
| Spikes | −1 coin; with none, back to the start | Once in sight, or stepped on |
| Trapdoor | Back to the start, coins kept. A thin crack in the ground gives it away | Once in sight, or fallen into |
| Monster | Stands in the way. Within a cell, hits after 1 s, then every 2 s: −1 coin; with none, back to the start | Once in sight |
| Ghost | Goes back and forth on its corridor without ever stopping, cannot be destroyed. On contact takes **half the coins, rounded down so that at least one is left** | Once in sight, then live |

- **In sight** means lit, on screen, with no wall between.
- **A monster has 10 HP. Both hit it**: Lost by tapping it on screen, Master by tapping it on
  the map, one HP a tap. Beaten, it is gone for the round.
- After any hit, 1.5 s during which nothing touches Lost, or one trap would empty them.

## 3. Modes / variations

One: `classic`.

## 4. Screens

Lobby → primer (Lost only) → countdown → round → results.

- **Lobby:** the duos and *Change duos*, as in [Climb Duo](climb-duo.md) §4, with who is Lost
  and who is Master (*Guide* on screen), and *Swap roles*.
- **Lost, phone on its side:** the maze in 3D, full screen. On the right, a vertical track
  with arrows at its ends and one's avatar in the middle: pushed up it walks, down it
  backs away, the further the faster; released, it springs back. Bottom left, one icon
  switches between moving the phone and the joystick, showing the one it would switch to.
  Coins in the bar.
- **Master, phone upright:** the maze from above. Lost's avatar with a cone for where they
  look, **refreshed twice a second**. The light, to drag. What has been met, and the
  monster's HP while it is fought.
- **Results:** the duos in order, with coins and time.

## 5. Inputs & sensors

`DeviceOrientationEvent`, relative (`core/sensors/orientation.ts`): the phone's own fusion of
gyroscope, accelerometer and, on some, magnetometer. **Not the compass alone**, which is slow
and wrong by tens of degrees near metal or indoors. Turning the phone turns the head, up and
down included; the direction faced at the countdown is the corridor's.

| | Look | Walk |
| --- | --- | --- |
| Phone | All around, up and down | The track, up and down |
| Joystick | The same track, left and right as well, to turn | The same track, up and down |

**Fallbacks:** no sensor, permission refused, or no reading within 1 s: joystick, said once.
The switch works at any time, and coming back to the phone keeps the direction faced.
Keyboard: arrows.

## 6. Networking

Lost's phone owns their position and draws at its own pace; the referee owns the maze's
contents, coins, HP and hits. The rules are one file, `shared/mazeDuo.ts`. A ghost's place is
a function of the round's clock, so it is never sent.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `maze-at` | Lost → server | `{roundId, back, x, y, a}` | Where I am and look, 8 a second. `back` counts the times the referee moved me: what was sent before is void |
| `maze-light` | Master → server | `{roundId, x, y, up}` | The light, 8 a second at most while dragged |
| `maze-hit` | both → server | `{roundId, id, n}` | Taps on a monster, grouped by 200 ms |
| `maze-seen` | Lost → server | `{roundId, ids}` | What just came in sight |
| `maze-lit` | server → Lost | the light | As it moves |
| `maze-lost` | server → Master | `{x, y, a}` | **2 a second** |
| `maze-duo` | server → duo | light, coins, HP, met, sent back | What changed |
| `maze` | server → clients | the round | At the start, on a return, at the end |

What has not been met is not sent to Master's phone, nor is the maze's seed, which gives it all away.

### 6.1 The 3D engine

Lost needs moving lights, real shadows and textured walls. Smallest scene doing that,
bundled and compressed, against a budget of 150 KB a game
([architecture.md](../../architecture.md) §4):

| Engine | Size | |
| --- | --- | --- |
| **three.js** | **139 KB** | Lights, shadows, fog and materials ready. **Chosen** |
| OGL | 16 KB | A thin layer over WebGL: lights, shadows and materials to be written by hand |
| PlayCanvas | 300 KB | A whole game engine |
| Babylon.js | 139 KB, 392 KB with the parts it loads later | The same |

`view3d.ts` is loaded only on **Lost's phone**, on demand, from the lobby on: neither Master, the hub nor
any other game pays for it. Lost's phone loads 150 KB, right at the budget; Master's 11 KB.
One shadow-casting light, resolution capped, 30 frames a second at worst on a mid-range
phone: below that, shadows go first, then sharpness. Without WebGL a player can be Master, not Lost.

## 7. Failure & edge cases

| Case | Behaviour |
| --- | --- |
| Odd number of players | No start |
| A player leaves | Their duo has 10 s to be whole again, then is out; the others play on |
| Every duo out | The round ends |
| Lost turns the phone upright | The round shows a "turn your phone" notice and Lost stands still |
| Lost sent back to the start | A short fade; what was met stays on the map |
| Joiner mid-round | Watches the first duo's map |

## 8. Anti-cheat

The referee refuses a step faster than walking or through a wall, a hit on a monster that is
not in reach, and more than 12 taps a second from one player.

## 9. Safety

Lost turns on the spot with their eyes on a screen. Shown before the first round: *"Stand
still and turn on the spot. Walk with your thumb, never with your feet."* The joystick is
offered on the same screen, for whoever sits.

## 10. Data & privacy

Position in the maze and taps, relayed for the round. The phone's orientation leaves it only
as the direction faced in the maze.

## 11. Accessibility

With reduced motion: no head bobbing, no camera shake. Dangers differ by shape and sound as
well as by colour. Master's role is entirely touch, seen from above, with no 3D.
Sound is never the only warning.

## 12. Open questions

To be tuned on real thumbs: maze size, walking speed, reach of the light, how dark the dark is.
