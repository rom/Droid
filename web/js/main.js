// Droid: boot, the game loop, screens and menus, the HUD, the hacking
// flow, scores and the arcade launcher integration.

import { el, $, $$, clamp, fmt, pad, rgba, TAU } from './util.js';
import * as Settings from './settings.js';
import { DIFFICULTIES, THEMES, ACTIONS, PRESETS, difficulty, keyName } from './settings.js';
import { Input } from './input.js';
import { Renderer } from './render.js';
import { HackView } from './hackview.js';
import { Fx } from './fx.js';
import { Sound, deckMusic, TITLE_MUSIC, HACK_MUSIC, BOSS_HACK_MUSIC, VICTORY_MUSIC } from './audio.js';
import { World } from './world.js';
import * as H from './hack.js';
import * as C from './campaign.js';
import { LEVELS, LEVEL_COUNT, level as levelDef } from './levels.js';
import { DROID, DROIDS, weaponOf } from './droids.js';
import { drawDroid } from './sprites.js';
import { api } from './api.js';
import { t as tr, locale, onLang, pickLang, setLang } from './i18n.js';
import { mountFlags, showFlags } from './flags.js';

// --- globals ------------------------------------------------------------------------------

const canvas = $('#game');
const renderer = new Renderer(canvas);
const hackView = new HackView();
const fx = new Fx();
const sound = new Sound();
const input = new Input();
const screensEl = $('#screens');
const framed = (() => { try { return window.parent !== window; } catch { return true; } })();

let cfg = {
  title: 'Droid', version: 'dev', difficulties: DIFFICULTIES.map((d) => d.id), defaultDifficulty: 'normal', levels: LEVEL_COUNT,
  scoresPerTable: 10, maxNameLength: 14, allowLevelSelect: false, lives: 0, hackTime: 0, touchControls: 'auto', theme: 'neon', music: true, sfx: true,
};
let settings = Settings.load();
let pal = Settings.palette(settings);
let mode = 'boot';         // menu | intro | play | paused | hackIn | hack | hackOut | done | dying | over
let world = null, run = null, duel = null, hk = null;
let screen = null;
let t = 0, introT = 0, transT = 0, dyingT = 0, showMap = false, lastSide = 0, deckTime = 0;
let demo = { room: 0, t: 0 };
let hudAt = 0, miniAt = 0;
let perf = { frames: 0, time: 0, q: 1, stable: 0, fps: 0 };

// --- settings ---------------------------------------------------------------------------------

function applySettings() {
  pal = Settings.palette(settings);
  const root = document.documentElement.style;
  root.setProperty('--bg', pal.bg);
  root.setProperty('--text', pal.text);
  root.setProperty('--accent', pal.accent);
  root.setProperty('--accent2', pal.accent2);
  root.setProperty('--player', pal.player);
  root.setProperty('--enemy', pal.enemy);
  root.setProperty('--ui-scale', String(settings.uiScale));
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', pal.bg);
  renderer.setPalette(pal);
  renderer.opts.bloom = settings.bloom;
  renderer.opts.lighting = settings.lighting;
  renderer.opts.shake = settings.shake && !settings.reduceMotion;
  const q = { high: 1, medium: 0.75, low: 0.55 }[settings.quality];
  renderer.quality = q || perf.q;
  renderer.resize();
  fx.density = { high: 1, medium: 0.6, low: 0.3 }[settings.particles];
  input.setBindings(settings.keys);
  sound.setVolumes({ master: settings.masterVolume, music: settings.musicVolume, sfx: settings.sfxVolume, musicOn: settings.music, sfxOn: settings.sfx });
  $('#crt').hidden = !settings.crt;
  $('#hud-fps').hidden = !settings.showFps;
  document.body.classList.toggle('reduce-motion', settings.reduceMotion);
  updateTouch();
}

function saveSettings() { Settings.save(settings); applySettings(); }

function touchWanted() {
  if (settings.touch === 'on') return true;
  if (settings.touch === 'off') return false;
  return input.lastDevice === 'touch' || (matchMedia('(pointer: coarse)').matches && input.lastDevice !== 'keyboard' && input.lastDevice !== 'gamepad');
}
function updateTouch() {
  updateFlags();
  const inGame = ['play', 'intro', 'hack', 'hackIn', 'hackOut'].includes(mode);
  $('#touch').hidden = !(inGame && touchWanted());
}

// --- audio helpers --------------------------------------------------------------------------

const sfx = (name, o) => sound.sfx(name, o);
const unlock = () => { sound.unlock(); };
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

function toast(msg, ms = 2400) {
  const e = $('#toast');
  e.textContent = msg;
  e.classList.add('on');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => e.classList.remove('on'), ms);
}

// --- arcade launcher ----------------------------------------------------------------------

/** Ask the arcade launcher (when we run inside it) to close the game. */
function exitToLauncher() {
  sound.stopMusic(0.3);
  try { window.parent.postMessage({ source: 'arcade-bridge', type: 'exit' }, '*'); } catch { /* ignore */ }
}

// --- screens and menu navigation ---------------------------------------------------------------

/** Shows a screen. def: { el, back(), cls, again() (build it anew in another language) } */
function show(def) {
  closeScreen();
  screen = def;
  const node = el('div.screen', { cls: def.cls || 'dark' }, def.el);
  def.root = node;
  screensEl.append(node);
  node.addEventListener('pointermove', (e) => {
    const it = e.target.closest && e.target.closest('.item');
    if (it && node.contains(it) && !it.classList.contains('focus')) setFocus(it, false);
  });
  const first = def.focus || node.querySelector('.item.sel, .item:not(.disabled)');
  if (first) setFocus(first, false);
  input.just.clear();
  updateFlags();
  return def;
}
function closeScreen() {
  if (screen && screen.leave) screen.leave();
  screen = null;
  screensEl.textContent = '';
}

/** The flags stay away while the deck is being played: the radar is there. */
function updateFlags() { showFlags(['menu', 'paused', 'done', 'over'].includes(mode)); }

/** After a language change: builds the open screen again, same focus and scroll. */
function refreshScreen() {
  if (screen && screen.again) {
    const at = items().indexOf(screen.focused);
    const top = $('.card', screen.root)?.scrollTop || 0;
    input.capturing = null;
    screen.again();
    const n = items()[at];
    if (n) setFocus(n, false);
    const card = $('.card', screen.root);
    if (card) card.scrollTop = top;
    screen.root.classList.add('still');
  }
  updateHud(true);
}
function items() {
  if (!screen) return [];
  return $$('.item', screen.root).filter((n) => !n.classList.contains('disabled') && n.offsetParent !== null);
}
function setFocus(n, scroll = true) {
  if (!screen) return;
  for (const o of $$('.item.focus', screen.root)) o.classList.remove('focus');
  n.classList.add('focus');
  screen.focused = n;
  if (scroll) n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (n.tagName === 'INPUT') n.focus();
  else if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
}
function moveFocus(d) {
  const list = items();
  if (!list.length) return;
  let i = list.indexOf(screen.focused);
  i = i < 0 ? 0 : (i + d + list.length) % list.length;
  setFocus(list[i]);
  sfx('menu');
}
function horizontalGroup(n) { return n.parentElement && n.parentElement.matches('.tabs, .btnrow, .row') ? n.parentElement : null; }

