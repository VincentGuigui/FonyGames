# Vortex

| | |
| --- | --- |
| **Slug** | `vortex` |
| **Catchy sentence** | *Ride the vortex walls. First to the core wins* (FR: *Surfez les parois du vortex. Le premier au cœur gagne*) |
| **Illustration** | `www/src/games/vortex/art/card.svg` — a small round hover-pod seen from behind, diving into a swirling fuchsia-and-cyan tunnel lit by speed rings, two rival pods ahead on the far walls, a bright core at the vanishing point |
| **Players** | 1–8 |
| **Round length** | ~60–90 s (race), capped at 120 s |
| **Inputs** | touch (default) · orientation (optional steering) |
| **Accent colour** | `#D946EF` |
| **Status** | 📝 draft — awaiting approval; **needs a rendering decision first** (§12 Q1) |

## 1. Pitch

A third-person race down the inside of a twisting tunnel, camera just behind your
pod. You never brake and you never steer left or right in the usual sense: you
**orbit** — slide round the tube's wall, 360°, to dodge fins, string speed rings
together and tuck into a rival's slipstream. When the wall ahead is blocked, you
**flip**: leap across the eye of the vortex and land on the opposite wall.

It should feel like falling down a plughole at 300 km/h with your friends, close
enough to see them, never close enough to crash into them.

## 2. Core loop

In the lobby: *"You fly by yourself — drag left or right to ride round the
tunnel wall. Swipe up to flip to the other side. Hit the rings, dodge the fins,
first to the core wins."*

1. 3·2·1, and every pod launches from the mouth of the same tunnel, spread round
   the wall.
2. The pod moves forward on its own, accelerating up to a cruise speed.
3. The player **orbits** (§2.1) to line up rings and avoid obstacles, and
   **flips** (§2.2) across the tunnel when it pays.
4. Rings fill **Flow** (§2.3); hits empty it and cost speed for a moment.
5. Rivals are drawn as pods on the walls ahead or behind; riding close behind
   one gives a **slipstream** (§2.4).
6. The first pod through the **core** at the end of the tunnel wins. The others
   keep going until they finish or the cap ends the round.

**Win condition:** first to cross the finish (the core) at distance `L`.
**Scoring:** placing by finish time; anyone not through at the cap is placed by
distance covered. No points carry between rounds.

### 2.1 Orbit

The pod's position is two numbers: **distance** `s` down the tunnel (metres)
and **angle** `θ` round its wall (0–360°). Orbiting changes `θ`, at most
`ORBIT_MAX` = 240°/s.

The camera stays behind the pod and **rolls with it**, so the pod always sits at
the bottom of the screen and the tunnel turns around it — the signature look of
the game. Calm view (§11) keeps the tunnel still and moves the pod instead.

### 2.2 Flip

A swipe up launches the pod across the tunnel through its centre, landing at
`θ + 180°`, `FLIP_MS` = 600 ms later. In the air it is immune to wall obstacles
and **passes through the eye**, where floating boost orbs sit (§2.5). Cooldown
`FLIP_COOLDOWN_MS` = 3 s, shown as a ring round the pod. Speed is kept.

The flip is the game's big decision: it dodges a wall that is about to close, it
is the only way to the eye orbs, and it costs you the rings you were lining up.

### 2.3 Speed and Flow

- Cruise speed `V0` = 40 m/s, reached in ~2 s; top speed `VMAX` = 70 m/s.
- **Rings** on the wall: +4 m/s for 1.5 s, and +1 Flow.
- **Flow** 0–10, shown as a bar under the pod: each point is +1.5 % cruise
  speed (so +15 % at full). Any hit resets it to 0. A full bar glows — that is
  the whole reward, and it is what keeps a leader honest.
- **Fins / blocks** (wall obstacles): a hit drops speed by 40 %, wobbles the pod
  for 0.8 s (no steering), and empties Flow. The pod never stops.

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
| Straight + ring chain | Line up a spiral of rings: pure Flow |
| Slalom fins | Fins every ~30 m at alternating angles: orbit rhythm |
| Iris gate | A wall ring that opens and closes on a 2 s cycle round part of the tube: timing |
| Twister | The wall itself rotates, dragging `θ` at up to 90°/s: fight the current or ride it |
| Half-wall | A block covering 180° of wall: orbit round it or flip over it |
| Eye run | Boost orbs float on the axis (+8 m/s for 2 s each): reachable only mid-flip |

`L` = 3,000 m, so a clean run is ~60 s and a messy one ~90 s. The tunnel curves
and twists visually, but the curve is cosmetic: gameplay is `s` and `θ` only.

## 3. Modes / variations

| Mode | Blurb (one line, shown in the lobby) | Difference from core |
| --- | --- | --- |
| `race` | *First to the core wins* | baseline |
| `collapse` | *The tunnel caves in behind you. Last pod flying wins* | No core: a wall of collapse chases from the mouth, starting at 30 m/s and +1 m/s every 5 s. Caught = out (you watch the rest). Last pod flying wins; at the 120 s cap, furthest wins |
| `solo` | *Beat your own best run* | 1 player only (selected automatically): a race against your best time on this phone, drawn as a translucent ghost pod. The ghost's path is stored in `localStorage`, never sent |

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
 │          ▲ you           │  pod, bottom-centre, cooldown ring round it
 │   [■■■■■■□□□□] Flow      │
 │  ◀ ─ drag zone ─ ▶       │  whole lower half is the drag zone
 └──────────────────────────┘
