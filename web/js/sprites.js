// Procedural drawing of the droids, plus cached glow sprites. Everything is
// drawn with canvas paths and gradients at the size it is shown, so the
// robots stay sharp from phones to 4K screens.

import { TAU, lighten, darken, rgba } from './util.js';

const glowCache = new Map();

/** A soft radial glow sprite (cached per colour and size bucket). */
export function glow(color, size = 64) {
  const s = Math.max(8, Math.min(256, 1 << Math.ceil(Math.log2(size))));
  const key = color + '|' + s;
  let c = glowCache.get(key);
  if (c) return c;
  c = makeCanvas(s, s);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, rgba(color, 1));
  gr.addColorStop(0.25, rgba(color, 0.55));
  gr.addColorStop(0.6, rgba(color, 0.14));
  gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
  glowCache.set(key, c);
  if (glowCache.size > 400) glowCache.delete(glowCache.keys().next().value);
  return c;
}

export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

function metal(ctx, x, y, r, base) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, lighten(base, 0.55));
  g.addColorStop(0.45, base);
  g.addColorStop(1, darken(base, 0.55));
  return g;
}

function ring(ctx, x, y, r, w, color) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
}

/**
 * Draws a droid of class def centred at (x,y) with radius R (pixels).
 * o: { angle, t, flash, player (colour of the player's halo), alpha,
 *      shield (0..1), down, label (bool) }
 */
export function drawDroid(ctx, def, x, y, R, o = {}) {
  const t = o.t || 0, a = o.angle || 0;
  const bob = def.shape === 'orb' || def.shape === 'mega' ? Math.sin(t * 2.2 + x * 0.01) * R * 0.06 : 0;
  ctx.save();
  if (o.alpha != null) ctx.globalAlpha = o.alpha;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.ellipse(x + R * 0.12, y + R * 0.28, R * 1.02, R * 0.62, 0, 0, TAU); ctx.fill();
  y += bob - R * 0.05;
  const col = def.color, acc = def.accent;
  if (o.player) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glow(o.player, R * 4), x - R * 1.9, y - R * 1.9, R * 3.8, R * 3.8);
    ctx.globalCompositeOperation = 'source-over';
  }
  switch (def.shape) {
    case 'orb': drawOrb(ctx, x, y, R, col, acc, t, a); break;
    case 'spider': drawSpider(ctx, x, y, R, col, acc, t, a, o.moving); break;
    case 'tri': drawTri(ctx, x, y, R, col, acc, t, a); break;
    case 'hex': drawHex(ctx, x, y, R, col, acc, t, a); break;
    case 'tank': drawTank(ctx, x, y, R, col, acc, t, a, o.moving); break;
    case 'quad': drawQuad(ctx, x, y, R, col, acc, t, a); break;
    case 'crown': drawCrown(ctx, x, y, R, col, acc, t, a); break;
    case 'boss': drawBoss(ctx, x, y, R, def, t, a, o); break;
    case 'mega': drawMega(ctx, x, y, R, def, t, a, o); break;
    default: drawDome(ctx, x, y, R, col, acc, t, a);
  }
  if (o.label && R >= 13 && def.code && def.shape !== 'boss' && def.shape !== 'mega') {
    ctx.font = `700 ${Math.round(R * 0.42)}px Orbitron, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(def.code.slice(2), x + 1, y - R * 0.02 + 1);
    ctx.fillStyle = lighten(acc, 0.6);
    ctx.fillText(def.code.slice(2), x, y - R * 0.02);
  }
  if (o.player) {
    ring(ctx, x, y, R * 1.18, Math.max(1.5, R * 0.07), rgba(o.player, 0.75 + 0.25 * Math.sin(t * 5)));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 1.6);
    ctx.setLineDash([R * 0.25, R * 0.35]);
    ring(ctx, 0, 0, R * 1.36, Math.max(1, R * 0.04), rgba(o.player, 0.5));
    ctx.restore();
  }
  if (o.flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, o.flash * 6)})`;
    ctx.beginPath(); ctx.arc(x, y, R * 1.02, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function eye(ctx, x, y, r, color, t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(glow(color, r * 6), x - r * 3, y - r * 3, r * 6, r * 6);
  ctx.restore();
  ctx.fillStyle = lighten(color, 0.7);
  ctx.beginPath(); ctx.arc(x, y, r * (0.85 + 0.15 * Math.sin(t * 7)), 0, TAU); ctx.fill();
}

function drawDome(ctx, x, y, R, col, acc, t, a) {
  // skirt
  ctx.fillStyle = metal(ctx, x, y, R, darken(col, 0.2));
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  ring(ctx, x, y, R * 0.97, R * 0.06, darken(col, 0.6));
  // rotating vents
  ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.6);
  ctx.strokeStyle = darken(col, 0.45); ctx.lineWidth = Math.max(1, R * 0.05);
  for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(an) * R * 0.78, Math.sin(an) * R * 0.78); ctx.lineTo(Math.cos(an) * R * 0.94, Math.sin(an) * R * 0.94); ctx.stroke(); }
  ctx.restore();
  // body
  ctx.fillStyle = metal(ctx, x, y, R * 0.74, col);
  ctx.beginPath(); ctx.arc(x, y, R * 0.72, 0, TAU); ctx.fill();
  // visor band facing the aim
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = rgba(acc, 0.95); ctx.lineWidth = R * 0.16; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, R * 0.6, -0.55, 0.55); ctx.stroke();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(glow(acc, R * 2), R * 0.6 - R * 0.7, -R * 0.7, R * 1.4, R * 1.4);
  ctx.restore();
  // dome highlight
  const g = ctx.createRadialGradient(x - R * 0.2, y - R * 0.3, 0, x, y, R * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.48, 0, TAU); ctx.fill();
}

