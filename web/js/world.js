// The deck: the player's droid, the robots, bullets, recharge pads and the
// lift, and everything that happens between them. Pure game logic: input
// arrives as a "controls" object and the outside world learns what
// happened from this.events (sound, particles, screen shake, HUD).

import { generate, walkable, distances, T } from './levels.js';
import { DROID, WEAPONS, weaponOf } from './droids.js';
import { difficulty } from './settings.js';
import * as C from './campaign.js';
import { rng, clamp, angleTo, TAU } from './util.js';

const PLAYER_R = 0.32;
let nextId = 1;

export class World {
  constructor(run, n) {
    this.run = run;
    this.n = n;
    this.diff = difficulty(run.difficulty);
    this.deck = generate(n, this.diff);
    this.L = this.deck.level;
    this.r = rng(this.deck.level.seed ^ 0x9e3779b9 ^ Math.floor(Math.random() * 1e9));
    this.time = 0;
    this.events = [];
    this.bullets = [];
    this.enemies = [];
    this.stats = { kills: [], takeovers: [], boss: 0 };
    this.liftOpen = false;
    this.bossSeen = false;
    this.flowAt = -1;
    this.flow = null;
    const cls = DROID[run.host] ? run.host : 'ghost';
    this.player = {
      id: nextId++, kind: 'player', cls, x: this.deck.start.x, y: this.deck.start.y, vx: 0, vy: 0,
      r: PLAYER_R, angle: 0, cd: 0, burst: 0, burstT: 0, inv: 2, flash: 0, sinceHit: 99,
      hp: 0, maxHp: 0, padT: 0,
    };
    this.player.maxHp = C.maxHp(run, cls);
    this.player.hp = Math.max(1, Math.round(this.player.maxHp * clamp(run.hostHp ?? 1, 0.05, 1)));
    for (const s of this.deck.spawns) this.spawnEnemy(s.cls, s.x, s.y, s);
    this.total = this.enemies.length;
  }

  emit(type, o = {}) { this.events.push({ type, ...o }); }
  drain() { const e = this.events; this.events = []; return e; }

  spawnEnemy(clsId, x, y, s = {}) {
    const cls = DROID[clsId];
    const lv = 1 + this.n * 0.012;
    const hpMax = Math.round(cls.hp * (cls.boss ? 1 + (this.diff.enemyHp - 1) * 0.6 : this.diff.enemyHp) * (cls.boss ? 1 : lv));
    const e = {
      id: nextId++, kind: 'enemy', cls: clsId, c: cls, x, y, vx: 0, vy: 0,
      r: Math.min(cls.boss ? cls.size : 0.42, Math.max(0.28, cls.size * 0.86)),
      hp: hpMax, maxHp: hpMax, angle: this.r() * TAU, cd: 0.5 + this.r() * 1.5, burst: 0, burstT: 0,
      state: 'idle', alert: 0, seen: false, lastSeen: null, home: { x, y }, goal: null, wait: this.r() * 2,
      flash: 0, stun: 0, contactCd: 0, aimT: 0, spawnT: 0, phase: 0, wins: 0, minion: !!s.minion,
      boss: !!cls.boss,
    };
    if (e.boss) {
      e.shield = hpMax; e.shieldMax = hpMax; e.hp = hpMax; e.pattern = 0; e.patT = 2.5; e.spin = 0; e.down = 0;
    }
    this.enemies.push(e);
    return e;
  }

  get remaining() { return this.enemies.filter((e) => !e.minion).length; }
  get boss() { return this.enemies.find((e) => e.boss) || null; }

  // --- map queries ---------------------------------------------------------------

