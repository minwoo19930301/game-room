// 채보: 곡 이벤트에서 노트를 결정적으로 뽑습니다(같은 곡·난이도면 언제나 같은 채보).
// 레인 0~3 = D F J K 건반, 4 = 턴테이블(스크래치·FX).
//   - 건반 노트는 리드 선율을 우선으로 따라가고(음이 오르면 오른쪽), 빈 곳은 화음·킥·박수로 채웁니다.
//   - 스크래치 노트는 드롭의 프레이즈 머리에, FX 구간은 빌드업 끝(필터 스윕)과 브레이크(필터 웨이브)에 둡니다.
// 다른 파일을 불러오지 않습니다(tracks.js 결과 객체만 받습니다).

export const LANE_KEYS = ['D', 'F', 'J', 'K'];
export const SCRATCH = 4;
export const DIFFS = ['easy', 'normal', 'hard'];
export const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
export const LIMITS = {
  easy: { grid: 0.5, gapSec: 0.4, win2s: 5, hold: [2, 0.9], chordRate: 0, scratchEvery: 8, fxBreak: false, fill: 2, fxThin: 0 },
  normal: { grid: 0.25, gapSec: 0.2, win2s: 9, hold: [1.5, 0.6], chordRate: 0.05, scratchEvery: 4, fxBreak: true, fill: 1, fxThin: 1.6 },
  hard: { grid: 0.25, gapSec: 0.11, win2s: 15, hold: [1, 0.42], chordRate: 0.12, scratchEvery: 2, fxBreak: true, fill: 0.5, fxThin: 1 },
};
const STARS = { easy: [1, 1.2, 1.6, 1, 4], normal: [4, 2.4, 1.1, 3, 7], hard: [7, 4, 0.8, 6, 10] };
const EPS = 1e-6;

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const posPrio = (b) => {
  const p = ((b % 4) + 4) % 4;
  const bar = ((b % 16) + 16) % 16;
  if (p < EPS) return bar < EPS ? 6 : 5;
  if (Math.abs(p - 2) < EPS) return 4.5;
  if (Math.abs(p - Math.round(p)) < 0.02) return 4;
  if (Math.abs(p * 2 - Math.round(p * 2)) < 0.04) return 3;
  return 2;
};

/** FX 구간(빌드업 끝 필터 스윕, 브레이크 필터 웨이브) */
export function fxZones(track, difficulty = 'normal') {
  const L = LIMITS[difficulty] || LIMITS.normal;
  const spb = 60 / track.bpm, barSec = spb * 4;
  const out = [];
  let breaks = 0;
  for (const s of track.sections) {
    if (s.kind === 'build') {
      const nb = Math.min(s.bars, Math.max(2, Math.min(4, Math.round(5.5 / barSec))));
      out.push({ kind: 'sweep', b0: s.b1 - nb * 4, b1: s.b1, label: '필터 스윕' });
    } else if (s.kind === 'break' && L.fxBreak && s.bars >= 4 && breaks++ === 0) {
      const nb = Math.min(s.bars - 2, Math.max(1, Math.min(2, Math.round(4.5 / barSec))));
      out.push({ kind: 'wobble', b0: s.b0 + 4, b1: s.b0 + 4 + nb * 4, label: '필터 웨이브' });
    }
  }
  return out.map((z, i) => ({ ...z, id: 'fx' + i, lane: SCRATCH, t0: z.b0 * spb, t1: z.b1 * spb }));
}

function candidates(track, L) {
  const out = new Map();
  const add = (b, c) => {
    const q = Math.round(b / L.grid) * L.grid;
    const k = q.toFixed(3);
    const p = out.get(k);
    if (!p || c.prio > p.prio) out.set(k, { ...c, b: q, raw: b });
  };
  const melodic = [];
  for (const e of track.events) {
    if (e.k === 'L') { add(e.b, { prio: posPrio(e.b) + 2 + (e.d >= 1 ? 0.5 : 0), midi: e.m, dur: e.d, src: 'lead', eid: e.id }); melodic.push(e.b); }
    else if (e.k === 'c' && e.ch) { add(e.b, { prio: posPrio(e.b) + 1, midi: e.top, dur: e.d, src: 'chord', eid: e.id }); melodic.push(e.b); }
  }
  melodic.sort((a, b) => a - b);
  const near = (b) => {
    let lo = 0, hi = melodic.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (melodic[m] < b) lo = m + 1; else hi = m; }
    const d1 = lo < melodic.length ? melodic[lo] - b : Infinity, d0 = lo ? b - melodic[lo - 1] : Infinity;
    return Math.min(d0, d1);
  };
  for (const e of track.events) {
    if (e.k !== 'd' || !(e.i === 'kick' || e.i === 'clap' || e.i === 'snare')) continue;
    if (e.v < 0.5) continue;
    if (near(e.b) < L.fill - EPS) continue;
    add(e.b, { prio: posPrio(e.b) - (e.i === 'kick' ? 1.5 : 1.2), midi: null, dur: 0, src: e.i === 'kick' ? 'kick' : 'snare' });
  }
  return [...out.values()].filter((c) => c.b < track.beats - EPS);
}

