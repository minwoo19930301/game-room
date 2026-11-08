// 채보 검사: 같은 곡·난이도면 늘 같은 채보, 난이도별 간격·밀도, 동시 누르기·길게 누르기 규칙,
// 스크래치와 FX 구간이 겹치지 않는지, 레인이 선율 방향을 따르는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, getTrack } from '../src/tracks.js';
import { genChart, chartInfo, fxZones, LIMITS, SCRATCH, DIFFS } from '../src/chart.js';

const EPS = 1e-6;
const all = [];
for (const m of TRACKS) for (const d of DIFFS) all.push([getTrack(m.id), d]);

test('같은 곡·난이도는 언제나 같은 채보입니다', () => {
  for (const [tr, d] of all) {
    const a = genChart(tr, d), b = genChart(tr, d);
    assert.deepEqual(a.notes, b.notes, `${tr.id} ${d}`);
    assert.deepEqual(a.fx, b.fx);
  }
});

test('노트는 시간 순서이고 곡 안에 있으며 레인은 0~4입니다', () => {
  for (const [tr, d] of all) {
    const c = genChart(tr, d);
    assert.ok(c.notes.length > 40, `${tr.id} ${d} 노트 ${c.notes.length}`);
    let prev = -1;
    for (const n of c.notes) {
      assert.ok(n.t >= prev - EPS && n.t >= 0 && n.end <= tr.lengthSec + EPS, `${tr.id} ${d}`);
      assert.ok(Number.isInteger(n.lane) && n.lane >= 0 && n.lane <= SCRATCH);
      prev = n.t;
    }
  }
});

test('건반 노트 사이 간격과 2초 밀도는 난이도 한도를 지킵니다', () => {
  for (const [tr, d] of all) {
    const L = LIMITS[d], c = genChart(tr, d);
    const times = [...new Set(c.notes.filter((n) => n.lane !== SCRATCH).map((n) => n.t.toFixed(4)))].map(Number);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= L.gapSec - 1e-3, `${tr.id} ${d} 간격 ${(times[i] - times[i - 1]).toFixed(3)} @${times[i].toFixed(2)}`);
    for (let i = 0, j = 0; i < times.length; i++) { while (times[j] <= times[i] - 2) j++; assert.ok(i - j + 1 <= L.win2s + 1, `${tr.id} ${d} 2초에 ${i - j + 1}개`); }
  }
});

test('쉬움은 동시 누르기가 없고, 쉬움 < 보통 < 어려움 순으로 노트가 많습니다', () => {
  for (const m of TRACKS) {
    const tr = getTrack(m.id);
    const [e, n, h] = DIFFS.map((d) => genChart(tr, d));
    const keyTimes = e.notes.filter((x) => x.lane !== SCRATCH).map((x) => x.t.toFixed(4));
    assert.equal(new Set(keyTimes).size, keyTimes.length, `${m.id} 쉬움 동시 누르기`);
    assert.ok(e.count < n.count && n.count < h.count, `${m.id} ${e.count} ${n.count} ${h.count}`);
    assert.ok(e.stars <= n.stars && n.stars <= h.stars, `${m.id} 별`);
  }
});

test('길게 누르기는 같은 레인의 다음 노트와 겹치지 않습니다', () => {
  for (const [tr, d] of all) {
    const c = genChart(tr, d);
    for (const n of c.notes) {
      if (!n.len) continue;
      assert.notEqual(n.lane, SCRATCH);
      const next = c.notes.find((x) => x.lane === n.lane && x.t > n.t + EPS);
      if (next) assert.ok(n.end < next.t - 0.05, `${tr.id} ${d} 길게 누르기 겹침 @${n.t.toFixed(2)}`);
    }
  }
});

test('FX 구간: 빌드업마다 필터 스윕이 드롭 직전에 끝나고, 스크래치 노트와 겹치지 않습니다', () => {
  for (const [tr, d] of all) {
    const fx = fxZones(tr, d);
    const builds = tr.sections.filter((s) => s.kind === 'build');
    for (const s of builds) assert.ok(fx.some((z) => z.kind === 'sweep' && z.b1 === s.b1 && z.b0 >= s.b0), `${tr.id} ${d} 스윕`);
    if (d !== 'easy') assert.ok(fx.some((z) => z.kind === 'wobble'), `${tr.id} ${d} 필터 웨이브`);
    for (const z of fx) {
      assert.ok(z.t1 - z.t0 >= 1.5 && z.t1 - z.t0 <= 8.5, `${tr.id} FX 길이 ${(z.t1 - z.t0).toFixed(2)}`);
      const clash = genChart(tr, d).notes.filter((n) => n.lane === SCRATCH && n.t > z.t0 - 0.3 && n.t < z.t1 + 0.3);
      assert.equal(clash.length, 0, `${tr.id} ${d} FX 와 스크래치 겹침`);
    }
  }
});

test('레인은 선율이 오르면 오른쪽, 내리면 왼쪽으로 움직입니다(대부분)', () => {
  for (const m of TRACKS) {
    const tr = getTrack(m.id);
    const ev = new Map(tr.events.filter((e) => e.id).map((e) => [e.id, e]));
    const c = genChart(tr, 'normal');
    const lead = c.notes.filter((n) => n.src === 'lead');
    let agree = 0, total = 0;
    for (let i = 1; i < lead.length; i++) {
      const a = ev.get(lead[i - 1].eid), b = ev.get(lead[i].eid);
      if (!a || !b || a.m === b.m || lead[i].t - lead[i - 1].t > 1.5) continue;
      total++;
      if (Math.sign(b.m - a.m) === Math.sign(lead[i].lane - lead[i - 1].lane)) agree++;
    }
    assert.ok(total > 20 && agree / total >= 0.6, `${m.id} 방향 일치 ${(agree / total).toFixed(2)}`);
  }
});

test('플레이어가 맡는 소리(owned)는 채보 노트가 가리키는 리드·화음뿐입니다', () => {
  for (const [tr, d] of all) {
    const c = genChart(tr, d);
    const ids = new Set(tr.events.filter((e) => e.k === 'L' || (e.k === 'c' && e.ch)).map((e) => e.id));
    for (const id of c.owned) assert.ok(ids.has(id), `${tr.id} ${d} ${id}`);
    assert.equal(c.owned.size, new Set(c.notes.filter((n) => n.eid).map((n) => n.eid)).size);
  }
});

test('고르기 화면 칩 정보는 채보와 같습니다', () => {
  for (const [tr, d] of all) {
    const c = genChart(tr, d), info = chartInfo(tr, d);
    assert.deepEqual(info, { stars: c.stars, count: c.count });
    assert.ok(info.stars >= 1 && info.stars <= 10);
  }
});
