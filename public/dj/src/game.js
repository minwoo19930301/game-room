// 판정·콤보·게이지·점수. 시간은 모두 곡 시작 기준 초입니다. 화면·소리와 상관없는 순수 로직이라 Node 에서 시험합니다.
//   const run = createRun(chart, { difficulty: 'normal' });
//   press(run, lane, t) / release(run, lane, t) / tick(run, t) → 판정 결과 목록,  finish(run) → 결과 요약
import { SCRATCH } from './chart.js';

// 판정 폭(초, ±). 사용자 의견("생각보다 어려움")에 맞춰 넉넉하게 잡았습니다.
export const WINDOWS = {
  easy: { perfect: 0.06, great: 0.1, good: 0.15 },
  normal: { perfect: 0.045, great: 0.085, good: 0.13 },
  hard: { perfect: 0.035, great: 0.07, good: 0.11 },
};
export const WEIGHT = { perfect: 1, great: 0.7, good: 0.35, miss: 0 };
export const GAUGE = {
  easy: { start: 70, perfect: 1.2, great: 0.9, good: 0.4, miss: -2.5, floor: 2 },
  normal: { start: 70, perfect: 1, great: 0.7, good: 0.2, miss: -4.5, floor: 0 },
  hard: { start: 70, perfect: 0.8, great: 0.5, good: 0, miss: -7, floor: 0 },
};
export const GRADES = [['S', 0.95], ['A', 0.88], ['B', 0.78], ['C', 0.65], ['D', 0]];
const HOLD_TOL = { easy: 0.22, normal: 0.16, hard: 0.12 };

export function createRun(chart, { difficulty = chart.difficulty || 'normal' } = {}) {
  const notes = chart.notes.map((n) => ({ ...n, state: 'pending' }));
  const fx = chart.fx.map((z) => ({ ...z, state: 'pending', held: 0, downAt: null, result: null }));
  const units = notes.reduce((a, n) => a + (n.len ? 2 : 1), 0) + fx.length;
  return {
    difficulty, notes, fx, units,
    W: WINDOWS[difficulty] || WINDOWS.normal,
    G: GAUGE[difficulty] || GAUGE.normal,
    holdTol: HOLD_TOL[difficulty] || 0.16,
    gauge: (GAUGE[difficulty] || GAUGE.normal).start,
    combo: 0, maxCombo: 0, judged: 0, weight: 0,
    counts: { perfect: 0, great: 0, good: 0, miss: 0 }, fast: 0, slow: 0,
    fxOk: 0, failed: false, failedAt: null, cursor: 0, held: new Map(), history: [], lastHist: -1, t: 0,
  };
}

function judgeOf(run, dt) {
  const a = Math.abs(dt);
  if (a <= run.W.perfect) return 'perfect';
  if (a <= run.W.great) return 'great';
  if (a <= run.W.good) return 'good';
  return null;
}
function apply(run, judge, t) {
  run.counts[judge]++;
  run.judged++;
  run.weight += WEIGHT[judge];
  if (judge === 'miss') run.combo = 0;
  else { run.combo++; run.maxCombo = Math.max(run.maxCombo, run.combo); }
  const g = run.G[judge];
  run.gauge = Math.max(run.G.floor, Math.min(100, run.gauge + g));
  if (run.gauge <= 0 && !run.failed) { run.failed = true; run.failedAt = t; }
}

/** 건반·턴테이블 누르기. 결과: { kind: 'note'|'fx'|'empty', judge, note, dt } */
export function press(run, lane, t) {
  if (run.failed) return { kind: 'empty' };
  const out = [];
  // FX 구간: 턴테이블을 누르고 있으면 효과가 걸립니다.
  if (lane === SCRATCH) {
    const z = run.fx.find((f) => f.state !== 'done' && t >= f.t0 - 0.25 && t < f.t1);
    if (z) {
      z.downAt = Math.max(t, z.t0);
      z.state = 'holding';
      return { kind: 'fx', zone: z };
    }
  }
  // 이 레인에서 판정 폭 안의 가장 가까운 대기 노트
  let best = null, bestDt = Infinity;
  for (let i = run.cursor; i < run.notes.length; i++) {
    const n = run.notes[i];
    if (n.t - t > run.W.good) break;
    if (n.state !== 'pending' || n.lane !== lane) continue;
    const dt = t - n.t;
    if (Math.abs(dt) <= run.W.good && Math.abs(dt) < Math.abs(bestDt)) { best = n; bestDt = dt; }
  }
  if (!best) return { kind: 'empty' };
  const judge = judgeOf(run, bestDt);
  best.state = best.len ? 'holding' : 'hit';
  best.judge = judge;
  best.dt = bestDt;
  if (best.len) run.held.set(lane, best);
  if (judge !== 'perfect') { if (bestDt < 0) run.fast++; else run.slow++; }
  apply(run, judge, t);
  out.push(best);
  return { kind: 'note', judge, note: best, dt: bestDt };
}

