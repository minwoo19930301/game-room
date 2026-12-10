import test from 'node:test';
import assert from 'node:assert/strict';
import { step, drainEvents, pathPoint, applyCommand } from '../src/game.js?v=1';
import { TOWERS, ENEMIES, CONST, MAP } from '../src/data.js?v=1';
import { run, quietGame, spawnTest, place, pin } from './helpers.mjs';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('sling targets the smallest remaining distance, ties to the lower id', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1); // B (-1.5, 0), range 2.6
  const back = pin(spawnTest(s, 'mouse', 7)); // (-2, 1.5)
  const front = pin(spawnTest(s, 'mouse', 10)); // (0, 0.5), closer to the base
  const ev = run(s, 1);
  const fire = ev.find((e) => e.type === 'fire');
  assert.deepEqual(fire.targetIds, [front.id]);
  assert.notEqual(back.id, front.id);

  const t = quietGame();
  place(t, 'B', 'sling', 1);
  const a = pin(spawnTest(t, 'mouse', 10));
  const b = pin(spawnTest(t, 'mouse', 10));
  const f2 = run(t, 1).find((e) => e.type === 'fire');
  assert.deepEqual(f2.targetIds, [Math.min(a.id, b.id)]);
});

test('sling cadence, pebble flight of 15 ticks and armour on arrival', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 1);
  const h = pin(spawnTest(s, 'hedgehog', 10));
  const ev = run(s, 60);
  const fires = ev.filter((e) => e.type === 'fire');
  const hits = ev.filter((e) => e.type === 'hit' && e.source === 'sling');
  // fires at tick 0, then every round(0.833 * 60) = 50 ticks
  assert.deepEqual(fires.map((e) => e.tick), [0, 50]);
  assert.equal(hits[0].tick, 14, 'pebble lands on its 15th tick');
  assert.equal(hits[0].dmg, Math.max(1, TOWERS.sling.levels[0].dmg - ENEMIES.hedgehog.armour));
  assert.ok(near(h.hp, h.maxHp - hits[0].dmg));
});

test('sling hits a crow', () => {
  const s = quietGame();
  place(s, 'D', 'sling', 1);
  const c = spawnTest(s, 'crow', { x0: -2, cx: 0, a: 0 });
  const ev = run(s, 400);
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === c.id && e.source === 'sling'));
});

test('a pebble fizzles when its target is gone', () => {
  const s = quietGame();
  s.crocks = 99;
  place(s, 'H', 'sling', 1); // H covers the last run before the crocks
  const m = spawnTest(s, 'mouse', 19.35);
  const ev = run(s, 30);
  assert.ok(ev.some((e) => e.type === 'fire'));
  assert.ok(ev.some((e) => e.type === 'leak' && e.id === m.id));
  assert.ok(ev.some((e) => e.type === 'fizzle'));
  assert.ok(!ev.some((e) => e.type === 'hit'));
});

test('L3 sling fires 2 pebbles at the two leading targets, both at a lone target', () => {
  const s = quietGame();
  place(s, 'B', 'sling', 3);
  const m1 = pin(spawnTest(s, 'raccoon', 7));
  const m2 = pin(spawnTest(s, 'raccoon', 10));
  const m3 = pin(spawnTest(s, 'raccoon', 8));
  const fire = run(s, 1).find((e) => e.type === 'fire');
  assert.deepEqual(fire.targetIds, [m2.id, m3.id]);
  assert.ok(m1);
  const t = quietGame();
  place(t, 'B', 'sling', 3);
  const lone = pin(spawnTest(t, 'raccoon', 10));
  const f = run(t, 1).find((e) => e.type === 'fire');
  assert.deepEqual(f.targetIds, [lone.id, lone.id]);
  run(t, 15);
  assert.ok(near(lone.hp, lone.maxHp - 2 * TOWERS.sling.levels[2].dmg));
});

