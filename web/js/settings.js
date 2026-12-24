// Settings: difficulties, colour themes, key bindings and the player's
// preferences, kept in localStorage. Pure data plus load/save; no DOM.

import { validHex } from './util.js';
import { t, N_ } from './i18n.js';

export const DIFFICULTIES = [
  { id: 'supereasy', name: N_('Super Easy'), blurb: N_('A gentle walk through the decks. Weak guards, slow hackers.'),
    lives: 5, enemyHp: 0.6, enemyDmg: 0.4, enemyFire: 0.45, accuracy: 0.35, enemyCount: 0.7, enemySpeed: 0.8,
    aiSkill: 0.12, aiReaction: [1.5, 2.6], hackTime: 16, playerCharges: 2, enemyCharges: -1, scoreMul: 0.5, burnout: 0, regen: 2.5 },
  { id: 'easy', name: N_('Easy'), blurb: N_('Room to learn the circuits. Forgiving fire fights.'),
    lives: 4, enemyHp: 0.8, enemyDmg: 0.65, enemyFire: 0.65, accuracy: 0.5, enemyCount: 0.85, enemySpeed: 0.9,
    aiSkill: 0.32, aiReaction: [1.1, 2.0], hackTime: 14, playerCharges: 1, enemyCharges: 0, scoreMul: 0.75, burnout: 0, regen: 1.2 },
  { id: 'normal', name: N_('Normal'), blurb: N_('The intended experience. Hosts slowly burn out.'),
    lives: 3, enemyHp: 1, enemyDmg: 1, enemyFire: 1, accuracy: 0.68, enemyCount: 1, enemySpeed: 1,
    aiSkill: 0.55, aiReaction: [0.75, 1.45], hackTime: 12, playerCharges: 0, enemyCharges: 0, scoreMul: 1, burnout: 0.35, regen: 0 },
  { id: 'hard', name: N_('Hard'), blurb: N_('Sharper aim, sharper hackers, bigger patrols.'),
    lives: 3, enemyHp: 1.25, enemyDmg: 1.25, enemyFire: 1.2, accuracy: 0.8, enemyCount: 1.15, enemySpeed: 1.08,
    aiSkill: 0.72, aiReaction: [0.5, 1.05], hackTime: 11, playerCharges: 0, enemyCharges: 1, scoreMul: 1.5, burnout: 0.55, regen: 0 },
  { id: 'superhard', name: N_('Super Hard'), blurb: N_('For veterans. Every duel is a knife fight.'),
    lives: 2, enemyHp: 1.5, enemyDmg: 1.5, enemyFire: 1.4, accuracy: 0.88, enemyCount: 1.3, enemySpeed: 1.15,
    aiSkill: 0.86, aiReaction: [0.35, 0.75], hackTime: 10, playerCharges: 0, enemyCharges: 1, scoreMul: 2, burnout: 0.75, regen: 0 },
  { id: 'insane', name: N_('Insane'), blurb: N_('One life. The station knows you are here.'),
    lives: 1, enemyHp: 1.8, enemyDmg: 1.8, enemyFire: 1.6, accuracy: 0.95, enemyCount: 1.45, enemySpeed: 1.22,
    aiSkill: 0.96, aiReaction: [0.25, 0.55], hackTime: 9, playerCharges: -1, enemyCharges: 2, scoreMul: 3, burnout: 1, regen: 0 },
];
export const difficulty = (id) => DIFFICULTIES.find((d) => d.id === id) || DIFFICULTIES[2];

