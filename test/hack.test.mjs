// The circuit-routing duel.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../web/js/hack.js';

const run = (duel, secs, step = 1 / 60, each) => { for (let t = 0; t < secs && !duel.result; t += step) { each && each(duel); H.update(duel, step); } };

test('an odd number of core bits means no ties on an idle board', () => {
  const d = H.createDuel({ seed: 1 });
  assert.equal(d.rows % 2, 1);
  const [a, b] = H.count(d);
  assert.equal(a + b, d.rows);
  assert.notEqual(a, b);
});

test('selection times out into the running phase', () => {
  const d = H.createDuel({ seed: 2 });
  assert.equal(d.phase, 'select');
  H.update(d, H.SELECT_TIME + 0.01);
  assert.equal(d.phase, 'run');
  assert.ok(d.charges[0] > 0 && d.charges[1] > 0);
});

test('firing spends a charge and blocks the port while busy', () => {
  const d = H.createDuel({ seed: 3, aiSkill: 0 , aiReaction: [99, 99] });
  H.startDuel(d);
  const row = d.sides[0].port.findIndex((g) => g >= 0);
  const before = d.charges[0];
  assert.ok(H.fire(d, 0, row));
  assert.equal(d.charges[0], before - 1);
  assert.equal(H.fire(d, 0, row), false, 'port busy');
});

test('a duel always ends with a result', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const d = H.createDuel({ seed, time: 8, aiSkill: 0.6 });
    H.chooseSide(d, seed % 2);
    run(d, 30);
    assert.ok(['win', 'lose', 'draw'].includes(d.result), `seed ${seed}: ${d.result}`);
  }
});

test('an active player beats an idle opponent', () => {
  let wins = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const d = H.createDuel({ seed, time: 10, aiSkill: 0, aiReaction: [999, 999], charges: [8, 0] });
    H.startDuel(d);
    run(d, 30, 1 / 60, (x) => {
      const p = x.playerSide;
      for (let r = 0; r < x.rows; r++) if (H.canFire(x, p, r)) { H.fire(x, p, r); break; }
    });
    if (d.result === 'win') wins++;
  }
  assert.ok(wins >= 16, `won ${wins}/20`);
});