function drawOrb(ctx, x, y, R, col, acc, t, a) {
  ctx.fillStyle = metal(ctx, x, y, R * 0.8, col);
  ctx.beginPath(); ctx.arc(x, y, R * 0.78, 0, TAU); ctx.fill();
  // orbit ring
  ctx.save(); ctx.translate(x, y); ctx.rotate(t * 1.2);
  ctx.strokeStyle = rgba(acc, 0.9); ctx.lineWidth = Math.max(1.2, R * 0.08);
  ctx.beginPath(); ctx.ellipse(0, 0, R * 1.02, R * 0.38, 0, 0, TAU); ctx.stroke();
  ctx.fillStyle = lighten(acc, 0.5);
  const s = t * 3;
  ctx.beginPath(); ctx.arc(Math.cos(s) * R * 1.02, Math.sin(s) * R * 0.38, R * 0.1, 0, TAU); ctx.fill();
  ctx.restore();
  // eye
  eye(ctx, x + Math.cos(a) * R * 0.32, y + Math.sin(a) * R * 0.32, R * 0.2, acc, t);
  const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.35, 0, x - R * 0.2, y - R * 0.2, R * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.75, 0, TAU); ctx.fill();
}

function drawSpider(ctx, x, y, R, col, acc, t, a, moving) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = darken(col, 0.35); ctx.lineWidth = Math.max(1.5, R * 0.11); ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, k = i % 3;
    const base = (k - 1) * 0.55;
    const step = Math.sin(t * (moving ? 14 : 3) + i * 2.1) * 0.22;
    const an = side * (Math.PI / 2) + base * side + step;
    const kx = Math.cos(an) * R * 0.8, ky = Math.sin(an) * R * 0.8;
    const fx = Math.cos(an + side * 0.35) * R * 1.25, fy = Math.sin(an + side * 0.35) * R * 1.25;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
  }
  ctx.fillStyle = metal(ctx, -R * 0.15, 0, R * 0.75, col);
  ctx.beginPath(); ctx.ellipse(-R * 0.1, 0, R * 0.72, R * 0.56, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = darken(col, 0.3);
  ctx.beginPath(); ctx.ellipse(R * 0.45, 0, R * 0.32, R * 0.3, 0, 0, TAU); ctx.fill();
  ctx.restore();
  eye(ctx, x + Math.cos(a) * R * 0.55 + Math.cos(a + 1.57) * R * 0.1, y + Math.sin(a) * R * 0.55 + Math.sin(a + 1.57) * R * 0.1, R * 0.09, acc, t);
  eye(ctx, x + Math.cos(a) * R * 0.55 - Math.cos(a + 1.57) * R * 0.1, y + Math.sin(a) * R * 0.55 - Math.sin(a + 1.57) * R * 0.1, R * 0.09, acc, t + 1);
}