// Colour themes. The UI uses them through CSS variables, the renderer
// through this table. "player" and "enemy" are the default circuit colours.
export const THEMES = {
  neon: { name: N_('Neon'),
    bg: '#04050d', floor: '#1a2134', floor2: '#141a2b', wall: '#252d4a', wallTop: '#36406a', trim: '#26e7ff',
    accent: '#26e7ff', accent2: '#ff3df2', text: '#e8f6ff', ambient: '#3c4466', player: '#3df2ff', enemy: '#ff3d7a' },
  amber: { name: N_('Amber terminal'),
    bg: '#0a0602', floor: '#261b0e', floor2: '#1e150a', wall: '#3a2a14', wallTop: '#5a421f', trim: '#ffb000',
    accent: '#ffb000', accent2: '#ff5a1f', text: '#ffe2b0', ambient: '#4c3a22', player: '#ffcc33', enemy: '#ff4a1f' },
  matrix: { name: N_('Matrix'),
    bg: '#010603', floor: '#0c1c12', floor2: '#08150d', wall: '#12321d', wallTop: '#1c4c2b', trim: '#39ff6a',
    accent: '#39ff6a', accent2: '#b6ff3a', text: '#d4ffe0', ambient: '#22442c', player: '#39ff6a', enemy: '#ff3a5c' },
  synthwave: { name: N_('Synthwave'),
    bg: '#12021e', floor: '#24123c', floor2: '#1c0e30', wall: '#3a1a5a', wallTop: '#57267f', trim: '#ff4fd8',
    accent: '#ff4fd8', accent2: '#ffb84f', text: '#ffe8fb', ambient: '#4c2c66', player: '#4ff0ff', enemy: '#ff4f7b' },
  ice: { name: N_('Ice'),
    bg: '#020a12', floor: '#16304a', floor2: '#11263a', wall: '#1e4058', wallTop: '#2e6186', trim: '#9ef0ff',
    accent: '#9ef0ff', accent2: '#ffffff', text: '#eafcff', ambient: '#3c5e76', player: '#9ef0ff', enemy: '#ff6f96' },
  crimson: { name: N_('Crimson alert'),
    bg: '#0c0204', floor: '#2b1116', floor2: '#230d11', wall: '#44141c', wallTop: '#671e2b', trim: '#ff2a4a',
    accent: '#ff2a4a', accent2: '#ffb020', text: '#ffe6ea', ambient: '#52282e', player: '#ffd040', enemy: '#ff2a4a' },
  mono: { name: N_('Monochrome'),
    bg: '#050505', floor: '#1d1d1d', floor2: '#171717', wall: '#2e2e2e', wallTop: '#474747', trim: '#e6e6e6',
    accent: '#ffffff', accent2: '#a0a0a0', text: '#f4f4f4', ambient: '#464646', player: '#ffffff', enemy: '#ff5050' },
};

// Actions a player can bind keys to. Two keys per action.
export const ACTIONS = [
  { id: 'up', name: N_('Move up') },
  { id: 'down', name: N_('Move down') },
  { id: 'left', name: N_('Move left') },
  { id: 'right', name: N_('Move right') },
  { id: 'fire', name: N_('Fire') },
  { id: 'hack', name: N_('Hack / link') },
  { id: 'map', name: N_('Deck map') },
  { id: 'pause', name: N_('Pause') },
  { id: 'confirm', name: N_('Confirm') },
  { id: 'back', name: N_('Back') },
];
export const DEFAULT_KEYS = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  fire: ['Space', 'KeyJ'],
  hack: ['KeyE', 'KeyK'],
  map: ['KeyM', 'Tab'],
  pause: ['KeyP', 'Escape'],
  confirm: ['Enter', 'NumpadEnter'],
  back: ['Backspace', 'Escape'],
};
export const PRESETS = {
  default: { name: N_('Arrows + WASD'), keys: DEFAULT_KEYS },
  lefty: { name: N_('Left-handed (IJKL)'), keys: {
    up: ['KeyI', 'ArrowUp'], down: ['KeyK', 'ArrowDown'], left: ['KeyJ', 'ArrowLeft'], right: ['KeyL', 'ArrowRight'],
    fire: ['KeyF', 'Space'], hack: ['KeyD', 'KeyE'], map: ['KeyM', 'Tab'], pause: ['KeyP', 'Escape'],
    confirm: ['Enter', 'NumpadEnter'], back: ['Backspace', 'Escape'] } },
  arcade: { name: N_('Arcade (Z/X)'), keys: {
    up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
    fire: ['KeyZ', 'Space'], hack: ['KeyX', 'KeyE'], map: ['KeyC', 'Tab'], pause: ['Enter', 'Escape'],
    confirm: ['Enter', 'KeyZ'], back: ['Backspace', 'Escape'] } },
};

export const DEFAULTS = {
  version: 1,
  name: '',
  lang: '',             // '' = follow the browser, en, sv
  difficulty: 'normal',
  theme: 'neon',
  playerColor: '',      // '' = theme default
  enemyColor: '',
  music: true,
  sfx: true,
  masterVolume: 0.8,
  musicVolume: 0.55,
  sfxVolume: 0.8,
  bloom: true,
  lighting: true,
  crt: false,
  shake: true,
  particles: 'high',    // high, medium, low
  quality: 'auto',      // auto, high, medium, low (render resolution)
  reduceMotion: false,
  showFps: false,
  touch: 'auto',        // auto, on, off
  minimap: true,
  aimAssist: true,
  autoFire: false,
  uiScale: 1,
  keys: DEFAULT_KEYS,
};