function menuInput() {
  if (!screen || screen.noNav) return;
  if (input.capturing) return;
  const f = screen.focused;
  if (input.nav('down')) moveFocus(1);
  if (input.nav('up')) moveFocus(-1);
  for (const [a, d] of [['left', -1], ['right', 1]]) {
    if (!input.nav(a)) continue;
    if (f && f.adjust) { f.adjust(d); sfx('menu'); }
    else if (f && horizontalGroup(f)) {
      const sib = $$('.item', horizontalGroup(f)).filter((n) => !n.classList.contains('disabled'));
      const i = sib.indexOf(f);
      const n = sib[(i + d + sib.length) % sib.length];
      if (n) { setFocus(n); sfx('menu'); if (n.dataset.tab) n.click(); }
    } else if (screen.lr) screen.lr(d);
  }
  if (input.pressed('confirm') || (input.pressed('fire') && !(f && f.tagName === 'INPUT'))) {
    if (f) { if (f.tagName === 'INPUT') f.dispatchEvent(new Event('submit')); else f.click(); }
  }
  if (input.pressed('back') && screen && screen.back) { sfx('back'); screen.back(); }
}

// --- menu widgets --------------------------------------------------------------------------------

function button(label, fn, o = {}) {
  return el('button.item', { type: 'button', cls: o.cls, data: o.data, on: { click: () => { if (!o.silent) sfx('select'); fn(); } } },
    o.icon ? el('span', { text: o.icon }) : null, el('span.label', { text: label }), o.val ? el('span.val', { text: o.val }) : null);
}
function toggle(label, get, set) {
  const n = el('div.item.toggle', { role: 'switch' }, el('span.label', { text: label }), el('span.switch'));
  const sync = () => { n.classList.toggle('on', !!get()); n.setAttribute('aria-checked', String(!!get())); };
  n.addEventListener('click', () => { set(!get()); sync(); sfx('menu'); });
  n.adjust = (d) => { set(d > 0); sync(); };
  sync();
  return n;
}
function choice(label, options, get, set) {
  const v = el('span.val');
  const n = el('div.item.choice', null, el('span.label', { text: label }), v);
  const idx = () => Math.max(0, options.findIndex((o) => o.v === get()));
  const sync = () => { v.textContent = options[idx()].label; };
  n.adjust = (d) => { set(options[(idx() + d + options.length) % options.length].v); sync(); };
  n.addEventListener('click', () => { n.adjust(1); sfx('menu'); });
  sync();
  return n;
}
function slider(label, get, set, step = 0.05, fmtv = (x) => Math.round(x * 100) + '%') {
  const fill = el('i'), knob = el('b'), track = el('div.slider', null, fill, knob);
  const v = el('span.val', { text: '' });
  v.classList.add('plain');
  const n = el('div.item.slide', null, el('span.label', { text: label }), track, el('span', { cls: 'sv', text: '' }));
  const sv = n.querySelector('.sv');
  const sync = () => { const x = get(); fill.style.width = x * 100 + '%'; knob.style.left = x * 100 + '%'; sv.textContent = fmtv(x); };
  n.adjust = (d) => { set(clamp(Math.round((get() + d * step) * 100) / 100, 0, 1)); sync(); };
  let drag = false;
  const at = (e) => { const r = track.getBoundingClientRect(); set(clamp((e.clientX - r.left) / r.width, 0, 1)); sync(); };
  track.addEventListener('pointerdown', (e) => { drag = true; track.setPointerCapture(e.pointerId); at(e); });
  track.addEventListener('pointermove', (e) => { if (drag) at(e); });
  track.addEventListener('pointerup', () => { drag = false; });
  sync();
  return n;
}
function colorPick(label, get, set, fallback) {
  const inp = el('input', { type: 'color', value: get() || fallback });
  inp.addEventListener('input', () => set(inp.value));
  const reset = el('button.item.keybtn', { type: 'button', text: tr('Theme'), on: { click: (e) => { e.stopPropagation(); set(''); inp.value = fallback(); } } });
  const n = el('div.item', null, el('span.label', { text: label }), inp);
  n.addEventListener('click', (e) => { if (e.target !== inp) inp.click(); });
  n.append(reset);
  return n;
}
function tabs(list, sel, onSel) {
  const row = el('div.tabs');
  for (const tb of list) {
    const b = el('button.item', { type: 'button', text: tb.label, cls: tb.id === sel ? 'sel' : '', data: { tab: tb.id } });
    b.addEventListener('click', () => { for (const o of $$('.item', row)) o.classList.toggle('sel', o === b); onSel(tb.id); sfx('menu'); });
    row.append(b);
  }
  return row;
}

// --- title and attract mode ------------------------------------------------------------------------

function startDemo() {
  const n = [3, 8, 13, 17, 22, 26, 33, 37][Math.floor(Math.random() * 8)];
  world = new World(C.newRun('normal'), n);
  world.demo = true;
  world.player.inv = 1e9;
  demo = { room: 0, t: 0 };
  const rm = world.deck.rooms[0];
  renderer.cam.x = rm.cx; renderer.cam.y = rm.cy;
  fx.clear();
}

function title() {
  mode = 'menu';
  if (!world || !world.demo) startDemo();
  sound.muffle(false);
  sound.playMusic(TITLE_MUSIC);
  $('#hud').hidden = true;
  updateTouch();
  const saved = C.loadRun();
  const menu = el('div.menu',
    saved ? button(tr('Continue · Deck {n}', { n: saved.level }), () => continueRun(saved)) : null,
    button(tr('New game'), () => newGame()),
    button(tr('Top 10'), () => scores()),
    button(tr('How to play'), () => help()),
    button(tr('Settings'), () => settingsScreen(title)),
    framed ? button(tr('Exit to arcade'), exitToLauncher) : null,
  );
  const logo = el('div.logo', { text: 'DROID', 'data-text': 'DROID' });
  show({
    cls: 'dark',
    el: [
      el('div.title-wrap', null,
        el('div', null, logo, el('div.tagline', { text: tr('Infiltrate · Link · Take over') })),
        el('div.card', null, menu)),
      el('div.footer', { text: `v${cfg.version} · ${framed ? tr('hold Esc to leave the arcade') : tr('Arrows/WASD move · Space fire · E link')}` }),
    ],
    back: framed ? null : null,
    again: title,
  });
  screen.root.classList.add('title');
}

const lives = (n) => (n === 1 ? tr('1 life') : tr('{n} lives', { n }));

function newGame(start = 1) {
  const pick = (d) => { settings.difficulty = d.id; saveSettings(); startRun(d.id, start); };
  const cards = DIFFICULTIES.map((d, i) => {
    const b = el('button.item.diff', { type: 'button', cls: d.id === settings.difficulty ? 'sel' : '' },
      el('span.name', { text: tr(d.name) }),
      el('span.pips', null, DIFFICULTIES.map((_, k) => el('i', { cls: k <= i ? 'on' : '' }))),
      el('span.meta', { text: `${lives(cfg.lives || d.lives)} · ${tr('{n}s links', { n: cfg.hackTime || d.hackTime })} · ${tr('score ×{n}', { n: d.scoreMul.toLocaleString(locale()) })}` }),
      el('span.blurb', { text: tr(d.blurb) }));
    b.addEventListener('click', () => { sfx('coin'); pick(d); });
    return b;
  });
  const extra = [];
  if (cfg.allowLevelSelect) {
    extra.push(el('div.grid2', null, choice(tr('Start on deck'), LEVELS.map((L) => ({ v: L.n, label: `${pad(L.n)} ${tr(L.name)}` })), () => start, (v) => { start = v; })));
  }
  show({
    el: el('div.card', null, el('h2', { text: tr('Choose difficulty') }), extra, el('div.diffs', null, cards),
      el('div.btnrow', null, button(tr('Back'), title))),
    back: title,
    again: () => newGame(start),
  });
  const sel = $('.item.diff.sel', screen.root);
  if (sel) setFocus(sel);
}

