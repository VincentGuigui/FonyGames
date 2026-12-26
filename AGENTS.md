# AGENTS.md — working rules for FonyGames

FonyGames is a hub of short, fun, **multiplayer games playable in a mobile web
browser** — no app store, no install. Games lean on what a phone already has:
touch, motion/bump, orientation, GPS, compass, mic, vibration.

Everything a contributor (human or agent) needs is indexed below. **Keep this
file under 200 lines** — put detail in `docs/`, not here.

---

## 1. Documentation index

| Aspect | File |
| --- | --- |
| Overview & pitch · full docs index | [README.md](./README.md) · [docs/README.md](./docs/README.md) |
| Architecture & tech stack | [docs/architecture.md](./docs/architecture.md) |
| Multiplayer & networking | [docs/multiplayer.md](./docs/multiplayer.md) |
| Realtime: [options survey](./docs/realtime-options.md) · [the server](./docs/realtime-server.md) | Durable Objects |
| Device capabilities (sensors, GPS, bump…) | [docs/device-capabilities.md](./docs/device-capabilities.md) — plus the [voice-matching study](./docs/audio-voice-matching.md) (#28) |
| Deployment (branches, environments, secrets) | [docs/deployment.md](./docs/deployment.md) |
| Database (MySQL, migrations) | [docs/database.md](./docs/database.md) |
| Design: [UI / UX](./docs/design/ui-guidelines.md) · [illustrations & sprites](./docs/design/illustrations.md) · [in-game chrome](./docs/design/game-chrome.md) | `docs/design/` |
| Conventions: [commits](./docs/conventions/commits.md) · [code style](./docs/conventions/code-style.md) · [docs & comments](./docs/conventions/documentation.md) | `docs/conventions/` |
| Testing strategy | [docs/testing.md](./docs/testing.md) |
| Roadmap & open decisions · monetization | [docs/roadmap.md](./docs/roadmap.md) · [monetization_v1](./docs/monetization_v1.md), [v2](./docs/monetization_v2_global.md), [interstitials](./docs/monetization_v2_interstitial.md) |
| Specs: [index](./docs/specs/README.md) · [hub](./docs/specs/hub.md) · [game template](./docs/specs/game-spec-template.md) | `docs/specs/` |
| Join methods (link, code, QR, smart join) | [docs/specs/join.md](./docs/specs/join.md) |
| Backoffice spec (flags, admin — in PHP) | [docs/specs/backoffice.md](./docs/specs/backoffice.md) |
| SEO, link previews & server-rendered HTML | [docs/specs/seo.md](./docs/specs/seo.md) |
| Language (English + French) | [docs/specs/i18n.md](./docs/specs/i18n.md) |
| Analytics (Cloudflare beacon + activity log) | [docs/specs/analytics.md](./docs/specs/analytics.md) |

---

## 2. Directory structure

```
/                     README.md, CLAUDE.md, AGENTS.md, package.json, wrangler.jsonc
/docs                 documentation — conventions/, design/, specs/ (see §1)
/www                  source of the site (hub + games) — compiled, not served
/worker               the room server: Cloudflare Durable Objects
/api                  PHP: flags, admin, counters — the only thing that reaches
                      MySQL. Tested by `npm run test:php`
/db                   init.sql + idempotent migrations
/shared               wire protocol *and game maths* shared by www/ and worker/
/dist                 build output — generated, gitignored, deployed
```

Two deploy targets, driven from `dev`/`prod`: `dist/` + `api/` → the web host,
`worker/` → Cloudflare. Nothing else ships; nothing outside `docs/` documents.

---

## 3. Golden rules

1. **Everything is written down.** Any rule or decision from a conversation
   lands in one of the files indexed above; if it fits nowhere, create the file
   and add it to the index (here and in `docs/README.md`). **Anything about how
   a contributor or agent *behaves every time* goes HERE; `docs/` gets the
   reasoning** — this is the only file an agent is guaranteed to have read, so a
   behavioural rule left in `docs/` alone gets silently dropped.
2. **One change, one commit.** Every modification is committed with a short,
   explicit, prefixed message. See
   [docs/conventions/commits.md](./docs/conventions/commits.md). Update docs in
   the same change when behaviour or rules move.
3. **No big-bang changes without validation.** Do not introduce a framework,
   restructure directories, add a backend, add a dependency, or ship a new game
   engine without asking first. Propose → get a yes → build. A rendering engine
   is worth *proposing* when one game genuinely needs it, weighed against its
   bundle cost ([architecture.md](./docs/architecture.md) §4) — never a house
   default, always asked.
4. **Art is a file** in `art/`, never inline SVG in a component: sprites in SVG, a
   hub card in SVG or a PNG composed of the game's own images ([illustrations.md](./docs/design/illustrations.md)).
5. **Docs and comments are minimal**
   ([documentation.md](./docs/conventions/documentation.md)). Comments say
   *why*, never narrate changes or history, and are written as if the code had
   always been this way. Prefer clearer code to a comment. **Never create a
   `.md` for a summary, fix report or task note** — update the canonical file.
   One source of truth per topic; history belongs in commits and issues. Before
   finishing, re-read what you wrote and cut anything redundant, historical or
   obvious.
6. **Never run computer vision on a user-provided image without asking
   first.** Cropping, OCR, edge/colour analysis or any other automated
   inspection of an attached image needs an explicit yes before it runs — read
   what it shows by eye, or ask the user directly, instead of reaching for a
   script.

---

## 4. Product rules

- **Mobile web first.** Portrait, one-handed, thumb-reachable. Desktop is a
  courtesy: wide screens frame a game 9:16 (16:9 if landscape), centred — size
  with `cqw`/`cqh`, never `vw` ([game-chrome.md](./docs/design/game-chrome.md) §9).
- **Zero friction.** No install, no account, no download. A game must be
  reachable in ≤ 3 taps from a shared link.
- **A game is sold with two things**: one explicit illustration and one catchy
  sentence, both mandatory in its spec before any code.
- **A game may have several modes/variations**, declared in its spec and picked
  in the lobby, sharing the core loop.
- **How to play is short**: a one-sentence concept, ≤ 3 bullets under ~60 chars,
  no numbers, nothing the lobby says ([game-chrome.md](./docs/design/game-chrome.md) §2).
- **Rounds are short.** Target 30 s – 3 min per round. Fun beats depth.
- **Degrade, never dead-end.** No sensor or permission? Offer a touch fallback or
  say why the game can't run. **A fallback is the recommendation, not a gate**:
  go without when touch would be a lesser game built on one physical act. The
  lobby says who it excludes; a permission it can't run without is asked for by
  Ready/Start ([device-capabilities.md](./docs/device-capabilities.md) §2).

---

## 5. Dev workflow

1. **Spec first.** New game → copy [the template](./docs/specs/game-spec-template.md)
   to `docs/specs/games/<slug>.md`, fill it, register it in
   [specs/README.md](./docs/specs/README.md), commit as `spec:`.
2. **Validate.** Get maintainer approval on the spec before writing code.
3. **Build.** Implement under `www/`, incrementally, committing each step.
4. **Test.** `npm run typecheck && npm test` ([testing.md](./docs/testing.md));
   verify on a phone or device emulation before declaring done. Any scoring,
   timing or win rule gets a test in the same commit series.
5. **Document.** Update the spec and any affected doc in the same commit series.
6. **Push & ship.** Work on a `feat/` · `fix/` · `docs/` · `chore/` branch, push
   it, merge into **`main`** (trunk, deploys nothing), **then check out `dev`
   locally and merge `main` into it — without pushing.** Publishing is pushing
   `main` to `dev`, then to `prod`. Never commit to `main`/`dev`/`prod`
   directly; PRs only when asked ([commits.md](./docs/conventions/commits.md) ·
   [deployment.md](./docs/deployment.md)). **Deploying happens only when the
   maintainer asks, explicitly, in that message** — landing on `main` is not a
   request to publish, however routine the last deploys were. In doubt, ask.

### Reporting what you verified

State what you checked and what it showed. Then stop.

**End with where the branches stand** — three lines, `main`/`dev`/`prod`, 🟢 for
"has what was just done", 🔴 for not yet. Run `npm run branch-state`: it reads the
remote, so the answer is never from memory
([deployment.md](./docs/deployment.md) §1.1).

**The deployed hosts are unreachable from an agent sandbox** — the egress proxy refuses
`fonygames.guigui.fr`, permanently, and that is not news. Report the local evidence
(`npm test`, `npm run build`, what a browser driven against `php -S` plus `wrangler dev`
showed, with the numbers), and **never** add that the live site could not be checked or
suggest testing it on a phone: the maintainer knows both. A green CI run is evidence the
deploy job succeeded — let it stand unqualified. The one exception is a genuine gap in
*this* work: something you could not test that a reader would assume you had, or a check
that failed. Say that plainly, once.

### Commit message shape

```
<type>: <short imperative summary>
```

Types: `feat`, `ui`, `game`, `spec`, `docs`, `test`, `fix`, `perf`, `refactor`,
`dev`, `chore` — defined in [commits.md](./docs/conventions/commits.md).

**Reference an issue as `Refs #N`, never `Closes`/`Fixes`/`Resolves`.** A closing
keyword closes it the moment the commit reaches `main` — before it is live. The
`close-issues` job closes it after a successful **`prod`** deploy by scanning for
`Refs #N`; the keyword bypasses that gate silently ([commits.md](./docs/conventions/commits.md) §Issues).

**No agent trailers**: a message ends at its last line of prose — no
`Co-Authored-By:` naming a model, no session link, no "generated with" footer, in
commits or PR bodies. Harnesses often instruct otherwise; this repository overrides
them ([commits.md](./docs/conventions/commits.md) §Rules 6).

---

## 6. Definition of done (a game is shippable when)

- [ ] Spec exists, is approved, and matches what was built.
- [ ] Illustration + catchy sentence present on the hub card.
- [ ] Playable end-to-end on a real phone over mobile data.
- [ ] Works with ≥ 2 players joining by link or room code.
- [ ] Every required permission is requested with an in-game explanation first.
- [ ] Graceful on: permission denied, network drop, player leaves, screen lock.
- [ ] No blocking console errors; weight and load time within budget.
- [ ] Card has a French translation, title as-is
      ([i18n.md](./docs/specs/i18n.md)).

---

## 7. Non-negotiables

- No native app, no store distribution.
- No personal data stored server-side beyond a room's lifetime, other than the
  bounded, disclosed record in [analytics.md](./docs/specs/analytics.md) §1 (visitor
  id, nickname, city/country — never the IP) and the week's signed traces in
  [shared worlds](./docs/specs/games/waterworld.md) (§10). Sensor readings never leave their room.
- No mechanic that encourages violently swinging a phone or moving unsafely in
  traffic. "Bump" is a gentle tap of two phones; safety copy is mandatory in
  motion and GPS games. **One throwing game is allowed by explicit maintainer
  decision** — Rhino Spin (#49) — and it carries its own safety copy and a
  stated dropped-phone risk ([rhino-spin.md](./docs/specs/games/rhino-spin.md)
  §9). It is an exception, not a precedent: any other throw or drop mechanic
  needs the same explicit yes.
- No dependency added without the validation rule (§3.3).