```

Big: the tunnel and your pod. Live: placing, distance, Flow. A rival's pod shows
their avatar in a small badge above it. Players out of sight ahead or behind
appear as chips on the top/bottom edge with their gap in metres (as in
Tentacules). Results: placings, finish times, and each player's longest Flow
streak.

## 5. Inputs & sensors

- **Drag (default)**: horizontal finger movement anywhere on the lower 60 % of
  the screen maps to `θ` (one screen width ≈ 180°), clamped to `ORBIT_MAX`.
  **Swipe up** (≥ 60 px in ≤ 250 ms) flips.
- **Tilt (optional)**: roll angle from `DeviceOrientationEvent`, calibrated at
  the countdown, low-pass filtered, ±30° = full orbit speed
  ([device-capabilities.md](../../device-capabilities.md)). Flip
  stays a swipe up.

**Fallbacks:** touch is the main control, so nothing is gated. If orientation
permission is refused or the sensor is missing, the tilt option is shown
disabled with the reason, and the game plays on drag. No mic, camera, GPS or
motion.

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
Profile A game and 1/7 of Profile B** (§12 Q3).

**Latency:** a finish is decided by the referee from the phone's reported
finish time (`at`, in server time), checked against the bound below, so 300 ms
of lag does not reorder a photo finish.

## 7. Failure & edge cases

- **Player leaves mid-round:** their pod fades out; they are placed by distance
  at the end. Everyone gone ends the round.
- **Host leaves:** the room's usual host hand-over; the round carries on.
- **Network drop:** the phone keeps flying locally and sends its position when
  back; rivals freeze and fade after 2 s of silence, then reappear.
- **Backgrounded tab / screen lock:** the pod stops (no frames, no progress); on
  return it resumes where it was. The referee does not advance it.
- **Ties:** same finish time to the millisecond → shared place.
- **Collapse, everyone caught at once:** furthest pod wins; equal → shared.
- **One player:** `solo` mode; nothing on the wire but the start and finish.
- **WebGL unavailable or context lost:** see §12 Q1; on a lost context the
  renderer rebuilds and the race continues.

## 8. Anti-cheat

The phone flies its own pod, so the referee bounds every claim:

- `s` never goes backwards and grows by at most `VMAX × 1.25 × Δt + 5 m`
  between reports (the 1.25 covers boosts and slipstream stacked).
- A finish needs `s ≥ L` and a finish time of at least `L / (VMAX × 1.25)`
  after the start.
- `theta` is taken modulo 360; a jump of more than `ORBIT_MAX × Δt + 180°` (one
  flip) is clamped.
- Out-of-bounds reports are clamped, not rejected, so a lagging honest phone is
  never thrown out.

A phone that fakes perfect runs within the bound wins a party game; that is an
accepted limit, as in Asteroid Race.

## 9. Safety

Tilt is optional and needs only a gentle roll of the wrists. Copy in the lobby
when tilt is picked: *"Tilt gently, sitting or standing still. No need to move
your arms."* The rolling camera can make some people queasy — the lobby says:
*"Feeling dizzy? Switch to Calm view."*

## 10. Data & privacy

Only `s`, `theta`, speed and the flip flag leave the phone, at 4 Hz, relayed
within the room for the round's lifetime and never stored. The `solo` ghost stays
in the phone's own storage.

## 11. Accessibility

- **Calm view**: the tunnel never rolls; the pod moves round the wall instead.
  It is the default when the OS asks for reduced motion.
- No flashing above 3 Hz; ring and boost flashes are single pulses.
- Obstacles differ by **shape** (fins are spikes, blocks are slabs, orbs are
  spheres), never by colour alone.
- Sound (whoosh, ring chime, hit thud) is optional; every cue is also visual.
- Drag works one-handed with the thumb; tilt is never required.

## 12. Open questions

1. **Rendering (needs a yes before any code, AGENTS.md §3.3).** Nothing in the
   catalogue draws 3D yet. Options, against the 150 KB per-game budget
   ([../../architecture.md](../../architecture.md) §4):
   - **Hand-written WebGL2, no library** *(recommended)*: a tube mesh, flat
     shaded rings and obstacles, one pod model; about 15–30 KB gzipped of our
     own code. Fits the budget easily and adds no dependency.
   - **three.js**: fastest to write, but ~130 KB+ gzipped for the core alone —
     it would eat almost the whole budget for one game, and it is a new
     dependency.
   - **Canvas 2D pseudo-3D** (projected rings, scaled sprites): no WebGL at all,
     the classic tunnel effect. Cheapest and most compatible; flatter look.
     Could be the fallback when WebGL2 is missing, or the whole renderer.
2. **4 Hz positions**: acceptable cost (§6), or should rivals be shown from a
   1 Hz report with heavier extrapolation (Profile A, jerkier pods)?
3. **Collapse mode** in the first build, or `race` + `solo` first?
4. **Pod art**: one pod model tinted per player (as Tentacules tints its
   octopus), or a choice of a few shapes?
5. Numbers to playtest: `V0`/`VMAX`, Flow bonus, slipstream window, vortex pull,
   `L`, flip cooldown, section difficulty curve.
