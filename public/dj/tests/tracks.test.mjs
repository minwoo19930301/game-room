// 곡 데이터 검사: 곡 수·길이·장르, 곡 구조(인트로→빌드업→드롭→브레이크→드롭→아웃트로), 연출(라이저·롤·임팩트·사이드체인),
// 선율이 조성과 화음에 맞는지, 클래식 리믹스가 퍼블릭 도메인 원곡 선율을 그대로 쓰는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, getTrack, BUILD_ERRORS, parseKey, chordPcs } from '../src/tracks.js';
import { getSong } from '../lib/songs.js';

const mod = (x) => ((x % 12) + 12) % 12;
const built = TRACKS.map((m) => getTrack(m.id));
const REQUIRED_GENRES = ['PROGRESSIVE HOUSE', 'FUTURE BASS', 'TRANCE', 'BIG ROOM', 'DRUM & BASS', 'SYNTHWAVE', 'ELECTRO HOUSE', 'LO-FI HOUSE', 'HARDSTYLE', 'MOOMBAHTON', 'CLASSIC REMIX'];

test('곡은 12곡 이상이고 이름·표지·정보가 모두 있습니다', () => {
  assert.ok(TRACKS.length >= 12, `곡 ${TRACKS.length}개`);
  assert.equal(new Set(TRACKS.map((t) => t.id)).size, TRACKS.length);
  assert.equal(new Set(TRACKS.map((t) => t.title)).size, TRACKS.length);
  for (const t of TRACKS) {
    assert.match(t.title, /[가-힣]/, `${t.id} 한국어 제목`);
    assert.match(t.en, /^[A-Za-z][A-Za-z ]+$/, `${t.id} 영어 제목`);
    assert.ok(t.bpm >= 85 && t.bpm <= 180, `${t.id} BPM ${t.bpm}`);
    assert.doesNotThrow(() => parseKey(t.key), `${t.id} 조 ${t.key}`);
    assert.ok(Number.isFinite(t.cover.hue) && typeof t.cover.motif === 'string', `${t.id} 표지`);
    assert.ok(t.mood && t.genre, `${t.id} 분위기·장르`);
  }
});

test('곡 길이는 60~120초입니다', () => {
  for (const t of TRACKS) assert.ok(t.lengthSec >= 60 && t.lengthSec <= 120, `${t.id} ${t.lengthSec}초`);
});

test('요청한 디제잉 장르를 모두 담고, 클래식 리믹스는 2곡 이상입니다', () => {
  const genres = TRACKS.map((t) => t.genre);
  for (const g of REQUIRED_GENRES) assert.ok(genres.includes(g), `${g} 없음`);
  assert.ok(genres.filter((g) => g === 'CLASSIC REMIX').length >= 2);
});

test('선율 표기를 모두 읽었습니다(마디 길이 오류 없음)', () => {
  assert.deepEqual(BUILD_ERRORS, []);
});

test('곡 구조: 인트로 → 빌드업 → 드롭 → 브레이크 → 빌드업 → 드롭 → 아웃트로', () => {
  for (const tr of built) {
    const kinds = tr.sections.map((s) => s.kind).join(' ');
    assert.equal(kinds, 'intro build drop break build drop outro', tr.id);
    let b = 0;
    for (const s of tr.sections) { assert.equal(s.b0, b, `${tr.id} 구간 이음`); b = s.b1; }
    assert.equal(b, tr.beats, tr.id);
  }
});

test('이벤트는 박 순서대로이고 음높이·길이가 정상 범위입니다', () => {
  for (const tr of built) {
    let prev = -1;
    for (const e of tr.events) {
      assert.ok(e.b >= prev - 1e-9, `${tr.id} 순서`);
      prev = e.b;
      assert.ok(e.b >= 0 && e.b <= tr.beats + 4, `${tr.id} 박 ${e.b}`);
      if (e.k === 'n' || e.k === 'L') { assert.ok(e.m >= 24 && e.m <= 100, `${tr.id} 음 ${e.m}`); assert.ok(e.d > 0); }
      if (e.k === 'c') { assert.ok(e.ms.length >= 3 && e.ms.every((m) => m >= 36 && m <= 96), `${tr.id} 화음`); assert.ok(e.d > 0); }
    }
  }
});

