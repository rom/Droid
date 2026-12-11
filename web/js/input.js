// Input: rebindable keyboard actions, gamepads (standard mapping, twin
// stick aiming) and on-screen touch controls, merged into one view of
// "actions" per frame. Menus use the same actions, with auto-repeat.

import { ACTIONS } from './settings.js';

const PAD = { fire: [0, 5, 7], hack: [1, 2], map: [3, 8], pause: [9], confirm: [0], back: [1], up: [12], down: [13], left: [14], right: [15] };
const REPEAT = new Set(['up', 'down', 'left', 'right']);

export class Input {
  constructor() {
    this.codeToAction = new Map();
    this.keys = new Set();          // physical codes held
    this.queued = new Set();        // actions pressed since the last update
    this.just = new Set();          // actions pressed this frame
    this.held = new Set();          // actions held this frame
    this.prevPad = new Set();
    this.repeatAt = {};
    this.touch = { x: 0, y: 0, active: false, buttons: new Set() };
    this.stick = { x: 0, y: 0 };
    this.aimStick = { x: 0, y: 0 };
    this.mouse = { x: 0, y: 0, down: false, moved: 0 };
    this.capturing = null;
    this.lastDevice = '';
    this.padConnected = false;
    window.addEventListener('keydown', (e) => this.onKey(e, true), { capture: false });
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('gamepadconnected', () => { this.padConnected = true; });
  }

  setBindings(keys) {
    this.codeToAction.clear();
    for (const a of ACTIONS) for (const code of keys[a.id] || []) {
      if (!this.codeToAction.has(code)) this.codeToAction.set(code, []);
      this.codeToAction.get(code).push(a.id);
    }
  }

  /** The next key pressed is passed to fn (for rebinding) instead of acting. */
  captureNext(fn) { this.capturing = fn; }

  onKey(e, down) {
    if (this.capturing && down) {
      e.preventDefault();
      e.stopPropagation();
      const fn = this.capturing;
      this.capturing = null;
      fn(e.code);
      return;
    }
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      if (down && (e.code === 'Enter' || e.code === 'Escape' || e.code === 'ArrowUp' || e.code === 'ArrowDown') && t.tagName === 'INPUT') {
        // let menus react to Enter/Esc/arrows in text fields
      } else return;
    }
    const acts = this.codeToAction.get(e.code);
    if (down) {
      this.lastDevice = 'keyboard';
      if (!this.keys.has(e.code)) {
        this.keys.add(e.code);
        if (acts) for (const a of acts) this.queued.add(a);
      }
    } else this.keys.delete(e.code);
    if (acts && !['F5', 'F11', 'F12'].includes(e.code)) e.preventDefault();
  }

  releaseAll() {
    this.keys.clear();
    this.touch.buttons.clear();
    this.stick.x = this.stick.y = 0;
    this.mouse.down = false;
  }

  /** Call once per frame before reading. */
  update(now = performance.now()) {
    this.just = new Set(this.queued);
    this.queued.clear();
    const held = new Set();
    for (const code of this.keys) for (const a of this.codeToAction.get(code) || []) held.add(a);
    for (const b of this.touch.buttons) held.add(b);
    // gamepads
    const padHeld = new Set();
    this.aimStick.x = this.aimStick.y = 0;
    let padStick = { x: 0, y: 0 };
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      this.padConnected = true;
      for (const [act, idx] of Object.entries(PAD))
        for (const i of idx) {
          const b = gp.buttons[i];
          if (b && (b.pressed || b.value > 0.5)) padHeld.add(act);
        }
      const ax = gp.axes || [];
      const dz = 0.28;
      if (Math.hypot(ax[0] || 0, ax[1] || 0) > dz) { padStick = { x: ax[0], y: ax[1] }; }
      if (Math.hypot(ax[2] || 0, ax[3] || 0) > 0.45) this.aimStick = { x: ax[2], y: ax[3] };
      if (padStick.x < -0.5) padHeld.add('left');
      if (padStick.x > 0.5) padHeld.add('right');
      if (padStick.y < -0.5) padHeld.add('up');
      if (padStick.y > 0.5) padHeld.add('down');
    }
    for (const a of padHeld) {
      held.add(a);
      if (!this.prevPad.has(a)) { this.just.add(a); this.lastDevice = 'gamepad'; }
    }
    this.prevPad = padHeld;
    this.padStick = padStick;
    // auto-repeat for directions (menus)
    this.repeat = new Set();
    for (const a of REPEAT) {
      if (this.just.has(a)) this.repeatAt[a] = now + 380;
      else if (held.has(a) && this.repeatAt[a] && now >= this.repeatAt[a]) { this.repeat.add(a); this.repeatAt[a] = now + 95; }
      else if (!held.has(a)) delete this.repeatAt[a];
    }
    this.held = held;
  }

  down(a) { return this.held.has(a); }
  pressed(a) { return this.just.has(a); }
  /** Pressed or auto-repeated (for menus). */
  nav(a) { return this.just.has(a) || (this.repeat && this.repeat.has(a)); }
  consume(a) { this.just.delete(a); }

  /** Movement vector, length <= 1. */
  axis() {
    let x = 0, y = 0;
    if (this.held.has('left')) x -= 1;
    if (this.held.has('right')) x += 1;
    if (this.held.has('up')) y -= 1;
    if (this.held.has('down')) y += 1;
    if (this.padStick && (this.padStick.x || this.padStick.y)) { x = this.padStick.x; y = this.padStick.y; }
    if (this.stick.x || this.stick.y) { x = this.stick.x; y = this.stick.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }

  // --- touch ------------------------------------------------------------------

  /** Wires the on-screen controls in root (see index.html). */
  attachTouch(root) {
    const stickEl = root.querySelector('#stick');
    const knob = root.querySelector('.stick-knob');
    const zone = root.querySelector('#stick-zone');
    let id = null, ox = 0, oy = 0;
    const R = () => Math.max(40, Math.min(90, window.innerHeight * 0.11));
    const move = (x, y) => {
      let dx = x - ox, dy = y - oy;
      const l = Math.hypot(dx, dy), r = R();
      if (l > r) { dx *= r / l; dy *= r / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / r, ny = dy / r;
      const m = Math.hypot(nx, ny);
      this.stick.x = m > 0.18 ? nx : 0;
      this.stick.y = m > 0.18 ? ny : 0;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; ox = e.clientX; oy = e.clientY;
      zone.setPointerCapture(id);
      stickEl.style.left = ox + 'px'; stickEl.style.top = oy + 'px';
      stickEl.classList.add('on');
      this.lastDevice = 'touch';
      move(ox, oy);
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e.clientX, e.clientY); });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null; this.stick.x = this.stick.y = 0;
      knob.style.transform = ''; stickEl.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    for (const b of root.querySelectorAll('[data-btn]')) {
      const act = b.dataset.btn;
      const on = (e) => { e.preventDefault(); this.touch.buttons.add(act); this.queued.add(act); b.classList.add('down'); this.lastDevice = 'touch'; };
      const off = (e) => { e.preventDefault(); this.touch.buttons.delete(act); b.classList.remove('down'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
    }
  }

  // --- mouse aiming -------------------------------------------------------------

  attachMouse(canvas) {
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.moved = performance.now();
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      this.mouse.down = true; this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.moved = performance.now();
      this.lastDevice = 'mouse';
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') this.mouse.down = false; });
    // a finger on the menus also means touch play
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.lastDevice = 'touch'; }, { capture: true });
  }
}
