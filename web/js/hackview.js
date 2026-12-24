// Draws the hacking duel full screen: a circuit board with both sides'
// wiring, travelling pulses, the core column, the two droids and the clock.

import { TRAVEL, gadgetOutputs } from './hack.js';
import { t as tr } from './i18n.js';
import { drawDroid, glow, makeCanvas, roundRect } from './sprites.js';
import { TAU, rgba, lighten, darken, rng, clamp } from './util.js';

export class HackView {
  constructor() { this.hex = null; this.layout = null; }

  hexTexture(color) {
    if (this.hex && this.hexColor === color) return this.hex;
    const c = makeCanvas(640, 1024), g = c.getContext('2d');
    const r = rng(1234);
    g.font = '600 15px ui-monospace, Menlo, Consolas, monospace';
    g.fillStyle = rgba(color, 0.5);
    for (let y = 16; y < 1024; y += 18) {
      let line = '';
      for (let k = 0; k < 12; k++) line += Math.floor(r() * 65536).toString(16).padStart(4, '0') + ' ';
      g.fillText(line, 6, y);
    }
    this.hex = c; this.hexColor = color;
    return c;
  }

  /** Computes geometry for a canvas of W x H. */
  geometry(W, H, rows) {
    const top = H * 0.24, bottom = H * 0.9;
    const bh = bottom - top;
    const rowH = bh / rows;
    const bw = Math.min(W * 0.94, H * 1.9);
    const cx = W / 2;
    const coreW = Math.max(rowH * 1.5, bw * 0.07);
    const sideW = (bw - coreW) / 2;
    const x0 = cx - bw / 2;
    const L = { port: x0 + sideW * 0.04, gate: x0 + sideW * 0.55, core: cx - coreW / 2 };
    const R = { port: cx + bw / 2 - sideW * 0.04, gate: cx + bw / 2 - sideW * 0.55, core: cx + coreW / 2 };
    return { top, bottom, rowH, bw, cx, coreW, sideW, x0, xs: [L, R], rowY: (r) => top + rowH * (r + 0.5) };
  }

  /** Which side/row is at canvas point (x,y)? */
  hit(duel, W, H, x, y) {
    const g = this.geometry(W, H, duel.rows);
    const side = x < g.cx ? 0 : 1;
    const row = Math.floor((y - g.top) / g.rowH);
    return { side, row: row >= 0 && row < duel.rows ? row : -1, inBoard: y > g.top && y < g.bottom };
  }

