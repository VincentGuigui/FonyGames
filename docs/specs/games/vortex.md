# Vortex

| | |
| --- | --- |
| **Slug** | `vortex` |
| **Catchy sentence** | *Ride the vortex walls. First to the core wins* (FR: *Surfez les parois du vortex. Le premier au cœur gagne*) |
| **Illustration** | `www/src/games/vortex/art/card.svg` — the ship — the Asteroid Race sprite, top-middle pose, embedded as a PNG — seen from behind, diving into a swirling fuchsia-and-cyan tunnel lit by speed rings, two rival ships ahead on the far walls, a bright core at the vanishing point |
| **Players** | 1–8 |
| **Round length** | ~60–90 s (race), capped at 120 s |
| **Inputs** | orientation (default: steer) · touch (drag) · mouse (on a computer, the default there), picked by each player in the lobby |
| **Accent colour** | `#D946EF` |
| **Status** | 🚧 building — approved; hand-written WebGL2 (§12), `race` and `collapse` first |

## 1. Pitch

A third-person race down the inside of a twisting tunnel, camera just behind your
pod. You never brake and you never steer left or right in the usual sense: you
**orbit** — slide round the tube's wall, 360°, to dodge fins, string rings
together and tuck into a rival's slipstream. Rings pay for two bonuses: a **jump**
that flies you through the eye of the vortex, clear of the walls, and a 2×
**boost**.

It should feel like falling down a plughole at 300 km/h with your friends, close
enough to see them, never close enough to crash into them.

## 2. Core loop

In the lobby: *"Turn your phone like a wheel: your pod always rides the wall
that is down. Fly through rings to speed up. Double tap to jump, tap to boost, once
they have charged. Dodge the fins, first to the core
wins."*

1. 3·2·1, and every pod launches from the mouth of the same tunnel, spread round
   the wall.
2. The pod moves forward on its own, accelerating up to a cruise speed.
3. The player **orbits** (§2.1) to line up rings and avoid obstacles, and
   **jumps** (§2.2) through the eye when a wall is closing.
4. Each ring touched is +5 % speed, and charges both bonuses (§2.2, §2.3); hits
   cost speed and the ring bonus.
5. Rivals are drawn as pods on the walls ahead or behind; riding close behind
   one gives a **slipstream** (§2.4).
6. The first pod through the **core** at the end of the tunnel wins. The others
   keep going until they finish or the cap ends the round.

**Win condition:** first to cross the finish (the core) at distance `L`.
**Scoring:** placing by finish time; anyone not through at the cap is placed by
distance covered. No points carry between rounds.

### 2.1 Orbit — three ways to steer, each player picks

The pod's position is two numbers: **distance** `s` down the tunnel (metres)
and **angle** `θ` round its wall. Each player picks how they change `θ`, in the
lobby, for their own phone (remembered on it):

- **Steer (default)**: the tunnel is **locked to the screen** — it never rolls —
  and the pod always rides the wall that is *down*, by the phone's gravity
  sensor. Turn the phone like a steering wheel and the pod slides round to stay
  at the real bottom. It eases there quickly (`STEER_GRIP`) rather than
  teleporting, which is what lets a Twister drag it off-line. There is **no
  fallback control** in this mode: a phone without the sensor, or a refusal,
  can only play the Drag mode, and the lobby says so (§5).
- **Mouse** (offered, and the default, on a computer — a main pointer that
  hovers): the tunnel is locked to the screen like Steer, and the pod **follows
  the pointer**. The pointer's angle round the centre of the view (straight below
  it is 0) is where the pod wants to be; the pod **always stays on its circle**
  and chases that angle no faster than `FOLLOW_MAX` = 270°/s, the short way
  round. **A click is a tap** (§2.2), so a double click jumps. Before the pointer
  has moved, the pod holds its line; after a jump it comes down at the pointer.
- **Drag**: the camera rolls with the pod, so it sits at the bottom of the
  screen and the tunnel turns around it; a horizontal drag orbits, at most
  `ORBIT_MAX` = 240°/s. Calm view (§11) keeps the tunnel still instead.

Either way the page asks for **fullscreen and a portrait lock** from the Ready /
Start tap (`screen` on the card, [device-capabilities.md](../../device-capabilities.md)),
so turning the phone steers the pod instead of rotating the page.

### 2.1.1 Held sideways

