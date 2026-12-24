// The 40 decks of the station and the deck generator. Every deck is built
// from its own seed, so a deck looks the same every time it is played.
// Bosses guard decks 10, 20 and 30; the Mainframe waits on deck 40.

import { rng, hash } from './util.js';
import { ENEMY_CLASSES, DROID } from './droids.js';
import { N_ } from './i18n.js';

export const LEVEL_COUNT = 40;

// Tile types.
export const T = { VOID: 0, FLOOR: 1, WALL: 2, BLOCK: 3, HALL: 4 };
export const walkable = (t) => t === T.FLOOR || t === T.HALL;

export const SECTORS = [
  { id: 'cargo', name: N_('Cargo Hold'), floor: 'plates', light: '#ffd28a', hue: 35, music: { scale: 'minor', tempo: 104, flavor: 'pulse' } },
  { id: 'maint', name: N_('Maintenance'), floor: 'grate', light: '#ff9a5a', hue: 20, music: { scale: 'dorian', tempo: 110, flavor: 'grit' } },
  { id: 'hydro', name: N_('Hydroponics'), floor: 'tiles', light: '#8aff9a', hue: 130, music: { scale: 'pentatonic', tempo: 96, flavor: 'airy' } },
  { id: 'reactor', name: N_('Reactor'), floor: 'hazard', light: '#ff6a3a', hue: 10, music: { scale: 'phrygian', tempo: 122, flavor: 'drive' } },
  { id: 'cryo', name: N_('Cryo Vault'), floor: 'frost', light: '#8ae0ff', hue: 195, music: { scale: 'minor', tempo: 92, flavor: 'airy' } },
  { id: 'server', name: N_('Server Farm'), floor: 'circuit', light: '#6a8aff', hue: 225, music: { scale: 'harmonic', tempo: 118, flavor: 'arp' } },
  { id: 'command', name: N_('Command Deck'), floor: 'plates', light: '#e8f0ff', hue: 210, music: { scale: 'dorian', tempo: 112, flavor: 'pulse' } },
  { id: 'core', name: N_('The Core'), floor: 'core', light: '#ff3df2', hue: 300, music: { scale: 'phrygian', tempo: 128, flavor: 'drive' } },
];

const NAMES = [
  N_('Loading Dock'), N_('Freight Lifts'), N_('Container Stacks'), N_('Customs Scanner'), N_('Cargo Spine'),
  N_('Coolant Pumps'), N_('Cable Runs'), N_('Drone Garage'), N_('Scrap Recycler'), N_('Warden\'s Gate'),
  N_('Seed Vault'), N_('Algae Tanks'), N_('Greenhouse Ring'), N_('Irrigation Control'), N_('Biolab'),
  N_('Turbine Hall'), N_('Fuel Rods'), N_('Plasma Conduits'), N_('Containment Ring'), N_('Overseer\'s Crucible'),
  N_('Cold Storage'), N_('Stasis Pods'), N_('Frost Lines'), N_('Cryo Morgue'), N_('Glacier Core'),
  N_('Patch Bay'), N_('Rack Aisles'), N_('Cooling Towers'), N_('Backup Archive'), N_('Archon\'s Datacenter'),
  N_('Officers\' Quarters'), N_('Comms Array'), N_('Navigation'), N_('Tactical Deck'), N_('The Bridge'),
  N_('Core Approach'), N_('Logic Spires'), N_('Memory Banks'), N_('Kernel Space'), N_('The Mainframe'),
];

const BOSS_AT = { 10: 'warden', 20: 'overseer', 30: 'archon', 40: 'mainframe' };

export const LEVELS = NAMES.map((name, i) => {
  const n = i + 1;
  const sector = SECTORS[Math.floor(i / 5)];
  const boss = BOSS_AT[n] || null;
  const maxTier = Math.min(9, 1 + Math.floor(n / 4.4));
  return {
    n, name, sector, boss,
    mega: n === LEVEL_COUNT,
    seed: hash('droid-deck-' + n),
    w: Math.round(44 + n * 0.5), h: Math.round(32 + n * 0.36),
    rooms: Math.min(16, 6 + Math.floor(n / 4)),
    enemies: Math.min(24, Math.round(5 + n * 0.42)),
    maxTier, minTier: Math.max(1, maxTier - 3),
  };
});

export const level = (n) => LEVELS[Math.max(0, Math.min(LEVEL_COUNT - 1, n - 1))];

// --- generator ----------------------------------------------------------------------

/**
 * Builds deck n. Returns { w, h, tiles, rooms, start, lift, lights, pads,
 * spawns, variant } where tiles is a Uint8Array (row-major) and coordinates
 * are tile units (centres at +0.5).
 */
