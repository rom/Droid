# Droid: usage

1. [Playing](#1-playing)
2. [Controls](#2-controls)
3. [Hacking: the link duel](#3-hacking-the-link-duel)
4. [Robots](#4-robots)
5. [Decks, bosses and progression](#5-decks-bosses-and-progression)
6. [Difficulties](#6-difficulties)
7. [Scoring and the Top 10](#7-scoring-and-the-top-10)
8. [Settings](#8-settings)
9. [Server configuration](#9-server-configuration)
10. [HTTP API](#10-http-api)
11. [Arcade launcher](#arcade-launcher)

[INSTALL.md](INSTALL.md) covers building and installing,
[DESIGN.md](DESIGN.md) the architecture and [SECURITY.md](SECURITY.md) the
hardening.

## 1. Playing

Start the server (`make run`, or `bin/droid`) and open
`http://localhost:8097/` in a browser. Choose **New game**, then a
difficulty. A run in progress is saved in the browser after every deck,
so **Continue** on the title screen picks it up later.

You are the **Ghost** (`0x00`), a small, fragile influence device loose on
a hostile station. Each deck has a number of hostile robots. Shoot them,
or better, **link** with one: win the circuit duel and you take over its
body, with its armour, speed, weapon and hit points. When every hostile
on the deck is gone, the lift opens; ride it to the next deck.

<p align="center">
  <img src="images/play.png" alt="A deck: the player's ghost droid, neon-trimmed walls and the radar" width="720">
</p>

The HUD shows the deck and the hostiles left (top left), your score
(top centre), the radar (top right; the robots you have seen are on it),
and your host: its code, hit points, weapon and link charges, with your
XP rank, strength, stamina and lives (bottom left).

* A host you took over slowly **burns out** on Normal and harder: its hit
  points drain over time. Take over a new one before it fails.
* When a host is destroyed or burns out, you drop back to the Ghost. When
  the Ghost is destroyed, you lose a life and restart the deck.
* Green **recharge pads** repair whatever body you are in.
* The radar becomes a full **deck map** with M (or Tab).

## 2. Controls

| Action | Keyboard (default) | Gamepad | Touch |
| --- | --- | --- | --- |
| Move | Arrows / W A S D | Left stick / D-pad | Left half of the screen: floating stick |
| Aim | Movement direction, or the mouse | Right stick | Movement direction |
| Fire | Space / J, or the left mouse button | A / RB / RT | FIRE |
| Link (hack) | E / K | X / B | LINK |
| Deck map | M / Tab | Y / View (Back) | MAP |
| Pause | P / Esc / Enter | Start | ❚❚ |
| Menus | Arrows, Enter, Esc / Backspace | D-pad, A, B | Tap |

All keyboard bindings can be changed in **Settings → Controls**: select
an action, press the new key (Esc cancels). Three presets are built in:
*Arrows + WASD*, *Left-handed (IJKL)* and *Arcade (Z/X)*. Touch controls
appear automatically on phones and tablets, and can be forced on or off.

## 3. Hacking: the link duel

Stand next to a robot and press **Link**. Bosses can only be linked once
their firewall shield is shot down. The duel takes a few seconds:

<p align="center">
  <img src="images/hack.png" alt="The link duel: the player's circuit on the left, the target's on the right, the core column in the middle" width="720">
</p>

1. **Choose a side** (left or right, ← →; 5 seconds). The two circuits
   differ: pick the one that reaches more of the core.
2. **Fire pulses.** Pick a row (↑ ↓) and press Fire to send a pulse into
   that port. It costs one **charge** (shown under your name); your host's
   class and your stamina set how many you have. A pulse travels for about
   half a second and then holds the bits its circuit feeds for a few
   seconds (longer with more strength).
3. **Win the core.** A bit held by only one side takes that side's colour
   and keeps it after the pulse ends. A bit held by both sides stays as it
   was. When the clock runs out, the side with more bits wins. There is an
   odd number of bits, so there are no draws.

Circuit parts:

| Part | Effect |
| --- | --- |
| Wire | Feeds one bit |
| Dead end (✕) | Feeds nothing: do not waste a charge |
| Amplifier (▷) | Feeds one bit and holds it 60 % longer |
| Splitter | One input feeds two bits |
| Triple splitter | One input feeds three bits |
| AND gate (&) | Feeds its bit only while **both** inputs are live |
| OR gate (≥1) | Feeds its bit while either input is live |
| Crossing (✕ of wires) | Two inputs swap rows |

The target fights back with its own charges; better robots react faster
and bring more of them. Win, and you take over the robot. Lose while in a
host, and that host burns out: you are thrown back to the Ghost. Lose as
the Ghost, and the feedback destroys you (a life is lost).

## 4. Robots

Every robot has a hexadecimal class code: the higher the code, the
tougher the robot and the better the body you get by taking it over.

| Code | Robot | Weapon | Notes |
| --- | --- | --- | --- |
| 0x00 | Ghost | Zapper | You. Fragile, fast |
| 0x11 | Ping | — | Harmless drone, rams |
| 0x14 | Crawler | — | Fast spider, charges |
| 0x22 | Cron | Zapper | Patrols on a schedule |
| 0x27 | Packet | — | Very fast rammer |
| 0x31 | Socket | Laser | Guard |
| 0x36 | Proxy | Laser | Keeps its distance |
| 0x43 | Daemon | Twin laser | Hunter |
| 0x48 | Spooler | Plasma | Heavy, slow |
| 0x52 | Kernel | Burst | Hunter |
| 0x5c | Sentinel | Rail gun | Sniper |
| 0x63 | Hypervisor | Spread | |
| 0x6f | Firewall | Spread | Heavily armoured |
| 0x71 | Rootkit | Twin laser | Fast hunter |
| 0x7b | Botnet | Burst | Comes in swarms |
| 0x8a | Overclock | Pulse | Fastest robot on the station |
| 0x9f | Zero-Day | Plasma | Elite |
| 0xA0 | The Warden | Laser | Boss, deck 10 |
| 0xB0 | The Overseer | Spread | Boss, deck 20 |
| 0xC0 | The Archon | Burst | Boss, deck 30 |
| 0xFF | The Mainframe | Plasma | Megaboss, deck 40 |

**How to play → Robots** in the game lists them with their stats.

## 5. Decks, bosses and progression

The station has **40 decks** in eight sectors (Cargo Hold, Maintenance,
Hydroponics, Reactor, Cryo Vault, Server Farm, Command Deck and The Core).
Each sector has its own floor, lighting, colours and music. Deeper decks
are bigger, with more and stronger robots.

Every tenth deck is a **boss deck**: an arena with a boss behind a
firewall shield that fires bullet patterns and calls in minions. Shoot the
shield down, then link while it is down. Bosses have several firewall
layers: the Warden one, the Overseer and the Archon two, the Mainframe on
deck 40 three. Each layer is a separate duel, and the shield regenerates
in between.

Winning a deck gives:

* **XP**: 100 + 25 × deck, plus more for every kill, takeover and boss.
  XP raises your rank, from *Script Kiddie* to *Root*. Higher ranks give
  extra link charges.
* **+1 strength**: more weapon damage, longer pulses in duels, slightly
  faster movement.
* **+1 stamina**: more hit points for the Ghost and every host, health
  regeneration, and an extra link charge every five points.
* A **deck bonus** and a **time bonus** for a fast clear.

## 6. Difficulties

| Difficulty | Lives | Duel clock | Notes | Score × |
| --- | --- | --- | --- | --- |
| Super Easy | 5 | 16 s | Weak, slow robots; health regenerates; extra charges | 0.5 |
| Easy | 4 | 14 s | Forgiving fire fights; slow regeneration | 0.75 |
| Normal | 3 | 12 s | The intended game. Hosts slowly burn out | 1 |
| Hard | 3 | 11 s | Sharper aim, bigger patrols, faster opponents in duels | 1.5 |
| Super Hard | 2 | 10 s | Every duel is a knife fight | 2 |
| Insane | 1 | 9 s | One life; the enemy brings extra charges | 3 |

The server can override the number of lives and the duel clock for all
difficulties (`-lives`, `-hack-time`).

## 7. Scoring and the Top 10

Points come from kills (40 × tier), takeovers (110 × tier), bosses
(6000 per boss level), the deck and time bonuses, all multiplied by the
difficulty factor. When the run ends (game over, or the Mainframe is
taken over), a score good enough for the table asks for your name.

**Top 10** has one table per difficulty, plus **All**. The scores are kept
on the server, in `dataDir/scores.json`. To stop forged scores, each run
gets a signed token from the server and the score is checked against the
real time played (see [SECURITY.md](SECURITY.md#4-high-score-integrity)).

## 8. Settings

The Settings screen (title screen or pause menu) has four pages. They are
saved in the browser.

* **Controls**: rebind every action (two keys each), presets, touch
  controls (auto / on / off).
* **Display**: theme (*Neon*, *Amber*, *Matrix*, *Synthwave*, *Ice*,
  *Crimson*, *Mono*), your and the enemy's circuit colour, render quality
  (auto / high / medium / low), particles, bloom glow, dynamic lighting,
  screen shake, CRT scanlines, radar, interface size, reduce motion and
  FPS counter. *Auto* quality lowers the render resolution when the frame
  rate drops, which matters on 4K TVs.
* **Audio**: master, music and effects volume; music and effects on/off.
* **Gameplay**: default difficulty, aim assist, auto fire, and reset all
  settings.

## 9. Server configuration

Every option can be set in three ways, later ones override earlier ones:

1. a JSON file given with `-config` (see `configs/droid.json`),
2. environment variables, `DROID_` plus the flag name in upper case with
   `_` for `-` (`DROID_PORT=8443`, `DROID_HACK_TIME=15`),
3. command line flags.

```bash
bin/droid -port 9000 -difficulty hard -theme synthwave -lives 5
```

```bash
bin/droid -config /etc/droid/config.json -print-config
```

The second command prints the effective configuration and exits;
`-check-config` only validates it.

### Network and TLS

| Flag | JSON | Default | Meaning |
| --- | --- | --- | --- |
| `-listen` | `listen` | `0.0.0.0` | Address to listen on |
| `-port` | `port` | `8097` | TCP port (HTTP, or HTTPS with a certificate) |
| `-tls-cert`, `-tls-key` | `tls.cert`, `tls.key` | — | PEM files; enable HTTPS. Reloaded when they change |
| `-tls-redirect-port` | `tls.redirectPort` | `0` | Plain HTTP port that redirects to HTTPS and serves ACME challenges |
| `-acme-webroot` | `tls.acmeWebroot` | — | Directory for `/.well-known/acme-challenge/` |
| `-hsts` | `tls.hsts` | off | Send Strict-Transport-Security |
| `-trust-proxy-headers` | `trustProxyHeaders` | off | Use X-Forwarded-For from `trustedProxies` |
| `-frame-ancestors` | `frameAncestors` | `'self'` | Who may embed the game in a frame |

### Game defaults

| Flag | JSON (`game.`) | Default | Meaning |
| --- | --- | --- | --- |
| `-title` | `title` | `Droid` | Title shown in the browser |
| `-difficulty` | `defaultDifficulty` | `normal` | Pre-selected difficulty |
| `-theme` | `theme` | `neon` | Default colour theme |
| `-lives` | `lives` | `0` | Lives per run, 0 = difficulty default, else 1..9 |
| `-hack-time` | `hackTime` | `0` | Duel clock in seconds, 0 = difficulty default, else 5..30 |
| `-level-select` | `allowLevelSelect` | off | Allow starting on any deck (such runs still rank) |
| `-music`, `-sfx` | `music`, `sfx` | on | Defaults for new players |
| `-touch-controls` | `touchControls` | `auto` | Default for the touch controls |
| `-scores-per-table` | `scoresPerTable` | `10` | Entries per Top 10 table |
| `-max-name-length` | `maxNameLength` | `14` | Longest player name |
| `-run-token-ttl` | `runTokenTTL` | `168h` | How long a run may last |
| `-max-score-per-second` | `maxScorePerSecond` | `4000` | Plausibility bound for scores |
| `-score-secret` | `scoreSecret` | random | Run-token key (default: `dataDir/secret.key`) |

### Server, limits and sandbox

`-data-dir`, `-log-level`, `-log-format`, `-rate-limit`,
`-score-rate-limit`, the HTTP timeouts, and the sandbox switches
`-sandbox`, `-sandbox-strict`, `-sandbox-user`, `-sandbox-group`,
`-landlock`, `-seccomp`, `-tls-min-version`, `-trusted-proxies`. `bin/droid -help` lists every flag with its
default; [SECURITY.md](SECURITY.md) explains the sandbox.

`-static-dir web` serves the client from disk instead of the copy
embedded in the binary, for development.

## 10. HTTP API

| Method and path | Purpose |
| --- | --- |
| `GET /healthz` | Liveness: `ok` |
| `GET /api/config` | Client defaults (title, difficulty, theme, lives, duel clock, …) |
| `POST /api/run` | `{difficulty, level}` → `{token}`: starts a ranked run |
| `GET /api/scores?difficulty=normal` | One table; `difficulty=all` for the combined one. `{entries: [{name, score, level, droid, takeovers, cleared, difficulty, date}]}` |
| `POST /api/scores` | `{token, name, score, level, droid, takeovers, cleared}` → `{qualified, rank}` |

All responses are JSON with strict security headers. Bodies are limited
in size, and submissions are rate limited per client.

## Arcade launcher

Droid is ready for the
[arcade launcher](https://github.com/rom/arcadelauncher). Add the entry in
`deploy/arcade/droid.json` to the launcher's `games` list, copy
`deploy/arcade/droid.jpg` (960×600) to its covers directory and install
the binary (`make build`, or let the launcher build it from the `source`
block).

<p align="center">
  <img src="../deploy/arcade/droid.jpg" alt="Arcade cover: the ghost droid fights the Overseer under the Droid logo" width="480">
</p>

How it fits together:

* **Start.** The launcher runs `droid -listen 127.0.0.1 -port {port}
  -data-dir {data} -trust-proxy-headers=true` and waits for `/healthz`.
  The game needs nothing else: no files outside its data directory, no
  outbound connections.
* **Input.** The game reads gamepads itself (`"nativeGamepad": true`).
  The `keys` block maps the launcher's virtual pad to the default
  keyboard bindings (A = fire, B = link, X = map, Y and Start = pause).
* **Exit.** Holding Esc (or the launcher's menu) leaves the game as
  usual; a short Esc press reaches the game and pauses it. The title
  screen and the pause menu also show **Exit to arcade** when the game
  runs in the launcher's frame; it posts `{source: "arcade-bridge", type:
  "exit"}` to the launcher, which closes the game.
* **High scores.** The launcher reads `/api/scores?difficulty=all` (list
  `entries`; `name`, `score`, `date`, and the difficulty as detail) for
  its hall of fame, and a POST to `/api/scores` tells it that a run ended.
* **Isolation.** Each game has its own origin, so the game's saved runs
  and settings stay separate from the launcher's.