// --- scores ---------------------------------------------------------------------------------------

function scoreTable(entries, highlight) {
  if (!entries || !entries.length) return el('div.empty', { text: tr('No scores yet. Be the first.') });
  return el('table.scores', null,
    el('thead', null, el('tr', null, ['#', tr('Name'), tr('Score'), tr('Deck'), tr('Body'), tr('Level'), tr('Date')].map((h) => el('th', { text: h })))),
    el('tbody', null, entries.map((e, i) => el('tr', { cls: highlight && e.name === highlight.name && e.score === highlight.score ? 'me' : '' },
      el('td.rank', { text: String(i + 1) }),
      el('td', { text: e.name }),
      el('td.num', { text: fmt(e.score) }),
      el('td', { text: e.cleared ? '★ 40' : String(e.level) }),
      el('td', { text: DROID[e.droid] ? tr(DROID[e.droid].name) : '—' }),
      el('td', { text: tr(difficulty(e.difficulty).name) }),
      el('td', { text: e.date ? new Date(e.date).toLocaleDateString(locale()) : '' })))));
}

function scores(sel = 'all', highlight = null, back = title) {
  const body = el('div', null, el('div.empty', { text: tr('Loading…') }));
  const load = async (d) => {
    sel = d;
    body.textContent = '';
    body.append(el('div.empty', { text: tr('Loading…') }));
    try {
      const r = await api.scores(d);
      body.textContent = '';
      body.append(scoreTable(r.entries, highlight));
    } catch {
      body.textContent = '';
      body.append(el('div.empty', { text: tr('The score server cannot be reached.') }));
    }
  };
  const list = [{ id: 'all', label: tr('All') }, ...DIFFICULTIES.map((d) => ({ id: d.id, label: tr(d.name) }))];
  show({
    el: el('div.card', { style: { minWidth: 'min(52rem, 100%)' } }, el('h2', { text: tr('Top 10') }), tabs(list, sel, load), body, el('div.btnrow', null, button(tr('Back'), back))),
    back,
    again: () => scores(sel, highlight, back),
  });
  load(sel);
}

// --- help ------------------------------------------------------------------------------------------

/** A text with elements where its {placeholders} are. */
const mixed = (text, parts) => text.split(/\{(\w+)\}/).map((s, i) => (i % 2 ? parts[s] : s));

function help(page = 'basics', back = title) {
  const body = el('div');
  const k = (a) => el('kbd', { text: keyName(settings.keys[a][0]) });
  const pages = {
    basics: () => [
      el('h3', { text: tr('Your mission') }),
      el('p', { text: tr('You are a Ghost: a small intrusion unit loose on a hostile space station. Every deck is patrolled by robots. Clear each deck of hostiles, then ride the lift down to the next. Forty decks lie between you and the Mainframe.') }),
      el('p', null, mixed(tr('Move with {move}, shoot with {fire}. Walk up to a robot and press {hack} to link with it. Win the hacking duel and you take over its body: its armour, speed, weapon and hacking charges become yours.'),
        { move: [k('up'), k('left'), k('down'), k('right')], fire: k('fire'), hack: k('hack') })),
      el('p', { text: tr('Bodies are mortal. If your host is destroyed you are thrown back into your fragile Ghost shell. On Normal and harder, hosts also burn out slowly, so keep moving up the food chain.') }),
      el('p', { text: tr('Green hexagon pads recharge energy. The radar in the corner shows every robot on the deck; the lift unlocks when the last hostile is gone.') }),
      el('h3', { text: tr('Bosses') }),
      el('p', { text: tr('Decks 10, 20 and 30 are guarded by bosses and deck 40 by the Mainframe. Their firewall makes them immune to links: shoot it down, then link while they are stunned. Bosses have several firewall layers, so you must win more than one duel.') }),
    ],
    hacking: () => [
      el('h3', { text: tr('The hacking duel') }),
      el('p', { text: tr('A column of core bits sits between you and the target. Each side has its own circuit from its ports to the core. First choose a side (left or right) — compare the two circuits! Then spend charges to send pulses into your ports. When a pulse reaches the core it claims the bits its circuit feeds for as long as it lasts.') }),
      el('p', { text: tr('Bits keep their colour when nobody holds them. A bit held by both sides does not change. When the clock runs out, whoever owns more bits wins. Timing matters: the last claims decide.') }),
      el('div.legend', null,
        el('div', null, el('b', { text: tr('Wire') + ' ' }), tr('feeds one bit.')),
        el('div', null, el('b', { text: tr('Dead end ✕') + ' ' }), tr('goes nowhere. A wasted charge.')),
        el('div', null, el('b', { text: tr('Splitter ●') + ' ' }), tr('one pulse feeds two (or three) bits.')),
        el('div', null, el('b', { text: tr('AND &') + ' ' }), tr('needs pulses on both inputs at once.')),
        el('div', null, el('b', { text: tr('OR ≥1') + ' ' }), tr('either input will do.')),
        el('div', null, el('b', { text: tr('Crossing') + ' ' }), tr('swaps two lines.')),
        el('div', null, el('b', { text: tr('Amplifier ▶') + ' ' }), tr('the pulse lasts longer.'))),
      el('p', null, mixed(tr('Controls: {move} choose a port, {fire} send a pulse. Mouse or touch: tap a row on your side.'), { move: [k('up'), k('down')], fire: k('fire') })),
    ],
    progress: () => [
      el('h3', { text: tr('Growing stronger') }),
      el('p', { text: tr('Every deck you win gives XP, +1 Strength and +1 Stamina.') }),
      el('div.legend', null,
        el('div', null, el('b', { text: tr('XP') + ' ' }), tr('raises your rank, from Script Kiddie to Root. Every fourth rank adds a hacking charge.')),
        el('div', null, el('b', { text: tr('Strength') + ' ' }), tr('more weapon damage and longer pulses in duels.')),
        el('div', null, el('b', { text: tr('Stamina') + ' ' }), tr('more energy in every body, regeneration and an extra charge every five points.'))),
      el('h3', { text: tr('Scoring') }),
      el('p', { text: tr('Points for robots destroyed and taken over (by class tier), each deck cleared, speed bonuses and bosses, multiplied by the difficulty. The best runs enter the top 10.') }),
    ],
    robots: () => {
      const grid = el('div.dbgrid');
      for (const d of DROIDS) {
        const cv = el('canvas', { width: 128, height: 128 });
        const g = cv.getContext('2d');
        drawDroid(g, d, 64, 64, d.boss ? 40 : 36, { t: 1, angle: 0.4, label: true });
        const w = d.weapon === 'none' ? tr('Rams') : tr(weaponOf(d).name);
        grid.append(el('div.dbcard', null, cv, el('div', null, el('div.n', { text: `${d.code} ${tr(d.name)}` }),
          el('div.s', { text: d.boss ? (d.wins > 1 ? tr('Boss · {n} firewall layers', { n: d.wins }) : tr('Boss · 1 firewall layer')) : tr('Tier {tier} · {hp} energy · {weapon} · {n} charges', { tier: d.tier, hp: d.hp, weapon: w, n: d.charges }) }))));
      }
      return [el('p.sub', { text: tr('Every class you can link with. Higher tiers are tougher, better armed and better hackers.') }), grid];
    },
  };
  const render = (p) => { page = p; body.textContent = ''; body.append(...pages[p]()); };
  show({
    el: el('div.card.help', null, el('h2', { text: tr('How to play') }),
      tabs([{ id: 'basics', label: tr('Basics') }, { id: 'hacking', label: tr('Hacking') }, { id: 'progress', label: tr('Progress') }, { id: 'robots', label: tr('Robots') }], page, render),
      body, el('div.btnrow', null, button(tr('Back'), back))),
    back,
    again: () => help(page, back),
  });
  render(page);
}

