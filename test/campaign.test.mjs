// Run progression: XP, strength and stamina grow with every deck won.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../web/js/campaign.js';
import { DIFFICULTIES } from '../web/js/settings.js';
import { LEVEL_COUNT } from '../web/js/levels.js';

test('campaign and level tables agree', () => assert.equal(C.LEVELS, LEVEL_COUNT));

test('winning a deck raises XP, strength and stamina', () => {
  const run = C.newRun('normal');
  for (let n = 1; n <= 5; n++) {
    const xp = run.xp, str = run.strength, sta = run.stamina, score = run.score;
    const g = C.completeDeck(run, n, { kills: [1, 2], takeovers: [3], secs: 90, boss: 0 });
    assert.ok(run.xp > xp && g.xp > 0);
    assert.equal(run.strength, str + 1);
    assert.equal(run.stamina, sta + 1);
    assert.ok(run.score > score);
  }
});

test('stats make the player stronger', () => {
  const a = C.newRun('normal'), b = C.newRun('normal');
  b.strength = 10; b.stamina = 10;
  assert.ok(C.damageMul(b) > C.damageMul(a));
  assert.ok(C.ghostHp(b) > C.ghostHp(a));
});

test('every difficulty starts a valid run', () => {
  for (const d of DIFFICULTIES) {
    const run = C.newRun(d.id);
    assert.equal(run.difficulty, d.id);
    assert.ok(run.lives >= 1);
  }
  assert.deepEqual(DIFFICULTIES.map((d) => d.id), ['supereasy', 'easy', 'normal', 'hard', 'superhard', 'insane']);
});

test('ranks rise with XP', () => {
  assert.equal(C.rankFor(0).index, 0);
  assert.ok(C.rankFor(1e7).index > 0);
});
