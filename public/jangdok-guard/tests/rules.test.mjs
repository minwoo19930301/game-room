import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, applyCommand, drainEvents, sellValue, PATH_LEN, PATH_SEGMENTS, pathPoint, towerStats, upgradeCost } from '../src/game.js?v=1';
import { MAP, TOWERS, DIFFICULTY, WAVES, ENEMIES, CONST } from '../src/data.js?v=1';
import { run, runUntil, quietGame, spawnTest, place, pin } from './helpers.mjs';

function distToPath(x, z) {
  let best = Infinity;
  for (const g of PATH_SEGMENTS) {
    const dx = g.bx - g.ax, dz = g.bz - g.az;
    let t = ((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz);
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(x - g.ax - t * dx, z - g.az - t * dz));
  }
  return best;
}

test('path length is 19.5 and pathPoint follows the waypoints', () => {
  assert.ok(Math.abs(PATH_LEN - 19.5) < 1e-9);
  assert.equal(MAP.pathLength, 19.5);
  const p = pathPoint(2.5);
  assert.ok(Math.abs(p.x - -3) < 1e-9 && Math.abs(p.z - -2) < 1e-9);
  const end = pathPoint(19.5);
  assert.ok(Math.abs(end.x - 4.2) < 1e-9 && Math.abs(end.z - 1.8) < 1e-9);
});

test('mats clear the path edge by 0.19 and the walls by 0.05; scenery clears mats and path', () => {
  const R = MAP.matRadius, half = MAP.pathWidth / 2;
  assert.equal(MAP.mats.length, 10);
  for (const m of MAP.mats) {
    assert.ok(distToPath(m.x, m.z) - half - R >= 0.19 - 1e-9, `mat ${m.key} path`);
    assert.ok(m.z - R - MAP.backWall.innerZ >= 0.05, `mat ${m.key} back wall`);
    assert.ok(m.x - R - MAP.leftWall.innerX >= 0.05, `mat ${m.key} left wall`);
    assert.ok(MAP.slab.z1 - (m.z + R) >= 0.05 && MAP.slab.x1 - (m.x + R) >= 0.05, `mat ${m.key} slab edge`);
  }
  for (const p of MAP.scenery) {
    assert.ok(distToPath(p.x, p.z) - half - p.r > 0.2, `${p.kind} path`);
    // props sit inside the yard: clear of the left wall's inner face, the back wall and the slab edges by 0.15
    assert.ok(p.x - p.r - MAP.leftWall.innerX >= 0.15 && p.z - p.r - MAP.backWall.innerZ >= 0.15, `${p.kind} walls`);
    assert.ok(MAP.slab.x1 - (p.x + p.r) >= 0.15 && MAP.slab.z1 - (p.z + p.r) >= 0.15, `${p.kind} slab edge`);
    for (const m of MAP.mats) assert.ok(Math.hypot(p.x - m.x, p.z - m.z) - p.r - R > 0.15, `${p.kind} vs mat ${m.key}`);
  }
  for (let i = 0; i < MAP.mats.length; i++) for (let j = i + 1; j < MAP.mats.length; j++) {
    const a = MAP.mats[i], b = MAP.mats[j];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2 * R, `mats ${a.key} ${b.key} overlap`);
  }
});

test('build, upgrade and sell costs, refunds and the 5 s undo formula', () => {
  const s = quietGame();
  s.coins = 1000;
  assert.deepEqual(applyCommand(s, { type: 'build', spot: 1, kind: 'sling' }), { ok: true });
  assert.equal(s.coins, 950);
  assert.equal(upgradeCost('sling', 1), 80);
  assert.equal(upgradeCost('sling', 3), null);
  assert.equal(towerStats('gong', 2).dmg, TOWERS.gong.levels[1].dmg);
  // sell inside the undo time: full refund
  assert.equal(sellValue(s, 1), 50);
  applyCommand(s, { type: 'sell', spot: 1 });
  assert.equal(s.coins, 1000);
  assert.equal(s.towers[1], null);
  let ev = drainEvents(s).find((e) => e.type === 'sell');
  assert.equal(ev.undo, true);
  // build, wait, upgrade, then sell: lastCost back in full plus 70% of the rest
  applyCommand(s, { type: 'build', spot: 1, kind: 'sling' });
  run(s, 400);
  applyCommand(s, { type: 'upgrade', spot: 1 });
  assert.equal(s.towers[1].spent, 130);
  assert.equal(sellValue(s, 1), 80 + Math.floor(0.7 * 50));
  // after 300 ticks: floor(0.7 * spent)
  run(s, 300);
  assert.equal(sellValue(s, 1), Math.floor(0.7 * 130));
  const before = s.coins;
  applyCommand(s, { type: 'sell', spot: 1 });
  assert.equal(s.coins, before + 91);
  ev = drainEvents(s).find((e) => e.type === 'sell');
  assert.equal(ev.undo, false);
  // maximum totals match the spec table
  const total = (k) => TOWERS[k].levels.reduce((a, l) => a + l.cost, 0);
  assert.deepEqual([total('sling'), total('ember'), total('brazier'), total('gong')], [290, 360, 320, 460]);
});

