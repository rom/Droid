// Particles and screen effects, driven by world events. Positions are in
// tile units; the renderer converts them to pixels.

import { TAU, rgba, lighten } from './util.js';
import { glow } from './sprites.js';
import { DROID } from './droids.js';
import { t as tr } from './i18n.js';

const MAX = 1400;

export class Fx {
  constructor() {
    this.p = [];
    this.lights = [];     // short-lived lights { x, y, r, color, life, max }
    this.shake = 0;
    this.flash = 0;       // full-screen flash (white)
    this.hurt = 0;        // red vignette
    this.texts = [];
    this.density = 1;
    this.reduce = false;
  }

  clear() { this.p = []; this.lights = []; this.texts = []; this.shake = this.flash = this.hurt = 0; }

  add(o) {
    if (this.p.length >= MAX) this.p.shift();
    this.p.push(o);
  }
  n(k) { return Math.max(1, Math.round(k * this.density)); }

  sparks(x, y, color, count, speed = 6, life = 0.35, angle = null, spread = TAU) {
    for (let i = 0; i < this.n(count); i++) {
      const a = angle === null ? Math.random() * TAU : angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.3 + Math.random() * 0.9);
      this.add({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.5 + Math.random()), max: life, color, w: 0.04 + Math.random() * 0.03, drag: 4 });
    }
  }
  embers(x, y, color, count, speed = 2, life = 0.8) {
    for (let i = 0; i < this.n(count); i++) {
      const a = Math.random() * TAU, s = speed * Math.random();
      this.add({ k: 'ember', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.4 + Math.random()), max: life, color, size: 0.05 + Math.random() * 0.08, drag: 2 });
    }
  }
  smoke(x, y, count, size = 0.5, life = 1.2) {
    for (let i = 0; i < this.n(count); i++) {
      const a = Math.random() * TAU, s = Math.random() * 1.2;
      this.add({ k: 'smoke', x: x + Math.cos(a) * 0.2, y: y + Math.sin(a) * 0.2, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.3, life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.6 + Math.random() * 0.8), drag: 1.5 });
    }
  }
  ring(x, y, color, r1 = 1.5, life = 0.4, w = 0.12) { this.add({ k: 'ring', x, y, r0: 0.1, r1, life, max: life, color, w }); }
  light(x, y, r, color, life) { this.lights.push({ x, y, r, color, life, max: life }); }
  debris(x, y, color, count) {
    for (let i = 0; i < this.n(count); i++) {
      const a = Math.random() * TAU, s = 2 + Math.random() * 5;
      this.add({ k: 'debris', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 20, life: 0.6 + Math.random() * 0.6, max: 1.2, color, size: 0.06 + Math.random() * 0.1, drag: 3 });
    }
  }
  text(x, y, str, color = '#ffffff', size = 0.42, life = 1.1) { this.texts.push({ x, y, str, color, size, life, max: life }); }

  explosion(x, y, color, big = false) {
    const s = big ? 1.6 : 1;
    this.add({ k: 'flash', x, y, r: 2.4 * s, life: 0.22, max: 0.22, color: '#fff2c0' });
    this.ring(x, y, lighten(color, 0.4), 2.2 * s, 0.45, 0.16);
    this.sparks(x, y, '#ffd890', 26 * s, 9 * s, 0.45);
    this.embers(x, y, color, 20 * s, 3 * s, 1);
    this.debris(x, y, '#556070', 10 * s);
    this.smoke(x, y, 10 * s, 0.6 * s, 1.6);
    this.light(x, y, 6 * s, '#ffb060', 0.6);
    this.shake = Math.max(this.shake, big ? 0.5 : 0.28);
  }

  /** Turns a world event into effects. pal = current palette. */
  event(e, pal) {
    switch (e.type) {
      case 'shoot': {
        const c = e.owner === 'p' ? pal.player : e.color;
        this.sparks(e.x + Math.cos(e.angle) * 0.4, e.y + Math.sin(e.angle) * 0.4, c, 3, 5, 0.12, e.angle, 0.7);
        this.light(e.x, e.y, 2.2, c, 0.08);
        break;
      }
      case 'wallhit': this.sparks(e.x, e.y, e.color, e.kind === 'plasma' ? 14 : 6, 4, 0.25); this.light(e.x, e.y, 1.6, e.color, 0.12); break;
      case 'hit': this.sparks(e.x, e.y, '#ffffff', 5, 5, 0.2); this.sparks(e.x, e.y, e.color, 6, 4, 0.3); break;
      case 'splash': this.ring(e.x, e.y, e.color, e.r * 1.4, 0.3, 0.1); this.embers(e.x, e.y, e.color, 14, 3, 0.5); this.light(e.x, e.y, 3, e.color, 0.25); break;
      case 'kill': {
        const c = DROID[e.cls];
        this.explosion(e.x, e.y, c ? c.accent : '#ffa040', e.big);
        if (e.pts) this.text(e.x, e.y - 0.6, '+' + e.pts, '#ffe08a');
        break;
      }
      case 'hurt': this.hurt = Math.min(1, this.hurt + 0.45); this.shake = Math.max(this.shake, 0.18); this.sparks(e.x, e.y, pal.player, 8, 5, 0.25); break;
      case 'bump': this.sparks(e.x, e.y, '#ffffff', 6, 4, 0.2); break;
      case 'takeover': {
        const c = DROID[e.cls];
        this.ring(e.x, e.y, pal.player, 2.4, 0.5, 0.14);
        this.ring(e.x, e.y, c.accent, 1.6, 0.35, 0.1);
        this.sparks(e.x, e.y, pal.player, 30, 6, 0.5);
        this.light(e.x, e.y, 5, pal.player, 0.6);
        this.flash = 0.35;
        if (e.pts) this.text(e.x, e.y - 0.8, tr('LINKED +{n}', { n: e.pts }), pal.player, 0.42, 1.5);
        break;
      }
      case 'hostLost': this.explosion(e.x, e.y, DROID[e.cls].accent, true); this.text(e.x, e.y - 0.8, tr('HOST LOST'), '#ff6080', 0.45, 1.6); break;
      case 'death': this.explosion(e.x, e.y, pal.player, true); this.flash = 0.6; break;
      case 'pad': this.ring(e.x, e.y, '#60ffa0', 0.8, 0.5, 0.06); this.embers(e.x, e.y, '#60ffa0', 4, 1, 0.8); break;
      case 'shield': this.sparks(e.x, e.y, DROID[e.cls].accent, 4, 4, 0.2); break;
      case 'shieldDown': this.ring(e.x, e.y, '#ffffff', 4, 0.6, 0.2); this.sparks(e.x, e.y, DROID[e.cls].accent, 50, 10, 0.6); this.flash = 0.4; this.shake = 0.5; break;
      case 'shieldUp': this.ring(e.x, e.y, '#80c0ff', 3, 0.5, 0.15); break;
      case 'bossLayer': this.ring(e.x, e.y, pal.player, 5, 0.8, 0.25); this.flash = 0.5; this.shake = 0.6; break;
      case 'bossDown':
        for (let i = 0; i < 6; i++) this.explosion(e.x + (Math.random() - 0.5) * 2.5, e.y + (Math.random() - 0.5) * 2.5, DROID[e.cls].accent, true);
        this.ring(e.x, e.y, '#ffffff', 9, 1.2, 0.3);
        this.flash = 1; this.shake = 1;
        if (e.pts) this.text(e.x, e.y - 1.5, '+' + e.pts, '#ffe08a', 0.7, 2.5);
        break;
      case 'summon': this.ring(e.x, e.y, '#ff60c0', 1.4, 0.5, 0.1); this.sparks(e.x, e.y, '#ff60c0', 14, 4, 0.4); break;
      case 'bossCharge': this.ring(e.x, e.y, '#ff4040', 3, 0.6, 0.2); break;
      case 'liftOpen': this.ring(e.x, e.y, '#60ffd0', 4, 0.9, 0.16); this.light(e.x, e.y, 6, '#60ffd0', 1.2); break;
      case 'alert': this.text(e.x, e.y - 0.7, '!', '#ff4060', 0.5, 0.7); break;
      case 'noTarget': this.ring(e.x, e.y, pal.player, 1.4, 0.35, 0.05); break;
    }
  }

  update(dt) {
    for (const q of this.p) {
      q.life -= dt;
      if (q.vx !== undefined) {
        const d = Math.exp(-(q.drag || 0) * dt);
        q.vx *= d; q.vy *= d;
        q.x += q.vx * dt; q.y += q.vy * dt;
      }
      if (q.rot !== undefined) q.rot += q.vr * dt;
    }
    this.p = this.p.filter((q) => q.life > 0);
    for (const l of this.lights) l.life -= dt;
    this.lights = this.lights.filter((l) => l.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y -= dt * 0.8; }
    this.texts = this.texts.filter((t) => t.life > 0);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
  }

  /** Draws particles. S(x,y) -> [px,py]; T = tile size in pixels. */
  draw(ctx, S, T) {
    ctx.save();
    for (const q of this.p) {
      const f = Math.max(0, q.life / q.max);
      const [x, y] = S(q.x, q.y);
      switch (q.k) {
        case 'smoke':
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = `rgba(30,32,40,${0.35 * f})`;
          ctx.beginPath(); ctx.arc(x, y, q.size * T * (1.6 - f * 0.6), 0, TAU); ctx.fill();
          break;
        case 'debris':
          ctx.globalCompositeOperation = 'source-over';
          ctx.save(); ctx.translate(x, y); ctx.rotate(q.rot);
          ctx.fillStyle = q.color; ctx.globalAlpha = f;
          ctx.fillRect(-q.size * T / 2, -q.size * T / 3, q.size * T, q.size * T * 0.66);
          ctx.restore();
          break;
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const q of this.p) {
      const f = Math.max(0, q.life / q.max);
      const [x, y] = S(q.x, q.y);
      switch (q.k) {
        case 'spark': {
          const [x2, y2] = S(q.x - q.vx * 0.035, q.y - q.vy * 0.035);
          ctx.strokeStyle = rgba(q.color, f);
          ctx.lineWidth = Math.max(1, q.w * T * f + 0.5);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
          break;
        }
        case 'ember': {
          const s = q.size * T * 3;
          ctx.globalAlpha = f;
          ctx.drawImage(glow(q.color, s), x - s / 2, y - s / 2, s, s);
          ctx.globalAlpha = 1;
          break;
        }
        case 'ring': {
          const r = (q.r0 + (q.r1 - q.r0) * (1 - f * f)) * T;
          ctx.strokeStyle = rgba(q.color, f * 0.9);
          ctx.lineWidth = Math.max(1, q.w * T * f);
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
          break;
        }
        case 'flash': {
          const s = q.r * T * 2 * (1.2 - f * 0.4);
          ctx.globalAlpha = f;
          ctx.drawImage(glow(q.color, s), x - s / 2, y - s / 2, s, s);
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const t of this.texts) {
      const f = Math.min(1, t.life / t.max * 2);
      const [x, y] = S(t.x, t.y);
      ctx.font = `700 ${Math.round(t.size * T)}px Orbitron, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.globalAlpha = f;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(t.str, x + 2, y + 2);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, x, y);
    }
    ctx.restore();
  }
}