// --- settings ---------------------------------------------------------------------------------------

function settingsScreen(back, page = 'controls') {
  const body = el('div');
  const set = (k) => (v) => { settings[k] = v; saveSettings(); };
  const get = (k) => () => settings[k];
  const pages = {
    controls: () => {
      const rows = ACTIONS.map((a) => {
        const slots = [0, 1].map((i) => {
          const b = el('button.item.keybtn', { type: 'button', text: keyName(settings.keys[a.id][i]) });
          b.addEventListener('click', () => {
            b.classList.add('wait'); b.textContent = tr('Press a key');
            sfx('select');
            const done = setTimeout(() => { input.capturing = null; b.classList.remove('wait'); b.textContent = keyName(settings.keys[a.id][i]); }, 6000);
            input.captureNext((code) => {
              clearTimeout(done);
              const keys = Settings.cloneKeys(settings.keys);
              keys[a.id][i] = code;
              settings.keys = keys;
              saveSettings();
              b.classList.remove('wait');
              b.textContent = keyName(code);
              sfx('menu');
            });
          });
          return b;
        });
        return el('div.bindrow.row', null, el('span.label', { text: tr(a.name) }), ...slots);
      });
      return [
        el('p.sub', { text: tr('Select a key slot and press the new key. Gamepads work out of the box (A fire, B/X link, Start pause, Y map).') }),
        ...rows,
        el('div.btnrow', null, ...Object.entries(PRESETS).map(([id, p]) => button(tr(p.name), () => { settings.keys = Settings.cloneKeys(p.keys); saveSettings(); render('controls'); }))),
      ];
    },
    display: () => [
      el('div.grid2', null,
        choice(tr('Theme'), Object.entries(THEMES).map(([id, th]) => ({ v: id, label: tr(th.name) })), get('theme'), set('theme')),
        colorPick(tr('Your circuit colour'), get('playerColor'), set('playerColor'), () => THEMES[settings.theme].player),
        colorPick(tr('Enemy circuit colour'), get('enemyColor'), set('enemyColor'), () => THEMES[settings.theme].enemy),
        choice(tr('Render quality'), [{ v: 'auto', label: tr('Auto') }, { v: 'high', label: tr('High') }, { v: 'medium', label: tr('Medium') }, { v: 'low', label: tr('Low') }], get('quality'), set('quality')),
        choice(tr('Particles'), [{ v: 'high', label: tr('High') }, { v: 'medium', label: tr('Medium') }, { v: 'low', label: tr('Low') }], get('particles'), set('particles')),
        slider(tr('Interface size'), () => (settings.uiScale - 0.7) / 0.9, (v) => { settings.uiScale = Math.round((0.7 + v * 0.9) * 20) / 20; saveSettings(); }, 0.0556, (v) => Math.round((0.7 + v * 0.9) * 100) + '%'),
        toggle(tr('Bloom glow'), get('bloom'), set('bloom')),
        toggle(tr('Dynamic lighting'), get('lighting'), set('lighting')),
        toggle(tr('CRT scanlines'), get('crt'), set('crt')),
        toggle(tr('Screen shake'), get('shake'), set('shake')),
        toggle(tr('Reduce motion'), get('reduceMotion'), set('reduceMotion')),
        toggle(tr('Show FPS'), get('showFps'), set('showFps'))),
    ],
    audio: () => [
      el('div.grid2', null,
        toggle(tr('Music'), get('music'), set('music')),
        toggle(tr('Sound effects'), get('sfx'), set('sfx')),
        slider(tr('Master volume'), get('masterVolume'), set('masterVolume')),
        slider(tr('Music volume'), get('musicVolume'), set('musicVolume')),
        slider(tr('Effects volume'), get('sfxVolume'), (v) => { settings.sfxVolume = v; saveSettings(); sfx('menu'); })),
    ],
    gameplay: () => [
      el('div.grid2', null,
        choice(tr('Default difficulty'), DIFFICULTIES.map((d) => ({ v: d.id, label: tr(d.name) })), get('difficulty'), set('difficulty')),
        toggle(tr('Aim assist'), get('aimAssist'), set('aimAssist')),
        toggle(tr('Auto fire'), get('autoFire'), set('autoFire')),
        toggle(tr('Radar'), get('minimap'), set('minimap')),
        choice(tr('Touch controls'), [{ v: 'auto', label: tr('Auto') }, { v: 'on', label: tr('On') }, { v: 'off', label: tr('Off') }], get('touch'), set('touch'))),
      el('div.btnrow', null, button(tr('Reset all settings'), () => {
        const keepName = settings.name, keepLang = settings.lang;
        settings = Settings.sanitize({ ...Settings.DEFAULTS, keys: Settings.cloneKeys(Settings.DEFAULTS.keys), name: keepName, lang: keepLang });
        saveSettings(); render('gameplay'); toast(tr('Settings reset'));
      })),
    ],
  };
  const render = (p) => { page = p; body.textContent = ''; body.append(...pages[p]()); };
  show({
    el: el('div.card', { style: { minWidth: 'min(54rem, 100%)' } }, el('h2', { text: tr('Settings') }),
      tabs([{ id: 'controls', label: tr('Controls') }, { id: 'display', label: tr('Display') }, { id: 'audio', label: tr('Audio') }, { id: 'gameplay', label: tr('Gameplay') }], page, render),
      body, el('div.btnrow', null, button(tr('Done'), back))),
    back,
    again: () => settingsScreen(back, page),
  });
  render(page);
}

// --- runs and decks ----------------------------------------------------------------------------------

async function startRun(diffId, startLevel = 1) {
  run = C.newRun(diffId, startLevel, cfg.lives);
  try {
    const r = await api.run(diffId, startLevel);
    run.token = r.token;
  } catch {
    run.token = '';
    toast(tr('Score server offline: this run will not be ranked'), 3200);
  }
  C.saveRun(run);
  startDeck(startLevel);
}

function continueRun(saved) {
  run = saved;
  startDeck(run.level);
}

function startDeck(n) {
  closeScreen();
  run.level = n;
  C.saveRun(run);
  world = new World(run, n);
  fx.clear();
  renderer.follow(world, 0, true);
  deckTime = 0;
  showMap = false;
  sound.muffle(false);
  sound.playMusic(deckMusic(world.L));
  mode = 'intro';
  introT = 3.2;
  $('#hud').hidden = false;
  updateTouch();
  deckIntro();
  updateHud(true);
}

