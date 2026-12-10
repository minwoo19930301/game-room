// Single-tower bands from SPEC section 11 (seeds 1 to 20): no tower type wins on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runBot } from './helpers.mjs';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const only = (kind) => SEEDS.map((seed) => runBot({ seed, bot: { plan: 'only', kinds: [kind] } }));
const lostBy = (rs, w) => rs.filter((r) => r.result === 'lost' && r.lostAtWave <= w).length;

test('only ember loses 20/20 by W9', () => {
  assert.equal(lostBy(only('ember'), 9), 20);
});

test('only gong loses 20/20 by W9', () => {
  assert.equal(lostBy(only('gong'), 9), 20);
});

test('only brazier loses >= 18/20 by W12', () => {
  const n = lostBy(only('brazier'), 12);
  assert.ok(n >= 18, `lost by W12: ${n}`);
});

test('only sling loses >= 15/20, at a wave in 9 to 15', () => {
  const rs = only('sling');
  const n = rs.filter((r) => r.result === 'lost' && r.lostAtWave >= 9 && r.lostAtWave <= 15).length;
  assert.ok(n >= 15, `lost in W9..W15: ${n}; waves ${rs.map((r) => r.lostAtWave).join(',')}`);
});