  /**
   * o: { t, colors: [playerColor, enemyColor], player: {def, name}, enemy: {def, name},
   *      title, sub, intro (0..1 fade-in) }
   */
  draw(ctx, W, H, duel, o) {
    const t = o.t;
    const pc = o.colors[0], ec = o.colors[1];
    const sideColor = (s) => (s === duel.playerSide ? pc : ec);
    const g = this.geometry(W, H, duel.rows);
    const U = Math.min(W, H) / 100;

    // background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#04060c'); bg.addColorStop(1, '#0a0614');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const hex = this.hexTexture(o.accent || '#26e7ff');
    ctx.save();
    ctx.globalAlpha = 0.07;
    const off = (t * 40) % 1024;
    for (let x = 0; x < W; x += 640 * (U / 8)) {
      ctx.drawImage(hex, x, -off * (U / 8), 640 * (U / 8), 1024 * (U / 8));
      ctx.drawImage(hex, x, (1024 - off) * (U / 8), 640 * (U / 8), 1024 * (U / 8));
    }
    ctx.restore();
    // PCB grid
    ctx.save();
    ctx.strokeStyle = 'rgba(120,160,255,0.05)'; ctx.lineWidth = 1;
    const gs = U * 4;
    ctx.beginPath();
    for (let x = (W / 2) % gs; x < W; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y < H; y += gs) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();

    // side panels
    for (let s = 0; s < 2; s++) {
      const x = s === 0 ? g.x0 : g.cx + g.coreW / 2;
      const c = sideColor(s);
      const sel = duel.phase === 'select' && duel.playerSide === s;
      ctx.save();
      roundRect(ctx, x, g.top - g.rowH * 0.4, g.sideW, g.bottom - g.top + g.rowH * 0.8, U * 1.2);
      ctx.fillStyle = rgba(c, sel ? 0.10 : 0.04);
      ctx.fill();
      ctx.strokeStyle = rgba(c, sel ? 0.9 : 0.25);
      ctx.lineWidth = sel ? Math.max(2, U * 0.35) : 1;
      if (sel) { ctx.shadowColor = c; ctx.shadowBlur = U * 2; }
      ctx.stroke();
      ctx.restore();
    }

    // wiring
    for (let s = 0; s < 2; s++) this.drawSide(ctx, duel, s, g, sideColor(s), t, U);

    // pulses
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of duel.pulses) {
      const c = sideColor(p.side);
      const xs = g.xs[p.side];
      const sd = duel.sides[p.side];
      const gd = sd.gadgets[sd.port[p.row]];
      const f = p.t / TRAVEL;
      const pts = [];
      if (f < 0.55) {
        const k = f / 0.55;
        pts.push([xs.port + (xs.gate - xs.port) * k, g.rowY(p.row)]);
      } else if (gd.type !== 'dead') {
        const k = (f - 0.55) / 0.45;
        const outs = gd.type === 'swap' ? [gd.outs[gd.ins.indexOf(p.row)]] : gd.outs;
        for (const orow of outs) pts.push([xs.gate + (xs.core - xs.gate) * k, g.rowY(p.row) + (g.rowY(orow) - g.rowY(p.row)) * Math.min(1, k * 3)]);
      }
      for (const [x, y] of pts) {
        const s = g.rowH * 1.4;
        ctx.drawImage(glow(c, s), x - s / 2, y - s / 2, s, s);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, y, g.rowH * 0.09, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();

    // the core
    for (let r = 0; r < duel.rows; r++) {
      const y = g.rowY(r);
      const owner = duel.center[r];
      const c = owner === duel.playerSide ? pc : ec;
      const fl = clamp(1 - duel.flash[r] / 0.4, 0, 1);
      const x = g.cx - g.coreW / 2 + U * 0.3, w = g.coreW - U * 0.6, h = g.rowH * 0.78;
      ctx.save();
      roundRect(ctx, x, y - h / 2, w, h, h * 0.25);
      const cg = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
      cg.addColorStop(0, lighten(c, 0.25 + fl * 0.5)); cg.addColorStop(1, darken(c, 0.35));
      ctx.fillStyle = cg;
      ctx.shadowColor = c; ctx.shadowBlur = U * (1.2 + fl * 3);
      ctx.fill();
      ctx.restore();
      if (duel.contested[r]) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.15 * Math.sin(t * 30 + r)})`;
        roundRect(ctx, x, y - h / 2, w, h, h * 0.25); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.font = `700 ${Math.round(h * 0.45)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((r * 37 + 0xa0).toString(16).toUpperCase(), g.cx, y + 1);
    }

    // cursor on the player's side
    if (duel.phase === 'run') {
      const s = duel.playerSide, xs = g.xs[s], y = g.rowY(duel.cursor);
      const dir = s === 0 ? 1 : -1;
      const c = pc;
      ctx.save();
      ctx.fillStyle = rgba(c, 0.10);
      ctx.fillRect(s === 0 ? g.x0 : g.cx + g.coreW / 2, y - g.rowH / 2, g.sideW, g.rowH);
      const ax = xs.port - dir * g.rowH * 0.15;
      const bounce = Math.sin(t * 10) * g.rowH * 0.08;
      ctx.translate(ax - dir * bounce, y);
      ctx.fillStyle = lighten(c, 0.4);
      ctx.shadowColor = c; ctx.shadowBlur = U * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(-dir * g.rowH * 0.42, -g.rowH * 0.3); ctx.lineTo(-dir * g.rowH * 0.42, g.rowH * 0.3); ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // header: droids, charges, clock
    this.drawHeader(ctx, W, H, duel, g, o, U, pc, ec, sideColor);
    this.drawBanner(ctx, W, H, duel, g, o, U, pc, ec);
    // scanlines
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    const step = Math.max(2, Math.round(U * 0.5));
    for (let y = 0; y < H; y += step * 2) ctx.fillRect(0, y, W, step * 0.5);
    ctx.restore();
    if (o.intro < 1) {
      ctx.fillStyle = `rgba(0,0,0,${1 - o.intro})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  drawSide(ctx, duel, s, g, color, t, U) {
    const sd = duel.sides[s], xs = g.xs[s];
    const live = (row) => duel.live[s][row] > 0;
    const lw = Math.max(2, g.rowH * 0.1);
    const dir = s === 0 ? 1 : -1;
    const line = (pts, on, rem = 9) => {
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (on) {
        const fade = rem < 0.5 ? (Math.sin(t * 40) > 0 ? 0.5 : 1) : 1;
        ctx.strokeStyle = rgba(color, 0.95 * fade);
        ctx.lineWidth = lw * 1.3;
        ctx.shadowColor = color; ctx.shadowBlur = U * 1.6;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = rgba('#ffffff', 0.85 * fade);
        ctx.lineWidth = lw * 0.4;
        ctx.setLineDash([g.rowH * 0.25, g.rowH * 0.35]);
        ctx.lineDashOffset = -t * g.rowH * 3 * dir;
        ctx.stroke();
      } else {
        ctx.strokeStyle = rgba(color, 0.28);
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      ctx.restore();
    };
    for (const gd of sd.gadgets) {
      const outsOn = new Set(gadgetOutputs(gd, live));
      const rem = Math.max(...gd.ins.map((r) => duel.live[s][r]), 0);
      const gx = xs.gate;
      // inputs
      for (const row of gd.ins) {
        const y = g.rowY(row);
        line([[xs.port, y], [gx, y]], live(row), duel.live[s][row]);
      }
      // ports
      for (const row of gd.ins) {
        const y = g.rowY(row);
        ctx.save();
        ctx.fillStyle = live(row) ? lighten(color, 0.4) : darken(color, 0.5);
        ctx.strokeStyle = rgba(color, 0.9); ctx.lineWidth = Math.max(1, lw * 0.4);
        ctx.beginPath(); ctx.arc(xs.port, y, g.rowH * 0.2, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      // outputs
      if (gd.type === 'swap') {
        gd.ins.forEach((row, i) => {
          const o = gd.outs[i];
          const on = live(row);
          line([[gx, g.rowY(row)], [gx + dir * g.rowH * 0.9, g.rowY(o)], [xs.core, g.rowY(o)]], on, duel.live[s][row]);
        });
      } else {
        for (const o of gd.outs) {
          const fromY = gd.type === 'fork' || gd.type === 'fork3' ? g.rowY(gd.ins[0]) : g.rowY(o);
          const pts = [[gx + dir * g.rowH * 0.5, fromY], [gx + dir * g.rowH * 0.5, g.rowY(o)], [xs.core, g.rowY(o)]];
          line(pts, outsOn.has(o), rem);
        }
      }
      this.drawGadget(ctx, gd, g, xs, color, dir, outsOn.size > 0 || gd.ins.some(live), U, t);
    }
  }

  drawGadget(ctx, gd, g, xs, color, dir, on, U, t) {
    const gx = xs.gate;
    const y0 = g.rowY(gd.top), rh = g.rowH;
    ctx.save();
    ctx.lineWidth = Math.max(1.5, rh * 0.07);
    ctx.strokeStyle = on ? lighten(color, 0.3) : rgba(color, 0.55);
    ctx.fillStyle = on ? rgba(color, 0.35) : '#0b0f18';
    if (on) { ctx.shadowColor = color; ctx.shadowBlur = U * 1.5; }
    const box = (span, label) => {
      const h = rh * (span - 0.25), w = rh * 0.95;
      roundRect(ctx, gx - w / 2 + dir * rh * 0.1, y0 - rh * 0.38, w, h, rh * 0.18);
      ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = on ? '#ffffff' : rgba(color, 0.85);
      ctx.font = `800 ${Math.round(rh * 0.3)}px Orbitron, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, gx + dir * rh * 0.1, y0 - rh * 0.38 + h / 2);
    };
    switch (gd.type) {
      case 'wire': break;
      case 'dead': {
        const x = gx;
        ctx.strokeStyle = '#ff4060'; ctx.shadowColor = '#ff4060';
        ctx.beginPath();
        ctx.moveTo(x - rh * 0.2, y0 - rh * 0.2); ctx.lineTo(x + rh * 0.2, y0 + rh * 0.2);
        ctx.moveTo(x + rh * 0.2, y0 - rh * 0.2); ctx.lineTo(x - rh * 0.2, y0 + rh * 0.2);
        ctx.stroke();
        break;
      }
      case 'boost': {
        ctx.beginPath();
        ctx.moveTo(gx - dir * rh * 0.3, y0 - rh * 0.3); ctx.lineTo(gx + dir * rh * 0.35, y0); ctx.lineTo(gx - dir * rh * 0.3, y0 + rh * 0.3); ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      }
      case 'fork': case 'fork3': {
        const yi = g.rowY(gd.ins[0]);
        ctx.beginPath(); ctx.arc(gx + dir * rh * 0.5, yi, rh * 0.16, 0, TAU); ctx.fillStyle = on ? lighten(color, 0.5) : rgba(color, 0.6); ctx.fill();
        break;
      }
      case 'and': box(2, '&'); break;
      case 'or': box(2, '≥1'); break;
      case 'swap': break;
    }
    ctx.restore();
  }