function deckIntro() {
  const L = world.L;
  const warn = L.boss ? el('div.warn', { text: `⚠ ${L.mega ? tr('MEGABOSS') : tr('BOSS DECK')} ⚠` }) : null;
  const obj = L.boss ? tr('Bring down the firewall of {name} and link with it.', { name: tr(DROID[L.boss].name) }) : tr('Neutralise {n} hostile robots, then take the lift.', { n: world.total });
  show({
    cls: 'clear',
    noNav: true,
    el: el('div.intro', null,
      el('div.num', { text: tr('DECK {n}', { n: pad(world.n) }) }),
      el('div.name', { text: tr(L.name) }),
      el('div.sector', { text: tr(L.sector.name) + ' · ' + tr(difficulty(run.difficulty).name) }),
      warn, el('div.obj', { text: obj })),
    again: deckIntro,
  });
}

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  sound.muffle(true);
  sfx('back');
  updateTouch();
  pauseMenu();
}

function pauseMenu() {
  const resume = () => { closeScreen(); mode = 'play'; sound.muffle(false); updateTouch(); input.just.clear(); };
  const st = (diff) => el('div.stats', null,
    el('span', { text: tr('Deck') }), el('span.v', { text: `${pad(world.n)} ${tr(world.L.name)}` }),
    el('span', { text: tr('Difficulty') }), el('span.v', { text: tr(diff.name) }),
    el('span', { text: tr('Score') }), el('span.v', { text: fmt(run.score) }),
    el('span', { text: tr('Rank') }), el('span.v', { text: tr(C.rankFor(run.xp).title) }));
  show({
    el: el('div.card', null, el('h2', { text: tr('Paused') }), st(difficulty(run.difficulty)),
      el('div.menu', null,
        button(tr('Resume'), resume),
        button(tr('Settings'), () => settingsScreen(pauseAgain)),
        button(tr('How to play'), () => help('basics', pauseAgain)),
        button(tr('Quit to title (run is saved)'), () => { closeScreen(); world = null; title(); }),
        button(tr('Abandon run'), () => { closeScreen(); gameOver(false); }),
        framed ? button(tr('Exit to arcade'), exitToLauncher) : null)),
    back: resume,
    again: pauseMenu,
  });
  function pauseAgain() { mode = 'play'; pause(); }
}

function deckDone() {
  mode = 'done';
  world.snapshot();
  const secs = Math.round(deckTime);
  const stats = { kills: world.stats.kills, takeovers: world.stats.takeovers, secs, boss: world.stats.boss };
  const g = C.completeDeck(run, world.n, stats);
  sfx('levelup');
  updateTouch();
  deckSummary(stats, g);
}

function deckSummary(stats, g) {
  const secs = stats.secs;
  const last = world.n >= LEVEL_COUNT;
  const next = () => {
    if (last) { victory(); return; }
    run.level = world.n + 1;
    C.saveRun(run);
    startDeck(run.level);
  };
  show({
    el: el('div.card', { style: { minWidth: 'min(34rem, 100%)', textAlign: 'center' } },
      el('h2', { text: tr('Deck {n} cleared', { n: pad(world.n) }) }),
      el('div.gain', null,
        el('div', null, el('b', { text: '+' + g.xp }), el('span', { text: tr('XP') })),
        el('div', null, el('b', { text: '+1' }), el('span', { text: tr('Strength') })),
        el('div', null, el('b', { text: '+1' }), el('span', { text: tr('Stamina') }))),
      g.rankUp ? el('div.rankup', { text: '▲ ' + tr('Rank up: {rank}', { rank: tr(g.rankUp) }) }) : null,
      el('div.stats', { style: { textAlign: 'left' } },
        el('span', { text: tr('Robots destroyed') }), el('span.v', { text: String(stats.kills.length) }),
        el('span', { text: tr('Robots linked') }), el('span.v', { text: String(stats.takeovers.length) }),
        el('span', { text: tr('Time') }), el('span.v', { text: `${Math.floor(secs / 60)}:${pad(secs % 60)}` }),
        el('span', { text: tr('Deck bonus') }), el('span.v', { text: '+' + fmt(g.deckBonus) }),
        el('span', { text: tr('Speed bonus') }), el('span.v', { text: '+' + fmt(g.timeBonus) }),
        el('span', { text: tr('Score') }), el('span.v', { text: fmt(run.score) })),
      el('div.menu', null, button(last ? tr('Continue') : tr('Descend to deck {n}', { n: pad(world.n + 1) }), next))),
    back: null,
    again: () => deckSummary(stats, g),
  });
}

// --- game over, victory and the top 10 --------------------------------------------------------------

async function qualifies(score, diff) {
  try {
    const r = await api.scores(diff);
    const e = r.entries || [];
    return score > 0 && (e.length < (r.size || cfg.scoresPerTable) || score > e[e.length - 1].score);
  } catch { return false; }
}

async function submitScore(name, cleared) {
  if (!run.token) return null;
  const body = {
    token: run.token, name, score: run.score, level: Math.max(run.level, run.startLevel || 1),
    droid: world && world.player ? world.player.cls : run.host, takeovers: Math.min(9999, run.takeovers),
    cleared: !!cleared, difficulty: run.difficulty,
  };
  try {
    const r = await api.submit(body);
    return r;
  } catch (e) {
    toast(tr('Score not saved: {error}', { error: e.status ? tr(e.message) : tr('no contact with the server') }), 3500);
    return null;
  }
}

function nameEntry(cleared, value = settings.name || '') {
  const inp = el('input.name.item', { type: 'text', maxLength: cfg.maxNameLength, value, placeholder: tr('YOUR CALLSIGN'), autocomplete: 'off', spellcheck: false });
  let sent = false;
  const submit = async () => {
    if (sent) return;
    const name = inp.value.trim();
    if (!name) { sfx('error'); inp.focus(); return; }
    sent = true;
    settings.name = name; saveSettings();
    sfx('coin');
    const r = await submitScore(name, cleared);
    C.clearRun();
    afterSubmit(r, name);
  };
  inp.addEventListener('submit', submit);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  show({
    el: el('div.card', { style: { minWidth: 'min(32rem, 100%)', textAlign: 'center' } },
      el('h2', { text: cleared ? tr('Root access granted') : tr('Signal lost') }),
      el('div.big', { cls: cleared ? 'good' : 'bad', text: cleared ? tr('VICTORY') : tr('GAME OVER') }),
      el('div.stats', { style: { textAlign: 'left' } },
        el('span', { text: tr('Final score') }), el('span.v', { text: fmt(run.score) }),
        el('span', { text: tr('Deck reached') }), el('span.v', { text: cleared ? tr('All 40') : String(run.level) }),
        el('span', { text: tr('Robots linked') }), el('span.v', { text: String(run.takeovers) }),
        el('span', { text: tr('Rank') }), el('span.v', { text: tr(C.rankFor(run.xp).title) })),
      el('p.sub', { text: tr('A new top 10 score! Enter your callsign.') }),
      inp,
      el('div.btnrow', null, button(tr('Submit'), submit), button(tr('Skip'), () => { C.clearRun(); title(); }))),
    focus: inp,
    back: null,
    again: () => { if (!sent) nameEntry(cleared, inp.value); },
  });
  setTimeout(() => inp.focus(), 50);
}

