# Droid: design and architecture

1. [Goals](#1-goals)
2. [Overview](#2-overview)
3. [The server](#3-the-server)
4. [The client](#4-the-client)
5. [The deck simulation](#5-the-deck-simulation)
6. [The link duel](#6-the-link-duel)
7. [Decks and level generation](#7-decks-and-level-generation)
8. [Campaign and progression](#8-campaign-and-progression)
9. [Rendering](#9-rendering)
10. [Audio](#10-audio)
11. [Input](#11-input)
12. [Responsive layout](#12-responsive-layout)
13. [Arcade launcher integration](#13-arcade-launcher-integration)
14. [Testing](#14-testing)
15. [Source map](#15-source-map)

## 1. Goals

* A complete game in the spirit of the classic "influence device" robot
  games: a top-down shooter where the real weapon is hacking. Original
  names, art, music and rules.
* A hacking minigame that is quick (about ten seconds), readable at a
  glance, and decided by reading a circuit and timing, not by reflexes alone.
* 40 decks, a boss every ten, a megaboss on deck 40, six difficulties and
  persistent growth (XP, strength, stamina).
* High-end looks from code alone: no image, audio or font files apart from
  two open-licence fonts and the icons.
* One static binary, hardened for running on the open internet, and a
  good citizen in the arcade launcher.
* Smooth on phones, tablets, desktops and 4K TVs.

## 2. Overview

```
 browser                                     droid (Go, one static binary)
 ┌───────────────────────────────┐           ┌──────────────────────────────┐
 │ index.html + ES modules       │  GET  ──▶ │ embedded web/ (go:embed)     │
 │  main.js   screens, loop      │           │ security headers, CSP        │
 │  world.js  deck simulation    │  /api ──▶ │ /api/config  /api/run        │
 │  hack.js   link duel logic    │           │ /api/scores  (rate limited)  │
 │  render.js canvas renderer    │           │ run tokens (HMAC-SHA256)     │
 │  audio.js  WebAudio synth     │           │ scores.json (atomic writes)  │
 │  localStorage: settings, run  │           │ sandbox: Landlock, seccomp,  │
 └───────────────────────────────┘           │ caps, no_new_privs           │
                                             └──────────────────────────────┘
```

The game itself runs entirely in the browser. The server serves the
client, keeps the Top 10 tables and makes it hard to forge scores. It has
no game state of its own, so it is small, scales trivially and has a
narrow attack surface.

## 3. The server

`cmd/droid` parses the configuration, opens the listeners, loads or
creates the token key, applies the sandbox and serves.

* **`internal/config`**: defaults, then the JSON file, then `DROID_*`
  environment variables, then flags. Everything is validated up front
  (ports, durations, difficulty and theme names, ranges for lives and the
  duel clock), so a bad value fails at start, not mid-game.
* **`internal/server`**: the HTTP handler. Static files come from the
  embedded `web/` tree (or `-static-dir` in development) with long cache
  lifetimes for assets and `no-cache` for `index.html`. Every response
  carries a strict Content Security Policy (`script-src 'self'`, no
  inline script or style, no `eval`), `frame-ancestors` from the
  configuration, `X-Content-Type-Options`, a restrictive
  `Permissions-Policy` and COOP/CORP. Request bodies and headers are
  size-limited; a token bucket per client IP limits requests and,
  separately, score submissions. TLS certificates are reloaded when the
  files change (for certbot renewals), and an optional plain-HTTP port
  redirects to HTTPS and serves ACME challenges.
* **Run tokens** (`tokens.go`): `POST /api/run` returns a token with a
  random nonce, the server time, the difficulty and the start deck, signed
  with HMAC-SHA256. A score is accepted only with a valid, unused token,
  and only if it is plausible for the time played. Details in
  [SECURITY.md](SECURITY.md#4-high-score-integrity).
* **`internal/scores`**: one table per difficulty, kept sorted and capped,
  persisted as JSON through a temporary file and `rename`, so a crash
  never leaves a half-written file.
* **`internal/sandbox`**: after all sockets are open the process drops to
  an unprivileged user (when started as root), disables core dumps and
  ptrace, sets `no_new_privs`, restricts the file system (and, on newer
  kernels, TCP binds and connects) with Landlock, drops every capability
  and installs a seccomp filter that allows only the system calls a Go
  HTTP server needs.

## 4. The client

Plain ES modules, no framework and no build step: the files in `web/` are
what the browser runs. The CSP forbids inline code, so the DOM is built
with a small `el()` helper (`util.js`) and never from HTML strings.

The modules split into pure logic and presentation:

| Pure logic (no DOM; tested in Node) | Presentation |
| --- | --- |
| `hack.js`: link duel | `hackview.js`: duel drawing and hit testing |
| `world.js`: deck simulation | `render.js`, `sprites.js`, `fx.js`: graphics |
| `levels.js`: 40 decks | `audio.js`: sound and music |
| `campaign.js`: run, stats, score | `input.js`: keyboard, gamepad, touch, mouse |
| `droids.js`, `settings.js`: data | `main.js`: screens, HUD, main loop |

`main.js` is a small state machine (`menu`, `intro`, `play`, `paused`,
`hackIn`, `hack`, `hackOut`, `dying`, `done`, `over`). Each frame it
reads input, advances the simulation in sub-steps of at most 1/90 s
(the frame time is capped at 50 ms, so a background tab does not
spiral), turns world events into
effects, sounds and HUD updates, and draws. Menus are DOM over the
canvas, navigable with keys, gamepad, mouse and touch; behind the title
screen a demo deck runs without the player.

## 5. The deck simulation

`World` (`world.js`) owns the player, the robots, the bullets, the
recharge pads and the lift. It is deterministic given its random seed and
reports what happened as events (`kill`, `hit`, `takeover`, `bossLayer`,
`liftOpen`, …), which the presentation layer consumes.

* **Movement** uses circle against tile collision with sliding, so robots
  glide along walls. Line of sight is a grid ray march; it decides what
  appears on the radar and who can shoot whom.
* **Robots** have one of six behaviours: *wander*, *guard* (holds its
  room), *hunter* (path-finds to the player along a BFS distance field that is
  refreshed a few times a second), *charger*, *sniper* (keeps its range and leads its shots) and
  *swarm*. Difficulty scales hit points, damage, fire rate, accuracy,
  speed and numbers.
* **Weapons** (zapper, laser, twin, burst, spread, plasma, rail, pulse)
  are data: rate, damage, speed, spread and count. Taking over a robot
  gives you its weapon.
* **Bosses** have a firewall shield that must be shot down before they
  can be linked, several layers (one duel each), and phases with bullet
  patterns: aimed bursts, rings, spirals, fans, charges and summoned
  minions. Each phase is faster and denser than the last.
* **Host burnout** drains a taken-over body on Normal and harder, which
  keeps the player moving from host to host as the original intends.

## 6. The link duel

`hack.js` is pure: given a seed and options it builds a board, and
`update(duel, dt)` advances it.

* **Board.** A column of core bits (13, or 15 against bosses; always odd,
  so no draws) and a circuit on each side. A circuit is a column of
  *gadgets*: wire, dead end, amplifier, splitter, triple splitter, AND,
  OR and crossing. Each gadget has input rows (ports on the outer edge)
  and output rows (core bits). A side's *hostility* adds dead ends and
  gates; deeper decks are more hostile. Boards are regenerated until both
  sides can reach at least half the core and are within three bits of
  each other, so the side choice matters but is never hopeless.
* **Pulses.** Firing costs a charge; the pulse travels for 0.55 s, then
  keeps its port live for the pulse time (2.8 s × the strength bonus,
  × 1.6 through an amplifier). The bits a side powers are the outputs of
  its gadgets whose input conditions hold.
* **Core.** Each tick, a bit powered by exactly one side takes that
  side's colour. Bits powered by both or neither keep their colour. When
  the clock ends, the majority wins.
* **AI.** The opponent waits a reaction time (by difficulty and tier),
  then values every port it could fire by the bits it would claim or
  defend (dead ends are worthless, gates count only when they would
  switch). Its *skill* sets how often it picks the best port rather than
  a random one, and how many charges it saves for the end of the clock,
  when claims are final.

The duel view (`hackview.js`) draws both circuits with live wires
glowing, pulses travelling, flips flashing, the clock bar and both
droids' portraits. Its geometry adapts to portrait and landscape, and the
same geometry is used to hit-test taps on ports.

## 7. Decks and level generation

`levels.js` defines 40 decks in eight sectors of five; every deck has a
fixed seed, so a given deck always has the same layout.

* **Normal decks**: rooms are placed with spacing on a grid that grows
  with the deck number, connected by a minimum spanning tree plus a few
  extra loops (L-shaped halls, one to three tiles wide). Rooms get
  consoles, crates and machinery placed only where they keep the deck
  connected. The start is in one room; the lift is in the room farthest
  away by path length.
* **Boss decks**: an entry hall and a large arena with pillar cover.
* **Spawns**: robots are drawn from classes that fit the deck's tier,
  weighted toward the top, and placed away from the start; their count
  scales with the difficulty.
* **Lights** sit in rooms and halls with the sector's colour and feed the
  light map.

## 8. Campaign and progression

`campaign.js` holds the run: difficulty, deck, lives, score, XP, strength,
stamina and takeovers. It is saved to `localStorage` at every deck start,
so a closed tab can continue.

Winning a deck adds XP (deck, kills, takeovers, bosses), +1 strength and
+1 stamina. Strength multiplies weapon damage, pulse length and a little
speed; stamina adds hit points, regeneration and link charges. XP gives
ranks on a quadratic curve, and ranks give more charges. The score
multiplier by difficulty keeps the tables comparable within a difficulty;
the *All* table mixes them.

## 9. Rendering

One 2D canvas, drawn in a 3/4 top-down view:

* **Tile atlas.** At each tile size and theme, the floor variants, halls,
  wall tops (16 variants by neighbour mask), wall fronts, blocks and
  ambient-occlusion edges are pre-rendered into small canvases, with the
  sector's material (plates, grates, tiles, frost, circuits, hazard
  stripes). Drawing a frame is mostly `drawImage` of visible tiles.
* **Depth.** Walls and robots are drawn row by row, so a robot behind a
  wall is hidden by it and a robot in front overlaps it.
* **Light map.** A half-resolution canvas filled with the ambient colour,
  with additive radial lights for lamps, the player, bullets, explosions,
  pads, the lift and bosses, multiplied over the floor.
* **Bloom.** A quarter-resolution glow buffer (bullets, neon trims,
  robots' eyes, effects), scaled up with smoothing and added on top.
* **Robots** are drawn procedurally (`sprites.js`) from a shape family
  (orb, spider, tri, hex, tank, quad, crown, boss, mega, dome), the class
  colours and code, with animation for legs, turrets and the shield.
* **Effects** (`fx.js`): particles, sparks, debris, shockwaves, floating
  score text, screen shake, flash and damage vignette; a glitch transition
  into and out of the duel.
* **Quality.** The render scale follows the device pixel ratio (capped at
  2) and a quality factor. *Auto* lowers it when frames are slow and
  raises it again when there is headroom, so 4K TVs stay smooth.

## 10. Audio

No audio files. `audio.js` synthesises every effect with WebAudio
oscillators, noise, filters and envelopes (shots per weapon, hits,
explosions, pulses, bit flips, takeovers, alarms, the lift). The music is
a small sequencer: each deck's track derives its key, scale, tempo, chord
progression, bass, arpeggio, lead and drum patterns from the deck's seed
and its sector's style, so all 40 decks sound different. The title, the
duel, the boss duel and victory have their own tracks. Music is muffled
by a low-pass filter while paused. Audio starts on the first user gesture,
as browsers require.

## 11. Input

`input.js` merges four devices into one set of actions (`up`, `down`,
`left`, `right`, `fire`, `hack`, `map`, `pause`, `confirm`, `back`):

* **Keyboard**: two bindings per action, rebindable; repeat for menu
  navigation.
* **Gamepad**: standard mapping, left stick and D-pad move, right stick
  aims (twin-stick).
* **Touch**: a floating stick on the left half and buttons on the right.
* **Mouse**: aim at the cursor, left button fires.

The last device used decides the hints shown and whether touch controls
appear.

## 12. Responsive layout

Sizes are in `rem` and `vmin` with `clamp()`. The tile size follows the
viewport, so roughly 21×12 tiles are visible in landscape and 12×19 in
portrait. The HUD panels, the duel layout, menus and touch controls have
rules for small screens, portrait phones and short landscape screens, and
respect safe-area insets. On large screens everything scales up with the
root font size, so a TV at 3 m reads like a laptop at arm's length.

## 13. Arcade launcher integration

* The binary takes the launcher's standard arguments and answers
  `/healthz`.
* The launcher's bridge sees the POST to `/api/scores` at the end of a
  run, and reads the Top 10 from `/api/scores?difficulty=all`.
* When the page is framed, **Exit to arcade** appears on the title and
  pause screens; it posts the bridge's `exit` message to the parent.
  A short Esc pauses; a long Esc is handled by the launcher.
* `deploy/arcade/droid.json` is the catalog entry; `droid.jpg` the cover.

## 14. Testing

```bash
make test
```

* **Go**: configuration parsing and validation, the score store,
  run tokens, the HTTP API (headers, limits, forged and replayed scores),
  the sandbox on Linux, and checks that the embedded client is complete
  and consistent with the server (deck count, difficulties, themes, droid
  roster, no inline script or `eval`).
* **JavaScript** (`node --test`): all 40 decks generate, are connected,
  have a reachable lift and their bosses; the duel always ends, has no
  ties, spends charges and rewards play; winning a deck raises XP,
  strength and stamina.

## 15. Source map

| Path | Content |
| --- | --- |
| `cmd/droid/` | Entry point |
| `internal/config/` | Configuration |
| `internal/server/` | HTTP server, API, tokens, TLS, rate limits |
| `internal/scores/` | High score store |
| `internal/sandbox/` | Landlock, seccomp, capabilities |
| `web/` | Client: `index.html`, `css/`, `js/`, `fonts/`, `icons/` |
| `test/` | JavaScript tests |
| `configs/droid.json` | Example configuration |
| `deploy/systemd/` | Hardened unit, certificate reload units |
| `deploy/selinux/`, `deploy/apparmor/` | MAC policies |
| `deploy/arcade/` | Arcade launcher entry and cover |
| `scripts/` | Self-signed and Let's Encrypt certificates, installer |
| `docs/` | This documentation |
