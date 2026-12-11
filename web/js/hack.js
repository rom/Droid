// The hacking duel: a circuit-routing minigame.
//
// The board has a column of core bits in the middle. Each side has its own
// circuit from its edge ports to the core: plain wires, dead ends, forks
// that feed two or three bits, AND gates that need two pulses at once, OR
// gates, crossings and boosters. A player spends charges to send pulses
// into ports; a pulse that reaches the core claims the bits its circuit
// feeds, while it lasts. Bits keep their colour when no pulse holds them,
// and a bit held by both sides stays as it was. When the clock runs out,
// the side owning more bits wins the link.
//
// Pure logic: no DOM, no canvas, deterministic given the random source.

import { rng as makeRng } from './util.js';

export const TRAVEL = 0.55;          // seconds for a pulse to reach the core
export const BASE_PULSE = 2.8;       // seconds a pulse holds its bits
export const SELECT_TIME = 5;        // seconds to choose a side

export const GADGETS = {
  wire:  { span: 1, name: 'Wire' },
  dead:  { span: 1, name: 'Dead end' },
  boost: { span: 1, name: 'Amplifier' },
  fork:  { span: 2, name: 'Splitter' },
  and:   { span: 2, name: 'AND gate' },
  or:    { span: 2, name: 'OR gate' },
  swap:  { span: 2, name: 'Crossing' },
  fork3: { span: 3, name: 'Triple splitter' },
};

function makeGadget(type, top, r) {
  const g = { type, top, ins: [], outs: [], boost: 1 };
  switch (type) {
    case 'wire': g.ins = [top]; g.outs = [top]; break;
    case 'dead': g.ins = [top]; g.outs = []; break;
    case 'boost': g.ins = [top]; g.outs = [top]; g.boost = 1.6; break;
    case 'fork': g.ins = [top + (r() < 0.5 ? 0 : 1)]; g.outs = [top, top + 1]; break;
    case 'fork3': g.ins = [top + 1]; g.outs = [top, top + 1, top + 2]; break;
    case 'and': g.ins = [top, top + 1]; g.outs = [top + (r() < 0.5 ? 0 : 1)]; break;
    case 'or': g.ins = [top, top + 1]; g.outs = [top + (r() < 0.5 ? 0 : 1)]; break;
    case 'swap': g.ins = [top, top + 1]; g.outs = [top + 1, top]; break;
  }
  return g;
}

/** Output rows of gadget g given a predicate telling which input rows are live. */
export function gadgetOutputs(g, live) {
  switch (g.type) {
    case 'dead': return [];
    case 'wire': case 'boost': case 'fork': case 'fork3': return live(g.ins[0]) ? g.outs : [];
    case 'and': return live(g.ins[0]) && live(g.ins[1]) ? g.outs : [];
    case 'or': return live(g.ins[0]) || live(g.ins[1]) ? g.outs : [];
    case 'swap': return g.outs.filter((_, i) => live(g.ins[i]));
  }
  return [];
}

/** Builds one side's circuit. hostility (0..1) adds dead ends and gates. */
export function generateSide(rows, r, hostility = 0.3) {
  const gadgets = [];
  let top = 0;
  while (top < rows) {
    const left = rows - top;
    const opts = [
      ['wire', 5], ['dead', 0.9 + hostility * 1.6], ['boost', 0.7],
      ['fork', 1.5], ['and', 0.8 + hostility], ['or', 0.9], ['swap', 0.9], ['fork3', 0.45],
    ].filter(([t]) => GADGETS[t].span <= left);
    let total = 0;
    for (const [, w] of opts) total += w;
    let x = r() * total, type = 'wire';
    for (const [t, w] of opts) { x -= w; if (x <= 0) { type = t; break; } }
    gadgets.push(makeGadget(type, top, r));
    top += GADGETS[type].span;
  }
  const port = new Array(rows).fill(-1);   // input row -> gadget index
  gadgets.forEach((g, gi) => g.ins.forEach((row) => { port[row] = gi; }));
  return { gadgets, port };
}

/** Rows of the core a side can reach at all. */
export function reachable(side) {
  const s = new Set();
  for (const g of side.gadgets) for (const o of g.outs) if (g.type !== 'dead') s.add(o);
  return s;
}

/**
 * Creates a duel. opts: { rows, seed, time, pulse, charges: [player, enemy],
 * aiSkill, aiReaction: [min,max], hostility: [left, right] }.
 * The player picks a side during the "select" phase.
 */