function drawTri(ctx, x, y, R, col, acc, t, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  // engine glow
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(glow(acc, R * 2.4), -R * 1.6, -R * 0.6, R * 1.2, R * 1.2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = metal(ctx, 0, 0, R, col);
  ctx.beginPath(); ctx.moveTo(R * 1.05, 0); ctx.lineTo(-R * 0.75, -R * 0.85); ctx.lineTo(-R * 0.45, 0); ctx.lineTo(-R * 0.75, R * 0.85); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = lighten(col, 0.3); ctx.lineWidth = Math.max(1, R * 0.05); ctx.stroke();
  ctx.strokeStyle = rgba(acc, 0.9); ctx.lineWidth = Math.max(1, R * 0.08);
  ctx.beginPath(); ctx.moveTo(R * 0.6, 0); ctx.lineTo(-R * 0.3, -R * 0.42); ctx.moveTo(R * 0.6, 0); ctx.lineTo(-R * 0.3, R * 0.42); ctx.stroke();
  ctx.restore();
  eye(ctx, x + Math.cos(a) * R * 0.35, y + Math.sin(a) * R * 0.35, R * 0.14, acc, t);
}

function poly(ctx, n, r, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const an = rot + i / n * TAU; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(an) * r, Math.sin(an) * r); }
  ctx.closePath();
}

function drawHex(ctx, x, y, R, col, acc, t, a) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = metal(ctx, 0, 0, R, darken(col, 0.15));
  poly(ctx, 6, R, t * 0.4); ctx.fill();
  ctx.strokeStyle = rgba(acc, 0.8); ctx.lineWidth = Math.max(1, R * 0.06); ctx.stroke();
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.65, col);
  poly(ctx, 6, R * 0.64, -t * 0.7 + Math.PI / 6); ctx.fill();
  ctx.restore();
  eye(ctx, x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3, R * 0.17, acc, t);
}

function drawTank(ctx, x, y, R, col, acc, t, a, moving) {
  const ma = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
  ctx.save(); ctx.translate(x, y); ctx.rotate(ma);
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#15171c';
    roundRect(ctx, -R * 0.95, s * R * 0.62 - R * 0.24, R * 1.9, R * 0.48, R * 0.18); ctx.fill();
    ctx.strokeStyle = '#3a3f4a'; ctx.lineWidth = Math.max(1, R * 0.05);
    const off = ((moving ? t * 6 : 0) % 0.3) * R;
    for (let k = -R * 0.9 + off; k < R * 0.9; k += R * 0.3) { ctx.beginPath(); ctx.moveTo(k, s * R * 0.62 - R * 0.2); ctx.lineTo(k, s * R * 0.62 + R * 0.2); ctx.stroke(); }
  }
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.9, darken(col, 0.1));
  roundRect(ctx, -R * 0.8, -R * 0.5, R * 1.6, R * 1.0, R * 0.2); ctx.fill();
  ctx.restore();
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.fillStyle = darken(col, 0.4);
  roundRect(ctx, R * 0.2, -R * 0.1, R * 0.95, R * 0.2, R * 0.06); ctx.fill();
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.5, col);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.48, 0, TAU); ctx.fill();
  ctx.restore();
  eye(ctx, x + Math.cos(a) * R * 0.22, y + Math.sin(a) * R * 0.22, R * 0.12, acc, t);
}