test('occupied, coins, empty, maxLevel and over rejections', () => {
  const s = quietGame();
  s.coins = 60;
  assert.equal(applyCommand(s, { type: 'build', spot: 0, kind: 'gong' }).reason, 'coins');
  assert.ok(applyCommand(s, { type: 'build', spot: 0, kind: 'sling' }).ok);
  assert.equal(applyCommand(s, { type: 'build', spot: 0, kind: 'sling' }).reason, 'occupied');
  assert.equal(applyCommand(s, { type: 'upgrade', spot: 0 }).reason, 'coins');
  assert.equal(applyCommand(s, { type: 'upgrade', spot: 3 }).reason, 'empty');
  assert.equal(applyCommand(s, { type: 'sell', spot: 3 }).reason, 'empty');
  s.coins = 1000;
  applyCommand(s, { type: 'upgrade', spot: 0 });
  applyCommand(s, { type: 'upgrade', spot: 0 });
  assert.equal(applyCommand(s, { type: 'upgrade', spot: 0 }).reason, 'maxLevel');
  assert.equal(applyCommand(s, { type: 'drum' }).reason, 'notReady');
  s.phase = 'lost';
  for (const c of [{ type: 'build', spot: 1, kind: 'sling' }, { type: 'upgrade', spot: 0 }, { type: 'sell', spot: 0 }, { type: 'callWave' }, { type: 'drum' }]) {
    assert.equal(applyCommand(s, c).reason, 'over');
  }
  const t = s.tick;
  step(s);
  assert.equal(s.tick, t, 'step is a no-op after the end');
});

test('opening: wave 1 at 15 s with no build, 6 s after a build made at 3 s', () => {
  const a = createGame({ seed: 4 });
  run(a, 899);
  assert.equal(a.wave, 0);
  run(a, 1);
  assert.equal(a.wave, 1);

  const b = createGame({ seed: 4 });
  run(b, 180);
  assert.ok(applyCommand(b, { type: 'build', spot: 1, kind: 'sling' }).ok);
  assert.equal(b.countdown, 360);
  run(b, 359);
  assert.equal(b.wave, 0);
  run(b, 1);
  assert.equal(b.wave, 1);
  assert.equal(b.tick, 540);

  // a build at 12 s keeps the shorter remaining time
  const c = createGame({ seed: 4 });
  run(c, 720);
  applyCommand(c, { type: 'build', spot: 1, kind: 'sling' });
  assert.equal(c.countdown, 180);
});

test('countdown: 12 s after the last spawn, 6 s clear shortcut, 10 s on hard', () => {
  for (const [diff, secs] of [['normal', 12], ['hard', 10], ['easy', 12]]) {
    const s = createGame({ seed: 2, difficulty: diff });
    place(s, 'B', 'sling', 3);
    s.coins = 0;
    const ev = [];
    // run until wave 1 has spawned everything
    runUntil(s, (g) => g.wave === 1 && g.waves[0].spawned === g.waves[0].total, 6000, ev);
    const cd = ev.filter((e) => e.type === 'countdown').pop();
    assert.equal(cd.ticks, secs * 60, diff);
    assert.equal(s.countdown, secs * 60);
    // the field clears before 6 s are gone? Then the shortcut applies once.
    const more = [];
    runUntil(s, (g) => g.wave !== 1, 6000, more);
    const sc = more.find((e) => e.type === 'countdown');
    const launch = more.find((e) => e.type === 'waveStart');
    if (sc) {
      assert.equal(sc.ticks, 360);
      assert.equal(launch.tick - sc.tick, 360);
    }
  }
  // without any defence the field never clears in time, so the full 12 s run out
  const s = createGame({ seed: 2 });
  const ev = run(s, 900 + 600);
  const starts = ev.filter((e) => e.type === 'waveStart');
  assert.equal(starts[0].n, 1);
  run(s, 1200);
  assert.equal(s.wave, 2);
});