export function createDuel(opts) {
  const rows = opts.rows || 13;
  const r = makeRng(opts.seed >>> 0);
  let sides;
  for (let tries = 0; ; tries++) {
    sides = [generateSide(rows, r, opts.hostility ? opts.hostility[0] : 0.3), generateSide(rows, r, opts.hostility ? opts.hostility[1] : 0.3)];
    const a = reachable(sides[0]).size, b = reachable(sides[1]).size;
    if ((a >= rows * 0.5 && b >= rows * 0.5 && Math.abs(a - b) <= 3) || tries > 60) break;
  }
  const center = new Int8Array(rows);
  const order = r.shuffle ? r.shuffle([...Array(rows).keys()]) : [...Array(rows).keys()];
  order.forEach((row, i) => { center[row] = i % 2; });
  return {
    rows, sides, center,
    contested: new Uint8Array(rows),
    flash: new Float32Array(rows),          // time since the bit last flipped (for effects)
    live: [new Float32Array(rows), new Float32Array(rows)],  // seconds left on each input port
    boostOf: [new Float32Array(rows), new Float32Array(rows)],
    pulses: [],
    playerSide: 0,
    phase: 'select',
    clock: SELECT_TIME,
    time: opts.time || 12,
    timeLeft: opts.time || 12,
    pulse: opts.pulse || BASE_PULSE,
    enemyPulse: opts.enemyPulse || BASE_PULSE,
    chargesFor: opts.charges || [5, 5],
    charges: [0, 0],
    cursor: Math.floor(rows / 2),
    aiSkill: opts.aiSkill ?? 0.5,
    aiReaction: opts.aiReaction || [0.7, 1.4],
    aiTimer: 0.6,
    r,
    result: null,
    events: [],
    t: 0,
  };
}

/** Player chooses a side (0 = left, 1 = right) during selection. */
export function chooseSide(duel, side) {
  if (duel.phase !== 'select') return;
  duel.playerSide = side ? 1 : 0;
}

/** Ends selection and starts the clock. */
export function startDuel(duel) {
  if (duel.phase !== 'select') return;
  duel.phase = 'run';
  const p = duel.playerSide;
  duel.charges[p] = duel.chargesFor[0];
  duel.charges[1 - p] = duel.chargesFor[1];
  duel.aiTimer = duel.aiReaction[0] * 0.6;
  duel.events.push({ type: 'start' });
}

const isBusy = (duel, side, row) => duel.live[side][row] > 0 || duel.pulses.some((p) => p.side === side && p.row === row);

/** Can side fire into row now? */
export function canFire(duel, side, row) {
  if (duel.phase !== 'run' || duel.charges[side] <= 0) return false;
  if (row < 0 || row >= duel.rows) return false;
  const gi = duel.sides[side].port[row];
  return gi >= 0 && !isBusy(duel, side, row);
}

/** Sends a pulse into a port. Returns true if fired. */
export function fire(duel, side, row) {
  if (!canFire(duel, side, row)) return false;
  const g = duel.sides[side].gadgets[duel.sides[side].port[row]];
  const base = side === duel.playerSide ? duel.pulse : duel.enemyPulse;
  duel.charges[side]--;
  duel.pulses.push({ side, row, t: 0, dur: base * g.boost });
  duel.events.push({ type: 'fire', side, row });
  return true;
}

/** Rows of the core currently powered by side. */
export function powered(duel, side) {
  const out = new Uint8Array(duel.rows);
  const live = (row) => duel.live[side][row] > 0;
  for (const g of duel.sides[side].gadgets) for (const o of gadgetOutputs(g, live)) out[o] = 1;
  return out;
}

export function count(duel) {
  let a = 0;
  for (const c of duel.center) if (c === 0) a++;
  return [a, duel.rows - a];
}