function drawQuad(ctx, x, y, R, col, acc, t, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 4);
  for (let i = 0; i < 4; i++) {
    const an = i * Math.PI / 2;
    const px = Math.cos(an) * R * 0.68, py = Math.sin(an) * R * 0.68;
    ctx.strokeStyle = darken(col, 0.3); ctx.lineWidth = R * 0.18;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(px, py); ctx.stroke();
    ctx.fillStyle = metal(ctx, px, py, R * 0.34, col);
    ctx.beginPath(); ctx.arc(px, py, R * 0.32, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(px, py); ctx.rotate(t * 22 + i);
    ctx.strokeStyle = rgba(acc, 0.35); ctx.lineWidth = Math.max(1, R * 0.05);
    ctx.beginPath(); ctx.moveTo(-R * 0.3, 0); ctx.lineTo(R * 0.3, 0); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.4, lighten(col, 0.1));
  ctx.beginPath(); ctx.arc(0, 0, R * 0.38, 0, TAU); ctx.fill();
  ctx.restore();
  eye(ctx, x + Math.cos(a) * R * 0.18, y + Math.sin(a) * R * 0.18, R * 0.13, acc, t);
}

function drawCrown(ctx, x, y, R, col, acc, t, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.5);
  ctx.fillStyle = darken(col, 0.25);
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const an = i / 16 * TAU, rr = i % 2 ? R * 0.8 : R * 1.05;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(an) * rr, Math.sin(an) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = rgba(acc, 0.7); ctx.lineWidth = Math.max(1, R * 0.05); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = metal(ctx, x, y, R * 0.75, col);
  ctx.beginPath(); ctx.arc(x, y, R * 0.72, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = rgba(acc, 0.95); ctx.lineWidth = R * 0.14; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, R * 0.55, -0.7, 0.7); ctx.stroke();
  ctx.restore();
  eye(ctx, x, y, R * 0.16, acc, t);
}

function drawBoss(ctx, x, y, R, def, t, a, o) {
  const col = def.color, acc = def.accent;
  const down = o.down;
  // outer armour segments
  ctx.save(); ctx.translate(x, y); ctx.rotate(t * (down ? 0.1 : 0.5));
  for (let i = 0; i < 8; i++) {
    ctx.rotate(TAU / 8);
    ctx.fillStyle = metal(ctx, R * 0.85, 0, R * 0.4, darken(col, 0.1));
    ctx.beginPath(); ctx.arc(0, 0, R, -0.3, 0.3); ctx.arc(0, 0, R * 0.72, 0.3, -0.3, true); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(acc, down ? 0.2 : 0.65); ctx.lineWidth = Math.max(1, R * 0.025); ctx.stroke();
  }
  ctx.restore();
  // inner ring counter-rotating
  ctx.save(); ctx.translate(x, y); ctx.rotate(-t * 0.9);
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.72, col);
  poly(ctx, def.boss + 4, R * 0.7); ctx.fill();
  ctx.strokeStyle = rgba(acc, 0.8); ctx.lineWidth = Math.max(1, R * 0.03); ctx.stroke();
  ctx.restore();
  // core and pupil
  const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.45);
  g.addColorStop(0, down ? '#ffffff' : lighten(acc, 0.6)); g.addColorStop(0.5, acc); g.addColorStop(1, darken(acc, 0.7));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.42, 0, TAU); ctx.fill();
  ctx.fillStyle = '#05050a';
  ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * R * 0.15, y + Math.sin(a) * R * 0.15, R * 0.08, R * 0.2, a, 0, TAU); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(glow(acc, R * 3), x - R * 1.3, y - R * 1.3, R * 2.6, R * 2.6);
  ctx.restore();
  if (o.shield > 0) shieldBubble(ctx, x, y, R * 1.22, acc, t, o.shield);
  if (down) sparks(ctx, x, y, R, t);
}