function fits(acc, c, gap, win2s) {
  let lo = 0, hi = acc.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (acc[m].t < c.t) lo = m + 1; else hi = m; }
  const prev = acc[lo - 1], next = acc[lo];
  if ((prev && c.t - prev.t < gap - EPS) || (next && next.t - c.t < gap - EPS)) return -1;
  let n = 1;
  for (let i = lo - 1; i >= 0 && acc[i].t > c.t - 2 + EPS; i--) n++;
  // 이 노트를 포함하는 2초 창을 대략 검사합니다(앞뒤 각 1초).
  let n2 = 1;
  for (let i = lo - 1; i >= 0 && acc[i].t > c.t - 1; i--) n2++;
  for (let i = lo; i < acc.length && acc[i].t < c.t + 1; i++) n2++;
  if (n > win2s || n2 > win2s) return -1;
  return lo;
}

/** 채보 만들기 */
export function genChart(track, difficulty = 'normal') {
  const L = LIMITS[difficulty] || LIMITS.normal;
  const spb = 60 / track.bpm;
  const R = rng(hash(`${track.id}|${difficulty}`));
  const fx = fxZones(track, difficulty);
  const inFx = (b) => fx.find((z) => b > z.b0 - EPS && b < z.b1 - EPS);
  let cands = candidates(track, L).map((c) => ({ ...c, t: c.b * spb }));
  if (!L.fxThin) cands = cands.filter((c) => !inFx(c.b));
  cands.sort((a, b) => b.prio - a.prio || a.b - b.b);
  const acc = [];
  for (const c of cands) {
    const z = inFx(c.b);
    const gap = z && L.fxThin ? L.gapSec * L.fxThin : L.gapSec;
    const at = fits(acc, c, gap, L.win2s);
    if (at >= 0) acc.splice(at, 0, c);
  }

  // 레인: 앞뒤 3초 선율 음역에 비춰 높은 음은 오른쪽, 낮은 음은 왼쪽(건반처럼). 북 노트는 킥=바깥·박수=안쪽.
  const mel = acc.filter((c) => c.midi != null);
  const notes = [];
  let lane = 1, lastMidi = null, lastT = -9, same = 0, kickSide = 0, snareSide = 0, w0 = 0, w1 = 0;
  for (let i = 0; i < acc.length; i++) {
    const c = acc[i];
    let next;
    if (c.midi == null) {
      next = c.src === 'kick' ? ((kickSide++ % 2) ? 3 : 0) : ((snareSide++ % 2) ? 2 : 1);
    } else {
      while (w0 < mel.length && mel[w0].t < c.t - 3) w0++;
      while (w1 < mel.length && mel[w1].t <= c.t + 3) w1++;
      let lo = Infinity, hi = -Infinity;
      for (let k = w0; k < w1; k++) { lo = Math.min(lo, mel[k].midi); hi = Math.max(hi, mel[k].midi); }
      if (hi - lo < 7) { const mid = (hi + lo) / 2; lo = mid - 3.5; hi = mid + 3.5; }
      next = Math.max(0, Math.min(3, Math.floor(((c.midi - lo) / (hi - lo + 0.001)) * 4)));
      // 같은 음을 빠르게 되풀이하면 옆 레인으로 번갈아 칩니다(어려움·보통).
      if (c.midi === lastMidi && next === lane && difficulty !== 'easy' && c.t - lastT < 0.3) next = lane + (lane >= 2 ? -1 : 1);
    }
    if (next === lane && i) {
      if (++same >= (difficulty === 'hard' ? 2 : 3) && c.t - lastT < 0.6) { next = lane + (lastMidi != null && c.midi != null && c.midi < lastMidi ? -1 : 1); if (next > 3) next = 2; if (next < 0) next = 1; same = 0; }
    } else same = 0;
    lane = next;
    if (c.midi != null) lastMidi = c.midi;
    lastT = c.t;
    notes.push({ b: c.b, t: c.t, lane, len: 0, src: c.src, eid: c.eid, prio: c.prio, dur: c.dur });
  }

  // 길게 누르기: 긴 리드 음이고 다음 노트까지 여유가 있을 때
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.src !== 'lead' || !(n.dur >= L.hold[0] - EPS)) continue;
    const nextB = i + 1 < notes.length ? notes[i + 1].b : track.beats;
    const endB = Math.min(n.b + n.dur, nextB - 0.5);
    if (endB - n.b >= L.hold[0] - 0.25 - EPS && (endB - n.b) * spb >= L.hold[1]) n.len = Math.round((endB - n.b) * 1000) / 1000;
  }

  // 동시 누르기(보통·어려움): 드롭의 센 박에서 가끔
  const drops = track.sections.filter((s) => s.kind === 'drop');
  const inDrop = (b) => drops.some((s) => b >= s.b0 - EPS && b < s.b1 - EPS);
  const out = [];
  let chords = 0;
  const jumpGap = Math.max(0.34, L.gapSec * 2);
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    out.push(n);
    if (!L.chordRate || n.len || n.prio < 5 || !inDrop(n.b)) continue;
    const pg = i ? n.t - notes[i - 1].t : Infinity, ng = i + 1 < notes.length ? notes[i + 1].t - n.t : Infinity;
    if (pg < jumpGap || ng < jumpGap) continue;
    if (chords >= Math.ceil(notes.length * L.chordRate) || R() > L.chordRate * 4) continue;
    let partner = 3 - n.lane;
    if (partner === n.lane) partner = n.lane === 1 ? 2 : 1;
    out.push({ ...n, lane: partner, eid: undefined, src: 'chord2' });
    chords++;
  }

  // 스크래치: 드롭 프레이즈 머리(첫 마디는 FX 끝과 겹치니 비움), 어려움은 필인에도
  const S = L.scratchEvery;
  for (const s of drops) {
    for (let i = S / 2; i < s.bars; i += S) {
      const b = s.b0 + Math.max(1, Math.round(i)) * 4;
      if (b >= s.b1) continue;
      out.push({ b, t: b * spb, lane: SCRATCH, len: 0, src: 'scratch' });
    }
    if (difficulty === 'hard') for (let i = 7; i < s.bars; i += 8) { const b = s.b0 + i * 4 + 3; out.push({ b, t: b * spb, lane: SCRATCH, len: 0, src: 'scratch' }); }
  }
  if (difficulty === 'hard') for (const s of track.sections) if (s.kind === 'intro' || s.kind === 'outro') for (let i = 2; i < s.bars; i += 4) { const b = s.b0 + i * 4; out.push({ b, t: b * spb, lane: SCRATCH, len: 0, src: 'scratch' }); }
  // 쉬움: 스크래치와 너무 가까운 건반 노트는 뺍니다.
  let final = out;
  if (difficulty === 'easy') {
    const sc = out.filter((n) => n.lane === SCRATCH).map((n) => n.t);
    final = out.filter((n) => n.lane === SCRATCH || !sc.some((t) => Math.abs(t - n.t) < L.gapSec));
  }
  final.sort((a, b) => a.t - b.t || a.lane - b.lane);
  final.forEach((n, i) => { n.id = i; n.end = n.t + n.len * spb; delete n.prio; delete n.dur; });

  // 통계·별
  const keys = final.filter((n) => n.lane !== SCRATCH);
  const count = final.length + fx.length;
  const first = final.length ? final[0].t : 0, endT = final.length ? final[final.length - 1].t : 0;
  const nps = final.length / Math.max(10, endT - first);
  let peak = 0;
  for (let i = 0, j = 0; i < final.length; i++) { while (final[j].t < final[i].t - 2 + EPS) j++; peak = Math.max(peak, (i - j + 1) / 2); }
  const [sb, ref, k, lo, hi] = STARS[difficulty] || STARS.normal;
  const stars = Math.max(lo, Math.min(hi, Math.round(sb + (nps - ref) * k + (peak - ref * 1.6) * 0.25)));
  const owned = new Set(final.filter((n) => n.eid).map((n) => n.eid));
  return {
    trackId: track.id, difficulty, bpm: track.bpm, notes: final, fx, owned, count,
    taps: keys.filter((n) => !n.len).length, holds: keys.filter((n) => n.len).length, scratches: final.length - keys.length, chords,
    nps: Math.round(nps * 100) / 100, peak, stars, lengthSec: track.lengthSec,
  };
}

const infoCache = new Map();
/** 고르기 화면 난이도 칩용 { stars, count } */
export function chartInfo(track, difficulty) {
  const k = track.id + '|' + difficulty;
  if (!infoCache.has(k)) { const c = genChart(track, difficulty); infoCache.set(k, { stars: c.stars, count: c.count }); }
  return infoCache.get(k);
}