test('clear shortcut sets min(remaining, 6 s)', () => {
  const s = createGame({ seed: 9 });
  place(s, 'B', 'sling', 3);
  place(s, 'A', 'sling', 3);
  place(s, 'J', 'sling', 3);
  const ev = run(s, 900 + 60 * 25);
  const w1 = ev.filter((e) => e.type === 'countdown');
  // the build at tick 0 shortened the opening; after wave 1: 12 s then 6 s
  // place() drained the opening event, so the first two seen are 12 s then the 6 s shortcut
  assert.equal(w1[0].ticks, 720);
  assert.equal(w1[1].ticks, 360);
  const launch2 = ev.find((e) => e.type === 'waveStart' && e.n === 2);
  assert.equal(launch2.tick - w1[1].tick, 360);
});

// Review round 2: the boss holds the countdown only while it is in the first half of the path
// (s < CONST.bossBlockS) and for at most CONST.bossBlockSec after its wave's last spawn.
test('wave 8 holds the countdown while the boar is in the first half of the path', () => {
  const s = createGame({ seed: 5, scenario: { startWave: 8, coins: 0, crocks: 50, drum: 0, builds: [] } });
  const ev = [];
  runUntil(s, (g) => g.wave >= 8, 600, ev);
  runUntil(s, (g) => g.waves[7].spawned >= g.waves[7].total, 3000, ev);
  run(s, 60);
  const boar = s.enemies.find((e) => e.boss);
  assert.ok(boar.s < CONST.bossBlockS, `boar at ${boar.s}`);
  assert.equal(s.countdown, -1);
  assert.equal(s.countdownBlockedByBoss, true);
  assert.equal(applyCommand(s, { type: 'callWave' }).reason, 'noCountdown');
  const rest = [];
  runUntil(s, (g) => g.countdown > 0, 60 * 60, rest);
  // released on the first tick the boar is past half the path, while it is still alive and walking
  assert.equal(s.countdownBlockedByBoss, false);
  assert.ok(s.enemies.includes(boar), 'the boar is still in the yard');
  assert.ok(boar.s >= CONST.bossBlockS, `boar at ${boar.s}`);
  assert.ok(s.tick - s.waves[7].lastSpawnTick < 60 * CONST.bossBlockSec, 'released by distance, not by the time cap');
  assert.ok(s.countdown >= 60 * DIFFICULTY.normal.countdown - 1 && s.countdown <= 60 * DIFFICULTY.normal.countdown);
  const cd = rest.find((e) => e.type === 'countdown');
  assert.equal(cd.ticks, 60 * DIFFICULTY.normal.countdown);
  assert.ok(applyCommand(s, { type: 'callWave' }).ok, 'the next wave can be called while the boar walks');
  assert.equal(s.wave, 9);
  // the boar keeps walking and still costs 3 crocks when it leaks
  const tail = [];
  runUntil(s, (g) => !g.enemies.some((e) => e.boss), 60 * 120, tail);
  const leak = tail.find((e) => e.type === 'leak' && e.enemyType === 'boar');
  assert.ok(leak, 'the boar leaked');
  assert.equal(leak.lost, ENEMIES.boar.leak);
});

test('a boss held back in the first half releases the countdown 15 s after its wave\'s last spawn', () => {
  const s = createGame({ seed: 5, scenario: { startWave: 8, coins: 0, crocks: 50, drum: 0, builds: [] } });
  runUntil(s, (g) => g.wave >= 8 && g.enemies.some((e) => e.boss), 600);
  pin(s.enemies.find((e) => e.boss));
  runUntil(s, (g) => g.waves[7].spawned >= g.waves[7].total, 3000);
  const last = s.waves[7].lastSpawnTick;
  runUntil(s, (g) => g.tick - last === 60 * CONST.bossBlockSec - 1, 60 * 30);
  step(s); drainEvents(s);
  // the mice may have leaked by now; the boar is pinned at the gate
  assert.equal(s.countdown, -1, 'still held one tick before the cap');
  assert.equal(s.countdownBlockedByBoss, true);
  step(s); drainEvents(s);
  assert.equal(s.countdownBlockedByBoss, false);
  assert.ok(s.countdown > 0);
});

