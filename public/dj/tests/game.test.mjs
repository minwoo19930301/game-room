// 판정 검사: 판정 폭, 길게 누르기, FX 구간과 DROP, 게이지와 실패, 점수·등급,
// 그리고 모든 곡·난이도를 자동 연주로 끝까지 쳐서 만점(S, 풀 콤보)이 나오는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, getTrack } from '../src/tracks.js';
import { genChart, SCRATCH, DIFFS } from '../src/chart.js';
import { createRun, press, release, tick, finish, autoInputs, WINDOWS, GAUGE, gradeOf } from '../src/game.js';

const STEP = 1 / 240;

// 실제 화면처럼 프레임마다 자동 입력 → 판정을 돌립니다. jitter 는 사람 손처럼 어긋나는 정도(초).
function play(chart, difficulty, { jitter = 0, seed = 1 } = {}) {
  const run = createRun(chart, { difficulty });
  const down = new Set();
  let s = seed;
  const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const queue = [];
  const end = chart.lengthSec + 2;
  for (let t = -1; t < end; t += STEP) {
    for (const a of autoInputs(run, t, down)) {
      if (a.down) {
        if (down.has(a.lane) || queue.some((q) => q.lane === a.lane)) continue;
        queue.push({ lane: a.lane, at: a.t + (R() * 2 - 1) * jitter });
      } else if (down.has(a.lane)) { down.delete(a.lane); release(run, a.lane, t); }
    }
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= t) { const q = queue.splice(i, 1)[0]; down.add(q.lane); press(run, q.lane, q.at); }
    tick(run, t);
  }
  return finish(run);
}

test('판정 폭은 쉬움 > 보통 > 어려움 순으로 넉넉합니다', () => {
  for (const k of ['perfect', 'great', 'good']) assert.ok(WINDOWS.easy[k] > WINDOWS.normal[k] && WINDOWS.normal[k] > WINDOWS.hard[k], k);
  assert.ok(GAUGE.easy.miss > GAUGE.normal.miss && GAUGE.normal.miss > GAUGE.hard.miss);
});

test('판정 경계: PERFECT · GREAT · GOOD, 그보다 멀면 빈 누르기', () => {
  const chart = { difficulty: 'normal', notes: [{ t: 1, lane: 0, len: 0, b: 2 }, { t: 2, lane: 1, len: 0, b: 4 }, { t: 3, lane: 2, len: 0, b: 6 }, { t: 4, lane: 3, len: 0, b: 8 }], fx: [] };
  chart.notes.forEach((n, i) => { n.id = i; n.end = n.t; });
  const W = WINDOWS.normal;
  const run = createRun(chart, { difficulty: 'normal' });
  assert.equal(press(run, 0, 1 + W.perfect - 0.002).judge, 'perfect');
  const g = press(run, 1, 2 - W.great + 0.002);
  assert.equal(g.judge, 'great');
  assert.ok(g.dt < 0, '빠름');
  assert.equal(press(run, 2, 3 + W.good - 0.002).judge, 'good');
  assert.equal(press(run, 3, 4 - W.good - 0.03).kind, 'empty');
  assert.equal(run.fast, 1);
  assert.equal(run.slow, 1);
  tick(run, 4 + W.good + 0.01);
  assert.equal(run.counts.miss, 1);
  assert.equal(run.combo, 0);
  assert.equal(run.maxCombo, 3);
});

test('길게 누르기: 끝까지 누르면 성공, 일찍 떼면 끊김', () => {
  const mk = () => { const c = { difficulty: 'normal', notes: [{ id: 0, t: 1, lane: 1, len: 2, b: 2, end: 2 }], fx: [] }; return createRun(c, { difficulty: 'normal' }); };
  const a = mk();
  press(a, 1, 1);
  tick(a, 1.5);
  assert.equal(a.notes[0].state, 'holding');
  tick(a, 2.01);
  assert.equal(a.notes[0].state, 'hit');
  assert.equal(a.counts.perfect, 2);
  const b = mk();
  press(b, 1, 1);
  const r = release(b, 1, 1.3);
  assert.equal(r[0].kind, 'break');
  assert.equal(b.counts.miss, 1);
});

test('FX 구간: 끝까지 꾹 누르면 PERFECT 와 DROP, 안 누르면 MISS', () => {
  const zone = { id: 'fx0', kind: 'sweep', t0: 1, t1: 4, b0: 2, b1: 8, lane: SCRATCH, label: '필터 스윕' };
  const held = createRun({ difficulty: 'normal', notes: [], fx: [zone] }, { difficulty: 'normal' });
  assert.equal(press(held, SCRATCH, 0.9).kind, 'fx');
  const out = tick(held, 4.01);
  assert.equal(out[0].judge, 'perfect');
  assert.equal(out[0].drop, true);
  const half = createRun({ difficulty: 'normal', notes: [], fx: [zone] }, { difficulty: 'normal' });
  press(half, SCRATCH, 1);
  release(half, SCRATCH, 2.3);
  assert.equal(tick(half, 4.01)[0].judge, 'good');
  const none = createRun({ difficulty: 'normal', notes: [], fx: [zone] }, { difficulty: 'normal' });
  assert.equal(tick(none, 4.01)[0].judge, 'miss');
});

test('모든 곡·난이도: 자동 연주는 100만 점, S, 풀 콤보, FX 전부 성공', () => {
  for (const m of TRACKS) {
    const tr = getTrack(m.id);
    for (const d of DIFFS) {
      const r = play(genChart(tr, d), d);
      assert.equal(r.score, 1000000, `${m.id} ${d} 점수 ${r.score}`);
      assert.equal(r.grade, 'S');
      assert.ok(r.fullCombo && !r.failed);
      assert.equal(r.fxOk, r.fxTotal);
    }
  }
});

test('손이 조금 어긋나도(±80ms) 보통은 깨고, 아무것도 안 치면 보통·어려움은 실패, 쉬움은 끝까지 갑니다', () => {
  const tr = getTrack('static-pulse');
  const human = play(genChart(tr, 'normal'), 'normal', { jitter: 0.08, seed: 7 });
  assert.ok(!human.failed && human.accuracy > 0.75, `정확도 ${human.accuracy.toFixed(3)}`);
  assert.ok(human.counts.great + human.counts.good > 0);
  const idle = (d) => { const c = genChart(tr, d), run = createRun(c, { difficulty: d }); for (let t = 0; t < c.lengthSec + 1; t += 0.05) tick(run, t); return finish(run); };
  for (const d of ['normal', 'hard']) { const r = idle(d); assert.ok(r.failed, d); assert.equal(r.grade, 'F'); }
  const easy = idle('easy');
  assert.ok(!easy.failed, '쉬움은 게이지가 바닥나지 않음');
  assert.equal(easy.grade, 'D');
});

test('등급 기준', () => {
  assert.equal(gradeOf(0.96, false), 'S');
  assert.equal(gradeOf(0.9, false), 'A');
  assert.equal(gradeOf(0.8, false), 'B');
  assert.equal(gradeOf(0.7, false), 'C');
  assert.equal(gradeOf(0.3, false), 'D');
  assert.equal(gradeOf(0.99, true), 'F');
});
