// The campaign: a run through the 40 decks, the player's growing stats
// (XP, strength, stamina), scoring, ranks and the saved run.

import { DROID } from './droids.js';
import { difficulty } from './settings.js';
import { N_ } from './i18n.js';

export const LEVELS = 40;

export const RANKS = [
  N_('Script Kiddie'), N_('Lurker'), N_('Packet Sniffer'), N_('Phreaker'), N_('Cracker'), N_('Exploit Writer'), N_('Shell Ghost'),
  N_('Sysop'), N_('Netrunner'), N_('Black Hat'), N_('Kernel Hacker'), N_('Superuser'), N_('Root'),
];

/** Rank from XP: thresholds grow quadratically. */
export function rankFor(xp) {
  let i = 0;
  while (i < RANKS.length - 1 && xp >= rankXp(i + 1)) i++;
  const next = i < RANKS.length - 1 ? rankXp(i + 1) : null;
  return { index: i, title: RANKS[i], next, base: rankXp(i) };
}
export const rankXp = (i) => Math.round(220 * i * i + 280 * i);

export function newRun(diffId, startLevel = 1, livesOverride = 0) {
  const d = difficulty(diffId);
  return {
    v: 1,
    difficulty: d.id,
    level: startLevel,
    startLevel,
    score: 0,
    xp: 0,
    strength: 0,
    stamina: 0,
    lives: livesOverride > 0 ? livesOverride : d.lives,
    takeovers: 0,
    kills: 0,
    host: 'ghost',
    hostHp: 1,      // fraction of the host's maximum
    token: '',
    started: Date.now(),
    cleared: false,
  };
}

// --- what the stats do ---------------------------------------------------------------

export const damageMul = (run) => 1 + 0.06 * run.strength;
export const pulseMul = (run) => 1 + 0.025 * run.strength;
export const hpMul = (run) => 1 + 0.04 * run.stamina;
export const ghostHp = (run) => DROID.ghost.hp + 5 * run.stamina;
export const regenRate = (run) => 0.12 * run.stamina + difficulty(run.difficulty).regen;
export const bonusCharges = (run) => Math.floor(run.stamina / 5) + Math.floor(rankFor(run.xp).index / 4);
export const speedMul = (run) => 1 + 0.006 * run.strength;

/** Maximum energy of the body the player is in. */
export function maxHp(run, cls) {
  const c = DROID[cls] || DROID.ghost;
  return c.id === 'ghost' ? ghostHp(run) : Math.round(c.hp * hpMul(run));
}

/** Hacking charges the player brings to a duel. */
export function playerCharges(run, cls) {
  const c = DROID[cls] || DROID.ghost;
  return Math.max(2, c.charges + bonusCharges(run) + difficulty(run.difficulty).playerCharges);
}

/** Charges an enemy brings, by its class, the deck and the difficulty. */
export function enemyCharges(run, cls, deck) {
  const c = DROID[cls];
  return Math.max(2, c.charges + difficulty(run.difficulty).enemyCharges + Math.floor(deck / 16));
}

// --- scoring ---------------------------------------------------------------------------

export const points = {
  kill: (tier) => 40 * Math.max(1, tier),
  takeover: (tier) => 110 * Math.max(1, tier),
  boss: (b) => 6000 * b,
  deck: (n) => 500 + 150 * n,
  time: (secs, n) => Math.max(0, Math.round((60 + n * 4 - secs) * 10)),
};

export function addScore(run, base) {
  const gained = Math.round(base * difficulty(run.difficulty).scoreMul);
  run.score += gained;
  return gained;
}

/**
 * Applies the end of a won deck: XP, +1 strength, +1 stamina and bonuses.
 * stats: { kills: [tiers], takeovers: [tiers], secs, boss }
 */
export function completeDeck(run, n, stats) {
  const before = rankFor(run.xp).index;
  const xp = 100 + 25 * n
    + stats.kills.reduce((a, t) => a + 5 * t, 0)
    + stats.takeovers.reduce((a, t) => a + 15 * t, 0)
    + (stats.boss ? 400 * stats.boss : 0);
  run.xp += xp;
  run.strength += 1;
  run.stamina += 1;
  const deckBonus = addScore(run, points.deck(n));
  const timeBonus = addScore(run, points.time(stats.secs, n));
  const after = rankFor(run.xp).index;
  return { xp, deckBonus, timeBonus, strength: 1, stamina: 1, rankUp: after > before ? rankFor(run.xp).title : null };
}

// --- saved run -----------------------------------------------------------------------------

const KEY = 'droid.run.v1';
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function saveRun(run) {
  try { store()?.setItem(KEY, JSON.stringify(run)); } catch { /* ignore */ }
}
export function loadRun() {
  try {
    const r = JSON.parse(store()?.getItem(KEY) || 'null');
    if (!r || r.v !== 1 || typeof r.level !== 'number' || r.level < 1 || r.level > LEVELS) return null;
    if (!DROID[r.host]) r.host = 'ghost';
    return r;
  } catch { return null; }
}
export function clearRun() {
  try { store()?.removeItem(KEY); } catch { /* ignore */ }
}