test('빌드업엔 라이저·스네어 롤·리버스, 드롭엔 임팩트·크래시와 사이드체인 킥이 있습니다', () => {
  for (const tr of built) {
    for (const s of tr.sections) {
      const inS = tr.events.filter((e) => e.b >= s.b0 - 1e-6 && e.b < s.b1 - 1e-6);
      if (s.kind === 'build') {
        const riser = inS.find((e) => e.k === 'x' && e.i === 'riser');
        assert.ok(riser, `${tr.id} 라이저`);
        assert.ok(Math.abs(riser.b + riser.d - s.b1) < 1e-6, `${tr.id} 라이저가 드롭에서 끝남`);
        const rollHits = inS.filter((e) => e.k === 'd' && (e.i === 'snare' || e.i === 'rim') && e.b >= s.b1 - 4);
        assert.ok(rollHits.length >= 6, `${tr.id} 롤 ${rollHits.length}`);
        assert.ok(inS.some((e) => e.k === 'x' && e.i === 'reverse'), `${tr.id} 리버스`);
      }
      if (s.kind === 'drop') {
        assert.ok(inS.some((e) => e.k === 'x' && e.i === 'impact' && e.b === s.b0), `${tr.id} 임팩트`);
        assert.ok(inS.some((e) => e.k === 'd' && e.i === 'crash' && e.b === s.b0), `${tr.id} 크래시`);
        const kicks = inS.filter((e) => e.k === 'd' && e.i === 'kick');
        assert.ok(kicks.length >= s.bars, `${tr.id} 킥`);
        assert.ok(kicks.every((k) => k.sc >= 0.5), `${tr.id} 사이드체인 깊이`);
        assert.ok(inS.some((e) => e.k === 'L'), `${tr.id} 드롭 리드`);
      }
    }
  }
});

test('오리지널 곡의 리드 선율은 조성 안의 음이고, 센 박은 화음 구성음입니다', () => {
  for (const tr of built.filter((t) => !t.remix)) {
    const key = parseKey(tr.key);
    const scale = new Set(key.scale.map((d) => mod(key.tonic + d)));
    if (key.minor) scale.add(mod(key.tonic + 11)); // 화성단음계의 이끎음
    const leads = tr.events.filter((e) => e.k === 'L');
    assert.ok(leads.length > 60, `${tr.id} 리드 ${leads.length}`);
    for (const e of leads) assert.ok(scale.has(mod(e.m)), `${tr.id} 조성 밖 음 ${e.m} @${e.b}`);
    const strong = leads.filter((e) => Math.abs(e.b % 2) < 1e-6);
    const fit = strong.filter((e) => chordPcs(tr.chordAt(e.b)).includes(mod(e.m))).length / strong.length;
    assert.ok(fit >= 0.75, `${tr.id} 센 박 화음음 비율 ${fit.toFixed(2)}`);
  }
});

test('클래식 리믹스는 퍼블릭 도메인 원곡 선율을 박 그대로 따라갑니다', () => {
  for (const tr of built.filter((t) => t.remix)) {
    const song = getSong(tr.remix.song);
    assert.ok(song, `${tr.id} 원곡 ${tr.remix.song}`);
    assert.ok(/퍼블릭 도메인/.test(tr.remix.note));
    const drop = tr.sections.find((s) => s.kind === 'drop');
    const leads = tr.events.filter((e) => e.k === 'L' && e.b >= drop.b0 && e.b < drop.b0 + 8);
    assert.ok(leads.length >= 4, tr.id);
    const pcs = new Set(song.parts.melody.map((n) => mod(n[2])));
    for (const e of leads) assert.ok(pcs.has(mod(e.m)), `${tr.id} 원곡에 없는 음 ${e.m}`);
  }
});

test('「Faded」 느낌 곡: 단조, 피아노 화음, 보컬 찹 리드, 사이드체인 슈퍼소 드롭', () => {
  const tr = getTrack('faint-lighthouse');
  assert.ok(parseKey(tr.key).minor);
  assert.ok(tr.events.some((e) => e.k === 'c' && tr.presets[e.i].voice === 'piano'), '피아노 화음');
  const drop = tr.sections.find((s) => s.kind === 'drop');
  const inDrop = tr.events.filter((e) => e.b >= drop.b0 && e.b < drop.b1);
  assert.ok(inDrop.some((e) => e.k === 'L' && tr.presets[e.i].voice === 'chop'), '보컬 찹 리드');
  assert.ok(inDrop.some((e) => e.k === 'c' && tr.presets[e.i].voice === 'saw'), '슈퍼소 화음');
  assert.ok(inDrop.filter((e) => e.i === 'kick').every((k) => k.sc >= 0.7), '깊은 사이드체인');
});