export function generate(n, diff = { enemyCount: 1 }) {
  const L = level(n);
  const r = rng(L.seed);
  const deck = L.boss ? bossDeck(L, r) : roomsDeck(L, r);
  deck.level = L;
  deck.variant = new Uint8Array(deck.w * deck.h);
  for (let i = 0; i < deck.variant.length; i++) deck.variant[i] = Math.floor(r() * 256);
  placeSpawns(deck, L, r, diff);
  return deck;
}

function emptyDeck(w, h) {
  return { w, h, tiles: new Uint8Array(w * h), rooms: [], lights: [], pads: [], spawns: [] };
}

function carveRect(d, x0, y0, w, h, t) {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++)
      if (x > 0 && y > 0 && x < d.w - 1 && y < d.h - 1) {
        const i = y * d.w + x;
        if (t === T.HALL && d.tiles[i] === T.FLOOR) continue;
        d.tiles[i] = t;
      }
}

function carveHall(d, ax, ay, bx, by, horizFirst, width) {
  const hw = (x0, x1, y) => carveRect(d, Math.min(x0, x1), y, Math.abs(x1 - x0) + width, width, T.HALL);
  const vw = (y0, y1, x) => carveRect(d, x, Math.min(y0, y1), width, Math.abs(y1 - y0) + width, T.HALL);
  if (horizFirst) { hw(ax, bx, ay); vw(ay, by, bx); } else { vw(ay, by, ax); hw(ax, bx, by); }
}

function addWalls(d) {
  const { w, h, tiles } = d;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (tiles[y * w + x] !== T.VOID) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (walkable(tiles[ny * w + nx])) { near = true; break; }
        }
      if (near) tiles[y * w + x] = T.WALL;
    }
}

/** Breadth-first distances from (sx,sy) over walkable tiles (-1 = unreachable). */
export function distances(d, sx, sy) {
  const dist = new Int32Array(d.w * d.h).fill(-1);
  const q = new Int32Array(d.w * d.h);
  let qh = 0, qt = 0;
  const s = sy * d.w + sx;
  if (!walkable(d.tiles[s])) return dist;
  dist[s] = 0; q[qt++] = s;
  while (qh < qt) {
    const i = q[qh++];
    const x = i % d.w, y = (i / d.w) | 0;
    const nd = dist[i] + 1;
    if (x > 0 && dist[i - 1] < 0 && walkable(d.tiles[i - 1])) { dist[i - 1] = nd; q[qt++] = i - 1; }
    if (x < d.w - 1 && dist[i + 1] < 0 && walkable(d.tiles[i + 1])) { dist[i + 1] = nd; q[qt++] = i + 1; }
    if (y > 0 && dist[i - d.w] < 0 && walkable(d.tiles[i - d.w])) { dist[i - d.w] = nd; q[qt++] = i - d.w; }
    if (y < d.h - 1 && dist[i + d.w] < 0 && walkable(d.tiles[i + d.w])) { dist[i + d.w] = nd; q[qt++] = i + d.w; }
  }
  return dist;
}

function countReach(d, sx, sy) {
  let c = 0;
  for (const v of distances(d, sx, sy)) if (v >= 0) c++;
  return c;
}

