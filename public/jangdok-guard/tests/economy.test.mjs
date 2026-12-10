import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand } from '../src/game.js?v=1';
import { ENEMIES, WAVES, CONST, DIFFICULTY } from '../src/data.js?v=1';
import { run, runUntil, quietGame, spawnTest, place, pin } from './helpers.mjs';

test('a chase pays the bounty, scores bounty x 10 and fills the drum', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1);
  const coins = s.coins, earned = s.stats.earned;
  const m = pin(spawnTest(s, 'raccoon', 10));
  m.hp = 1;
  const ev = run(s, 20);
  const ch = ev.find((e) => e.type === 'chased');
  assert.equal(ch.id, m.id);
  assert.equal(ch.bounty, ENEMIES.raccoon.bounty);
  assert.equal(s.coins, coins + ENEMIES.raccoon.bounty);
  assert.equal(s.stats.earned, earned + ENEMIES.raccoon.bounty);
  assert.equal(s.scoreRaw, ENEMIES.raccoon.bounty * 10);
  assert.equal(s.drum.meter, ENEMIES.raccoon.bounty);
  assert.equal(s.stats.chased, 1);
});

// Review round 2 added 20% to the W13 to W16 groups: 1,971 became 2,160 and the expected income 2,641 became 2,830.
test('total normal bounty across the wave table is 2,160', () => {
  let total = 0;
  for (const w of WAVES) for (const [type, count] of w) total += ENEMIES[type].bounty * count;
  assert.equal(total, 2160);
  let bonus = 0;
  for (let n = 1; n <= 15; n++) bonus += CONST.clearBonusBase + CONST.clearBonusPerWave * n;
  assert.equal(bonus, 510);
  assert.equal(DIFFICULTY.normal.coins + total + bonus, 2830);
});

test('clear bonus 10 + 3n is paid per wave tag, with overlapping waves; perfect adds 200', () => {
  const s = createGame({ seed: 6 });
  for (const k of ['B', 'J', 'A', 'D']) place(s, k, 'sling', 3);
  // wave 1 has spawned everything but some mice are still walking: call wave 2 on top
  runUntil(s, (g) => g.wave === 1 && g.countdown > 0 && g.waves[0].alive > 0, 3000);
  assert.ok(applyCommand(s, { type: 'callWave' }).ok);
  const ev = run(s, 60 * 40);
  const clears = ev.filter((e) => e.type === 'waveClear');
  assert.deepEqual(clears.slice(0, 2).map((e) => [e.n, e.bonus, e.perfect]), [[1, 13, true], [2, 16, true]]);
  // wave 1 cleared while wave 2 was still spawning: the bonus followed the wave tag, not the field
  const c1 = clears[0];
  const lastW2Spawn = Math.max(...ev.filter((e) => e.type === 'spawn').map((e) => e.tick));
  assert.ok(lastW2Spawn > c1.tick, `W1 clear at ${c1.tick}, last W2 spawn at ${lastW2Spawn}`);
  // score: bounties x 10 plus 200 per perfect wave
  const bounty = ev.filter((e) => e.type === 'chased').reduce((a, e) => a + e.bounty, 0);
  const perfects = clears.filter((e) => e.perfect).length;
  const before = s.scoreRaw;
  assert.ok(before >= bounty * 10 + perfects * 200 - 1e-9);

  // a wave with a leak is not perfect
  const t = createGame({ seed: 6 });
  t.firstBuild = true;
  const ev2 = run(t, 60 * 40);
  const c = ev2.find((e) => e.type === 'waveClear' && e.n === 1);
  assert.equal(c.perfect, false);
  assert.equal(c.bonus, 13);
});