function afterSubmit(r, name) {
  const hl = r && r.qualified ? { name: r.entries[r.rank - 1]?.name || name, score: run.score } : null;
  scores(run.difficulty, hl, title);
  if (r && r.qualified) toast(tr('Rank #{n} on {difficulty}!', { n: r.rank, difficulty: tr(difficulty(run.difficulty).name) }), 3500);
}

async function gameOver(cleared) {
  mode = 'over';
  updateTouch();
  sound.playMusic(cleared ? VICTORY_MUSIC : TITLE_MUSIC);
  $('#hud').hidden = true;
  if (!run.token) { C.clearRun(); endScreen(cleared, null); return; }
  const q = await qualifies(run.score, run.difficulty);
  if (q || !settings.name) nameEntry(cleared);
  else {
    const r = await submitScore(settings.name, cleared);
    C.clearRun();
    endScreen(cleared, r);
  }
}

function endScreen(cleared, r) {
  show({
    el: el('div.card', { style: { minWidth: 'min(32rem, 100%)', textAlign: 'center' } },
      el('h2', { text: cleared ? tr('Root access granted') : tr('Signal lost') }),
      el('div.big', { cls: cleared ? 'good' : 'bad', text: cleared ? tr('VICTORY') : tr('GAME OVER') }),
      el('div.stats', { style: { textAlign: 'left' } },
        el('span', { text: tr('Final score') }), el('span.v', { text: fmt(run.score) }),
        el('span', { text: tr('Deck reached') }), el('span.v', { text: cleared ? tr('All 40') : String(run.level) })),
      el('div.menu', null, button(tr('Play again'), () => newGame()), button(tr('Top 10'), () => scores(run.difficulty, null, title)), button(tr('Title'), title))),
    back: title,
    again: () => endScreen(cleared, r),
  });
}

function victory() {
  mode = 'over';
  run.cleared = true;
  sound.playMusic(VICTORY_MUSIC);
  sfx('win');
  victoryScreen();
}

function victoryScreen() {
  show({
    el: el('div.card', { style: { maxWidth: '40rem', textAlign: 'center' } },
      el('h2', { text: tr('The Mainframe is yours') }),
      el('p', { text: tr('The last firewall folds. Every door, every lift and every robot on the station answers to you now. Somewhere far below, the reactor hums a new tune.') }),
      el('p.sub', { text: tr('Forty decks. One Ghost. Root.') }),
      el('div.menu', null, button(tr('Claim your place'), () => gameOver(true)))),
    back: null,
    again: victoryScreen,
  });
}

// --- the hacking duel --------------------------------------------------------------------------------

function beginHack(target) {
  const d = difficulty(run.difficulty);
  const tier = Math.min(12, target.c.tier);
  const boss = target.boss;
  duel = H.createDuel({
    rows: boss ? 15 : 13,
    seed: (Math.random() * 4294967296) >>> 0,
    time: (cfg.hackTime || d.hackTime) + (boss ? 2 : 0),
    pulse: H.BASE_PULSE * C.pulseMul(run),
    enemyPulse: H.BASE_PULSE * (1 + 0.015 * tier),
    charges: [C.playerCharges(run, world.player.cls), C.enemyCharges(run, target.cls, world.n)],
    aiSkill: clamp(d.aiSkill + tier * 0.015 + (boss ? 0.08 : 0), 0.05, 0.99),
    aiReaction: d.aiReaction.map((v) => v * (1 - tier * 0.025)),
    hostility: [0.2 + world.n * 0.006, 0.2 + world.n * 0.006],
  });
  H.chooseSide(duel, lastSide);
  hk = { target, endT: 0, intro: 0, lastTick: -1 };
  mode = 'hackIn';
  transT = 0;
  sfx('link');
  sound.playMusic(boss ? BOSS_HACK_MUSIC : HACK_MUSIC);
  document.body.classList.add('hacking');
  updateTouch();
}

function hackInput() {
  if (input.pressed('pause')) { /* no pausing mid-duel: the clock is the point */ }
  if (duel.phase === 'select') {
    if (input.nav('left')) { H.chooseSide(duel, 0); sfx('menu'); }
    if (input.nav('right')) { H.chooseSide(duel, 1); sfx('menu'); }
    if (input.pressed('fire') || input.pressed('confirm') || input.pressed('hack')) { lastSide = duel.playerSide; H.startDuel(duel); }
  } else if (duel.phase === 'run') {
    if (input.nav('up')) { duel.cursor = (duel.cursor - 1 + duel.rows) % duel.rows; sfx('menu', { pitch: 1.2 }); }
    if (input.nav('down')) { duel.cursor = (duel.cursor + 1) % duel.rows; sfx('menu', { pitch: 1.2 }); }
    if (input.pressed('fire') || input.pressed('confirm') || input.pressed('hack')) {
      if (!H.fire(duel, duel.playerSide, duel.cursor)) sfx('error');
    }
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'hack' || !duel) return;
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * renderer.W, y = (e.clientY - r.top) / r.height * renderer.H;
  const h = hackView.hit(duel, renderer.W, renderer.H, x, y);
  if (duel.phase === 'select') {
    if (h.side !== duel.playerSide) { H.chooseSide(duel, h.side); sfx('menu'); }
    else { lastSide = duel.playerSide; H.startDuel(duel); }
  } else if (duel.phase === 'run' && h.row >= 0 && h.side === duel.playerSide) {
    duel.cursor = h.row;
    if (!H.fire(duel, duel.playerSide, h.row)) sfx('error');
  }
});

function duelEvents() {
  for (const e of H.drain(duel)) {
    const mine = e.side === duel.playerSide;
    switch (e.type) {
      case 'start': sfx('select'); break;
      case 'fire': sfx('pulse', { pitch: mine ? 1 : 0.75, vol: mine ? 1 : 0.6 }); break;
      case 'arrive': sfx('arrive', { pitch: mine ? 1 : 0.8, vol: 0.6 }); break;
      case 'flip': sfx('flip', { pitch: e.to === duel.playerSide ? 1.2 : 0.7 }); break;
      case 'end': sfx(e.result === 'win' ? 'granted' : 'denied'); break;
    }
  }
  const sec = duel.phase === 'select' ? Math.ceil(duel.clock) : duel.phase === 'run' && duel.timeLeft < 3.5 ? Math.ceil(duel.timeLeft) : -1;
  if (sec !== hk.lastTick) { if (sec > 0) sfx('tick'); hk.lastTick = sec; }
}

function finishHack() {
  const result = duel.result;
  if (result === 'draw') { beginHack(hk.target); return; }
  const out = world.linkResult(hk.target, result === 'win');
  if (out.takeover) toast(tr('You are now {name}', { name: `${DROID[out.takeover].code} ${tr(DROID[out.takeover].name)}` }));
  if (out.ejected) toast(tr('Link failed: host burned out!'));
  if (out.boss === 'layer') toast(tr('Firewall layer breached ({n}/{of}). Bring it down again!', { n: hk.target.wins, of: hk.target.c.wins }), 3000);
  duel = null;
  mode = 'hackOut';
  transT = 0;
  document.body.classList.remove('hacking');
  sound.playMusic(deckMusic(world.L));
  updateTouch();
  updateHud(true);
}

// --- world events -> sound, effects, flow ---------------------------------------------------------------