  tile(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.deck.w || ty >= this.deck.h) return T.VOID;
    return this.deck.tiles[ty * this.deck.w + tx];
  }
  solid(x, y) { return !walkable(this.tile(x, y)); }

  /** Line of sight between two points (tile raycast). */
  los(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const steps = Math.ceil(Math.hypot(dx, dy) * 3);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tt = this.tile(ax + dx * t, ay + dy * t);
      if (tt === T.WALL || tt === T.VOID) return false;
    }
    return true;
  }

  collide(e) {
    for (let iter = 0; iter < 2; iter++) {
      const x0 = Math.floor(e.x - e.r), x1 = Math.floor(e.x + e.r), y0 = Math.floor(e.y - e.r), y1 = Math.floor(e.y + e.r);
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          if (!this.solid(tx + 0.5, ty + 0.5)) continue;
          const nx = clamp(e.x, tx, tx + 1), ny = clamp(e.y, ty, ty + 1);
          let dx = e.x - nx, dy = e.y - ny;
          const d = Math.hypot(dx, dy);
          if (d < e.r) {
            if (d < 1e-6) { dx = e.x - (tx + 0.5); dy = e.y - (ty + 0.5); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; e.x += dx * e.r; e.y += dy * e.r; }
            else { const push = (e.r - d) / d; e.x += dx * push; e.y += dy * push; }
          }
        }
    }
  }

  move(e, tx, ty, speed, dt, accel = 12) {
    const k = 1 - Math.exp(-dt * accel);
    e.vx += (tx * speed - e.vx) * k;
    e.vy += (ty * speed - e.vy) * k;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    this.collide(e);
  }

  // --- update ------------------------------------------------------------------------

  /**
   * controls: { move: {x,y}, fire: bool, aim: {x,y}|null (direction),
   *   hack: bool (pressed this frame), aimAssist: bool }
   */
  update(dt, controls) {
    this.time += dt;
    const p = this.player;
    if (this.time - this.flowAt > 0.35) {
      this.flow = distances(this.deck, Math.floor(p.x), Math.floor(p.y));
      this.flowAt = this.time;
    }
    this.updatePlayer(dt, controls);
    for (const e of this.enemies) this.updateEnemy(e, dt);
    this.separate();
    this.updateBullets(dt);
    this.enemies = this.enemies.filter((e) => !e.dead);

    if (!this.liftOpen && (this.L.boss ? this.stats.boss > 0 : this.remaining === 0)) {
      this.liftOpen = true;
      this.emit('liftOpen', { x: this.deck.lift.x, y: this.deck.lift.y });
    }
    if (this.liftOpen && Math.hypot(p.x - this.deck.lift.x, p.y - this.deck.lift.y) < 0.6) {
      this.emit('exit');
    }
    if (this.L.boss && !this.bossSeen && this.deck.arena) {
      const a = this.deck.arena;
      if (p.x > a.x - 1 && p.x < a.x + a.w + 1 && p.y > a.y - 1 && p.y < a.y + a.h + 1) {
        this.bossSeen = true;
        const b = this.boss;
        if (b) { b.alert = 99; this.emit('bossIntro', { cls: b.cls }); }
      }
    }
  }

  updatePlayer(dt, ctl) {
    const p = this.player;
    const cls = DROID[p.cls];
    p.inv = Math.max(0, p.inv - dt);
    p.flash = Math.max(0, p.flash - dt);
    p.sinceHit += dt;
    p.cd -= dt;
    const m = ctl.move || { x: 0, y: 0 };
    const speed = cls.speed * C.speedMul(this.run);
    this.move(p, m.x, m.y, speed, dt, 14);
    if (Math.hypot(m.x, m.y) > 0.2) p.moveAngle = Math.atan2(m.y, m.x);
    // aim
    let aim = null;
    if (ctl.aim && (ctl.aim.x || ctl.aim.y)) aim = Math.atan2(ctl.aim.y, ctl.aim.x);
    else if (ctl.aimAssist) {
      const t = this.nearestVisible(p, 10);
      if (t) aim = angleTo(p.x, p.y, t.x, t.y);
    }
    if (aim === null) aim = p.moveAngle ?? p.angle;
    p.angle = aim;
    // fire
    const w = weaponOf(cls);
    if (p.burst > 0) {
      p.burstT -= dt;
      if (p.burstT <= 0) { p.burst--; p.burstT = w.burstGap; this.shoot(p, w, p.angle, 'p'); }
    } else if (ctl.fire && p.cd <= 0) {
      p.cd = w.cd;
      this.shoot(p, w, p.angle, 'p');
      if (w.burst) { p.burst = w.burst - 1; p.burstT = w.burstGap; }
    }
    // burnout, regen, pads
    if (p.cls !== 'ghost' && this.diff.burnout > 0) p.hp -= p.maxHp * this.diff.burnout / 100 * dt;
    const regen = C.regenRate(this.run);
    if (regen > 0 && p.sinceHit > 4) p.hp = Math.min(p.maxHp, p.hp + regen * dt);
    p.padT -= dt;
    for (const pad of this.deck.pads) {
      if (Math.hypot(p.x - pad.x, p.y - pad.y) < 0.75 && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + Math.max(18, p.maxHp * 0.12) * dt);
        if (p.padT <= 0) { p.padT = 0.45; this.emit('pad', { x: pad.x, y: pad.y }); }
      }
    }
    if (p.hp <= 0) this.playerDown();
    // hacking
    if (ctl.hack) {
      const t = this.linkTarget();
      if (t) this.emit('hack', { target: t });
      else this.emit('noTarget', { x: p.x, y: p.y });
    }
  }

  nearestVisible(p, range) {
    let best = null, bd = range;
    for (const e of this.enemies) {
      if (e.c.stealth && e.cloak > 0.6) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd && this.los(p.x, p.y, e.x, e.y)) { bd = d; best = e; }
    }
    return best;
  }

  /** The robot the player would link with now, or null. */
  linkTarget() {
    const p = this.player;
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - p.x, e.y - p.y) - e.r - p.r;
      if (d > 1.0) continue;
      if (e.boss && e.shield > 0) continue;
      if (d < bd && this.los(p.x, p.y, e.x, e.y)) { bd = d; best = e; }
    }
    return best;
  }

  /** The robot in reach that cannot be linked because of its firewall. */
  shieldedInReach() {
    const p = this.player;
    return this.enemies.find((e) => e.boss && e.shield > 0 && Math.hypot(e.x - p.x, e.y - p.y) - e.r - p.r < 1.2) || null;
  }

  shoot(src, w, angle, owner) {
    const dmgMul = owner === 'p' ? C.damageMul(this.run) : this.diff.enemyDmg * (1 + this.n * 0.012);
    const n = w.count || 1;
    for (let i = 0; i < n; i++) {
      let a = angle, ox = 0, oy = 0;
      if (w.arc && n > 1) a = angle + (i - (n - 1) / 2) * w.arc;
      if (w.gap && n > 1) { const off = (i - (n - 1) / 2) * w.gap; ox = Math.cos(angle + Math.PI / 2) * off; oy = Math.sin(angle + Math.PI / 2) * off; }
      const sx = src.x + Math.cos(a) * (src.r + 0.08) + ox, sy = src.y + Math.sin(a) * (src.r + 0.08) + oy;
      const sp = w.speed * (owner === 'e' ? 0.62 + 0.2 * this.diff.enemySpeed : 1);
      this.bullets.push({
        x: sx, y: sy, px: sx, py: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, owner,
        dmg: w.dmg * dmgMul, r: w.size || 0.12, life: 2.2, color: owner === 'p' ? null : w.color, wcolor: w.color,
        pierce: !!w.pierce, splash: w.splash || 0, kind: w === WEAPONS.plasma ? 'plasma' : w === WEAPONS.rail ? 'rail' : 'bolt', hit: new Set(),
      });
    }
    this.emit('shoot', { x: src.x, y: src.y, angle, owner, weapon: w, color: w.color });
  }

  updateBullets(dt) {
    const p = this.player;
    for (const b of this.bullets) {
      b.life -= dt;
      b.px = b.x; b.py = b.y;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 0.2));
      for (let s = 0; s < steps && b.life > 0; s++) {
        b.x += b.vx * dt / steps;
        b.y += b.vy * dt / steps;
        const tt = this.tile(b.x, b.y);
        if (!walkable(tt)) {
          b.life = 0;
          this.emit('wallhit', { x: b.x - b.vx * dt / steps * 0.5, y: b.y - b.vy * dt / steps * 0.5, color: b.wcolor, kind: b.kind });
          if (b.splash) this.splash(b);
          break;
        }
        if (b.owner === 'p') {
          for (const e of this.enemies) {
            if (e.dead || b.hit.has(e.id)) continue;
            if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + b.r) {
              b.hit.add(e.id);
              this.damageEnemy(e, b.dmg, b);
              if (b.splash) this.splash(b);
              if (!b.pierce) { b.life = 0; break; }
            }
          }
        } else if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + b.r) {
          b.life = 0;
          this.damagePlayer(b.dmg, b.x, b.y, b.vx, b.vy);
          if (b.splash) this.splash(b);
        }
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  splash(b) {
    this.emit('splash', { x: b.x, y: b.y, r: b.splash, color: b.wcolor });
    if (b.owner === 'p') {
      for (const e of this.enemies) {
        if (b.hit.has(e.id) || e.dead) continue;
        if (Math.hypot(e.x - b.x, e.y - b.y) < b.splash + e.r) this.damageEnemy(e, b.dmg * 0.5, b);
      }
    } else if (Math.hypot(this.player.x - b.x, this.player.y - b.y) < b.splash + this.player.r) {
      this.damagePlayer(b.dmg * 0.5, b.x, b.y, 0, 0);
    }
  }

  damageEnemy(e, dmg, b) {
    e.flash = 0.12;
    e.alert = Math.max(e.alert, 6);
    e.lastSeen = { x: this.player.x, y: this.player.y };
    if (b) { e.vx += b.vx * 0.04; e.vy += b.vy * 0.04; }
    if (e.boss) {
      if (e.shield > 0) {
        e.shield -= dmg * (1 - e.c.armor);
        this.emit('shield', { x: b ? b.x : e.x, y: b ? b.y : e.y, cls: e.cls });
        if (e.shield <= 0) {
          e.shield = 0; e.down = 8; e.stun = 8;
          this.emit('shieldDown', { x: e.x, y: e.y, cls: e.cls });
        }
      }
      return;
    }
    e.hp -= dmg * (1 - e.c.armor);
    this.emit('hit', { x: b ? b.x : e.x, y: b ? b.y : e.y, color: e.c.accent, dmg });
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    if (!e.minion) {
      this.stats.kills.push(e.c.tier);
      this.run.kills++;
    }
    const pts = C.addScore(this.run, C.points.kill(e.c.tier) * (e.minion ? 0.25 : 1));
    this.emit('kill', { x: e.x, y: e.y, cls: e.cls, pts, big: e.c.tier >= 6 });
  }

  damagePlayer(dmg, x, y, vx, vy) {
    const p = this.player;
    if (p.inv > 0 || dmg <= 0) return;
    const armor = DROID[p.cls].armor;
    p.hp -= dmg * (1 - armor);
    p.flash = 0.15;
    p.sinceHit = 0;
    const l = Math.hypot(vx, vy);
    if (l > 0) { p.vx += vx / l * 3; p.vy += vy / l * 3; }
    this.emit('hurt', { x, y, dmg });
    if (p.hp <= 0) this.playerDown();
  }

  playerDown() {
    const p = this.player;
    if (p.cls !== 'ghost') {
      this.emit('hostLost', { x: p.x, y: p.y, cls: p.cls });
      this.becomeGhost(0.5);
      p.inv = 2;
    } else {
      this.run.lives--;
      this.emit('death', { x: p.x, y: p.y, lives: this.run.lives });
      if (this.run.lives > 0) {
        p.x = this.deck.start.x; p.y = this.deck.start.y; p.vx = p.vy = 0;
        p.maxHp = C.maxHp(this.run, 'ghost'); p.hp = p.maxHp; p.inv = 3;
        this.bullets = this.bullets.filter((b) => b.owner === 'p');
        for (const e of this.enemies) { e.alert = 0; e.state = 'idle'; }
      } else {
        p.hp = 0;
        this.over = true;
      }
    }
  }

  becomeGhost(frac) {
    const p = this.player;
    p.cls = 'ghost';
    p.maxHp = C.maxHp(this.run, 'ghost');
    p.hp = Math.max(1, Math.round(p.maxHp * frac));
    p.burst = 0;
  }

  // --- the result of a hacking duel -----------------------------------------------------

  /** Applies a duel's outcome against enemy e. Returns a summary. */
  linkResult(e, won) {
    const p = this.player;
    if (won) {
      if (e.boss) {
        e.wins++;
        if (e.wins >= e.c.wins) {
          e.dead = true;
          this.stats.boss = e.c.boss;
          const pts = C.addScore(this.run, C.points.boss(e.c.boss));
          this.emit('bossDown', { x: e.x, y: e.y, cls: e.cls, pts, mega: e.cls === 'mainframe' });
          this.enemies = this.enemies.filter((x) => !x.minion || true);
          for (const m of this.enemies) if (m.minion) this.killEnemy(m);
          return { boss: 'down' };
        }
        e.shield = e.shieldMax * (0.55 + 0.1 * e.wins);
        e.down = 0; e.stun = 0; e.phase++;
        this.emit('bossLayer', { x: e.x, y: e.y, cls: e.cls, layer: e.wins, of: e.c.wins });
        p.inv = 2.5;
        this.pushAway(e, 3);
        return { boss: 'layer' };
      }
      e.dead = true;
      this.stats.takeovers.push(e.c.tier);
      this.run.takeovers++;
      const pts = C.addScore(this.run, C.points.takeover(e.c.tier));
      const old = p.cls;
      p.cls = e.cls;
      p.maxHp = C.maxHp(this.run, e.cls);
      p.hp = p.maxHp;
      p.x = e.x; p.y = e.y; p.vx = p.vy = 0; p.inv = 1.2;
      this.collide(p);
      this.emit('takeover', { x: e.x, y: e.y, cls: e.cls, from: old, pts });
      return { takeover: e.cls };
    }
    // lost
    e.stun = 1.5; e.alert = 10;
    if (e.boss) { e.shield = e.shieldMax * 0.5; e.down = 0; e.stun = 0; this.pushAway(e, 3); }
    if (p.cls !== 'ghost') {
      this.emit('hostLost', { x: p.x, y: p.y, cls: p.cls, burned: true });
      this.becomeGhost(0.6);
      p.inv = 2;
      this.pushAway(e, 1.5);
      return { ejected: true };
    }
    this.playerDown();
    return { died: true };
  }

  pushAway(e, dist) {
    const p = this.player;
    const a = angleTo(e.x, e.y, p.x, p.y);
    for (let k = 0; k < 10; k++) {
      p.x += Math.cos(a) * dist / 10; p.y += Math.sin(a) * dist / 10;
      this.collide(p);
    }
  }

  // --- robots -------------------------------------------------------------------------

  updateEnemy(e, dt) {
    const p = this.player;
    const c = e.c;
    e.flash = Math.max(0, e.flash - dt);
    e.contactCd -= dt;
    e.cd -= dt;
    if (c.stealth) e.cloak = 0.5 + 0.5 * Math.sin(this.time * 1.3 + e.id);
    const dist = Math.hypot(p.x - e.x, p.y - e.y);
    const sight = e.boss ? 30 : 7.5 + c.tier * 0.35;
    e.seen = dist < sight && this.los(e.x, e.y, p.x, p.y);
    if (e.seen && p.inv < 2.5) {
      if (e.alert <= 0) this.emit('alert', { x: e.x, y: e.y, id: e.id });
      e.alert = 5; e.lastSeen = { x: p.x, y: p.y };
    } else e.alert -= dt;

    if (e.stun > 0) {
      e.stun -= dt;
      this.move(e, 0, 0, 0, dt, 6);
      if (e.boss && e.down > 0) {
        e.down -= dt;
        if (e.down <= 0) { e.shield = e.shieldMax * 0.35; e.stun = 0; this.emit('shieldUp', { x: e.x, y: e.y }); }
      }
      return;
    }
    if (e.boss) { this.updateBoss(e, dt, dist); return; }

    const speed = c.speed * this.diff.enemySpeed * (e.alert > 0 ? 1 : 0.6);
    let mx = 0, my = 0;
    const alerted = e.alert > 0 && e.lastSeen;
    if (alerted && c.behave === 'swarm' && !e.called) {
      e.called = true;
      for (const o of this.enemies) if (o !== e && Math.hypot(o.x - e.x, o.y - e.y) < 10) { o.alert = Math.max(o.alert, 6); o.lastSeen = { x: p.x, y: p.y }; }
    }
    if (alerted && c.behave !== 'wander') {
      const want = { charger: 0, guard: 3, hunter: 3.6 + (c.tier % 3) * 0.6, sniper: 7.5, swarm: 3.2 }[c.behave] ?? 4;
      if (c.behave === 'guard' && Math.hypot(e.x - e.home.x, e.y - e.home.y) > 5) {
        [mx, my] = this.towards(e, e.home.x, e.home.y);
      } else if (e.seen) {
        const a = angleTo(e.x, e.y, p.x, p.y);
        if (dist > want + 0.6) { mx = Math.cos(a); my = Math.sin(a); }
        else if (dist < want - 0.8) { mx = -Math.cos(a); my = -Math.sin(a); }
        // strafe
        const s = Math.sin(this.time * 0.9 + e.id * 1.7) > 0 ? 1 : -1;
        if (c.behave !== 'charger') { mx += -Math.sin(a) * 0.55 * s; my += Math.cos(a) * 0.55 * s; }
      } else {
        [mx, my] = this.chase(e);
      }
      const l = Math.hypot(mx, my) || 1;
      mx /= l; my /= l;
      this.move(e, mx, my, speed * (c.behave === 'charger' ? 1.3 : 1), dt, 8);
      e.angle = e.seen ? angleTo(e.x, e.y, p.x, p.y) : Math.atan2(e.vy, e.vx) || e.angle;
      if (e.seen) this.enemyFire(e, dt, dist);
    } else {
      // wander
      if (alerted && c.behave === 'wander' && e.seen && c.weapon !== 'none') { e.angle = angleTo(e.x, e.y, p.x, p.y); this.enemyFire(e, dt, dist); }
      if (!e.goal || e.wait > 0) {
        e.wait -= dt;
        if (e.wait <= 0 && !e.goal) e.goal = this.wanderGoal(e);
        this.move(e, 0, 0, 0, dt, 6);
      } else {
        const dx = e.goal.x - e.x, dy = e.goal.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.25 || (e.stuck = (e.stuck || 0) + dt) > 4) { e.goal = null; e.stuck = 0; e.wait = 0.5 + this.r() * 2; }
        else {
          this.move(e, dx / d, dy / d, speed, dt, 6);
          e.angle = Math.atan2(dy, dx);
        }
      }
    }
    // contact damage
    if (dist < e.r + p.r + 0.05 && e.contactCd <= 0 && c.contact > 0) {
      e.contactCd = 0.7;
      this.damagePlayer(c.contact * this.diff.enemyDmg * (1 + this.n * 0.01), e.x, e.y, p.x - e.x, p.y - e.y);
      this.emit('bump', { x: (e.x + p.x) / 2, y: (e.y + p.y) / 2 });
    }
  }

  towards(e, x, y) {
    const d = Math.hypot(x - e.x, y - e.y) || 1;
    if (this.los(e.x, e.y, x, y)) return [(x - e.x) / d, (y - e.y) / d];
    return this.chase(e);
  }

  /** Steps down the flow field towards the player. */
  chase(e) {
    const f = this.flow;
    if (!f) return [0, 0];
    const w = this.deck.w;
    const tx = Math.floor(e.x), ty = Math.floor(e.y);
    let best = f[ty * w + tx], bx = tx, by = ty;
    if (best < 0) best = 1e9;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = tx + dx, ny = ty + dy;
        const v = f[ny * w + nx];
        if (v < 0 || v >= best) continue;
        if (dx && dy && (this.solid(tx + dx + 0.5, ty + 0.5) || this.solid(tx + 0.5, ty + dy + 0.5))) continue;
        best = v; bx = nx; by = ny;
      }
    const gx = bx + 0.5 - e.x, gy = by + 0.5 - e.y;
    const l = Math.hypot(gx, gy) || 1;
    return [gx / l, gy / l];
  }

  wanderGoal(e) {
    for (let k = 0; k < 12; k++) {
      const a = this.r() * TAU, d = 1.5 + this.r() * 4.5;
      const x = e.x + Math.cos(a) * d, y = e.y + Math.sin(a) * d;
      if (!this.solid(x, y) && this.los(e.x, e.y, x, y) && (e.c.behave !== 'guard' || Math.hypot(x - e.home.x, y - e.home.y) < 3.5)) return { x, y };
    }
    return null;
  }

  enemyFire(e, dt, dist) {
    const c = e.c;
    const w = WEAPONS[c.weapon];
    if (c.weapon === 'none' || !w) return;
    if (e.burst > 0) {
      e.burstT -= dt;
      if (e.burstT <= 0) { e.burst--; e.burstT = w.burstGap; this.shoot(e, w, this.aimAt(e, w), 'e'); }
      return;
    }
    if (c.behave === 'sniper' && e.cd <= 0.55 && e.cd > 0) { e.aimT = e.cd; return; }
    if (e.cd > 0 || dist > 13) return;
    const slow = c.behave === 'wander' ? 1.6 : 1;
    e.cd = (w.cd * 2.2 * slow) / this.diff.enemyFire * (0.8 + this.r() * 0.5);
    e.aimT = 0;
    this.shoot(e, w, this.aimAt(e, w), 'e');
    if (w.burst) { e.burst = w.burst - 1; e.burstT = w.burstGap; }
  }

  aimAt(e, w) {
    const p = this.player;
    const acc = this.diff.accuracy;
    // lead the target a little on higher difficulties
    const t = Math.hypot(p.x - e.x, p.y - e.y) / (w.speed * 0.8);
    const lx = p.x + p.vx * t * acc * 0.7, ly = p.y + p.vy * t * acc * 0.7;
    return angleTo(e.x, e.y, lx, ly) + (this.r() - 0.5) * (1 - acc) * 0.7;
  }

  // --- bosses ----------------------------------------------------------------------------

  updateBoss(e, dt, dist) {
    const p = this.player;
    const a = this.deck.arena;
    if (!this.bossSeen) { this.move(e, 0, 0, 0, dt); return; }
    e.spin += dt * (0.8 + e.phase * 0.25);
    // drift: keep a distance, stay in the arena
    const want = e.cls === 'mainframe' ? 0 : 5;
    let mx = 0, my = 0;
    if (want > 0) {
      const ang = angleTo(e.x, e.y, p.x, p.y);
      if (dist > want + 1) { mx = Math.cos(ang); my = Math.sin(ang); }
      else if (dist < want - 1) { mx = -Math.cos(ang); my = -Math.sin(ang); }
      mx += Math.cos(this.time * 0.5) * 0.5; my += Math.sin(this.time * 0.7) * 0.5;
    } else {
      mx = (a.cx + 0.5 - e.x) * 0.3 + Math.cos(this.time * 0.4) * 0.6;
      my = (a.cy + 0.5 - e.y) * 0.3 + Math.sin(this.time * 0.55) * 0.6;
    }
    if (e.charge > 0) {
      e.charge -= dt;
      this.move(e, Math.cos(e.chargeA), Math.sin(e.chargeA), e.c.speed * 4.5, dt, 10);
    } else this.move(e, clamp(mx, -1, 1), clamp(my, -1, 1), e.c.speed * this.diff.enemySpeed, dt, 3);
    e.x = clamp(e.x, a.x + e.r, a.x + a.w - e.r);
    e.y = clamp(e.y, a.y + e.r, a.y + a.h - e.r);
    e.angle = angleTo(e.x, e.y, p.x, p.y);
    // contact
    if (dist < e.r + p.r && e.contactCd <= 0) {
      e.contactCd = 0.8;
      this.damagePlayer(e.c.contact * this.diff.enemyDmg, e.x, e.y, p.x - e.x, p.y - e.y);
    }
    // attack patterns
    e.patT -= dt;
    e.cd -= dt;
    const pats = {
      warden: ['aimed', 'ring', 'charge', 'aimed'],
      overseer: ['ring', 'spiral', 'aimed', 'fan'],
      archon: ['spiral', 'summon', 'fan', 'ring', 'aimed'],
      mainframe: ['spiral2', 'summon', 'ring', 'fan', 'aimed', 'spiral'],
    }[e.cls];
    if (e.patT <= 0) {
      e.pattern = (e.pattern + 1) % pats.length;
      e.patT = 3.2 - Math.min(1.2, e.phase * 0.35);
      e.patStarted = false;
    }
    const pat = pats[e.pattern];
    const rate = this.diff.enemyFire * (1 + e.phase * 0.18);
    const w = { ...WEAPONS[e.c.weapon], speed: 7.5, dmg: 8 + e.c.boss * 2, size: 0.17, count: 1, arc: 0, gap: 0, burst: 0 };
    w.color = e.c.accent;
    const shootA = (ang) => this.shoot({ x: e.x, y: e.y, r: e.r * 0.9 }, w, ang, 'e');
    switch (pat) {
      case 'aimed':
        if (e.cd <= 0) { e.cd = 0.55 / rate; const b = this.aimAt(e, w); for (const k of [-0.18, 0, 0.18]) shootA(b + k); }
        break;
      case 'ring':
        if (e.cd <= 0) { e.cd = 1.1 / rate; const n = 14 + e.phase * 4 + e.c.boss * 2; for (let i = 0; i < n; i++) shootA(e.spin + (i / n) * TAU); }
        break;
      case 'spiral':
        if (e.cd <= 0) { e.cd = 0.09 / rate; shootA(e.spin * 3.2); shootA(e.spin * 3.2 + Math.PI); }
        break;
      case 'spiral2':
        if (e.cd <= 0) { e.cd = 0.1 / rate; for (let i = 0; i < 4; i++) shootA(e.spin * 2.6 + i * Math.PI / 2); for (let i = 0; i < 2; i++) shootA(-e.spin * 1.8 + i * Math.PI); }
        break;
      case 'fan':
        if (e.cd <= 0) { e.cd = 0.7 / rate; const b = angleTo(e.x, e.y, p.x, p.y); for (let i = -4; i <= 4; i++) shootA(b + i * 0.13); }
        break;
      case 'charge':
        if (!e.patStarted) { e.patStarted = true; e.charge = 0; e.chargeWarn = 0.6; this.emit('bossCharge', { x: e.x, y: e.y }); }
        if (e.chargeWarn > 0) { e.chargeWarn -= dt; if (e.chargeWarn <= 0) { e.charge = 0.7; e.chargeA = angleTo(e.x, e.y, p.x, p.y); } }
        break;
      case 'summon':
        if (!e.patStarted) {
          e.patStarted = true;
          const minions = this.enemies.filter((m) => m.minion).length;
          const cap = 3 + e.c.boss;
          for (let i = 0; i < 2 && minions + i < cap; i++) {
            const ang = this.r() * TAU;
            const x = e.x + Math.cos(ang) * (e.r + 1.2), y = e.y + Math.sin(ang) * (e.r + 1.2);
            if (this.solid(x, y)) continue;
            const m = this.spawnEnemy(e.cls === 'mainframe' ? this.r.pick(['daemon', 'kernel', 'overclock']) : this.r.pick(['proxy', 'daemon']), x, y, { minion: true });
            m.alert = 10; m.lastSeen = { x: p.x, y: p.y };
            this.emit('summon', { x, y });
          }
        }
        break;
    }
  }

  separate() {
    const all = [this.player, ...this.enemies];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy), min = a.r + b.r;
        if (d >= min || d < 1e-5) continue;
        const push = (min - d) / d * 0.5;
        const wa = a.boss ? 0.05 : a === this.player ? 0.35 : 0.5;
        const wb = b.boss ? 0.05 : b === this.player ? 0.35 : 0.5;
        a.x -= dx * push * wa * 2; a.y -= dy * push * wa * 2;
        b.x += dx * push * wb * 2; b.y += dy * push * wb * 2;
        this.collide(a); this.collide(b);
      }
  }

  /** Save point for the run at the end of a deck. */
  snapshot() {
    this.run.host = this.player.cls;
    this.run.hostHp = clamp(this.player.hp / this.player.maxHp, 0.05, 1);
  }
}