test('drum: caps at max, lock blocks filling for 2 s, hits ground and air, stuns, boss gets 1 s and a cancel', () => {
  const s = quietGame();
  assert.equal(applyCommand(s, { type: 'drum' }).reason, 'notReady');
  s.drum.meter = 95;
  place(s, 'B', 'sling', 1);
  const r = pin(spawnTest(s, 'raccoon', 10));
  r.hp = 1;
  const ev = run(s, 20);
  assert.equal(s.drum.meter, 100, 'capped at max');
  assert.equal(ev.filter((e) => e.type === 'drumReady').length, 1);

  const m = spawnTest(s, 'mouse', 3);
  m.hp = m.maxHp = 500;
  const c = spawnTest(s, 'crow', { x0: -3, cx: 0, a: 1 });
  c.hp = c.maxHp = 500;
  const b = spawnTest(s, 'boar', 2);
  b.hp = b.maxHp = 5000;
  b.action = 'charge'; b.actionT = 50;
  s.towers[1] = null; // nothing else hits
  assert.ok(applyCommand(s, { type: 'drum' }).ok);
  assert.equal(m.hp, 500 - CONST.drumDmg);
  assert.equal(c.hp, 500 - CONST.drumDmg);
  assert.equal(b.hp, 5000 - CONST.drumDmg, 'ignores armour');
  assert.equal(m.stunT, 120);
  assert.equal(c.stunT, 120);
  assert.equal(b.stunT, 60);
  assert.equal(b.action, 'walk');
  assert.equal(b.actionTimer, ENEMIES.boar.interval * 60);
  assert.equal(s.drum.meter, 0);
  assert.equal(s.drum.lockT, 120);
  assert.equal(s.stats.dmgByKind.drum, 3 * CONST.drumDmg);

  // no filling while locked
  const k = spawnTest(s, 'mouse', 10);
  k.hp = 0.5;
  place(s, 'B', 'sling', 1);
  run(s, 20);
  assert.equal(s.drum.meter, 0, 'locked');
  run(s, 120);
  const k2 = pin(spawnTest(s, 'mouse', 10));
  k2.hp = 0.5;
  run(s, 60);
  assert.equal(s.drum.meter, ENEMIES.mouse.bounty, 'fills again after the lock');
});

test('score: difficulty multiplier, +500 per crock at a win, big boar +3000', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    const s = createGame({ seed: 3, difficulty: d, scenario: { startWave: 16, coins: 0, crocks: 40, drum: 0, builds: [] } });
    // round 2: the big boar has 3,500 HP, so the test yard is a full one
    for (const k of ['B', 'D', 'G', 'H', 'J', 'A', 'C', 'F']) place(s, k, 'sling', 3);
    place(s, 'E', 'gong', 3); place(s, 'I', 'brazier', 3);
    const ev = run(s, 60 * 200);
    assert.equal(s.phase, 'won', d);
    let raw = 0;
    for (const e of ev) if (e.type === 'chased') raw += e.bounty * 10 + (ENEMIES[e.enemyType].score || 0);
    assert.ok(ev.some((e) => e.type === 'chased' && e.enemyType === 'bigboar'), 'big boar chased');
    const leaked = ev.some((e) => e.type === 'leak');
    if (!leaked) raw += 200;
    raw += 500 * s.crocks;
    assert.equal(s.scoreRaw, raw, d);
    assert.equal(s.score, Math.round(raw * DIFFICULTY[d].mult), d);
    const win = ev.find((e) => e.type === 'win');
    assert.equal(win.score, s.score);
  }
});

test('a loss keeps the score earned so far', () => {
  const s = createGame({ seed: 1 });
  place(s, 'B', 'sling', 1);
  run(s, 60 * 600);
  assert.equal(s.phase, 'lost');
  assert.ok(s.score > 0);
  assert.equal(s.score, Math.round(s.scoreRaw));
});

test('a full drum is not spent on an empty yard', () => {
  const s = quietGame();
  s.drum.meter = s.drum.max;
  assert.equal(applyCommand(s, { type: 'drum' }).reason, 'empty');
  assert.equal(s.drum.meter, s.drum.max, 'the meter stays full');
  spawnTest(s, 'mouse', 3);
  assert.ok(applyCommand(s, { type: 'drum' }).ok);
  assert.equal(s.drum.meter, 0);
});