function worldEvents() {
  const p = world.player;
  for (const e of world.drain()) {
    fx.event(e, pal);
    const near = e.x !== undefined ? clamp(1.15 - Math.hypot(e.x - p.x, e.y - p.y) / 14, 0.1, 1) : 1;
    switch (e.type) {
      case 'shoot':
        if (e.owner === 'p') sfx(e.weapon.splash ? 'plasma' : e.weapon.pierce ? 'rail' : 'shoot', { pitch: e.weapon.dmg > 9 ? 0.8 : 1 });
        else sfx(e.weapon.splash ? 'plasma' : e.weapon.pierce ? 'rail' : 'eshoot', { vol: near * 0.8 });
        break;
      case 'hit': sfx('hit', { vol: near }); break;
      case 'kill': sfx(e.big ? 'bigexplode' : 'explode', { vol: near }); break;
      case 'hurt': sfx('hurt'); break;
      case 'bump': sfx('clank', { vol: 0.7 }); break;
      case 'takeover': sfx('coin'); break;
      case 'hostLost': sfx('explode'); sfx('eject'); break;
      case 'death':
        sfx('death');
        if (world.over) { mode = 'dying'; dyingT = 2.4; }
        else toast(e.lives === 1 ? tr('Ghost destroyed · 1 life left') : tr('Ghost destroyed · {n} lives left', { n: e.lives }), 2600);
        break;
      case 'pad': sfx('recharge', { vol: 0.5 }); break;
      case 'shield': sfx('shield', { vol: 0.6 }); break;
      case 'shieldDown': sfx('shielddown'); toast(tr('FIREWALL DOWN — LINK NOW!'), 2500); break;
      case 'shieldUp': sfx('shield', { pitch: 0.6 }); break;
      case 'bossLayer': sfx('shielddown'); break;
      case 'bossDown': sfx('bigexplode'); setTimeout(() => sfx('win'), 700); toast(e.mega ? tr('THE MAINFRAME FALLS') : tr('{name} destroyed!', { name: tr(DROID[e.cls].name) }), 3000); break;
      case 'summon': sfx('link', { vol: 0.4 }); break;
      case 'bossCharge': sfx('eshoot', { pitch: 0.4 }); break;
      case 'liftOpen': sfx('liftopen'); toast(tr('Lift online — head for the exit'), 2600); break;
      case 'noTarget': sfx('error'); hint(tr('Move next to a robot to link'), 1.5); break;
      case 'bossIntro': sfx('alarm'); toast(`⚠ ${tr(DROID[e.cls].name).toUpperCase()} ⚠`, 3000); break;
      case 'hack': beginHack(e.target); return;
      case 'exit': sfx('lift'); deckDone(); return;
    }
  }
}

let hintText = '', hintT = 0;
function hint(text, secs) { hintText = text; hintT = secs; }

// --- HUD ----------------------------------------------------------------------------------------------------

let hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; const n = document.getElementById(id); if (n) n.textContent = v; } }

function updateHud(force = false) {
  if (!world || world.demo || !run) return;
  if (force) hudCache = {};
  const p = world.player, def = DROID[p.cls];
  setText('hud-deck', tr('DECK {n}', { n: pad(world.n) }));
  setText('hud-deckname', tr(world.L.name));
  const goal = $('#hud-goal');
  const goalText = world.liftOpen ? '▶ ' + tr('LIFT ONLINE') : world.L.boss ? tr('DOWN {name}', { name: tr(DROID[world.L.boss].name).toUpperCase() }) : tr('HOSTILES {n} / {of}', { n: world.remaining, of: world.total });
  setText('hud-goal', goalText);
  goal.classList.toggle('open', world.liftOpen);
  setText('hud-score', fmt(run.score));
  setText('hud-code', def.code);
  setText('hud-class', tr(def.name));
  const f = clamp(p.hp / p.maxHp, 0, 1);
  $('#hud-hp').style.width = (f * 100).toFixed(1) + '%';
  $('#hud-hp').parentElement.classList.toggle('low', f < 0.25);
  setText('hud-hptext', `${Math.ceil(Math.max(0, p.hp))} / ${p.maxHp}${p.cls !== 'ghost' && world.diff.burnout > 0 ? ' · ' + tr('burning') : ''}`);
  setText('hud-weapon', `${tr(weaponOf(def).name)} · ${tr('{n} link charges', { n: C.playerCharges(run, p.cls) })}`);
  const rk = C.rankFor(run.xp);
  setText('hud-xp', fmt(run.xp));
  setText('hud-rank', tr(rk.title));
  setText('hud-str', String(run.strength));
  setText('hud-sta', String(run.stamina));
  setText('hud-lives', String(Math.max(0, run.lives)));
  const boss = world.boss;
  const bb = $('#hud-boss');
  bb.hidden = !(boss && world.bossSeen);
  if (boss && world.bossSeen) {
    setText('hud-bossname', `${boss.c.code} ${tr(boss.c.name).toUpperCase()}`);
    $('#hud-bossfill').style.width = (boss.shield / boss.shieldMax * 100).toFixed(1) + '%';
    bb.classList.toggle('down', boss.shield <= 0);
    setText('hud-bosslayers', boss.shield <= 0 ? tr('FIREWALL DOWN · LINK NOW') : tr('FIREWALL · LAYER {n} OF {of}', { n: boss.wins + 1, of: boss.c.wins }));
  }
  // hint line
  let h = '';
  if (hintT > 0) h = hintText;
  else if (mode === 'play') {
    const link = world.linkTarget();
    if (link) h = `${keyName(settings.keys.hack[0])} · ${tr('LINK WITH {name}', { name: `${link.c.code} ${tr(link.c.name).toUpperCase()}` })}`;
  }
  setText('hud-hint', h);
  if (hudCache.icon !== p.cls + Math.floor(t * 4)) {
    hudCache.icon = p.cls + Math.floor(t * 4);
    const ic = $('#hud-hosticon'), g = ic.getContext('2d');
    g.clearRect(0, 0, ic.width, ic.height);
    drawDroid(g, def, 48, 50, def.shape === 'orb' ? 30 : 34, { t, angle: -Math.PI / 2 + Math.sin(t) * 0.5, player: pal.player, label: true });
  }
  $('.hud-tr').hidden = !settings.minimap;
}