/** Advances the duel by dt seconds. */
export function update(duel, dt) {
  duel.t += dt;
  for (let i = 0; i < duel.rows; i++) duel.flash[i] += dt;
  if (duel.phase === 'select') {
    duel.clock -= dt;
    if (duel.clock <= 0) startDuel(duel);
    return;
  }
  if (duel.phase !== 'run') return;

  // Pulses travel, then light their port.
  for (let i = duel.pulses.length - 1; i >= 0; i--) {
    const p = duel.pulses[i];
    p.t += dt;
    if (p.t >= TRAVEL) {
      duel.live[p.side][p.row] = p.dur;
      duel.boostOf[p.side][p.row] = p.dur;
      duel.pulses.splice(i, 1);
      duel.events.push({ type: 'arrive', side: p.side, row: p.row });
    }
  }
  for (let s = 0; s < 2; s++)
    for (let r = 0; r < duel.rows; r++)
      if (duel.live[s][r] > 0) {
        duel.live[s][r] -= dt;
        if (duel.live[s][r] <= 0) { duel.live[s][r] = 0; duel.events.push({ type: 'expire', side: s, row: r }); }
      }

  // The core.
  const P = [powered(duel, 0), powered(duel, 1)];
  for (let r = 0; r < duel.rows; r++) {
    const a = P[0][r], b = P[1][r];
    duel.contested[r] = a && b ? 1 : 0;
    const want = a && !b ? 0 : b && !a ? 1 : -1;
    if (want >= 0 && duel.center[r] !== want) {
      duel.center[r] = want;
      duel.flash[r] = 0;
      duel.events.push({ type: 'flip', row: r, to: want });
    }
  }

  // The computer's side.
  aiStep(duel, dt);

  duel.timeLeft -= dt;
  if (duel.timeLeft <= 0) {
    duel.timeLeft = 0;
    duel.phase = 'end';
    const [a, b] = count(duel);
    const mine = duel.playerSide === 0 ? a : b, theirs = duel.rows - mine;
    duel.result = mine > theirs ? 'win' : mine < theirs ? 'lose' : 'draw';
    duel.score = [mine, theirs];
    duel.events.push({ type: 'end', result: duel.result });
  }
}

// --- the computer's hacker -----------------------------------------------------------

/** Value for `side` of firing into `row` now (higher is better). */
export function valueOf(duel, side, row) {
  const sd = duel.sides[side];
  const gi = sd.port[row];
  if (gi < 0) return -1;
  const g = sd.gadgets[gi];
  const other = 1 - side;
  const soon = (s, rr) => duel.live[s][rr] > TRAVEL * 0.5 || duel.pulses.some((p) => p.side === s && p.row === rr);
  const before = new Set(gadgetOutputs(g, (rr) => soon(side, rr)));
  const after = gadgetOutputs(g, (rr) => rr === row || soon(side, rr));
  const opp = powered(duel, other);
  const oppReach = reachable(duel.sides[other]);
  let v = 0;
  for (const o of after) {
    if (before.has(o)) continue;
    const mine = duel.center[o] === side;
    if (!mine && !opp[o]) v += 1;
    else if (!mine && opp[o]) v += 0.15;
    else if (mine && oppReach.has(o) && duel.charges[other] > 0) v += 0.35;
    else v += 0.04;
  }
  if (!after.length && (g.type === 'and')) {
    // half of an AND gate: worth something if the partner can follow
    const partner = g.ins[0] === row ? g.ins[1] : g.ins[0];
    if (duel.charges[side] >= 2 && !isBusy(duel, side, partner)) {
      for (const o of g.outs) v += (duel.center[o] !== side ? 0.45 : 0.1);
    }
  }
  return v;
}

function aiStep(duel, dt) {
  const side = 1 - duel.playerSide;
  duel.aiTimer -= dt;
  if (duel.aiTimer > 0 || duel.charges[side] <= 0) return;
  const [lo, hi] = duel.aiReaction;
  duel.aiTimer = lo + duel.r() * (hi - lo);
  const skill = duel.aiSkill;
  const options = [];
  for (let row = 0; row < duel.rows; row++) if (canFire(duel, side, row)) options.push(row);
  if (!options.length) return;

  // A skilled hacker keeps charges for the end, when claims are final.
  const reserve = Math.round(duel.chargesFor[1] * 0.45 * skill);
  const late = duel.timeLeft < duel.enemyPulse + 1.2;
  if (!late && duel.charges[side] <= reserve && duel.r() < skill) return;

  if (duel.r() < (1 - skill) * 0.4) {
    fire(duel, side, options[Math.floor(duel.r() * options.length)]);
    return;
  }
  let best = -1, bv = 0.2;
  for (const row of options) {
    const v = valueOf(duel, side, row) + duel.r() * (1 - skill) * 0.5;
    if (v > bv) { bv = v; best = row; }
  }
  if (best >= 0) fire(duel, side, best);
}

/** Collects and clears pending events (for sound and effects). */
export function drain(duel) {
  const e = duel.events;
  duel.events = [];
  return e;
}