  drawHeader(ctx, W, H, duel, g, o, U, pc, ec, sideColor) {
    const hy = H * 0.12;
    for (let s = 0; s < 2; s++) {
      const mine = s === duel.playerSide;
      const who = mine ? o.player : o.enemy;
      const c = sideColor(s);
      const R = Math.min(H * 0.065, W * 0.05);
      const x = s === 0 ? g.x0 + R * 1.3 : g.x0 + g.bw - R * 1.3;
      drawDroid(ctx, who.def, x, hy, R, { t: o.t, angle: s === 0 ? 0 : Math.PI, player: mine ? pc : null, label: true });
      ctx.save();
      ctx.textAlign = s === 0 ? 'left' : 'right';
      const tx = s === 0 ? x + R * 1.6 : x - R * 1.6;
      ctx.font = `800 ${Math.round(U * 2.6)}px Orbitron, system-ui, sans-serif`;
      ctx.fillStyle = c;
      ctx.fillText(mine ? tr('YOU') : tr('TARGET'), tx, hy - U * 1.6);
      ctx.font = `600 ${Math.round(U * 2.1)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#dfe8ff';
      ctx.fillText(`${who.def.code} ${tr(who.def.name)}`, tx, hy + U * 1.4);
      // charges
      const n = duel.phase === 'select' ? (mine ? duel.chargesFor[0] : duel.chargesFor[1]) : duel.charges[s];
      const max = mine ? duel.chargesFor[0] : duel.chargesFor[1];
      for (let i = 0; i < max; i++) {
        const px = s === 0 ? tx + i * U * 2.1 : tx - i * U * 2.1 - U * 1.4;
        ctx.fillStyle = i < n ? c : 'rgba(255,255,255,0.12)';
        if (i < n) { ctx.shadowColor = c; ctx.shadowBlur = U; }
        roundRect(ctx, px, hy + U * 3, U * 1.4, U * 2.2, U * 0.3); ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
    // clock and score
    const [a, b] = [0, 1].map((s) => duel.center.reduce((k, c) => k + (c === s ? 1 : 0), 0));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(U * 5)}px Orbitron, system-ui, sans-serif`;
    ctx.fillStyle = sideColor(0); ctx.fillText(String(a), g.cx - U * 5, hy + U * 1.5);
    ctx.fillStyle = sideColor(1); ctx.fillText(String(b), g.cx + U * 5, hy + U * 1.5);
    ctx.fillStyle = '#ffffff'; ctx.fillText(':', g.cx, hy + U * 1.2);
    ctx.font = `700 ${Math.round(U * 2)}px Orbitron, system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(220,230,255,0.75)';
    ctx.fillText(o.title || tr('LINK'), g.cx, hy - U * 5);
    // time bar
    const bw = g.coreW * 3, bx = g.cx - bw / 2, by = hy + U * 3.4;
    const f = duel.phase === 'select' ? 1 : duel.timeLeft / duel.time;
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; roundRect(ctx, bx, by, bw, U * 1.2, U * 0.6); ctx.fill();
    ctx.fillStyle = f < 0.25 ? '#ff4060' : '#ffffff';
    roundRect(ctx, bx, by, Math.max(U, bw * f), U * 1.2, U * 0.6); ctx.fill();
    ctx.restore();
  }

  drawBanner(ctx, W, H, duel, g, o, U, pc, ec) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (duel.phase === 'select') {
      const n = Math.ceil(duel.clock);
      ctx.fillStyle = 'rgba(2,4,10,0.7)';
      roundRect(ctx, g.cx - U * 30, H * 0.5 - U * 9, U * 60, U * 18, U * 2); ctx.fill();
      ctx.font = `900 ${Math.round(U * 4)}px Orbitron, system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tr('CHOOSE YOUR SIDE'), g.cx, H * 0.5 - U * 4);
      ctx.font = `600 ${Math.round(U * 2.2)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(220,230,255,0.85)';
      ctx.fillText(o.selectHint || tr('← → to choose · FIRE to start'), g.cx, H * 0.5 + U * 1);
      ctx.font = `900 ${Math.round(U * 3.4)}px Orbitron, system-ui, sans-serif`;
      ctx.fillStyle = pc;
      ctx.fillText(String(n), g.cx, H * 0.5 + U * 5.5);
    } else if (duel.phase === 'end' && duel.result) {
      const win = duel.result === 'win';
      const c = win ? pc : ec;
      const a = Math.min(1, (o.endT || 0) * 3);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(2,4,10,0.78)';
      ctx.fillRect(0, H * 0.42, W, H * 0.16);
      ctx.font = `900 ${Math.round(U * 7)}px Orbitron, system-ui, sans-serif`;
      ctx.shadowColor = c; ctx.shadowBlur = U * 3;
      ctx.fillStyle = lighten(c, 0.3);
      ctx.fillText(win ? tr('ACCESS GRANTED') : duel.result === 'draw' ? tr('DEADLOCK') : tr('ACCESS DENIED'), W / 2, H * 0.5);
    }
    ctx.restore();
  }
}