// --- main loop -----------------------------------------------------------------------------------------------

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  t += dt;
  input.update(now);
  if (input.lastDevice !== frame.dev) { frame.dev = input.lastDevice; updateTouch(); }
  hintT = Math.max(0, hintT - dt);
  menuInput();
  fx.update(mode === 'paused' || mode === 'done' ? 0 : dt);

  switch (mode) {
    case 'menu': {
      if (world && world.demo) {
        world.player.inv = 1e9;
        world.update(dt, { move: { x: 0, y: 0 } });
        world.drain();
        demo.t -= dt;
        const rooms = world.deck.rooms;
        if (demo.t <= 0) { demo.room = (demo.room + 1) % rooms.length; demo.t = 7; }
        const rm = rooms[demo.room];
        const k = 1 - Math.exp(-dt * 0.5);
        renderer.cam.x += (rm.cx + 0.5 - renderer.cam.x) * k;
        renderer.cam.y += (rm.cy + 0.5 - renderer.cam.y) * k;
        renderer.draw(world, { t, fx, playerColor: pal.player, demo: true });
      }
      break;
    }
    case 'intro':
      introT -= dt;
      if (introT <= 0 || input.pressed('fire') || input.pressed('confirm') || input.pressed('hack')) {
        closeScreen(); mode = 'play'; input.just.clear(); updateTouch();
      }
      renderer.follow(world, dt);
      renderer.draw(world, { t, fx, playerColor: pal.player });
      break;
    case 'play': playFrame(dt); break;
    case 'paused': case 'done':
      renderer.draw(world, { t, fx, playerColor: pal.player, showMap });
      break;
    case 'dying':
      dyingT -= dt;
      world.update(dt * 0.3, { move: { x: 0, y: 0 } });
      for (const e of world.drain()) fx.event(e, pal);
      renderer.draw(world, { t, fx, playerColor: pal.player });
      if (dyingT <= 0) { C.clearRun(); gameOver(false); }
      break;
    case 'hackIn': {
      transT += dt;
      renderer.draw(world, { t, fx, playerColor: pal.player });
      renderer.glitch(Math.min(1, transT / 0.45), pal.player);
      if (transT > 0.5) { mode = 'hack'; hk.intro = 0; }
      break;
    }
    case 'hack': {
      hk.intro = Math.min(1, hk.intro + dt * 3);
      hackInput();
      H.update(duel, dt);
      duelEvents();
      if (duel.phase === 'end') { hk.endT += dt; if (hk.endT > 1.9) { finishHack(); break; } }
      const target = hk.target;
      hackView.draw(renderer.ctx, renderer.W, renderer.H, duel, {
        t, colors: [pal.player, pal.enemy], accent: pal.accent, intro: hk.intro, endT: hk.endT,
        player: { def: DROID[world.player.cls] }, enemy: { def: target.c },
        title: target.boss ? tr('FIREWALL LAYER {n} / {of}', { n: target.wins + 1, of: target.c.wins }) : tr('LINKING WITH {name}', { name: target.c.code }),
        selectHint: touchWanted() ? tr('Tap a side to choose · tap it again to start') : tr('{keys} choose · {fire} start', { keys: `${keyName(settings.keys.left[0])} ${keyName(settings.keys.right[0])}`, fire: keyName(settings.keys.fire[0]) }),
      });
      break;
    }
    case 'hackOut':
      transT += dt;
      worldEvents();
      if (mode !== 'hackOut') break;
      renderer.follow(world, dt, true);
      renderer.draw(world, { t, fx, playerColor: pal.player });
      renderer.glitch(Math.max(0, 1 - transT / 0.4), pal.player);
      if (transT > 0.4) { mode = 'play'; input.just.clear(); }
      break;
    case 'over': case 'boot':
      if (world) renderer.draw(world, { t, fx, playerColor: pal.player });
      break;
  }
  if (now - hudAt > 80) { hudAt = now; if (['play', 'intro', 'hackOut', 'paused'].includes(mode)) updateHud(); }
  if (now - miniAt > 120 && settings.minimap && world && !world.demo && ['play', 'intro', 'paused'].includes(mode)) {
    miniAt = now;
    renderer.drawMinimap($('#minimap'), world, t, pal.player);
  }
  measure(dt);
}

function playFrame(dt) {
  deckTime += dt;
  if (input.pressed('pause') || input.pressed('confirm')) { pause(); return; }
  if (input.pressed('map')) { showMap = !showMap; sfx('menu'); }
  const p = world.player;
  const move = input.axis();
  let aim = null;
  if (input.aimStick.x || input.aimStick.y) aim = { ...input.aimStick };
  else if (input.mouse.down || (performance.now() - input.mouse.moved < 1500 && input.lastDevice === 'mouse')) {
    const r = canvas.getBoundingClientRect();
    const mx = (input.mouse.x - r.left) / r.width * renderer.W, my = (input.mouse.y - r.top) / r.height * renderer.H;
    const [px, py] = renderer.S ? renderer.S(p.x, p.y) : [renderer.W / 2, renderer.H / 2];
    aim = { x: mx - px, y: my - py };
  }
  const target = settings.autoFire ? world.nearestVisible(p, 9) : null;
  const ctl = {
    move: showMap ? { x: 0, y: 0 } : move,
    fire: !showMap && (input.down('fire') || input.mouse.down || (input.aimStick.x || input.aimStick.y ? true : false) || !!target),
    aim, aimAssist: settings.aimAssist && !aim,
    hack: input.pressed('hack'),
  };
  // fixed sub-steps keep collisions stable at low frame rates
  const steps = Math.ceil(dt / (1 / 90));
  for (let i = 0; i < steps; i++) {
    world.update(dt / steps, i === 0 ? ctl : { ...ctl, hack: false });
    worldEvents();
    if (mode !== 'play') break;
  }
  if (mode === 'hackIn' || mode === 'done') { renderer.draw(world, { t, fx, playerColor: pal.player }); return; }
  renderer.follow(world, dt);
  renderer.draw(world, { t, fx, playerColor: pal.player, link: world.linkTarget(), shielded: world.shieldedInReach(), showMap });
}

function measure(dt) {
  perf.frames++; perf.time += dt;
  if (perf.time < 2) return;
  const avg = perf.time / perf.frames;
  perf.fps = Math.round(1 / avg);
  if (settings.showFps) setText('hud-fps', `${perf.fps} fps · ${Math.round(renderer.quality * 100)}%`);
  if (settings.quality === 'auto' && ['play', 'menu'].includes(mode)) {
    if (avg > 1 / 45 && perf.q > 0.5) { perf.q = Math.max(0.5, perf.q - 0.15); perf.stable = 0; renderer.quality = perf.q; renderer.resize(); }
    else if (avg < 1 / 58) { perf.stable++; if (perf.stable > 5 && perf.q < 1) { perf.q = Math.min(1, perf.q + 0.1); perf.stable = 0; renderer.quality = perf.q; renderer.resize(); } }
  }
  perf.frames = 0; perf.time = 0;
}

// --- boot --------------------------------------------------------------------------------------------------

window.addEventListener('resize', () => { renderer.resize(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (mode === 'play') pause(); sound.muffle(true); }
  else if (mode !== 'paused') sound.muffle(false);
});
window.addEventListener('blur', () => { if (mode === 'play' && !framed) pause(); });
window.addEventListener('contextmenu', (e) => e.preventDefault());

// Debug hook for automated tests and screenshots (only with #debug in the URL).
if (location.hash.includes('debug')) {
  window.droid = {
    get world() { return world; }, get run() { return run; }, get mode() { return mode; }, get duel() { return duel; },
    startRun, startDeck: (n) => { if (!run) run = C.newRun('normal'); startDeck(n); }, beginHack, title, settings: () => settings, applySettings, renderer,
  };
}

setLang(pickLang(settings.lang));
mountFlags((code) => { settings.lang = code; Settings.save(settings); });
onLang(refreshScreen);

async function boot() {
  try { cfg = { ...cfg, ...(await api.config()) }; } catch { /* offline: defaults */ }
  document.title = cfg.title;
  settings = Settings.load(cfg);
  applySettings();
  input.attachTouch($('#touch'));
  input.attachMouse(canvas);
  if (document.fonts && document.fonts.load) { try { await Promise.race([document.fonts.load('900 20px Orbitron'), new Promise((r) => setTimeout(r, 800))]); } catch { /* ignore */ } }
  title();
  requestAnimationFrame((n) => { last = n; frame(n); });
  try { window.focus(); } catch { /* ignore */ }
}
boot();