const KEY = 'droid.settings.v1';

function storage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/** Load settings, merging defaults and server defaults; invalid values are dropped. */
export function load(serverDefaults = {}) {
  const base = { ...DEFAULTS, keys: cloneKeys(DEFAULTS.keys) };
  if (serverDefaults.defaultDifficulty) base.difficulty = serverDefaults.defaultDifficulty;
  if (serverDefaults.theme && THEMES[serverDefaults.theme]) base.theme = serverDefaults.theme;
  if (typeof serverDefaults.music === 'boolean') base.music = serverDefaults.music;
  if (typeof serverDefaults.sfx === 'boolean') base.sfx = serverDefaults.sfx;
  if (serverDefaults.touchControls) base.touch = serverDefaults.touchControls;
  try {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) base.reduceMotion = true;
  } catch { /* ignore */ }
  let saved = null;
  try { saved = JSON.parse(storage()?.getItem(KEY) || 'null'); } catch { saved = null; }
  return sanitize(saved ? { ...base, ...saved, keys: { ...base.keys, ...(saved.keys || {}) } } : base);
}

export function save(s) {
  try { storage()?.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

export function cloneKeys(k) {
  const out = {};
  for (const a of ACTIONS) out[a.id] = [...(k[a.id] || DEFAULT_KEYS[a.id])].slice(0, 2);
  return out;
}

export function sanitize(s) {
  const d = DEFAULTS;
  const out = { ...s };
  if (!DIFFICULTIES.some((x) => x.id === out.difficulty)) out.difficulty = 'normal';
  if (!THEMES[out.theme]) out.theme = d.theme;
  if (out.playerColor && !validHex(out.playerColor)) out.playerColor = '';
  if (out.enemyColor && !validHex(out.enemyColor)) out.enemyColor = '';
  for (const k of ['music', 'sfx', 'bloom', 'lighting', 'crt', 'shake', 'reduceMotion', 'showFps', 'minimap', 'aimAssist', 'autoFire']) {
    if (typeof out[k] !== 'boolean') out[k] = d[k];
  }
  for (const k of ['masterVolume', 'musicVolume', 'sfxVolume']) {
    const v = Number(out[k]);
    out[k] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d[k];
  }
  const sc = Number(out.uiScale);
  out.uiScale = Number.isFinite(sc) ? Math.min(1.6, Math.max(0.7, sc)) : 1;
  if (!['high', 'medium', 'low'].includes(out.particles)) out.particles = d.particles;
  if (!['auto', 'high', 'medium', 'low'].includes(out.quality)) out.quality = d.quality;
  if (!['auto', 'on', 'off'].includes(out.touch)) out.touch = d.touch;
  if (!['en', 'sv'].includes(out.lang)) out.lang = '';
  out.name = typeof out.name === 'string' ? out.name.slice(0, 24) : '';
  const keys = {};
  for (const a of ACTIONS) {
    const v = out.keys && Array.isArray(out.keys[a.id]) ? out.keys[a.id].filter((c) => typeof c === 'string' && c.length < 32) : [];
    keys[a.id] = v.length ? v.slice(0, 2) : [...DEFAULT_KEYS[a.id]];
  }
  out.keys = keys;
  out.version = 1;
  return out;
}

/** The colours in effect: theme plus the player's own circuit colours. */
export function palette(s) {
  const th = THEMES[s.theme] || THEMES.neon;
  return { ...th, player: s.playerColor || th.player, enemy: s.enemyColor || th.enemy };
}

/** A readable name for a KeyboardEvent.code. */
export function keyName(code) {
  if (!code) return '—';
  const named = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: t('Space'), Enter: 'Enter',
    NumpadEnter: 'Num Enter', Escape: 'Esc', Backspace: t('Bksp'), Tab: 'Tab', ShiftLeft: t('L-Shift'),
    ShiftRight: t('R-Shift'), ControlLeft: t('L-Ctrl'), ControlRight: t('R-Ctrl'), AltLeft: t('L-Alt'), AltRight: t('R-Alt'),
    Slash: '/', Period: '.', Comma: ',', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
    Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\',
  };
  if (named[code]) return named[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(\w+)$/.exec(code);
  if (m) return 'Num ' + m[1];
  return code;
}