Locked to the screen, a Steer pod sits on the side wall when the phone is turned
on its side, and a narrow portrait view can then lose it past its edge. So the
camera **backs off linearly with how far sideways the phone is turned** (the
gravity sensor's sideways share, 0 upright to 1 on its side) until the pod fits
the view, from the base 8 m to whatever the screen's own aspect needs. Upright,
nothing changes; Drag mode, whose camera rolls with the pod, needs none.

### 2.2 The two bonuses

Rings pay for both. **Touching a ring means the pod collides with it** — flying
through it on the wall, not in the air. Every ring touched adds 1 to each bonus's
count; a bonus is **ready** when its count is full, **spending it empties its
count**, and it stays unavailable until enough rings have been touched again.

| Bonus | Needs | How | What |
| --- | --- | --- | --- |
| **Jump** | 15 rings | **Double tap** | The pod flies through the **eye** at the tunnel's centre for 3 s (`JUMP_MS`), immune to every wall, and touches no ring. It spends 0.45 s going in and 0.45 s coming back. **It keeps turning with the controls the whole time** (Steer, Mouse, Drag), so the ship still rotates in the middle of the screen, and it lands wherever they have taken it |
| **Boost** | 20 rings | **Single tap** | Speed is **2×** the normal one for 3 s (`BOOST_MS`) |

A single tap and a double tap can only be told apart by waiting for a second tap
(`DOUBLE_TAP_MS` = 280 ms), so the wait is paid only when it decides something:
with just one bonus ready a tap does not wait (the boost fires at once; the jump
still needs its second tap), and with neither ready a tap does nothing. The tap
is a touch that hardly moves (≤ 14 px) and lifts within 300 ms, so in Drag mode
a drag is never a tap. Both bonuses work in every control mode. They are shown as
two bars at the foot of the screen, each filling to its count, glowing and
naming its gesture ("double tap", "tap") once ready.

### 2.2.1 A ring explodes when touched

A ring the pod touches is gone for the rest of the round and **blows apart**
where it hung: a flash, a shock ring racing out and a burst of sparks, over 0.55 s
(`BURST_MS`), drawn as one more sprite. With reduced motion the ring simply
disappears.

### 2.2.2 What the lobby says

Under the two steering cards (*Steer*: "Tilt the phone to slide the pod along the
wall", *Drag*: "Slide a finger left or right to slide along the wall"): "Follow the
rings to gain speed and unlock bonuses. — Tap for a speed boost. — Double tap to fly
through the safe zone." (French in the game.)

### 2.3 Speed

- Normal speed `V0` = 40 m/s, reached in ~2 s; the most the referee will believe
  is `VMAX` = 100 m/s (a boost at 2× with slipstream and catch-up on top).
- **Rings** — hoops standing on the wall, flown through: each is **+5 % speed,
  up to +50 %** (ten rings). A hit never takes it away: it only slows the pod for a moment, and the pod then **gets back to the speed it had**.
- **Fins / blocks / irises** (wall obstacles): a hit drops speed by 40 %, wobbles
  the pod for 0.8 s (no steering); the ring bonus and the two bonus counts are
  kept, they are earned, and the speed climbs back to where it was. The pod never stops.
- **The speed gauge**, a small bar standing above the pod, is filled in
  proportion to speed, from nothing to twice the normal speed, and coloured along
  its length: **red** when slow, **green** at normal speed (a tick marks it),
  **yellow** at 1.5×, **purple** at 2×.

### 2.3.1 The pod, and the rush

The pod is **the Asteroid Race ship**: the top-middle pose of its 5×5 sheet
(`asteroid-race/art/ship.png`, row 0, column 2), drawn from behind, nose towards
the middle of the tunnel. Mine is drawn as the sheet has it; a rival's is tinted
towards its avatar's colour, so the two read apart.

Near top speed the camera does what a car game's does: from 1.5× the normal speed
to 2× (`rushOf`, 0 to 1) it **pulls back** (up to 3.5 m further), the field of
view **widens** (up to 10°) and it **shakes**, a few centimetres of fast jitter
that grows with the square of the rush. With reduced motion none of it happens.

### 2.4 Slipstream and the vortex pull

- **Slipstream**: within 40 m behind a rival and within 20° of their `θ`, +8 %
  speed, drawn as streaks. Computed on your phone from the rivals it sees (§6);
  there are no collisions between pods, so tucking in is safe.
- **Vortex pull** (gentle catch-up): a pod behind the leader gets up to +10 %,
  scaling with the gap and full at 200 m behind. The leader gets nothing. Small
  on purpose: it keeps the pack visible to each other, it does not hand anyone
  the race.

### 2.5 The tunnel

One tunnel per round, built from the round's **seed** on every phone (same
tunnel for everyone, nothing streamed). It is a chain of ~25 sections from this
set, harder further in:

| Section | What it asks |
| --- | --- |
| Straight + ring chain | Line up a spiral of rings: pure speed and charge |
| Slalom fins | Fins every ~30 m at alternating angles: orbit rhythm |
| Iris gate | A wall ring that opens and closes on a 2 s cycle round part of the tube: timing |
| Twister | The wall itself rotates, dragging `θ` at up to 90°/s: fight the current or ride it |
| Half-wall | A block covering 180° of wall: orbit round it or jump through the eye |
| Eye run | A wide wall to jump through, with rings on the far side to pay for the next jump |

`L` = 3,000 m, so a clean run is ~60 s and a messy one ~90 s. The tunnel curves
and twists visually, but the curve is cosmetic: gameplay is `s` and `θ` only.

## 3. Modes / variations

| Mode | Blurb (one line, shown in the lobby) | Difference from core |
| --- | --- | --- |
| `race` | *First to the core wins* | baseline |
| `collapse` | *The tunnel caves in behind you. Beat the wall to the line* | Same tunnel and **same finish line** as a race, with a wall of collapse chasing from the mouth, starting at 30 m/s and gaining 0.2 m/s every second. Caught = out (you watch the rest). **The first pod through the line wins, ending the round**; the last pod flying also wins; at the 120 s cap, furthest wins. The camera sits **twice as far back**, so the wall can be seen coming |
| solo | — | Not a mode: a room of one plays `race` against its own best time, kept on the phone (`localStorage`), never sent |

## 4. Screens

Standard flow ([../../multiplayer.md](../../multiplayer.md)): lobby → countdown
→ round → results. The lobby shows the mode, the steering choice (drag / tilt,
§5) and the view (rolling / calm, §11).

**Round screen** (portrait, full screen):

```
 ┌──────────────────────────┐
 │ 2nd · 1,840 m / 3,000    │  placing + distance, top
 │                          │
 │        ·  core  ·        │  the tunnel, vanishing to the core
 │     ○ rival   rings      │
 │   (    the tunnel    )   │
 │      ▔▔▔ fins ▔▔▔        │
 │                          │
 │        [▓▓▓▓░░░]         │  speed gauge, above the pod
 │          ▲ you           │  pod, bottom-centre
 │ Jump  [■■■■■□□□] 9/15    │  the two bonuses
 │ Boost [■■■□□□□□] 7/20    │
 │  ◀ ─ drag zone ─ ▶       │  whole lower half is the drag zone
 └──────────────────────────┘
```

Big: the tunnel and your pod. Live: placing, distance, the speed gauge, the two bonuses. A rival's pod shows
their avatar in a small badge above it. Players out of sight ahead or behind
appear as chips on the top/bottom edge with their gap in metres (as in
Tentacules). Results: placings and finish times.

## 5. Inputs & sensors

- **Steer (default)**: gravity's direction in the screen plane, from
  `deviceorientation` (`core/sensors/gravity.ts`, the same reading Tilt Race
  steers with), sets the angle the pod eases to. Below 15° off flat the reading
  means nothing and the pod holds its line (Tilt Race's `ROLL_MIN_GRAVITY`).
- **Drag**: horizontal finger movement maps to `θ` (one screen width ≈ 180°),
  clamped to `ORBIT_MAX`.
- **Mouse**: the pointer's angle round the centre of the view, no click needed.
- **Jump / Boost**: a double tap / a single tap — or click — anywhere, in every mode (§2.2).

**Fallbacks:** each player picks their mode. Steer asks for the sensor from the
Ready / Start tap and has no fallback of its own; when the sensor is missing or
refused, the lobby says so and that player switches to Drag or, on a computer, Mouse, which need nothing.
No mic, camera, GPS or motion.

## 6. Networking

The phone runs its own pod; the **referee** owns the seed, the clock, the
placings and the winner, and checks what phones claim (§8).

Rivals must be **visible** — that is the point of a race seen from behind — so
this is neither pure Profile A nor Profile B
([../../realtime-options.md](../../realtime-options.md)): a **low-rate position
stream** at `VORTEX_HZ` = 4, extrapolated on each phone from speed and
interpolated between frames. A pod on screen 100 ms late is harmless: pods never
collide.

```ts
// client -> server, 4 Hz while racing, and at once on a finish
{ t: 'vortex-pos', d: { roundId, s, theta, v, flip: boolean, at } }

// server -> everyone, 4 Hz, one frame for the whole room
{ t: 'vortex', d: {
  roundId, seed, mode, startsAt, endsAt, collapseAt?,
  pods: Record<PlayerId, { s, theta, v, flip, finishedMs: number | null, out: boolean }>,
  winner: PlayerId | null,
  phase: 'countdown' | 'running' | 'done',
} }
```

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `vortex-pos` | client → server | `{roundId, s, theta, v, flip, at}` | Where my pod is. Bounded on arrival (§8) |
| `vortex` | server → everyone | see above | Every pod, the phase, the winner. Nothing private |

Cost for 6 players over a 90 s round: ~2,200 in + ~2,200 out, about **4× a
Profile A game and 1/7 of Profile B**.

**Latency:** a finish is decided by the referee from the phone's reported
finish time (`at`, in server time), checked against the bound below, so 300 ms
of lag does not reorder a photo finish.

## 7. Failure & edge cases

- **Player leaves mid-round:** their pod fades out; they are placed by distance
  at the end. Everyone gone ends the round.
- **Host leaves:** the room's usual host hand-over; the round carries on.
- **Network drop:** the phone keeps flying locally and sends its position when
  back. In `collapse`, a pod silent for 2 s is taken to be where it last said,
  and is out once the wall passes that point.
- **Backgrounded tab / screen lock:** the pod stops (no frames, no progress); on
  return it resumes where it was. The referee does not advance it.
- **Ties:** same finish time to the millisecond → shared place.
- **Collapse, everyone caught at once:** furthest pod wins; equal → shared.
- **One player:** a race alone, against the best time kept on the phone; positions are still reported, so the referee bounds a solo run like any other.
- **WebGL2 unavailable:** the game says it cannot run on this phone. **Context lost:** the
  renderer rebuilds and the race continues.

## 8. Anti-cheat

The phone flies its own pod, so the referee bounds every claim:

- `s` never goes backwards and grows by at most `VMAX × 1.25 × Δt + 5 m`
  between reports (the 1.25 covers boosts and slipstream stacked).
- A finish needs `s ≥ L` and a finish time of at least `L / (VMAX × 1.25)`
  after the start.
- `theta` is only wrapped, not bounded: it scores nothing, and Steer can turn it
  as fast as a wrist does.
- Out-of-bounds reports are clamped, not rejected, so a lagging honest phone is
  never thrown out.

A phone that fakes perfect runs within the bound wins a party game; that is an
accepted limit, as in Asteroid Race.

## 9. Safety

Steering is a gentle tilt of the wrists, and the lobby says nothing more about it. The rolling camera can make some people queasy — the lobby says:
*"Feeling dizzy? Switch to Calm view."*

## 10. Data & privacy

Only `s`, `theta`, speed and whether the pod is in the eye leave the phone, at 4 Hz, relayed
within the room for the round's lifetime and never stored. The `solo` ghost stays
in the phone's own storage.

## 11. Accessibility

- **Calm view**: in Drag mode, the tunnel never rolls; the pod moves round the
  wall instead. It is what Drag does when the OS asks for reduced motion. Steer
  mode never rolls the tunnel in the first place.
- No flashing above 3 Hz; ring and boost flashes are single pulses.
- Obstacles differ by **shape** (fins are spikes, blocks are slabs, rings are
  hoops), never by colour alone. The speed gauge has a tick at normal speed.
- Sound (whoosh, ring chime, hit thud) is optional; every cue is also visual.
- Drag works one-handed with the thumb, for anyone who cannot or would rather not turn the phone.

## 12. Decisions and open questions

Decided at approval:

1. **Rendering**: hand-written WebGL2, no library — a tube drawn in its vertex
   shader, everything else flat shapes on quads drawn in a fragment shader. A
   phone without WebGL2 is told the game cannot run there.
2. **Positions at 4 Hz**, and the referee rebroadcasts at most every 200 ms.
3. **`race` and `collapse`** both ship; the solo ghost pod is left for later.
4. **One pod**, tinted with each player's avatar colour.

Open, for playtest: `V0`/`VMAX`, the ring counts (15 / 20), slipstream window,
vortex pull, `L`, `STEER_GRIP`, section difficulty curve, collapse speed.
