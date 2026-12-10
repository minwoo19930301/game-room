import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, hashState } from '../src/game.js?v=1';
import { replay, runBot } from './helpers.mjs';

test('same seed and command log give the same hash at tick 3000 and at the end', () => {
  const a = runBot({ seed: 11, record: true });
  assert.ok(a.log.length > 10, 'the bot issued commands');
  const mid1 = replay(11, 'normal', a.log, 3000);
  const mid2 = replay(11, 'normal', a.log, 3000);
  assert.equal(mid1.tick, 3000);
  assert.equal(hashState(mid1), hashState(mid2));
  const end = replay(11, 'normal', a.log);
  assert.equal(end.phase, a.state.phase);
  assert.equal(end.tick, a.state.tick);
  assert.equal(hashState(end), hashState(a.state));
  // the log really matters: dropping one build changes the run
  const cut = replay(11, 'normal', a.log.slice(1), 3000);
  assert.notEqual(hashState(cut), hashState(mid1));
});

test('two different seeds differ by tick 3000', () => {
  const a = runBot({ seed: 1, record: true });
  const s1 = replay(1, 'normal', a.log, 3000);
  const s2 = replay(2, 'normal', a.log, 3000);
  assert.notEqual(hashState(s1), hashState(s2));
  assert.notEqual(hashState(createGame({ seed: 1 })), hashState(createGame({ seed: 2 })));
});

test('pure modules use no clocks, globals, DOM or three', () => {
  for (const f of ['data.js', 'game.js', 'bot.js']) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
      .replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const bad of [/Math\.random/, /\bDate\b/, /\bperformance\b/, /\bwindow\b/, /\bdocument\b/, /from\s+['"]three['"]/, /\bnew (Map|Set)\b/]) {
      assert.ok(!bad.test(src), `${f} uses ${bad}`);
    }
  }
});