function roomsDeck(L, r) {
  const d = emptyDeck(L.w, L.h);
  const rooms = d.rooms;
  for (let tries = 0; tries < 600 && rooms.length < L.rooms; tries++) {
    const w = r.int(6, 11), h = r.int(5, 8);
    const x = r.int(2, d.w - w - 3), y = r.int(2, d.h - h - 3);
    const clash = rooms.some((o) => x < o.x + o.w + 3 && x + w + 3 > o.x && y < o.y + o.h + 3 && y + h + 3 > o.y);
    if (!clash) rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  for (const rm of rooms) carveRect(d, rm.x, rm.y, rm.w, rm.h, T.FLOOR);
  // Minimum spanning tree over room centres plus a few loops.
  const n = rooms.length;
  const inTree = [0];
  const edges = [];
  const dd = (a, b) => Math.abs(rooms[a].cx - rooms[b].cx) + Math.abs(rooms[a].cy - rooms[b].cy);
  while (inTree.length < n) {
    let best = null;
    for (const a of inTree)
      for (let b = 0; b < n; b++) {
        if (inTree.includes(b)) continue;
        const v = dd(a, b);
        if (!best || v < best[2]) best = [a, b, v];
      }
    inTree.push(best[1]);
    edges.push(best);
  }
  const extra = Math.max(1, Math.floor(n / 4));
  for (let k = 0; k < extra; k++) {
    const a = r.int(0, n - 1);
    let b = -1, bv = 1e9;
    for (let j = 0; j < n; j++) {
      if (j === a || edges.some((e) => (e[0] === a && e[1] === j) || (e[0] === j && e[1] === a))) continue;
      const v = dd(a, j);
      if (v < bv) { bv = v; b = j; }
    }
    if (b >= 0) edges.push([a, b, bv]);
  }
  for (const [a, b] of edges) {
    const A = rooms[a], B = rooms[b];
    carveHall(d, A.cx, A.cy, B.cx, B.cy, r.chance(0.5), r.chance(0.3) ? 3 : 2);
  }
  addWalls(d);

  // Start in a room, the lift in the farthest room.
  const s = rooms[r.int(0, n - 1)];
  d.start = { x: s.cx + 0.5, y: s.cy + 0.5 };
  s.start = true;
  const dist = distances(d, s.cx, s.cy);
  let far = s;
  for (const rm of rooms) if (dist[rm.cy * d.w + rm.cx] > dist[far.cy * d.w + far.cx]) far = rm;
  d.lift = { x: far.cx + 0.5, y: far.cy + 0.5 };
  far.lift = true;

  decorate(d, r);

  // Lights: one or two per room, a few along the halls.
  for (const rm of rooms) {
    d.lights.push({ x: rm.x + rm.w / 2, y: rm.y + rm.h / 2, r: Math.max(rm.w, rm.h) * 0.85, color: L.sector.light, a: 0.85 });
    if (rm.w * rm.h > 60) d.lights.push({ x: rm.x + 1.5 + r() * (rm.w - 3), y: rm.y + 1.5 + r() * (rm.h - 3), r: 4.5, color: L.sector.light, a: 0.5 });
  }
  for (let i = 0; i < d.w * d.h; i += 1) {
    if (d.tiles[i] === T.HALL && r.chance(0.035)) d.lights.push({ x: (i % d.w) + 0.5, y: Math.floor(i / d.w) + 0.5, r: 3.6, color: L.sector.light, a: 0.55 });
  }
  // Recharge pads.
  const padRooms = r.shuffle(rooms.filter((rm) => !rm.start && !rm.lift)).slice(0, 1 + (L.n % 3 === 0 ? 1 : 0) + (L.n > 20 ? 1 : 0));
  for (const rm of padRooms) {
    const p = freeTile(d, r, rm, 1);
    if (p) d.pads.push({ x: p.x + 0.5, y: p.y + 0.5 });
  }
  return d;
}

/** Places blocking machinery along room walls without cutting any path. */
function decorate(d, r) {
  const total = countReach(d, Math.floor(d.start.x), Math.floor(d.start.y));
  let reach = total;
  for (const rm of d.rooms) {
    const want = r.int(1, Math.max(1, Math.floor((rm.w * rm.h) / 16)));
    for (let k = 0; k < want; k++) {
      // a tile touching the room's wall
      const side = r.int(0, 3);
      let x, y;
      if (side === 0) { x = r.int(rm.x, rm.x + rm.w - 1); y = rm.y; }
      else if (side === 1) { x = r.int(rm.x, rm.x + rm.w - 1); y = rm.y + rm.h - 1; }
      else if (side === 2) { x = rm.x; y = r.int(rm.y, rm.y + rm.h - 1); }
      else { x = rm.x + rm.w - 1; y = r.int(rm.y, rm.y + rm.h - 1); }
      const i = y * d.w + x;
      if (d.tiles[i] !== T.FLOOR) continue;
      if (Math.abs(x + 0.5 - d.start.x) + Math.abs(y + 0.5 - d.start.y) < 2) continue;
      if (Math.abs(x + 0.5 - d.lift.x) + Math.abs(y + 0.5 - d.lift.y) < 2) continue;
      // keep hall mouths open
      let hall = false;
      for (const j of [i - 1, i + 1, i - d.w, i + d.w]) if (d.tiles[j] === T.HALL) hall = true;
      if (hall) continue;
      d.tiles[i] = T.BLOCK;
      const now = countReach(d, Math.floor(d.start.x), Math.floor(d.start.y));
      if (now !== reach - 1) d.tiles[i] = T.FLOOR; else reach = now;
    }
  }
}

function freeTile(d, r, rm, margin = 0) {
  for (let k = 0; k < 40; k++) {
    const x = r.int(rm.x + margin, rm.x + rm.w - 1 - margin), y = r.int(rm.y + margin, rm.y + rm.h - 1 - margin);
    if (d.tiles[y * d.w + x] === T.FLOOR) return { x, y };
  }
  return null;
}

function bossDeck(L, r) {
  const d = emptyDeck(L.w, L.h);
  const mega = L.mega;
  const aw = mega ? 26 : 22, ah = mega ? 20 : 16;
  const ax = d.w - aw - 3, ay = Math.floor((d.h - ah) / 2);
  const arena = { x: ax, y: ay, w: aw, h: ah, cx: ax + (aw >> 1), cy: ay + (ah >> 1), arena: true };
  const start = { x: 3, y: Math.floor(d.h / 2) - 3, w: 8, h: 7 };
  start.cx = start.x + 4; start.cy = start.y + 3; start.start = true;
  const north = { x: 6 + r.int(4, 8), y: 3, w: 9, h: 6 };
  const south = { x: 6 + r.int(4, 8), y: d.h - 10, w: 9, h: 6 };
  for (const rm of [north, south]) { rm.cx = rm.x + 4; rm.cy = rm.y + 3; }
  d.rooms.push(start, north, south, arena);
  for (const rm of d.rooms) carveRect(d, rm.x, rm.y, rm.w, rm.h, T.FLOOR);
  carveHall(d, start.cx, start.cy, arena.x + 2, arena.cy, true, 3);
  carveHall(d, start.cx, start.cy, north.cx, north.cy, false, 2);
  carveHall(d, start.cx, start.cy, south.cx, south.cy, false, 2);
  carveHall(d, north.cx, north.cy, arena.cx, arena.y + 1, true, 2);
  carveHall(d, south.cx, south.cy, arena.cx, arena.y + arena.h - 2, true, 2);
  // Pillars, symmetric about the arena centre.
  const px = [0.25, 0.75], py = [0.28, 0.72];
  for (const fx of px) for (const fy of py) {
    const x = Math.round(ax + aw * fx), y = Math.round(ay + ah * fy);
    carveRect(d, x - 1, y - 1, 2, 2, T.BLOCK);
  }
  addWalls(d);
  d.start = { x: start.cx + 0.5, y: start.cy + 0.5 };
  d.lift = { x: arena.cx + 0.5, y: arena.cy + 0.5 };
  arena.lift = true;
  d.arena = arena;
  d.lights.push({ x: arena.cx + 0.5, y: arena.cy + 0.5, r: aw * 0.75, color: L.sector.light, a: 0.95 });
  for (const fx of [0.12, 0.88]) for (const fy of [0.15, 0.85])
    d.lights.push({ x: ax + aw * fx, y: ay + ah * fy, r: 6, color: '#ff4060', a: 0.6 });
  for (const rm of [start, north, south]) d.lights.push({ x: rm.cx + 0.5, y: rm.cy + 0.5, r: 7, color: L.sector.light, a: 0.8 });
  d.pads.push({ x: start.x + 1.5, y: start.y + 1.5 });
  if (mega) d.pads.push({ x: north.cx + 0.5, y: north.cy + 0.5 }, { x: south.cx + 0.5, y: south.cy + 0.5 });
  return d;
}

function placeSpawns(d, L, r, diff) {
  const startTile = { x: Math.floor(d.start.x), y: Math.floor(d.start.y) };
  const dist = distances(d, startTile.x, startTile.y);
  const classes = ENEMY_CLASSES.filter((c) => c.tier >= L.minTier && c.tier <= L.maxTier);
  const pickClass = () => r.weighted(classes, (c) => 1 + (c.tier - L.minTier) * 0.6 + (c.tier === L.maxTier ? -0.4 : 0));
  const taken = new Set();
  const spot = (rooms, minDist) => {
    for (let k = 0; k < 80; k++) {
      const rm = r.pick(rooms);
      const p = freeTile(d, r, rm, 0);
      if (!p) continue;
      const i = p.y * d.w + p.x;
      if (taken.has(i) || dist[i] < minDist) continue;
      taken.add(i);
      return { x: p.x + 0.5, y: p.y + 0.5, room: d.rooms.indexOf(rm) };
    }
    return null;
  };
  if (L.boss) {
    d.spawns.push({ cls: L.boss, x: d.arena.cx + 0.5 + 3, y: d.arena.cy + 0.5, room: d.rooms.indexOf(d.arena), boss: true });
    const esc = Math.round((2 + L.n / 10) * diff.enemyCount);
    const side = d.rooms.filter((rm) => !rm.start && !rm.arena);
    for (let k = 0; k < esc; k++) {
      const p = spot(side, 6);
      if (p) d.spawns.push({ cls: pickClass().id, ...p });
    }
    return;
  }
  const count = Math.max(3, Math.round(L.enemies * diff.enemyCount));
  const rooms = d.rooms.filter((rm) => !rm.start);
  for (let k = 0; k < count; k++) {
    const p = spot(rooms, 7);
    if (p) d.spawns.push({ cls: pickClass().id, ...p });
  }
  // Every deck from 3 on has at least one robot of its top tier.
  if (L.n >= 3 && !d.spawns.some((s) => DROID[s.cls].tier === L.maxTier)) {
    const top = classes.filter((c) => c.tier === L.maxTier);
    if (top.length && d.spawns.length) d.spawns[0].cls = r.pick(top).id;
  }
}