test('ember: 12-tick cadence, ground only, armour floor of 1 per tick', () => {
  const s = quietGame();
  place(s, 'D', 'ember', 1); // D (1.4, 0.1), radius 1.7
  const h = pin(spawnTest(s, 'hedgehog', 13)); // (1, -1.5), 1.65 from D
  const c = pin(spawnTest(s, 'crow', { x0: -0.5, cx: 0.6, a: 4 }));
  const cp = Math.hypot(c.x - MAP.mats[3].x, c.z - MAP.mats[3].z);
  assert.ok(cp < 1.7, `crow is inside the ring (${cp.toFixed(2)})`);
  const ev = run(s, 48);
  const ticks = ev.filter((e) => e.type === 'emberTick');
  assert.deepEqual(ticks.map((e) => e.tick), [11, 23, 35, 47]);
  for (const e of ticks) {
    assert.deepEqual(e.ids, [h.id]);
    assert.deepEqual(e.armouredIds, [h.id], 'armour removed at least 40%');
  }
  const per = Math.max(1, TOWERS.ember.levels[0].tick - ENEMIES.hedgehog.armour);
  assert.equal(per, 1);
  assert.ok(near(h.hp, h.maxHp - 4 * per));
  assert.equal(c.hp, c.maxHp, 'ember never touches a crow');
});

test('ember L3 smoulder: 1 s at 8 dps after leaving the ring, ignores armour, does not stack', () => {
  const s = quietGame();
  place(s, 'D', 'ember', 3);
  const h = pin(spawnTest(s, 'hedgehog', 13));
  run(s, 5); // inside the ring, before the first ember tick
  assert.equal(h.hp, h.maxHp);
  // move it far out of the ring
  h.s = 2;
  const p = pathPoint(h.s, h.lat);
  h.x = p.x; h.z = p.z;
  const hp0 = h.hp;
  run(s, 60);
  assert.ok(near(hp0 - h.hp, 8, 1e-6), `smoulder dealt ${hp0 - h.hp}`);
  const hp1 = h.hp;
  run(s, 60);
  assert.equal(h.hp, hp1, 'smoulder ends after 1 s');
  // lower levels do not smoulder
  const t = quietGame();
  place(t, 'D', 'ember', 2);
  const g = pin(spawnTest(t, 'hedgehog', 13));
  run(t, 5);
  g.s = 2;
  run(t, 60);
  assert.equal(g.hp, g.maxHp);
});

test('brazier hits a crow by 2D distance; slow is the max and lingers 0.3 s; burn stacks and ignores armour', () => {
  const s = quietGame();
  place(s, 'D', 'brazier', 1);
  const c = pin(spawnTest(s, 'crow', { x0: -0.5, cx: 0.6, a: 4 }));
  run(s, 1);
  assert.ok(c.hp < c.maxHp, 'crow burns although it flies at y = 1.2');
  assert.equal(c.slow, TOWERS.brazier.levels[0].slow);

  const t = quietGame();
  place(t, 'D', 'brazier', 1); // slow 0.3, burn 5
  place(t, 'B', 'brazier', 2); // slow 0.4, burn 10
  const h = pin(spawnTest(t, 'hedgehog', 9.6)); // (0, 1.1): within 1.8 of D and 2.0 of B
  run(t, 60);
  const burn = TOWERS.brazier.levels[0].burn + TOWERS.brazier.levels[1].burn;
  assert.ok(near(h.maxHp - h.hp, burn, 1e-6), `stacked burn ${h.maxHp - h.hp} vs ${burn}`);
  assert.equal(h.slow, 0.4, 'slow is the max, not the sum');
  // leave both rings: slow holds 0.3 s
  h.s = 1; const p = pathPoint(1, h.lat); h.x = p.x; h.z = p.z;
  run(t, CONST.slowHold * 60 - 1);
  assert.equal(h.slow, 0.4);
  run(t, 1);
  assert.equal(h.slow, 0);
  assert.equal(h.slowT, 0);
});

test('brazier: bosses take half the slow', () => {
  const s = quietGame();
  place(s, 'D', 'brazier', 3);
  const b = pin(spawnTest(s, 'boar', 13));
  run(s, 1);
  assert.equal(b.slow, TOWERS.brazier.levels[2].slow / 2);
});

