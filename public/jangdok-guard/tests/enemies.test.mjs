import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, crowArc, PATH_LEN } from '../src/game.js?v=1';
import { ENEMIES, TOWERS, CONST, DIFFICULTY } from '../src/data.js?v=1';
import { run, runUntil, quietGame, spawnTest, place, pin } from './helpers.mjs';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('HP scaling: non-bosses grow per wave, bosses only by difficulty', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    const s = quietGame({ difficulty: d });
    const mult = DIFFICULTY[d].hp;
    for (const wave of [1, 5, 16]) {
      const m = spawnTest(s, 'raccoon', { s: 1, wave });
      const late = CONST.hpLatePerWave * Math.max(0, wave - CONST.hpLateFrom + 1);
      assert.ok(near(m.hp, ENEMIES.raccoon.hp * (1 + CONST.hpPerWave * (wave - 1) + late) * mult));
      const b = spawnTest(s, 'boar', { s: 1, wave });
      assert.ok(near(b.hp, ENEMIES.boar.hp * mult));
    }
    // anchors: W11 is still linear, W12 adds the first night step, W16 = 1 + 0.12*15 + 0.2*5
    assert.ok(near(spawnTest(s, 'raccoon', { s: 1, wave: 11 }).hp, 56 * 2.2 * mult));
    assert.ok(near(spawnTest(s, 'raccoon', { s: 1, wave: 12 }).hp, 56 * 2.52 * mult));
    assert.ok(near(spawnTest(s, 'raccoon', { s: 1, wave: 16 }).hp, 56 * 3.8 * mult));
    const bb = spawnTest(s, 'bigboar', { s: 1, wave: 16 });
    assert.ok(near(bb.maxHp, ENEMIES.bigboar.hp * mult));
  }
});

test('waves spawn enemies with the scaled HP and their wave tag', () => {
  const s = createGame({ seed: 8, scenario: { startWave: 5, coins: 0, crocks: 50, drum: 0, builds: [] } });
  run(s, 200);
  const h = s.enemies.find((e) => e.type === 'hedgehog');
  assert.equal(h.wave, 5);
  assert.ok(near(h.maxHp, ENEMIES.hedgehog.hp * (1 + CONST.hpPerWave * 4)));
});

test('hedgehog armour is per discrete hit and floored at 1', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1);
  const h = pin(spawnTest(s, 'hedgehog', 10));
  const ev = run(s, 16);
  const hit = ev.find((e) => e.type === 'hit');
  assert.equal(hit.dmg, TOWERS.sling.levels[0].dmg - ENEMIES.hedgehog.armour);
  assert.equal(hit.armoured, true);
  // a weak hit is floored at 1
  const t = quietGame();
  place(t, 'D', 'ember', 1);
  const g = pin(spawnTest(t, 'hedgehog', 13));
  run(t, 12);
  assert.ok(near(g.maxHp - g.hp, 1));
  assert.ok(h.hp < h.maxHp);
});

test('fox dashes on a discrete hit, coughs when slowed or stunned, 3 s cooldown', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1);
  const f = spawnTest(s, 'fox', 9.5);
  f.hp = f.maxHp = 1e6;
  const ev = run(s, 15);
  const dash = ev.find((e) => e.type === 'foxDash');
  assert.ok(dash, 'dashed on the pebble hit');
  assert.equal(f.dashCd, CONST.foxDashCd * 60);
  const s0 = f.s;
  run(s, 10);
  assert.ok(near(f.s - s0, CONST.foxDashSpeed * 10 / 60, 1e-9), 'dash speed is absolute 2.4');
  // the next pebble lands inside the cooldown: no second dash
  const ev2 = run(s, 120);
  assert.ok(ev2.some((e) => e.type === 'hit' && e.id === f.id));
  assert.ok(!ev2.some((e) => e.type === 'foxDash'));
  assert.equal(f.dashT, 0, 'dash lasts 0.8 s');

  // slowed: cough instead of a dash
  const t = quietGame();
  place(t, 'B', 'sling', 1);
  place(t, 'D', 'brazier', 1);
  const g = spawnTest(t, 'fox', 9.6); // inside both rings
  g.hp = g.maxHp = 1e6;
  const ev3 = run(t, 15);
  assert.ok(ev3.some((e) => e.type === 'foxCough' && e.id === g.id));
  assert.ok(!ev3.some((e) => e.type === 'foxDash'));

  // a gong strike stuns first, so it always coughs
  const u = quietGame();
  place(u, 'D', 'gong', 1);
  const k = spawnTest(u, 'fox', 13);
  k.hp = k.maxHp = 1e6;
  const ev4 = run(u, 16);
  assert.ok(ev4.some((e) => e.type === 'foxCough'));
  assert.ok(!ev4.some((e) => e.type === 'foxDash'));
});

