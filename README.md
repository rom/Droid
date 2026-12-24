# Droid

A robot-hacking shooter for the browser. You are a tiny ghost droid loose
on a hostile station: shoot the robots, or **link** with them and win a
split-second circuit-routing duel to take over their bodies, armour and
weapons. Forty decks, a boss every ten and the Mainframe on deck 40.

<p align="center">
  <img src="docs/images/play.png" alt="A deck in the Hydroponics sector" width="49%">
  <img src="docs/images/hack.png" alt="The link duel" width="49%">
</p>
<p align="center">
  <img src="docs/images/boss.png" alt="Boss fight against the Archon" width="49%">
  <img src="docs/images/title.png" alt="Title screen" width="49%">
</p>

* **40 decks** in eight sectors, each with its own look and music; bosses
  on decks 10, 20 and 30, the megaboss on deck 40.
* **The link duel**: pick a side, fire pulses through splitters, gates
  and crossings, and own the most core bits when the clock runs out.
* **20 robot classes** to take over, from the Ping drone to the Zero-Day.
* **XP, strength and stamina** grow with every deck you clear.
* **Six difficulties**: Super Easy, Easy, Normal, Hard, Super Hard, Insane.
* **Top 10** per difficulty, kept on the server and protected against
  forged scores.
* **Settings**: rebindable keys and presets, seven colour themes and
  custom colours, graphics quality, audio volumes.
* **Procedural graphics and audio**: dynamic lighting, bloom, particles,
  synthesised sound effects and a generated soundtrack for every deck.
* **English and Swedish**: follows the browser, or pick a flag in the top
  right corner.
* **Keyboard, mouse, gamepad and touch**; phones, tablets, desktops and
  4K TVs.
* **One static Go binary** with the client embedded, hardened with
  Landlock, seccomp, dropped capabilities, a locked-down systemd unit,
  SELinux and AppArmor policies.
* Ready for the [arcade launcher](https://github.com/rom/arcadelauncher).

## Quick start

```bash
make build
```

```bash
bin/droid -port 8097
```

Then open <http://localhost:8097/>. `bin/droid -help` lists all options;
every option can also go in a JSON file (`-config configs/droid.json`) or
an environment variable (`DROID_PORT=9000`).

Certificates: `scripts/gen-selfsigned.sh` makes a self-signed one,
`scripts/letsencrypt.sh` gets one from Let's Encrypt.
`sudo scripts/install.sh` installs the hardened systemd service.

## Documentation

* [docs/USAGE.md](docs/USAGE.md): how to play, controls, settings, server
  options, API, arcade launcher.
* [docs/INSTALL.md](docs/INSTALL.md): building, installing, certificates,
  Docker, reverse proxies.
* [docs/DESIGN.md](docs/DESIGN.md): design and architecture.
* [docs/SECURITY.md](docs/SECURITY.md): threat model and hardening.

## Development

```bash
make run
```

```bash
make test
```

The first serves the client from `web/` (reload to see changes); the
second runs `go vet`, the Go tests and the JavaScript tests (Node 20+).

## Licence

See [LICENSE](LICENSE). The Orbitron and Inter fonts are under the SIL
Open Font License (`web/fonts/`).