test('brazier L3 staggers every 4 s; bosses and crows are immune', () => {
  const s = quietGame();
  const t = place(s, 'D', 'brazier', 3);
  const m = pin(spawnTest(s, 'raccoon', 13));
  m.hp = m.maxHp = 1e6;
  const b = pin(spawnTest(s, 'boar', 12.5));
  const c = pin(spawnTest(s, 'crow', { x0: -0.5, cx: 0.6, a: 4 }));
  const a0 = c.a;
  const ev = run(s, 4 * 60 * 2);
  const st = ev.filter((e) => e.type === 'stagger');
  assert.equal(st.length, 2);
  assert.equal(st[1].tick - st[0].tick, 240);
  for (const e of st) assert.deepEqual(e.ids, [m.id]);
  assert.ok(near(m.s, 13 - 0.8));
  assert.ok(near(b.s, 12.5), 'boss not staggered');
  assert.equal(c.a, a0, 'crow not staggered');
  assert.equal(t.level, 3);
  // L2 never staggers
  const u = quietGame();
  place(u, 'D', 'brazier', 2);
  pin(spawnTest(u, 'raccoon', 13)).hp = 1e6;
  assert.ok(!run(u, 600).some((e) => e.type === 'stagger'));
});

test('gong: 15-tick windup, ground only, ignores armour, stun is max-merged', () => {
  const s = quietGame();
  place(s, 'D', 'gong', 1); // radius 2.0
  const h = spawnTest(s, 'hedgehog', 13);
  h.stunT = 100; // longer than the gong's 0.35 s stun
  const c = pin(spawnTest(s, 'crow', { x0: -0.5, cx: 0.6, a: 4 }));
  const ev = run(s, 20);
  const wind = ev.find((e) => e.type === 'windup');
  const strike = ev.find((e) => e.type === 'strike');
  assert.equal(wind.tick, 0);
  assert.equal(strike.tick, 15);
  assert.deepEqual(strike.ids, [h.id]);
  const st = TOWERS.gong.levels[0];
  assert.ok(near(h.hp, h.maxHp - st.dmg), 'armour ignored');
  assert.equal(c.hp, c.maxHp, 'crow untouched');
  assert.equal(h.stunT, 100 - 20, 'a longer stun is kept');
  // a short stun is raised to the gong stun
  const t = quietGame();
  place(t, 'D', 'gong', 1);
  const r = spawnTest(t, 'raccoon', 13);
  r.hp = r.maxHp = 1e6;
  run(t, 16);
  assert.equal(r.stunT, Math.round(st.stun * 60));
  // cooldown: next windup only after the interval
  const ev2 = run(t, 400);
  const w2 = ev2.filter((e) => e.type === 'windup');
  assert.ok(w2.length >= 1);
  assert.equal(w2[0].tick, 15 + Math.round(st.interval * 60) + 1);
});

test('gong cancels a boss telegraph or charge and resets its action timer', () => {
  const s = quietGame();
  place(s, 'D', 'gong', 1);
  const b = spawnTest(s, 'boar', 11.5); // just outside D's 2.0 ring along the walk
  b.hp = b.maxHp = 1e6;
  b.actionTimer = 1; // telegraph on the next tick
  const ev = [];
  for (let i = 0; i < 600 && !ev.some((e) => e.type === 'bossCancel'); i++) ev.push(...run(s, 1));
  const cancel = ev.find((e) => e.type === 'bossCancel');
  assert.ok(cancel, 'cancelled');
  assert.equal(cancel.by, 'gong');
  assert.equal(b.action, 'walk');
  assert.equal(b.actionTimer, ENEMIES.boar.interval * 60);
  assert.equal(b.stunT, 0, 'bosses ignore gong stun');
});