test('a slow landing during a dash ends it', () => {
  const s = quietGame();
  place(s, 'D', 'brazier', 1);
  const f = spawnTest(s, 'fox', 4); // far from D
  f.dashT = 48; f.dashCd = 180;
  f.s = 9.0; // just before D's ring
  runUntil(s, (g) => g.enemies[0].slow > 0, 200);
  assert.equal(f.dashT, 0);
  assert.ok(f.dashCd > 0);
});

test('boar cycle: walk 4 s, telegraph 0.8 s, charge 1.5 s at its charge speed, then its interval timer', () => {
  const s = quietGame();
  const b = spawnTest(s, 'boar', 0.5);
  b.hp = b.maxHp = 1e6;
  const ev = run(s, 60 * 16);
  const tel = ev.filter((e) => e.type === 'bossTelegraph');
  const chg = ev.filter((e) => e.type === 'bossCharge');
  assert.equal(tel[0].tick, 239);
  assert.equal(tel[0].action, 'charge');
  assert.equal(chg[0].tick - tel[0].tick, 48);
  assert.equal(tel[1].tick - chg[0].tick, 90 + Math.round(ENEMIES.boar.interval * 60));
  // distance: 4 s walk + 1.5 s charge + 7 s walk etc. Check the charge speed directly.
  const t = quietGame();
  const c = spawnTest(t, 'boar', 0.5);
  c.hp = 1e6;
  c.action = 'charge'; c.actionT = 90;
  const s0 = c.s;
  run(t, 30);
  assert.ok(near(c.s - s0, ENEMIES.boar.chargeSpeed * 30 / 60, 1e-9));
  assert.ok(ENEMIES.boar.chargeSpeed < CONST.bossChargeSpeed, 'the boar charges slower than the big boar');
  assert.ok(near(PATH_LEN, 19.5));
});

test('big boar alternates charge and roar; the roar startles only towers within 2.2', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1); // (-1.5, 0)
  place(s, 'I', 'sling', 1); // (-4.15, 1.35)
  const b = spawnTest(s, 'bigboar', 7.5); // (-1.5, 1.5): B is 1.5 away, I is 2.65 away
  b.hp = b.maxHp = 1e9;
  b.actionTimer = 1; b.nextAction = 'roar';
  const ev = run(s, 61);
  const roar = ev.find((e) => e.type === 'bossRoar');
  assert.ok(roar, 'roared after 1.0 s rear-up');
  const tB = s.towers[1], tI = s.towers[8];
  const dI = Math.hypot(b.x - tI.x, b.z - tI.z), dB = Math.hypot(b.x - tB.x, b.z - tB.z);
  assert.ok(dB <= 2.2 && dI > 2.2, `distances B ${dB.toFixed(2)} I ${dI.toFixed(2)}`);
  assert.deepEqual(roar.towerIds, [tB.id]);
  assert.equal(tB.startledT, 90 - 1, 'startled 1.5 s; the roar tick itself already counts');
  assert.equal(tI.startledT, 0);
  // the cycle alternates
  const c = quietGame();
  const bb = spawnTest(c, 'bigboar', 0.5);
  bb.hp = 1e9;
  const ev2 = run(c, 60 * 40);
  const acts = ev2.filter((e) => e.type === 'bossTelegraph').map((e) => e.action);
  assert.deepEqual(acts.slice(0, 4), ['charge', 'roar', 'charge', 'roar']);
});

test('crow arc length is within [7.8, 10.8] and the crow leaks at its end', () => {
  for (const x0 of [-4, -2, 0]) for (const cx of [-0.6, 0, 0.6]) {
    const { length } = crowArc(x0, cx);
    assert.ok(length >= 7.8 && length <= 10.8, `arc ${x0},${cx} = ${length}`);
  }
  const s = quietGame();
  s.crocks = 5;
  const c = spawnTest(s, 'crow', { x0: -4, cx: -0.6 });
  const ev = run(s, Math.ceil(c.arcLen / ENEMIES.crow.speed * 60) + 2);
  const leak = ev.find((e) => e.type === 'leak');
  assert.equal(leak.id, c.id);
  assert.equal(s.crocks, 4);
  assert.ok(Math.abs(c.x - 4.9) < 0.05 && Math.abs(c.z - 1.9) < 0.05, 'ends at the crock platform');
});

test('stun stops movement, for walkers and crows', () => {
  const s = quietGame();
  const m = spawnTest(s, 'mouse', 3);
  const c = spawnTest(s, 'crow', { x0: -2, cx: 0, a: 1 });
  m.stunT = 30; c.stunT = 30;
  run(s, 30);
  assert.equal(m.s, 3);
  assert.equal(c.a, 1);
  run(s, 1);
  assert.ok(m.s > 3 && c.a > 1);
});