test('callWave pays floor(1 x remaining s) in coins and floor(10 x remaining s) in score, opening capped at 6 s', () => {
  assert.equal(CONST.callPayPerSec, 1);
  assert.equal(CONST.callScorePerSec, 10);
  const s = createGame({ seed: 1 });
  run(s, 60); // 14 s left, capped at 6 in the opening
  let r = applyCommand(s, { type: 'callWave' });
  assert.ok(r.ok);
  assert.equal(r.bonus, 6);
  assert.equal(s.coins, 160 + 6);
  assert.equal(s.scoreRaw, 60);
  assert.equal(s.score, 60);
  assert.equal(s.wave, 1);
  assert.equal(applyCommand(s, { type: 'callWave' }).reason, 'noCountdown');
  // opening with 4.5 s left: floor(4.5) coins, floor(45) score
  const t = createGame({ seed: 1 });
  run(t, 900 - 270);
  r = applyCommand(t, { type: 'callWave' });
  assert.equal(r.bonus, 4);
  assert.equal(t.scoreRaw, 45);
  // regular countdown with 10.25 s left pays 10 coins and 102 score
  const u = createGame({ seed: 1 });
  place(u, 'B', 'sling', 3);
  runUntil(u, (g) => g.wave === 1 && g.countdown > 0, 6000);
  u.countdown = 615;
  const before = u.scoreRaw, coins = u.coins;
  r = applyCommand(u, { type: 'callWave' });
  assert.equal(r.bonus, 10);
  assert.equal(u.coins, coins + 10);
  assert.equal(u.scoreRaw - before, 102);
  assert.equal(u.wave, 2);
  // hard multiplies the call score like every other score
  const h = createGame({ seed: 1, difficulty: 'hard' });
  run(h, 60);
  applyCommand(h, { type: 'callWave' });
  assert.equal(h.score, Math.round(60 * DIFFICULTY.hard.mult));
});

test('leaks cost crocks by type; crocks <= 0 loses', () => {
  const s = quietGame();
  for (const [type, lost] of [['mouse', 1], ['raccoon', 1], ['hedgehog', 1], ['crow', 1], ['fox', 1], ['boar', 3], ['bigboar', 5]]) {
    assert.equal(ENEMIES[type].leak, lost);
  }
  s.crocks = 4;
  spawnTest(s, 'boar', 19.49);
  let ev = run(s, 5);
  assert.equal(ev.find((e) => e.type === 'leak').lost, 3);
  assert.equal(s.crocks, 1);
  assert.equal(s.phase, 'play');
  spawnTest(s, 'mouse', 19.49);
  ev = run(s, 5);
  assert.equal(s.phase, 'lost');
  assert.equal(s.crocks, 0);
  assert.ok(ev.some((e) => e.type === 'lose'));
});

test('win only after wave 16 is cleared with crocks left', () => {
  const s = createGame({ seed: 3, scenario: { startWave: 16, coins: 0, crocks: 10, drum: 0, builds: [] } });
  const ev = run(s, 60 * 120);
  // nothing is built, so W16 leaks: 5 (big boar) + some raccoons and mice would exceed 10 crocks
  assert.equal(s.phase, 'lost');
  assert.ok(!ev.some((e) => e.type === 'win'));

  const w = createGame({ seed: 3, scenario: { startWave: 16, coins: 0, crocks: 50, drum: 0, builds: [] } });
  const ev2 = run(w, 60 * 120);
  assert.equal(w.phase, 'won');
  const win = ev2.find((e) => e.type === 'win');
  assert.equal(win.crocks, w.crocks);
  assert.ok(w.crocks > 0);
  // no wave 16 clear bonus, no waveClear event for 16
  assert.ok(!ev2.some((e) => e.type === 'waveClear' && e.n === 16));
});

test('difficulty rows apply to crocks, coins, HP and score multiplier', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    const row = DIFFICULTY[d];
    const s = quietGame({ difficulty: d });
    assert.equal(s.crocks, row.crocks);
    assert.equal(s.crocksMax, row.crocks);
    assert.equal(s.coins, row.coins);
    const m = spawnTest(s, 'mouse', { s: 1, wave: 0 });
    assert.ok(Math.abs(m.hp - ENEMIES.mouse.hp * row.hp) < 1e-9);
    s.scoreRaw = 1000;
    step(s);
    assert.equal(s.score, Math.round(1000 * row.mult));
  }
  assert.deepEqual([DIFFICULTY.easy.countdown, DIFFICULTY.normal.countdown, DIFFICULTY.hard.countdown], [12, 12, 10]);
  assert.equal(WAVES.length, 16);
  assert.equal(CONST.drumMax, 100);
});