test('a startled tower does nothing for 1.5 s', () => {
  for (const kind of ['sling', 'ember', 'brazier', 'gong']) {
    const s = quietGame();
    const t = place(s, 'D', kind, 1);
    const m = pin(spawnTest(s, 'raccoon', 13));
    m.hp = m.maxHp = 1e6;
    t.startledT = 90;
    const ev = run(s, 90);
    assert.equal(m.hp, m.maxHp, `${kind} dealt damage while startled`);
    assert.ok(!ev.some((e) => ['fire', 'emberTick', 'windup', 'strike'].includes(e.type)), kind);
    assert.equal(m.slowT, 0, `${kind} slowed while startled`);
    run(s, 40);
    assert.ok(m.hp < m.maxHp, `${kind} works again after 1.5 s`);
  }
  // a gong windup is cancelled by a startle
  const s = quietGame();
  const g = place(s, 'D', 'gong', 1);
  pin(spawnTest(s, 'raccoon', 13)).hp = 1e6;
  run(s, 5);
  assert.ok(g.windup > 0);
  g.startledT = 30;
  const ev = run(s, 20);
  assert.equal(g.windup, 0);
  assert.ok(!ev.some((e) => e.type === 'strike'));
  step(s); drainEvents(s);
});

test('build, sell and build again inside the refund window cannot fire faster than the interval', () => {
  // review round 1: a rebuilt sling or gong used to start ready, so selling and rebuilding every 0.26 s
  // fired about twice as often as a sling left alone, at no cost
  for (const kind of ['sling', 'gong']) {
    const s = quietGame();
    s.coins = 10000;
    pin(spawnTest(s, 'raccoon', 7)).hp = 1e9; // (-2, 1.5): in range of B for both kinds
    const B = 1;
    const shots = [];
    for (let i = 0; i < 600; i++) {
      // a player spamming sell then build every 16 ticks, about 0.26 s
      if (i % 16 === 0 && s.towers[B]) applyCommand(s, { type: 'sell', spot: B });
      if (!s.towers[B]) assert.ok(applyCommand(s, { type: 'build', spot: B, kind }).ok);
      step(s);
      for (const e of drainEvents(s)) if ((kind === 'sling' && e.type === 'fire') || (kind === 'gong' && e.type === 'strike')) shots.push(s.tick);
    }
    const interval = Math.round(TOWERS[kind].levels[0].interval * 60);
    assert.ok(shots.length >= 2, `${kind}: fired ${shots.length}`);
    for (let k = 1; k < shots.length; k++) assert.ok(shots[k] - shots[k - 1] >= interval, `${kind}: shots ${shots[k - 1]} and ${shots[k]}`);
    // the refund formula is unchanged: a sell inside 5 s still gives everything back
    assert.equal(s.coins + TOWERS[kind].levels[0].cost, 10000);
  }
  // the same spam alternating between two mats that both reach the animal (B and J)
  for (const kind of ['sling', 'gong']) {
    const s = quietGame();
    s.coins = 10000;
    pin(spawnTest(s, 'raccoon', 4)).hp = 1e9; // (-3, -0.5): within 2.0 of B (-1.5, 0) and of A (-4.2, -0.5)
    const mats = [1, 0];
    let cur = 0;
    const shots = [];
    for (let i = 0; i < 600; i++) {
      if (i % 16 === 0) {
        if (s.towers[mats[cur]]) applyCommand(s, { type: 'sell', spot: mats[cur] });
        cur = 1 - cur;
        assert.ok(applyCommand(s, { type: 'build', spot: mats[cur], kind }).ok);
      }
      step(s);
      for (const e of drainEvents(s)) if ((kind === 'sling' && e.type === 'fire') || (kind === 'gong' && e.type === 'strike')) shots.push(s.tick);
    }
    const interval = Math.round(TOWERS[kind].levels[0].interval * 60);
    assert.ok(shots.length >= 2, `${kind} two mats: fired ${shots.length}`);
    for (let k = 1; k < shots.length; k++) assert.ok(shots[k] - shots[k - 1] >= interval, `${kind} two mats: shots ${shots[k - 1]} and ${shots[k]}`);
  }
});
