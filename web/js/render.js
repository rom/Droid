// The deck renderer. Tiles are pre-rendered once per tile size, theme and
// sector into a small atlas; walls are drawn in 3/4 view with a raised top
// face, a front face and neon trim; the floor is lit by a light map that is
// multiplied over it; bright things also go into a quarter-resolution glow
// buffer that is added back on top (a cheap bloom).

import { T as TILE, walkable } from './levels.js';
import { DROID } from './droids.js';
import { t as tr } from './i18n.js';
import { drawDroid, glow, makeCanvas, roundRect } from './sprites.js';
import { TAU, rgba, mix, lighten, darken, rng, clamp } from './util.js';

const WALL_H = 0.42;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.cam = { x: 0, y: 0 };
    this.quality = 1;
    this.opts = { bloom: true, lighting: true, shake: true, labels: true };
    this.pal = null;
    this.atlasKey = '';
    this.stars = [];
    const r = rng(42);
    for (let i = 0; i < 260; i++) this.stars.push({ x: r(), y: r(), d: 0.05 + r() * 0.35, s: r() < 0.08 ? 2 : 1, tw: r() * TAU });
    this.light = makeCanvas(4, 4);
    this.glowC = makeCanvas(4, 4);
    this.resize();
  }

  /** Recomputes sizes from the window and the quality setting. */
  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.quality;
    this.dpr = dpr;
    this.W = Math.round(w * dpr); this.H = Math.round(h * dpr);
    if (this.canvas.width !== this.W || this.canvas.height !== this.H) { this.canvas.width = this.W; this.canvas.height = this.H; }
    const land = w >= h;
    const tileCss = Math.max(24, land ? Math.min(w / 21, h / 12.5) : Math.min(w / 12.5, h / 19));
    this.T = Math.max(12, Math.round(tileCss * dpr));
    this.light.width = Math.ceil(this.W / 2); this.light.height = Math.ceil(this.H / 2);
    this.glowC.width = Math.ceil(this.W / 4); this.glowC.height = Math.ceil(this.H / 4);
    this.vignette = null;
    this.atlasKey = '';
  }

  setPalette(pal) { this.pal = pal; this.atlasKey = ''; }

  // --- the tile atlas -------------------------------------------------------------------

  ensureAtlas(deck) {
    const L = deck.level;
    const key = [this.T, this.pal.floor, this.pal.trim, L.sector.id].join('|');
    if (key === this.atlasKey) return;
    this.atlasKey = key;
    const T = this.T, H = Math.round(T * WALL_H), pal = this.pal, sec = L.sector;
    const tint = `hsl(${sec.hue},45%,45%)`;
    const floorBase = mix(pal.floor, hslHex(sec.hue, 0.3, 0.3), 0.18);
    const r = rng(7 + sec.hue);
    this.floors = [];
    for (let v = 0; v < 8; v++) this.floors.push(floorSprite(T, floorBase, pal, sec.floor, v, r, tint));
    this.halls = [];
    for (let v = 0; v < 4; v++) this.halls.push(hallSprite(T, mix(pal.floor2, hslHex(sec.hue, 0.25, 0.2), 0.15), pal, v, r));
    this.walls = [];
    for (let m = 0; m < 16; m++) this.walls.push(wallTopSprite(T, pal, m, r));
    this.fronts = [];
    for (let v = 0; v < 4; v++) this.fronts.push(wallFrontSprite(T, H, pal, v, sec));
    this.blocks = [];
    for (let v = 0; v < 6; v++) this.blocks.push(blockSprite(T, H, pal, sec, v, r));
    this.ao = aoSprites(T);
    this.wallH = H;
    this.minimapBase = null;
  }

  // --- frame ------------------------------------------------------------------------------

  /** Moves the camera towards the player (with a little look-ahead). */
  follow(world, dt, snap = false) {
    const p = world.player;
    const tx = p.x + p.vx * 0.22, ty = p.y + p.vy * 0.22;
    const k = snap ? 1 : 1 - Math.exp(-dt * 7);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
  }

  /**
   * Draws the deck. o: { t, fx, link (enemy or null), shielded, showMap,
   *   playerColor, hostile (enemy colour) }
   */
  draw(world, o) {
    const ctx = this.ctx, W = this.W, Hh = this.H, T = this.T, pal = this.pal;
    const deck = world.deck;
    this.ensureAtlas(deck);
    const fx = o.fx;
    let sx = 0, sy = 0;
    if (this.opts.shake && fx.shake > 0) { const s = fx.shake * fx.shake * T * 0.5; sx = (Math.random() - 0.5) * s; sy = (Math.random() - 0.5) * s; }
    const ox = Math.round(W / 2 - this.cam.x * T + sx), oy = Math.round(Hh / 2 - this.cam.y * T + sy);
    const S = (x, y) => [x * T + ox, y * T + oy];
    this.S = S; this.ox = ox; this.oy = oy;
    const t = o.t;

    // space behind the hull
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, Hh);
    this.drawStars(ctx, t, deck.level.sector);

    const x0 = Math.max(0, Math.floor(-ox / T) - 1), x1 = Math.min(deck.w - 1, Math.ceil((W - ox) / T) + 1);
    const y0 = Math.max(0, Math.floor(-oy / T) - 1), y1 = Math.min(deck.h - 1, Math.ceil((Hh - oy) / T) + 2);
    const tiles = deck.tiles, dw = deck.w;

    // floor
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * dw + x, tt = tiles[i];
        if (!walkable(tt) && tt !== TILE.BLOCK) continue;
        const v = deck.variant[i];
        const img = tt === TILE.HALL ? this.halls[v & 3] : this.floors[v & 7];
        const px = x * T + ox, py = y * T + oy;
        ctx.drawImage(img, px, py);
        if (y > 0 && tiles[i - dw] === TILE.WALL) ctx.drawImage(this.ao.n, px, py);
        if (x > 0 && tiles[i - 1] === TILE.WALL) ctx.drawImage(this.ao.w, px, py);
        if (x < dw - 1 && tiles[i + 1] === TILE.WALL) ctx.drawImage(this.ao.e, px, py);
      }
    this.drawPads(ctx, world, t);
    this.drawLift(ctx, world, t);

    // light map over the floor
    if (this.opts.lighting) this.lightPass(world, o, x0, x1, y0, y1);

    // shadows of everything standing on the floor
    // walls and robots, row by row (3/4 view occlusion)
    const rows = new Map();
    const put = (y, item) => { const k = Math.floor(y); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(item); };
    for (const e of world.enemies) put(e.y, e);
    if (!world.demo) put(world.player.y, world.player);
    const H = this.wallH;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * dw + x, tt = tiles[i];
        if (tt !== TILE.WALL && tt !== TILE.BLOCK) continue;
        const px = x * T + ox, py = y * T + oy;
        if (tt === TILE.WALL) {
          const below = y < deck.h - 1 ? tiles[i + dw] : TILE.VOID;
          if (below !== TILE.WALL) ctx.drawImage(this.fronts[deck.variant[i] & 3], px, py + T - H);
          let m = 0;
          if (y > 0 && walkable(tiles[i - dw])) m |= 1;
          if (x < dw - 1 && walkable(tiles[i + 1])) m |= 2;
          if (walkable(below)) m |= 4;
          if (x > 0 && walkable(tiles[i - 1])) m |= 8;
          ctx.drawImage(this.walls[m], px, py - H);
        } else {
          ctx.drawImage(this.blocks[deck.variant[i] % 6], px, py - H);
          // blinking status lights
          const v = deck.variant[i];
          if ((Math.floor(t * 2 + v) % 3) !== 0) {
            ctx.fillStyle = (v & 1) ? '#5affa0' : '#ffb040';
            ctx.fillRect(px + T * (0.2 + (v % 5) * 0.12), py - H + T * 0.14, Math.max(2, T * 0.05), Math.max(2, T * 0.05));
          }
        }
      }
      const items = rows.get(y);
      if (items) for (const e of items) this.drawEntity(ctx, world, e, t, o);
    }

    this.drawBullets(ctx, world);
    fx.draw(ctx, S, T);
    if (o.link) this.drawLinkMarker(ctx, o.link, t, pal.player, true);
    else if (o.shielded) this.drawLinkMarker(ctx, o.shielded, t, '#ff4060', false);
    if (world.liftOpen) this.drawLiftArrow(ctx, world, t);

    // bloom
    if (this.opts.bloom) this.glowPass(world, o, x0, x1, y0, y1);

    // vignette, damage, flash
    this.drawVignette(ctx, fx);
    if (o.showMap) this.drawMap(ctx, world, t);
  }

  drawStars(ctx, t, sector) {
    const W = this.W, H = this.H, T = this.T;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const neb = hslHex(sector.hue, 0.6, 0.22);
    for (let k = 0; k < 3; k++) {
      const px = ((k * 0.37 + 0.2) * W - this.cam.x * T * 0.05 * (k + 1)) % (W * 1.4);
      const py = ((k * 0.29 + 0.3) * H - this.cam.y * T * 0.05 * (k + 1)) % (H * 1.4);
      const s = Math.max(W, H) * 0.7;
      ctx.globalAlpha = k === 1 ? 0.05 : 0.08;
      ctx.drawImage(glow(k === 1 ? darken(this.pal.accent2, 0.5) : neb, 256), px - s / 2, py - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    for (const s of this.stars) {
      let x = (s.x * W - this.cam.x * T * s.d) % W; if (x < 0) x += W;
      let y = (s.y * H - this.cam.y * T * s.d) % H; if (y < 0) y += H;
      const a = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.7 + s.tw));
      ctx.fillStyle = `rgba(220,235,255,${a * (0.4 + s.d)})`;
      ctx.fillRect(x, y, s.s * this.dpr, s.s * this.dpr);
    }
    ctx.restore();
  }

  drawPads(ctx, world, t) {
    const T = this.T;
    for (const p of world.deck.pads) {
      const [x, y] = this.S(p.x, p.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = '#0d2a1e';
      hexPath(ctx, T * 0.44); ctx.fill();
      ctx.strokeStyle = rgba('#60ffa0', 0.55 + 0.35 * Math.sin(t * 3));
      ctx.lineWidth = Math.max(1.5, T * 0.05);
      hexPath(ctx, T * 0.4); ctx.stroke();
      ctx.fillStyle = rgba('#60ffa0', 0.8);
      const s = T * 0.09;
      ctx.fillRect(-s * 2, -s / 2, s * 4, s); ctx.fillRect(-s / 2, -s * 2, s, s * 4);
      ctx.restore();
    }
  }

  drawLift(ctx, world, t) {
    const T = this.T, open = world.liftOpen;
    const [x, y] = this.S(world.deck.lift.x, world.deck.lift.y);
    const c = open ? '#60ffd0' : '#ff4060';
    ctx.save();
    ctx.translate(x, y);
    // platform
    const g = ctx.createRadialGradient(0, 0, T * 0.1, 0, 0, T * 0.95);
    g.addColorStop(0, '#1a2430'); g.addColorStop(1, '#0a0e14');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, T * 0.95, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(c, 0.8); ctx.lineWidth = Math.max(1.5, T * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, T * 0.9, 0, TAU); ctx.stroke();
    // rotating chevrons
    ctx.rotate(open ? t * 1.5 : t * 0.2);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(TAU / 6);
      ctx.fillStyle = rgba(c, open ? 0.85 : 0.35);
      ctx.beginPath(); ctx.moveTo(T * 0.55, -T * 0.1); ctx.lineTo(T * 0.72, 0); ctx.lineTo(T * 0.55, T * 0.1); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.font = `700 ${Math.round(T * 0.2)}px Orbitron, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = c;
    ctx.fillText(open ? tr('LIFT') : tr('LOCKED'), x, y);
    if (open) {
      ctx.globalCompositeOperation = 'lighter';
      const h = T * (1.4 + 0.2 * Math.sin(t * 4));
      const lg = ctx.createLinearGradient(0, y - h, 0, y);
      lg.addColorStop(0, rgba(c, 0)); lg.addColorStop(1, rgba(c, 0.35));
      ctx.fillStyle = lg;
      ctx.fillRect(x - T * 0.6, y - h, T * 1.2, h);
    }
    ctx.restore();
  }

  drawEntity(ctx, world, e, t, o) {
    const T = this.T;
    const [x, y] = this.S(e.x, e.y);
    if (x < -T * 3 || y < -T * 3 || x > this.W + T * 3 || y > this.H + T * 3) return;
    if (e === world.player) {
      const def = DROID[e.cls];
      const blink = e.inv > 0 && Math.floor(t * 12) % 2 === 0;
      const R = (e.cls === 'ghost' ? def.size : Math.min(0.44, def.size)) * T;
      drawDroid(ctx, def, x, y, R, { t, angle: e.angle, flash: e.flash, player: o.playerColor, alpha: blink ? 0.45 : 1, moving: Math.hypot(e.vx, e.vy) > 0.3, label: this.opts.labels });
      return;
    }
    const def = e.c;
    let alpha = e.seen || e.boss ? 1 : 0.55;
    if (def.stealth) alpha *= 0.25 + 0.75 * (1 - (e.cloak || 0));
    const R = (e.boss ? def.size : Math.min(0.46, def.size)) * T;
    drawDroid(ctx, def, x, y, R, {
      t: t + e.id, angle: e.angle, flash: e.flash, alpha, moving: Math.hypot(e.vx, e.vy) > 0.3,
      shield: e.boss ? e.shield / e.shieldMax : 0, down: e.boss && e.shield <= 0, label: this.opts.labels,
    });
    if (e.stun > 0 && !e.boss) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(160,220,255,0.7)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { const a = t * 6 + k * 2.1; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.6, y - R * 0.9 + Math.sin(a) * R * 0.2, R * 0.12, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
    if (e.aimT > 0 && def.behave === 'sniper') {
      const p = world.player;
      const [px, py] = this.S(p.x, p.y);
      ctx.save();
      ctx.strokeStyle = rgba('#ff3040', 0.3 + 0.5 * (1 - e.aimT / 0.55));
      ctx.lineWidth = Math.max(1, T * 0.02);
      ctx.setLineDash([T * 0.1, T * 0.08]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(px, py); ctx.stroke();
      ctx.restore();
    }
    if (!e.boss && e.hp < e.maxHp && e.hp > 0) {
      const w = T * 0.7, h = Math.max(2, T * 0.06);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - w / 2 - 1, y - R - h * 3 - 1, w + 2, h + 2);
      ctx.fillStyle = mix('#ff3050', '#60ff90', e.hp / e.maxHp);
      ctx.fillRect(x - w / 2, y - R - h * 3, w * (e.hp / e.maxHp), h);
    }
  }

  drawBullets(ctx, world) {
    const T = this.T, pal = this.pal;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const b of world.bullets) {
      const c = b.color || pal.player;
      const [x, y] = this.S(b.x, b.y);
      if (b.kind === 'plasma') {
        const s = b.r * T * 5;
        ctx.drawImage(glow(c, s), x - s / 2, y - s / 2, s, s);
        ctx.fillStyle = lighten(c, 0.6);
        ctx.beginPath(); ctx.arc(x, y, b.r * T * 0.8, 0, TAU); ctx.fill();
        continue;
      }
      const len = b.kind === 'rail' ? 0.09 : 0.045;
      const [x2, y2] = this.S(b.x - b.vx * len, b.y - b.vy * len);
      ctx.strokeStyle = rgba(c, 0.9);
      ctx.lineWidth = Math.max(2, b.r * T * 1.2);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, b.r * T * 0.45);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo((x + x2) / 2, (y + y2) / 2); ctx.stroke();
    }
    ctx.restore();
  }

  drawLinkMarker(ctx, e, t, color, ok) {
    const T = this.T;
    const [x, y] = this.S(e.x, e.y);
    const R = (e.boss ? e.c.size : Math.min(0.46, e.c.size)) * T * 1.45;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, T * 0.05);
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t * 8);
    ctx.rotate(t * 1.2);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.arc(0, 0, R, -0.35, 0.35); ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.font = `700 ${Math.round(T * 0.22)}px Orbitron, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(ok ? tr('LINK') : tr('FIREWALL UP'), x, y - R - T * 0.12);
    ctx.restore();
  }

  drawLiftArrow(ctx, world, t) {
    const [lx, ly] = this.S(world.deck.lift.x, world.deck.lift.y);
    const W = this.W, H = this.H, m = this.T * 0.8;
    if (lx > m && ly > m && lx < W - m && ly < H - m) return;
    const cx = W / 2, cy = H / 2;
    const a = Math.atan2(ly - cy, lx - cx);
    const k = Math.min((W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
    const x = cx + Math.cos(a) * k, y = cy + Math.sin(a) * k;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5);
    ctx.fillStyle = '#60ffd0';
    const s = this.T * 0.35;
    ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * 0.6, -s * 0.7); ctx.lineTo(-s * 0.2, 0); ctx.lineTo(-s * 0.6, s * 0.7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  lightPass(world, o, x0, x1, y0, y1) {
    const lc = this.light, l = lc.getContext('2d');
    const k = lc.width / this.W, T = this.T * k;
    const ox = this.ox * k, oy = this.oy * k;
    l.globalCompositeOperation = 'source-over';
    l.fillStyle = this.pal.ambient;
    l.fillRect(0, 0, lc.width, lc.height);
    l.globalCompositeOperation = 'lighter';
    const put = (x, y, r, color, a) => {
      const px = x * T + ox, py = y * T + oy, s = r * T * 2;
      if (px + s < 0 || py + s < 0 || px - s > lc.width || py - s > lc.height) return;
      l.globalAlpha = clamp(a, 0, 1);
      l.drawImage(glow(color, s), px - s / 2, py - s / 2, s, s);
    };
    const t = o.t;
    world.deck.lights.forEach((li, i) => {
      const flick = (i % 7 === 3) ? (Math.sin(t * 13 + i) > 0.7 ? 0.4 : 1) : 1;
      put(li.x, li.y, li.r, li.color, li.a * flick);
    });
    const p = world.player;
    if (!world.demo) put(p.x, p.y, 5, mix(o.playerColor, '#ffffff', 0.6), 0.95);
    for (const b of world.bullets) put(b.x, b.y, b.kind === 'plasma' ? 2.2 : 1.2, b.color || o.playerColor, 0.7);
    for (const fl of o.fx.lights) put(fl.x, fl.y, fl.r, fl.color, fl.life / fl.max);
    for (const pad of world.deck.pads) put(pad.x, pad.y, 2, '#60ffa0', 0.6);
    put(world.deck.lift.x, world.deck.lift.y, 3, world.liftOpen ? '#60ffd0' : '#ff4060', 0.7);
    for (const e of world.enemies) if (e.boss) put(e.x, e.y, 6, e.c.accent, 0.8);
    l.globalAlpha = 1;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(lc, 0, 0, this.W, this.H);
    ctx.globalCompositeOperation = 'source-over';
  }

  glowPass(world, o, x0, x1, y0, y1) {
    const gc = this.glowC, g = gc.getContext('2d');
    const k = gc.width / this.W, T = this.T * k;
    const ox = this.ox * k, oy = this.oy * k;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, gc.width, gc.height);
    g.globalCompositeOperation = 'lighter';
    const put = (x, y, r, color, a) => {
      const px = x * T + ox, py = y * T + oy, s = r * T * 2;
      if (px + s < 0 || py + s < 0 || px - s > gc.width || py - s > gc.height) return;
      g.globalAlpha = clamp(a, 0, 1);
      g.drawImage(glow(color, Math.max(8, s)), px - s / 2, py - s / 2, s, s);
    };
    for (const b of world.bullets) put(b.x, b.y, b.kind === 'plasma' ? 1.1 : 0.6, b.color || o.playerColor, 0.9);
    const p = world.player;
    if (!world.demo) put(p.x, p.y, 1.1, o.playerColor, 0.5);
    for (const e of world.enemies) {
      if (!e.seen && !e.boss) continue;
      put(e.x + Math.cos(e.angle) * 0.2, e.y + Math.sin(e.angle) * 0.2, e.boss ? 2.2 : 0.45, e.c.accent, e.boss ? 0.6 : 0.5);
    }
    for (const fl of o.fx.lights) put(fl.x, fl.y, fl.r * 0.5, fl.color, fl.life / fl.max);
    for (const pad of world.deck.pads) put(pad.x, pad.y, 0.8, '#60ffa0', 0.35);
    if (world.liftOpen) put(world.deck.lift.x, world.deck.lift.y, 1.4, '#60ffd0', 0.6);
    // neon trims along walls in view
    const d = world.deck;
    g.fillStyle = this.pal.trim;
    g.globalAlpha = 0.5;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * d.w + x;
        if (d.tiles[i] !== TILE.WALL || y >= d.h - 1 || !walkable(d.tiles[i + d.w])) continue;
        g.fillRect(x * T + ox, (y + 1 - WALL_H) * T + oy - T * 0.06, T, T * 0.12);
      }
    g.globalAlpha = 1;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.85;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(gc, 0, 0, this.W, this.H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawVignette(ctx, fx) {
    const W = this.W, H = this.H;
    if (!this.vignette) {
      this.vignette = makeCanvas(W / 4, H / 4);
      const v = this.vignette.getContext('2d');
      const g = v.createRadialGradient(W / 8, H / 8, Math.min(W, H) / 10, W / 8, H / 8, Math.hypot(W, H) / 8);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.65)');
      v.fillStyle = g; v.fillRect(0, 0, W / 4, H / 4);
    }
    ctx.drawImage(this.vignette, 0, 0, W, H);
    if (fx.hurt > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fx.hurt * 0.5;
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, 'rgba(255,0,40,0)'); g.addColorStop(1, 'rgba(255,0,40,0.9)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (fx.flash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, fx.flash * 0.7)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  /** Full-screen glitch (used when a link starts). amount 0..1 */
  glitch(amount, color) {
    if (amount <= 0) return;
    const ctx = this.ctx, W = this.W, H = this.H;
    const n = Math.round(4 + amount * 14);
    for (let i = 0; i < n; i++) {
      const y = Math.random() * H, h = Math.random() * H * 0.06 * amount + 2;
      const dx = (Math.random() - 0.5) * W * 0.08 * amount;
      ctx.drawImage(this.canvas, 0, y, W, h, dx, y, W, h);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = amount * 0.35;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = amount * 0.5;
    ctx.fillStyle = '#000';
    ctx.globalCompositeOperation = 'source-over';
    for (let y = 0; y < H; y += 4 * this.dpr) ctx.fillRect(0, y, W, this.dpr);
    ctx.restore();
  }

  // --- maps ------------------------------------------------------------------------------

  minimapImage(deck, scale) {
    const key = deck.level.n + '|' + scale + '|' + this.pal.trim;
    if (this.minimapBase && this.minimapKey === key) return this.minimapBase;
    const c = makeCanvas(deck.w * scale, deck.h * scale);
    const g = c.getContext('2d');
    for (let y = 0; y < deck.h; y++)
      for (let x = 0; x < deck.w; x++) {
        const tt = deck.tiles[y * deck.w + x];
        if (tt === TILE.VOID) continue;
        g.fillStyle = tt === TILE.WALL ? rgba(this.pal.trim, 0.55) : tt === TILE.BLOCK ? rgba(this.pal.trim, 0.25) : tt === TILE.HALL ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.16)';
        g.fillRect(x * scale, y * scale, scale, scale);
      }
    this.minimapBase = c; this.minimapKey = key;
    return c;
  }

  /** Draws the radar into a separate (HUD) canvas. */
  drawMinimap(canvas, world, t, playerColor) {
    const d = world.deck;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const g = canvas.getContext('2d');
    const s = Math.min(canvas.width / d.w, canvas.height / d.h);
    const ox = (canvas.width - d.w * s) / 2, oy = (canvas.height - d.h * s) / 2;
    g.clearRect(0, 0, canvas.width, canvas.height);
    const base = this.minimapImage(d, 4);
    g.imageSmoothingEnabled = true;
    g.drawImage(base, ox, oy, d.w * s, d.h * s);
    this.mapMarks(g, world, t, playerColor, s, ox, oy, Math.max(2, s * 0.9));
  }

  mapMarks(g, world, t, playerColor, s, ox, oy, dot) {
    const d = world.deck;
    for (const p of d.pads) { g.fillStyle = '#60ffa0'; g.fillRect(ox + p.x * s - dot / 2, oy + p.y * s - dot / 2, dot, dot); }
    g.fillStyle = world.liftOpen ? (Math.sin(t * 6) > 0 ? '#60ffd0' : '#208070') : '#ff4060';
    g.beginPath(); g.arc(ox + d.lift.x * s, oy + d.lift.y * s, dot * 1.1, 0, TAU); g.fill();
    for (const e of world.enemies) {
      g.fillStyle = e.boss ? '#ff3df2' : e.alert > 0 ? '#ff5060' : '#ff9aa8';
      const r = e.boss ? dot * 1.8 : dot * 0.65;
      g.beginPath(); g.arc(ox + e.x * s, oy + e.y * s, r, 0, TAU); g.fill();
    }
    const p = world.player;
    g.fillStyle = Math.sin(t * 8) > -0.3 ? playerColor : '#ffffff';
    g.beginPath(); g.arc(ox + p.x * s, oy + p.y * s, dot * 1.1, 0, TAU); g.fill();
  }

  drawMap(ctx, world, t) {
    const d = world.deck, W = this.W, H = this.H;
    ctx.save();
    ctx.fillStyle = 'rgba(2,4,10,0.82)';
    ctx.fillRect(0, 0, W, H);
    const s = Math.min(W * 0.86 / d.w, H * 0.78 / d.h);
    const ox = (W - d.w * s) / 2, oy = (H - d.h * s) / 2 + H * 0.03;
    ctx.drawImage(this.minimapImage(d, 4), ox, oy, d.w * s, d.h * s);
    this.mapMarks(ctx, world, t, this.pal.player, s, ox, oy, Math.max(3, s * 0.5));
    ctx.font = `700 ${Math.round(Math.min(W, H) * 0.035)}px Orbitron, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = this.pal.accent;
    ctx.fillText(`${tr('DECK {n}', { n: String(d.level.n).padStart(2, '0') })} · ${tr(d.level.name).toUpperCase()}`, W / 2, oy - H * 0.03);
    ctx.restore();
  }
}

// --- atlas painters --------------------------------------------------------------------

function hslHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

function hexPath(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + Math.PI / 6; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  ctx.closePath();
}

function noise(g, T, amount, r) {
  const n = Math.round(T * T * 0.02 * amount);
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    const s = Math.max(1, Math.round(T / 48));
    g.fillRect(Math.floor(r() * T), Math.floor(r() * T), s, s);
  }
}

function floorSprite(T, base, pal, style, v, r, tint) {
  const c = makeCanvas(T, T), g = c.getContext('2d');
  const lw = Math.max(1, T / 48);
  g.fillStyle = base; g.fillRect(0, 0, T, T);
  const grad = g.createLinearGradient(0, 0, T, T);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, T, T);
  noise(g, T, 1, r);
  const seam = (x, y, w, h) => {
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x + lw, y + lw, w, h);
  };
  const rivet = (x, y) => {
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.beginPath(); g.arc(x + lw * 0.6, y + lw * 0.6, T * 0.035, 0, TAU); g.fill();
    g.fillStyle = lighten(base, 0.35); g.beginPath(); g.arc(x, y, T * 0.03, 0, TAU); g.fill();
  };
  switch (style) {
    case 'grate':
      seam(0, 0, T, lw); seam(0, 0, lw, T);
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = Math.max(1, T / 20);
      for (let k = -T; k < T; k += T / 6) { g.beginPath(); g.moveTo(k, T); g.lineTo(k + T, 0); g.stroke(); }
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = lw;
      for (let k = -T; k < T; k += T / 6) { g.beginPath(); g.moveTo(k + lw * 2, T); g.lineTo(k + T + lw * 2, 0); g.stroke(); }
      break;
    case 'tiles':
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        g.fillStyle = (a + b + v) % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
        g.fillRect(a * T / 2, b * T / 2, T / 2, T / 2);
        seam(a * T / 2, b * T / 2, T / 2, lw); seam(a * T / 2, b * T / 2, lw, T / 2);
      }
      if (v === 3) { g.fillStyle = rgba('#3a8a40', 0.35); g.beginPath(); g.arc(T * 0.7, T * 0.3, T * 0.2, 0, TAU); g.fill(); }
      break;
    case 'circuit':
      seam(0, 0, T, lw); seam(0, 0, lw, T);
      g.strokeStyle = rgba(pal.trim, 0.16); g.lineWidth = Math.max(1, T / 32);
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const y = T * (0.2 + 0.3 * k) + (v % 3) * T * 0.05;
        g.moveTo(0, y); g.lineTo(T * 0.4, y); g.lineTo(T * 0.55, y + T * 0.15); g.lineTo(T, y + T * 0.15);
      }
      g.stroke();
      g.fillStyle = rgba(pal.trim, 0.25);
      for (let k = 0; k < 3; k++) g.fillRect(T * (0.3 + 0.2 * k), T * (0.15 + 0.3 * k), T * 0.06, T * 0.06);
      break;
    case 'hazard':
      seam(0, 0, T, lw); seam(0, 0, lw, T);
      if (v < 2) {
        g.save(); g.beginPath(); g.rect(0, v ? T * 0.82 : 0, T, T * 0.18); g.clip();
        for (let k = -T; k < 2 * T; k += T / 4) { g.fillStyle = 'rgba(255,190,40,0.35)'; g.beginPath(); g.moveTo(k, 0); g.lineTo(k + T / 8, 0); g.lineTo(k + T / 8 - T, T); g.lineTo(k - T, T); g.fill(); }
        g.restore();
      }
      rivet(T * 0.15, T * 0.5); rivet(T * 0.85, T * 0.5);
      break;
    case 'frost':
      seam(0, 0, T, lw); seam(0, 0, lw, T);
      for (let k = 0; k < 18; k++) { g.fillStyle = `rgba(220,245,255,${0.04 + r() * 0.08})`; g.beginPath(); g.arc(r() * T, r() * T, r() * T * 0.06, 0, TAU); g.fill(); }
      g.strokeStyle = 'rgba(220,245,255,0.08)'; g.lineWidth = lw;
      g.beginPath(); g.moveTo(r() * T, 0); g.lineTo(r() * T, T); g.stroke();
      break;
    case 'core':
      g.strokeStyle = rgba(pal.accent2, 0.12); g.lineWidth = Math.max(1, T / 40);
      g.save(); g.translate(T / 2, T / 2); hexPath(g, T * 0.48); g.stroke(); hexPath(g, T * 0.25); g.stroke(); g.restore();
      if (v % 3 === 0) { g.fillStyle = rgba(pal.accent2, 0.12); g.save(); g.translate(T / 2, T / 2); hexPath(g, T * 0.2); g.fill(); g.restore(); }
      break;
    default: // plates
      seam(0, 0, T, lw); seam(0, 0, lw, T);
      g.fillStyle = 'rgba(255,255,255,0.025)'; g.fillRect(T * 0.08, T * 0.08, T * 0.84, T * 0.84);
      rivet(T * 0.12, T * 0.12); rivet(T * 0.88, T * 0.12); rivet(T * 0.12, T * 0.88); rivet(T * 0.88, T * 0.88);
      if (v === 5) { g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 5; k++) g.fillRect(T * 0.3, T * (0.3 + k * 0.09), T * 0.4, T * 0.04); }
  }
  if (v === 7) { // scuffs
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = lw;
    for (let k = 0; k < 4; k++) { g.beginPath(); const x = r() * T, y = r() * T; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * T * 0.4, y + (r() - 0.5) * T * 0.2); g.stroke(); }
  }
  g.globalAlpha = 0.06; g.fillStyle = tint; g.fillRect(0, 0, T, T);
  return c;
}

function hallSprite(T, base, pal, v, r) {
  const c = makeCanvas(T, T), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, T, T);
  noise(g, T, 1.2, r);
  const lw = Math.max(1, T / 48);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, T, lw); g.fillRect(0, 0, lw, T);
  g.fillStyle = 'rgba(255,255,255,0.04)';
  for (let k = 0; k < 4; k++) g.fillRect(T * 0.1, T * (0.12 + k * 0.22), T * 0.8, T * 0.08);
  if (v === 0) { g.fillStyle = rgba(pal.trim, 0.18); g.fillRect(T * 0.46, T * 0.46, T * 0.08, T * 0.08); }
  return c;
}

function wallTopSprite(T, pal, mask, r) {
  const c = makeCanvas(T, T), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, T);
  gr.addColorStop(0, lighten(pal.wallTop, 0.08)); gr.addColorStop(1, pal.wallTop);
  g.fillStyle = gr; g.fillRect(0, 0, T, T);
  const lw = Math.max(1, T / 40);
  // panel inset
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = lw;
  g.strokeRect(T * 0.16, T * 0.16, T * 0.68, T * 0.68);
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  g.strokeRect(T * 0.16 + lw, T * 0.16 + lw, T * 0.68, T * 0.68);
  noise(g, T, 0.6, r);
  // trim on the edges that face the floor
  const tw = Math.max(2, T * 0.06);
  g.save();
  g.shadowColor = pal.trim; g.shadowBlur = T * 0.18;
  g.fillStyle = pal.trim;
  if (mask & 1) g.fillRect(0, 0, T, tw);
  if (mask & 2) g.fillRect(T - tw, 0, tw, T);
  if (mask & 4) g.fillRect(0, T - tw, T, tw);
  if (mask & 8) g.fillRect(0, 0, tw, T);
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.65)';
  const th = Math.max(1, tw * 0.35);
  if (mask & 4) g.fillRect(0, T - tw * 0.65, T, th);
  if (mask & 1) g.fillRect(0, tw * 0.3, T, th);
  return c;
}

function wallFrontSprite(T, H, pal, v, sec) {
  const c = makeCanvas(T, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, pal.wall); gr.addColorStop(1, darken(pal.wall, 0.55));
  g.fillStyle = gr; g.fillRect(0, 0, T, H);
  const lw = Math.max(1, T / 48);
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.fillRect(0, 0, lw, H);
  g.fillRect(T * 0.5, H * 0.25, lw, H * 0.75);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.fillRect(lw, 0, lw, H);
  if (v === 1) { g.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < 4; k++) g.fillRect(T * 0.12 + k * T * 0.08, H * 0.35, T * 0.04, H * 0.4); }
  if (v === 2) { g.fillStyle = rgba(sec.light, 0.65); g.fillRect(T * 0.62, H * 0.4, T * 0.22, Math.max(2, H * 0.12)); }
  // floor contact shadow
  const sh = g.createLinearGradient(0, H * 0.7, 0, H);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = sh; g.fillRect(0, H * 0.7, T, H * 0.3);
  return c;
}

function blockSprite(T, H, pal, sec, v, r) {
  // a machine standing on a floor tile: top face (T x T) above, front (H)
  const c = makeCanvas(T, T + H), g = c.getContext('2d');
  const inset = T * 0.08;
  const body = v < 2 ? '#5a4a34' : v < 4 ? darken(pal.wallTop, 0.1) : '#3a4250';
  // front
  const fg = g.createLinearGradient(0, T, 0, T + H);
  fg.addColorStop(0, darken(body, 0.2)); fg.addColorStop(1, darken(body, 0.6));
  g.fillStyle = fg; g.fillRect(inset, T - inset, T - inset * 2, H);
  // top
  const tg = g.createLinearGradient(0, inset, 0, T);
  tg.addColorStop(0, lighten(body, 0.2)); tg.addColorStop(1, body);
  g.fillStyle = tg;
  roundRect(g, inset, inset, T - inset * 2, T - inset * 2, T * 0.06); g.fill();
  const lw = Math.max(1, T / 40);
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = lw; g.stroke();
  if (v < 2) { // crate with straps
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(1, T * 0.05);
    g.beginPath(); g.moveTo(T * 0.2, T * 0.2); g.lineTo(T * 0.8, T * 0.8); g.moveTo(T * 0.8, T * 0.2); g.lineTo(T * 0.2, T * 0.8); g.stroke();
    g.fillStyle = 'rgba(255,200,80,0.5)'; g.fillRect(T * 0.12, T * 0.45, T * 0.76, T * 0.1);
  } else if (v < 4) { // console with a screen
    const sg = g.createLinearGradient(0, T * 0.2, 0, T * 0.65);
    sg.addColorStop(0, rgba(pal.trim, 0.55)); sg.addColorStop(1, rgba(pal.trim, 0.15));
    g.fillStyle = '#05080c'; g.fillRect(T * 0.18, T * 0.2, T * 0.64, T * 0.42);
    g.fillStyle = sg; g.fillRect(T * 0.2, T * 0.22, T * 0.6, T * 0.38);
    g.fillStyle = rgba(pal.trim, 0.8);
    for (let k = 0; k < 4; k++) g.fillRect(T * 0.24, T * (0.27 + k * 0.08), T * (0.15 + r() * 0.35), Math.max(1, T * 0.025));
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let k = 0; k < 5; k++) g.fillRect(T * (0.2 + k * 0.12), T * 0.72, T * 0.08, T * 0.06);
  } else { // server rack / tank
    g.fillStyle = '#0a0d12'; g.fillRect(T * 0.18, T * 0.18, T * 0.64, T * 0.64);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 4; col++) {
      g.fillStyle = r() < 0.5 ? rgba(sec.light, 0.8) : rgba(pal.trim, 0.5);
      if (r() < 0.6) g.fillRect(T * (0.24 + col * 0.14), T * (0.24 + row * 0.11), T * 0.05, T * 0.04);
    }
  }
  return c;
}

function aoSprites(T) {
  const mk = (x0, y0, x1, y1) => {
    const c = makeCanvas(T, T), g = c.getContext('2d');
    const gr = g.createLinearGradient(x0 * T, y0 * T, x1 * T, y1 * T);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, T, T);
    return c;
  };
  return { n: mk(0, 0, 0, 0.45), w: mk(0, 0, 0.3, 0), e: mk(1, 0, 0.7, 0) };
}