/** 손 떼기: 길게 누르기를 일찍 놓으면 끊김(MISS), FX 는 누른 시간을 더합니다. */
export function release(run, lane, t) {
  const res = [];
  if (lane === SCRATCH) {
    for (const z of run.fx) if (z.state === 'holding') { z.held += Math.max(0, Math.min(t, z.t1) - z.downAt); z.downAt = null; z.state = 'pending'; z.releasedAt = t; res.push({ kind: 'fxUp', zone: z }); }
  }
  const n = run.held.get(lane);
  if (n) {
    run.held.delete(lane);
    if (t < n.end - run.holdTol) { n.state = 'broken'; apply(run, 'miss', t); res.push({ kind: 'break', note: n, judge: 'miss' }); }
    else { n.state = 'hit'; apply(run, 'perfect', t); res.push({ kind: 'holdOk', note: n, judge: 'perfect' }); }
  }
  return res;
}

function fxResult(z) {
  const r = z.held / Math.max(0.001, z.t1 - z.t0);
  return r >= 0.8 ? 'perfect' : r >= 0.6 ? 'great' : r >= 0.35 ? 'good' : 'miss';
}

/** 시간 진행: 놓친 노트, 끝까지 누른 길게 누르기, 끝난 FX 구간을 처리합니다. */
export function tick(run, t) {
  run.t = t;
  const res = [];
  if (run.failed) return res;
  while (run.cursor < run.notes.length && run.notes[run.cursor].state !== 'pending' && run.notes[run.cursor].state !== 'holding') run.cursor++;
  for (let i = run.cursor; i < run.notes.length; i++) {
    const n = run.notes[i];
    if (n.t > t + 0.2) break;
    if (n.state === 'pending' && t - n.t > run.W.good) {
      n.state = 'miss'; n.judge = 'miss';
      apply(run, 'miss', t);
      if (n.len) apply(run, 'miss', t);
      res.push({ kind: 'miss', note: n, judge: 'miss' });
    }
  }
  for (const [lane, n] of run.held) {
    if (t >= n.end) { run.held.delete(lane); n.state = 'hit'; apply(run, 'perfect', t); res.push({ kind: 'holdOk', note: n, judge: 'perfect' }); }
  }
  for (const z of run.fx) {
    if (z.state === 'done' || t < z.t1) continue;
    if (z.state === 'holding') { z.held += Math.max(0, z.t1 - z.downAt); z.dropHeld = true; }
    else z.dropHeld = z.releasedAt != null && z.t1 - z.releasedAt <= 0.25;
    z.state = 'done';
    z.result = fxResult(z);
    if (z.result !== 'miss') run.fxOk++;
    apply(run, z.result, t);
    res.push({ kind: 'fxEnd', zone: z, judge: z.result, drop: z.kind === 'sweep' && z.dropHeld && z.result !== 'miss' });
  }
  const sec = Math.floor(t * 2);
  if (sec !== run.lastHist && t >= 0) { run.lastHist = sec; run.history.push(Math.round(run.gauge)); }
  return res;
}

export function accuracy(run) { return run.judged ? run.weight / run.judged : 1; }
export function score(run) {
  const u = Math.max(1, run.units);
  return Math.round(900000 * (run.weight / u) + 100000 * (run.maxCombo / u));
}
export function gradeOf(acc, failed) {
  if (failed) return 'F';
  for (const [g, min] of GRADES) if (acc >= min) return g;
  return 'D';
}

/** 곡이 끝났을 때(남은 노트는 모두 놓친 것으로) 결과 요약 */
export function finish(run) {
  if (!run.failed) tick(run, Infinity);
  const u = Math.max(1, run.units);
  const acc = run.weight / u;
  return {
    score: score(run), accuracy: acc, grade: gradeOf(acc, run.failed), failed: run.failed,
    counts: { ...run.counts }, maxCombo: run.maxCombo, fxOk: run.fxOk, fxTotal: run.fx.length,
    fast: run.fast, slow: run.slow, units: run.units, gauge: Math.round(run.gauge), history: run.history.slice(),
    fullCombo: !run.failed && run.counts.miss === 0,
  };
}

/** 자동 연주(미리보기·시험용): 지금 눌러야 할 레인과 떼야 할 레인을 돌려줍니다. */
export function autoInputs(run, t, down) {
  const acts = [];
  for (let i = run.cursor; i < run.notes.length; i++) {
    const n = run.notes[i];
    if (n.t > t) break;
    if (n.state === 'pending' && t - n.t <= run.W.perfect) acts.push({ lane: n.lane, down: true, t: n.t });
  }
  for (const [lane, n] of run.held) if (t >= n.end - 0.02) acts.push({ lane, down: false, t });
  for (const z of run.fx) {
    if (z.state === 'pending' && t >= z.t0 && t < z.t1 - 0.05 && !down.has(SCRATCH)) acts.push({ lane: SCRATCH, down: true, t: Math.max(t, z.t0) });
  }
  // FX 가 끝나면 뗍니다.
  if (down.has(SCRATCH) && !run.fx.some((z) => z.state === 'holding') && !run.notes.some((n) => n.lane === SCRATCH && n.state === 'pending' && Math.abs(n.t - t) < 0.05)) acts.push({ lane: SCRATCH, down: false, t });
  for (const lane of down) if (lane !== SCRATCH && !run.held.has(lane) && !acts.some((a) => a.lane === lane)) acts.push({ lane, down: false, t });
  return acts;
}