function drawMega(ctx, x, y, R, def, t, a, o) {
  const col = def.color, acc = def.accent;
  // satellites
  for (let i = 0; i < 6; i++) {
    const an = t * 0.6 + i / 6 * TAU;
    const sx = x + Math.cos(an) * R * 1.25, sy = y + Math.sin(an) * R * 1.25 * 0.9;
    ctx.strokeStyle = rgba(acc, 0.3); ctx.lineWidth = Math.max(1, R * 0.015);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.fillStyle = metal(ctx, sx, sy, R * 0.16, '#4a3f6a');
    poly(ctx, 4, R * 0.15, an); ctx.save(); ctx.translate(sx, sy); ctx.restore();
    ctx.beginPath(); ctx.arc(sx, sy, R * 0.14, 0, TAU); ctx.fill();
    eye(ctx, sx, sy, R * 0.045, acc, t + i);
  }
  ctx.save(); ctx.translate(x, y);
  ctx.rotate(t * 0.2);
  ctx.fillStyle = metal(ctx, 0, 0, R, darken(col, 0.1));
  poly(ctx, 8, R); ctx.fill();
  ctx.strokeStyle = rgba(acc, 0.8); ctx.lineWidth = Math.max(1.5, R * 0.02); ctx.stroke();
  // data lines
  ctx.strokeStyle = rgba(acc, 0.45); ctx.lineWidth = Math.max(1, R * 0.012);
  for (let i = 0; i < 8; i++) {
    const an = i / 8 * TAU + Math.PI / 8;
    ctx.beginPath(); ctx.moveTo(Math.cos(an) * R * 0.45, Math.sin(an) * R * 0.45); ctx.lineTo(Math.cos(an) * R * 0.92, Math.sin(an) * R * 0.92); ctx.stroke();
    const p = ((t * 0.8 + i * 0.13) % 1);
    ctx.fillStyle = lighten(acc, 0.5);
    ctx.beginPath(); ctx.arc(Math.cos(an) * R * (0.45 + p * 0.47), Math.sin(an) * R * (0.45 + p * 0.47), R * 0.025, 0, TAU); ctx.fill();
  }
  ctx.rotate(-t * 0.5);
  ctx.fillStyle = metal(ctx, 0, 0, R * 0.55, col);
  poly(ctx, 6, R * 0.55); ctx.fill();
  ctx.restore();
  const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.36);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, acc); g.addColorStop(1, darken(acc, 0.8));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.34 * (1 + 0.05 * Math.sin(t * 4)), 0, TAU); ctx.fill();
  ctx.fillStyle = '#05050a';
  ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * R * 0.12, y + Math.sin(a) * R * 0.12, R * 0.06, R * 0.16, a, 0, TAU); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(glow(acc, R * 3.4), x - R * 1.6, y - R * 1.6, R * 3.2, R * 3.2);
  ctx.restore();
  if (o.shield > 0) shieldBubble(ctx, x, y, R * 1.15, acc, t, o.shield);
  if (o.down) sparks(ctx, x, y, R, t);
}

function shieldBubble(ctx, x, y, R, color, t, frac) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, R * 0.7, x, y, R);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(0.85, rgba(color, 0.12 + 0.12 * frac));
  g.addColorStop(1, rgba(color, 0.45 * frac + 0.1));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  // hex lattice hint
  ctx.strokeStyle = rgba(color, 0.18 * frac + 0.05); ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const an = t * 0.3 + i / 6 * TAU;
    ctx.beginPath(); ctx.arc(x + Math.cos(an) * R * 0.5, y + Math.sin(an) * R * 0.5, R * 0.5, 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

function sparks(ctx, x, y, R, t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(180,230,255,0.85)'; ctx.lineWidth = Math.max(1, R * 0.02);
  const s = Math.floor(t * 20);
  for (let i = 0; i < 5; i++) {
    const an = ((s * 7 + i * 13) % 32) / 32 * TAU;
    let px = x + Math.cos(an) * R * 0.4, py = y + Math.sin(an) * R * 0.4;
    ctx.beginPath(); ctx.moveTo(px, py);
    for (let k = 0; k < 4; k++) { px += Math.cos(an + ((s + k * i) % 5 - 2) * 0.4) * R * 0.18; py += Math.sin(an + ((s + k) % 5 - 2) * 0.4) * R * 0.18; ctx.lineTo(px, py); }
    ctx.stroke();
  }
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
