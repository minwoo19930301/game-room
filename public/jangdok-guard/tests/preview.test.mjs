import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createGame, step, applyCommand, drainEvents } from '../src/game.js?v=1';
import { createBot } from '../src/bot.js?v=1';
import { SCENARIOS } from '../src/data.js?v=1';

// Same cadence as the preview: think every 20 ticks, 36-tick cursor lead before each build or upgrade.
function previewRun(name, seed, ticks, state = null, bot = null) {
  const s = state || createGame({ seed, scenario: name });
  const b = bot || createBot({ plan: 'preview-' + name, callEarly: true });
  const cmds = [];
  for (let i = 0; i < ticks && s.phase === 'play'; i++) {
    if (s.tick % 20 === 0) {
      const c = b.think(s);
      if (c) {
        const r = applyCommand(s, c);
        if (r.ok) cmds.push(c);
      }
    }
    step(s);
    drainEvents(s);
  }
  return { s, b, cmds };
}

test('scenarios A and B create without throwing; every scripted build is ok', () => {
  for (const name of ['A', 'B']) {
    const sc = SCENARIOS[name];
    const s = createGame({ seed: 1, scenario: name });
    assert.equal(s.wave, sc.startWave - 1);
    for (const [key, kind, level] of sc.builds) {
      const t = s.towers.find((x) => x && x.kind === kind && 'ABCDEFGHIJ'[x.spot] === key);
      assert.ok(t, `${name} ${key}`);
      assert.equal(t.level, level);
    }
    assert.equal(s.coins, name === 'A' ? 130 : 510, `${name} leftover coins`);
    assert.equal(s.countdown, 18);
    assert.equal(s.drum.meter, sc.drum);
    assert.equal(s.crocks, sc.crocks);
    for (let n = 1; n < sc.startWave; n++) assert.equal(s.waves[n - 1].cleared, true);
  }
  assert.throws(() => createGame({ scenario: { startWave: 3, coins: 10, builds: [['B', 'gong', 1]] } }));
});

// The 50 ms budget is checked on the median of the 40 runs, so one run slowed by a busy CI machine
// or a cold JIT cannot fail a deploy; a single run still has to stay under 250 ms.
test('a 240-tick warm-up takes under 50 ms (median of 40) and leaves at least 4 animals out', () => {
  const times = [];
  for (const name of ['A', 'B']) for (let seed = 1; seed <= 20; seed++) {
    const t0 = performance.now();
    const { s } = previewRun(name, seed, 240);
    const ms = performance.now() - t0;
    times.push(ms);
    assert.ok(ms < 250, `${name} seed ${seed}: ${ms.toFixed(1)} ms`);
    assert.ok(s.enemies.length >= 4, `${name} seed ${seed}: ${s.enemies.length} alive`);
  }
  times.sort((a, b) => a - b);
  const median = (times[19] + times[20]) / 2;
  assert.ok(median < 50, `median ${median.toFixed(1)} ms`);
});

test('26 s of preview play throws nothing, builds or upgrades, and announces each one first', () => {
  for (const name of ['A', 'B']) for (const seed of [1, 2, 3]) {
    const s = createGame({ seed, scenario: name });
    const b = createBot({ plan: 'preview-' + name, callEarly: true });
    let announced = 0;
    let built = 0;
    for (let i = 0; i < 240 + 26 * 60 && s.phase === 'play'; i++) {
      if (s.tick % 20 === 0) {
        const before = b.intent;
        const c = b.think(s);
        if (b.intent && !before) announced++;
        if (c && (c.type === 'build' || c.type === 'upgrade')) {
          assert.ok(before && before.spot === c.spot && s.tick >= before.untilTick, 'intent shown before acting');
          assert.ok(applyCommand(s, c).ok);
          built++;
        } else if (c) applyCommand(s, c);
      }
      step(s);
      drainEvents(s);
    }
    assert.ok(built >= 1, `${name} seed ${seed}`);
    assert.ok(announced >= built);
  }
});

test('in scenario A the drum is pressed at least once and the boar shows up', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { s, cmds } = previewRun('A', seed, 240 + 26 * 60);
    assert.ok(cmds.some((c) => c.type === 'drum'), `seed ${seed}`);
    assert.ok(s.wave >= 8, `seed ${seed} reached W${s.wave}`);
  }
});
