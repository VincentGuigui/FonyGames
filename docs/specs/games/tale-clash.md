# Tale Clash

| | |
| --- | --- |
| **Slug** | `tale-clash` |
| **Catchy sentence** | *Fairy beats dragon. Troll beats fairy. Pick your hero* |
| **Illustration** | `www/src/games/tale-clash/art/card.svg` — a cartoon pentacle: the five heroes on its points (fairy, dragon, wizard, troll, knight), mid-brawl along the lines between them — the fairy lulling the dragon, the troll flattening the fairy — on a storybook-parchment night sky |
| **Players** | 2–8 |
| **Round length** | ~2 min (7 turns) |
| **Inputs** | touch |
| **Accent colour** | `#A78BFA` |
| **Status** | building |

## 1. Pitch

Rock-paper-scissors grown up into a fairy tale: five heroes, each beating two
and beaten by two. Everyone picks in secret, all at once; then the pentacle
lights up, one cartoon brawl at a time — *the fairy sings the dragon to sleep with a lullaby!* —
and you score a point for every player you beat. With a table of six, the game
is reading the room: if three played Dragon last turn, Fairy and Knight look
tempting… so Troll does too.

## 2. Core loop

How to play (`card.ts`, written to [game-chrome.md](../../design/game-chrome.md) §2):
concept *"Each hero beats the next two round the star."* — pick a hero in
secret; beat as many players as you can; read what the table played last.

1. The round is **7 turns**. Each turn every phone shows the pentacle; a player
   **taps a hero** to pick it, and may change their mind until the time is up.
2. **5 s** to pick, the last 3 counted down. Picks stay secret: a phone shows
   only *who* has picked, never *what*.
3. **Reveal**: every player's avatar goes to the hero they picked. Then **every
   attack plays in turn** — one player beating another: the arrow from the
   winner's hero to the loser's lights up, and under the pentacle reads
   *"Alice vs Bob"* and the line (*"The troll flattens the fairy!"*). Each duel
   plays in four beats (§2.2). Each winner's score climbs as its duel strikes.
4. **Scoring**: a player scores **1 point for each other player they beat**. The
   same hero, or a hero they lose to, scores nothing; there is no minus.
5. A short pause on the scores, then the next turn.

**Win condition:** most points after 7 turns. A tie at the top plays **one
sudden-death turn** between the tied players (points as usual), up to 3 times;
still tied, they share the win.

### 2.1 The heroes

On the pentacle, clockwise: **Fairy → Dragon → Wizard → Troll → Knight →** (Fairy).
**Each hero beats the next two clockwise** — its neighbour along the pentagon's
side, and the one two points on, along the star's branch — and loses to the two
before it. The five sides and five branches are the ten matchups, every arrow
turning the same way.

| Hero | Beats | Line (EN / FR) |
| --- | --- | --- |
| 🧚 Fairy / Fée | Dragon | The fairy sings the dragon to sleep with a lullaby! / La fée endort le dragon d’une berceuse ! |
| | Wizard | The fairy undoes the wizard's spell! / La fée défait le sort du sorcier ! |
| 🐉 Dragon / Dragon | Wizard | The dragon torches the spellbook! / Le dragon brûle le grimoire ! |
| | Troll | The dragon grills the troll! / Le dragon fait griller le troll ! |
| 🧙 Wizard / Sorcier | Troll | The wizard turns the troll to stone! / Le sorcier pétrifie le troll ! |
| | Knight | The wizard turns the knight into a toad! / Le sorcier change le chevalier en crapaud ! |
| 🧌 Troll / Troll | Knight | The troll bonks the knight! / Le troll assomme le chevalier ! |
| | Fairy | The troll flattens the fairy! / Le troll écrase la fée ! |
| ⚔️ Knight / Chevalier | Fairy | The knight traps the fairy in his helmet! / Le chevalier attrape la fée dans son heaume ! |
| | Dragon | The knight slays the dragon! / Le chevalier terrasse le dragon ! |

### 2.2 A duel, beat by beat

A duel holds the screen 3 s — less when there are many, so a reveal fits in
about 18 s, never below 1.2 s each (`attackMs`); the beats keep their shares
(`DUEL_BEATS`):

1. **The names** (1 s): *"Alice vs Bob"* appears letter by letter; the two
   fighters grow to 120 %, the other heroes shrink to 80 %.
2. **The slide** (1 s): the winner glides along the arrow up to the loser; the
   action line appears.
3. **The strike** (0.5 s): the loser shakes, the matchup's burst pops over it,
   its sound plays, and *+1* rises from the winner — the score counts now.
