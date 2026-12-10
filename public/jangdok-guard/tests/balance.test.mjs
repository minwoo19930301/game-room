// Balance bands from SPEC section 11 (seeds 1 to 20). The single-tower bands are in balance-single.test.mjs
// so each file stays under 20 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand } from '../src/game.js?v=1';
import { run, runUntil, runBot } from './helpers.mjs';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const all = (opt) => SEEDS.map((seed) => runBot({ seed, ...opt }));
const wins = (rs) => rs.filter((r) => r.result === 'won').length;
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const crocks = (rs) => rs.reduce((a, r) => a + r.crocks, 0);

const balanced = all({ difficulty: 'normal', bot: { plan: 'balanced' } });

test('balanced, drum on, normal: wins >= 18/20 with a median of 5 to 8 crocks left', () => {
  assert.ok(wins(balanced) >= 18, `wins ${wins(balanced)}`);
  const m = med(balanced.map((r) => r.crocks));
  assert.ok(m >= 5, `median crocks ${m}`);
  assert.ok(m <= 8, `median crocks ${m}: the margin is too comfortable`);
  // early waves are easy: nothing leaks in W1 to W3
  for (const r of balanced) assert.equal(r.leakedAt[0] + r.leakedAt[1] + r.leakedAt[2], 0, `seed ${r.seed}`);
});

test('balanced, drum off, normal: wins >= 12/20 and keeps fewer crocks than with the drum', () => {
  const off = all({ difficulty: 'normal', bot: { plan: 'balanced', drum: false } });
  assert.ok(wins(off) >= 12, `wins ${wins(off)}`);
  assert.ok(crocks(off) < crocks(balanced), `drum off ${crocks(off)} vs on ${crocks(balanced)}`);
});

test('balanced, easy: wins 20/20', () => {
  const rs = all({ difficulty: 'easy', bot: { plan: 'balanced' } });
  assert.equal(wins(rs), 20);
});

test('balanced, hard: wins 4 to 14 of 20', () => {
  const rs = all({ difficulty: 'hard', bot: { plan: 'balanced' } });
  const w = wins(rs);
  assert.ok(w >= 4 && w <= 14, `hard wins ${w}`);
});

test('a player who builds nothing loses 20/20 before W3 ends', () => {
  for (const r of all({ difficulty: 'normal', bot: { plan: 'none' } })) {
    assert.equal(r.result, 'lost');
    assert.ok(r.lostAtWave <= 3, `seed ${r.seed} lasted to W${r.lostAtWave}`);
  }
});

test('economy: balanced normal earned / 3550 is in [0.65, 0.85]', () => {
  for (const r of balanced) {
    const ratio = r.earned / 3550;
    assert.ok(ratio >= 0.65 && ratio <= 0.85, `seed ${r.seed}: ${ratio.toFixed(3)}`);
  }
});

test('W1 check: one L1 sling at B holds wave 1 with no leak on 20/20 seeds', () => {
  for (const seed of SEEDS) {
    const s = createGame({ seed });
    assert.ok(applyCommand(s, { type: 'build', spot: 1, kind: 'sling' }).ok);
    runUntil(s, (g) => g.waves[0].cleared, 60 * 60);
    assert.equal(s.waves[0].leaked, 0, `seed ${seed}`);
    assert.equal(s.crocks, 10);
  }
});

// Review round 2 targets: the pressure sits late, and calling early is a choice, not free coins.
test('round 2: the W8 boar reaches the crocks on at most 30% of normal seeds', () => {
  const reached = balanced.filter((r) => r.bossLeaked.boar > 0).length;
  assert.ok(reached <= 6, `boar reached the crocks on ${reached}/20`);
});

test('round 2: the finale presses: the big boar gets past s 11 on every seed and past 14 on some, and W12 to W16 leak on some seeds', () => {
  const s = balanced.map((r) => r.bossMaxS.bigboar);
  assert.ok(s.every((v) => v >= 11), `big boar max s ${s.map((v) => v.toFixed(1)).join(' ')}`);
  assert.ok(s.filter((v) => v >= 14).length >= 5, `big boar past 14 on ${s.filter((v) => v >= 14).length}/20`);
  const late = balanced.filter((r) => r.leakedAt.slice(11, 16).some((n) => n > 0)).length;
  assert.ok(late >= 1, `late leaks on ${late}/20 seeds`);
});

test('round 2: early calls keep no more crocks than waiting and earn at most 0.03 x 3550 more', () => {
  const early = all({ difficulty: 'normal', bot: { plan: 'balanced', callEarly: true } });
  assert.ok(med(early.map((r) => r.crocks)) <= med(balanced.map((r) => r.crocks)), 'early calls keep more crocks');
  const e = med(early.map((r) => r.earned)), b = med(balanced.map((r) => r.earned));
  assert.ok(e - b <= 0.03 * 3550, `early earned ${e} vs ${b}`);
});
