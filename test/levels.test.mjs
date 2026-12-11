// Level generation: 40 decks, bosses every ten decks, every deck playable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL_COUNT, LEVELS, generate, distances, walkable } from '../web/js/levels.js';
import { DIFFICULTIES } from '../web/js/settings.js';
import { DROID } from '../web/js/droids.js';

test('there are at least 40 decks', () => {
  assert.ok(LEVEL_COUNT >= 40);
  assert.equal(LEVELS.length, LEVEL_COUNT);
  assert.equal(new Set(LEVELS.map((l) => l.name)).size, LEVEL_COUNT, 'deck names are unique');
});

test('bosses every ten decks and a megaboss at 40', () => {
  for (const L of LEVELS) {
    if (L.n % 10 === 0) {
      assert.ok(L.boss, `deck ${L.n} has a boss`);
      assert.ok(DROID[L.boss], `boss ${L.boss} is a known droid`);
    } else assert.ok(!L.boss, `deck ${L.n} has no boss`);
  }
  assert.ok(LEVELS[39].mega, 'deck 40 is the megaboss');
  assert.equal(LEVELS.filter((l) => l.mega).length, 1);
});

for (const diff of [DIFFICULTIES[0], DIFFICULTIES[DIFFICULTIES.length - 1]]) {
  test(`every deck is connected and playable (${diff.id})`, () => {
    for (let n = 1; n <= LEVEL_COUNT; n++) {
      const d = generate(n, diff);
      const at = (p) => d.tiles[Math.floor(p.y) * d.w + Math.floor(p.x)];
      assert.ok(walkable(at(d.start)), `deck ${n}: start is walkable`);
      assert.ok(walkable(at(d.lift)), `deck ${n}: lift is walkable`);
      const dist = distances(d, Math.floor(d.start.x), Math.floor(d.start.y));
      const reach = (p) => dist[Math.floor(p.y) * d.w + Math.floor(p.x)];
      assert.ok(reach(d.lift) >= 0, `deck ${n}: lift reachable`);
      assert.ok(d.spawns.length >= 1, `deck ${n}: has robots`);
      for (const s of d.spawns) assert.ok(reach(s) >= 0, `deck ${n}: spawn ${s.cls} reachable`);
      if (d.level.boss) assert.ok(d.spawns.some((s) => s.cls === d.level.boss), `deck ${n}: boss spawned`);
    }
  });
}

test('generation is deterministic', () => {
  const a = generate(7, DIFFICULTIES[2]), b = generate(7, DIFFICULTIES[2]);
  assert.deepEqual(a.tiles, b.tiles);
  assert.deepEqual(a.spawns, b.spawns);
});
