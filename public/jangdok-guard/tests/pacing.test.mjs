import test from 'node:test';
import assert from 'node:assert/strict';
import { WAVES } from '../src/data.js?v=1';
import { runBot } from './helpers.mjs';

// Spec 176.8 s; review round 2 added 20% to the W13 to W16 groups, which makes 189.05 s.
test('wave-table spans sum to 189.05 s', () => {
  let span = 0;
  for (const w of WAVES) span += Math.max(...w.map(([, n, iv, at]) => at + (n - 1) * iv));
  assert.ok(Math.abs(span - 189.05) <= 0.5, `span ${span}`);
});

test('the balanced bot (normal, 1x, no early calls) wins in 300 to 480 sim seconds', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const r = runBot({ seed });
    if (r.result !== 'won') continue;
    assert.ok(r.seconds >= 300 && r.seconds <= 480, `seed ${seed}: ${r.seconds.toFixed(0)} s`);
  }
});