4. **The way back** (0.5 s): the winner slides home and every hero returns to
   its size.

| Matchup | Burst | Sound (synthesised) |
| --- | --- | --- |
| Fairy → Dragon | 💤 | a falling three-note lullaby |
| Fairy → Wizard | ✨ | a rising sparkle |
| Dragon → Wizard | 🔥 | a roar of flame |
| Dragon → Troll | 🍖 | flame, then a sizzle |
| Wizard → Troll | 🪨 | a stony crack and thud |
| Wizard → Knight | 🐸 | ribbit |
| Troll → Knight | 💫 | bonk |
| Troll → Fairy | 💥 | splat |
| Knight → Fairy | 🪖 | a helmet clang |
| Knight → Dragon | 🗡️ | a sword swish and ring |

## 3. Modes / variations

| Mode | Blurb (lobby) | Difference from core |
| --- | --- | --- |
| `classic` | *Most points after seven turns* | baseline, the only mode |

## 4. Screens

Lobby → countdown → turns → results, the standard flow
([multiplayer.md](../../multiplayer.md)), in portrait.

```
 ┌──────────────────────────┐
 │  Turn 3/7      ⏱ 4       │
 │          🧚              │
 │      ⚔️      🐉           │   the pentacle, big:
 │                          │   tap a hero to pick it
 │        🧌    🧙            │
 │                          │
 │  😀✔ 🐸✔ 🦊… 🐼✔          │   who has picked (never what)
 │  Me 7 pts · 2nd          │
 └──────────────────────────┘
```

- **Picking**: tapping a hero rings it and lights up its arrows to its two
  victims, the in-game cheat sheet.
- **The arrows** — the ten matchups — are always drawn in violet with their
  heads, **over** the heroes' circles; the duel in play is a thick white one.
  They never move: during a duel only the circles slide and grow.
- **Above the pentacle**, one slot of fixed height: the **timer** bar shrinking
  over the 5 s to pick, replaced during the reveal by *"Alice vs Bob"*. The
  line under the pentacle always keeps two lines' room. Nothing above or around
  the pentacle changes height, so it never moves.
- **Reveal**: avatars on the heroes, the duels one by one (§2.2), the line
  under the pentacle.
- **Spacing**: clear room between the score, the pentacle, the duel's names,
  the line and the players.
- **Between turns** a strip shows how many played each hero last turn — the
  read the game is about.
- **Results**: the ranking, and each player's favourite hero.

## 5. Inputs & sensors

Touch only. No sensor, so no permission and no fallback needed.

## 6. Networking

The referee owns the turn clock, the picks and the scores.

| Message | Direction | Payload | Meaning |
| --- | --- | --- | --- |
| `tale-pick` | client → server | `{roundId, turn, hero}` | My pick for this turn; a later one replaces it |
| `tale-clash` | server → all | state | Phase (`picking` / `reveal` / `done`), turn, deadline, who has picked, scores, and — **only once revealed** — every pick |

Picks never leave the referee before the reveal, so latency only matters at the
deadline: a pick arriving after it is ignored. The turn ends early once
everyone has picked.

## 7. Failure & edge cases

- **No pick by the deadline**: that player sits the turn out — scores nothing,
  and nobody scores against them.
- **Everyone picks the same hero**: no points; the reveal says so ("All
  dragons! Nobody wins.").
- **A player leaves**: they leave the scoreboard; the round goes on with 2 or
  more. Down to one, they win.
- **Network drop / backgrounded**: their picks are missed until they are back;
  the referee's state brings them up to date.
- **Solo test** ([backoffice.md](../backoffice.md) §6): one phone against two bots
  that pick at random when the turn closes; nobody is ranked.

## 8. Anti-cheat

The only exploit is seeing a pick before choosing: picks stay on the referee
until the deadline, and the state carries only *who* has picked. A pick for
another turn or round, or an unknown hero, is ignored.

## 9. Safety

No motion, nothing to add.

## 10. Data & privacy

The picks, relayed in the room for the round, never stored.

## 11. Accessibility

- Heroes differ by **shape and name**, never by colour alone; every reveal line
  is also text, in a live region.
- Reduced motion: no slide, no growing or shrinking, no shake; the duels still play in turn.
- Sound (brawl effects) is optional; nothing depends on it.

## 12. Open questions

- The name: *Tale Clash* is a proposal (titles are not translated).
- Numbers to tune: 7 turns, 5 s to pick, the 3 s reveal.
