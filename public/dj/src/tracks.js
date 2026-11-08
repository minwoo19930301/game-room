// 드롭 더 비트의 곡: 이 저장소에서 직접 지은 EDM 13곡입니다(외부 음원·샘플 없음, MIT 로 함께 배포).
// 곡은 "형식(인트로→빌드업→드롭→브레이크→빌드업→드롭→아웃트로) + 장르 양식 + 화음 진행 + 훅 선율"로 적고,
// buildTrack() 이 박 단위 이벤트 목록으로 펼칩니다. 소리는 edm.js 가 냅니다.
// 클래식 리믹스 3곡은 퍼블릭 도메인 선율(../lib/songs.js, PCG 공용 음악 라이브러리 사본)을 EDM 박자 위에 얹습니다.
//
// 이벤트: { b: 박, k: 'd' 드럼 | 'n' 음 | 'c' 화음 | 'L' 리드(채보 대상) | 'x' 효과, i: 악기/프리셋, ... }
import { getSong } from '../lib/songs.js';

const PC = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];
const QUAL = {
  '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], sus2: [0, 2, 7],
  add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14], 9: [0, 4, 7, 10, 14], dim: [0, 3, 6], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
};
export const SECTION_LABEL = { intro: 'INTRO', build: 'BUILD UP', drop: 'DROP', break: 'BREAKDOWN', outro: 'OUTRO' };
export const BUILD_ERRORS = [];
const mod12 = (x) => ((x % 12) + 12) % 12;
export const midiName = (m) => ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][mod12(m)] + (Math.floor(m / 12) - 1);

export function parseKey(k) {
  const minor = /m$/.test(k);
  const name = minor ? k.slice(0, -1) : k;
  if (!(name in PC)) throw new Error('bad key ' + k);
  return { tonic: PC[name], minor, scale: minor ? MINOR : MAJOR, name: k };
}
export function parseChord(name) {
  const m = /^([A-G][#b]?)(.*)$/.exec(name);
  if (!m || !(m[1] in PC) || !(m[2] in QUAL)) throw new Error('bad chord ' + name);
  return { name, root: PC[m[1]], ivs: QUAL[m[2]] };
}
/** 화음의 음높이 집합(12음 기준) */
export const chordPcs = (ch) => [...new Set(ch.ivs.map((i) => mod12(ch.root + i)))];

/** 가까운 자리바꿈으로 화음을 쌓습니다(앞 화음이 있으면 덜 움직이는 쪽). */
export function voicing(ch, center = 64, prev = null, size = 0) {
  const pcs = chordPcs(ch);
  const n = Math.max(size || pcs.length, 3);
  let best = null, bestScore = Infinity;
  for (let inv = 0; inv < pcs.length; inv++) {
    for (let base = center - 13; base <= center + 1; base++) {
      if (mod12(base) !== pcs[inv]) continue;
      const notes = [base];
      for (let k = 1; k < n; k++) {
        const pc = pcs[(inv + k) % pcs.length];
        let m = notes[notes.length - 1] + 1;
        while (mod12(m) !== pc) m++;
        notes.push(m);
      }
      const avg = notes.reduce((a, b) => a + b, 0) / notes.length;
      let score = Math.abs(avg - center) * 0.6;
      if (prev && prev.length) {
        for (let k = 0; k < Math.min(prev.length, notes.length); k++) score += Math.abs(notes[k] - prev[k]) * 0.5;
      }
      if (notes[notes.length - 1] - notes[0] > 19) score += 6;
      if (score < bestScore) { bestScore = score; best = notes; }
    }
  }
  return best;
}
/** 베이스 음: 근음을 lo 이상 lo+11 이하에 둡니다. */
export const bassOf = (ch, lo = 33) => lo + mod12(ch.root - lo);

/** 선율 표기: "5:3 8:3 7:2 | ..." 숫자는 음계 도수(1=으뜸음, 8=한 옥타브 위, 0=한 음 아래), 뒤는 16분음표 길이, r 은 쉼표. */
export function parseMel(src, tonicMidi, scale, where = '') {
  const notes = [];
  let s = 0;
  src.split('|').forEach((barSrc, bi) => {
    const start = s;
    for (const tok of barSrc.trim().split(/\s+/).filter(Boolean)) {
      const m = /^(r|-?\d+)([#b]?):(\d+)$/.exec(tok);
      if (!m) { BUILD_ERRORS.push(`${where} 마디 ${bi + 1}: 읽을 수 없는 "${tok}"`); continue; }
      const len = +m[3];
      if (m[1] !== 'r') {
        const d = +m[1] - 1;
        const oct = Math.floor(d / 7), sd = ((d % 7) + 7) % 7;
        const midi = tonicMidi + scale[sd] + 12 * oct + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
        notes.push({ s, l: len, m: midi });
      }
      s += len;
    }
    if (s - start !== 16) BUILD_ERRORS.push(`${where} 마디 ${bi + 1}: 16분음표 ${s - start}개(16이어야 함)`);
  });
  return { notes, steps: s, src: 0 };
}
/** 퍼블릭 도메인 곡의 선율 일부를 16분음표 격자로 가져옵니다. */
function songMel(song, b0, b1, shift = 0) {
  const notes = song.parts.melody
    .filter((n) => n[0] >= b0 - 1e-6 && n[0] < b1 - 1e-6)
    .map(([b, d, m]) => ({ s: Math.round((b - b0) * 4), l: Math.max(1, Math.round(Math.min(d, b1 - b) * 4)), m: m + shift }));
  return { notes, steps: Math.round((b1 - b0) * 4), src: b0 };
}
function songChordAt(song, x) {
  const list = song.chordTrack;
  let c = list[0];
  for (const k of list) { if (k.beat <= x + 1e-6) c = k; else break; }
  return { name: c.name, root: c.root, ivs: c.ivs };
}

// ───────────── 패턴 도우미 ─────────────
const VEL = { g: 0.3, o: 0.55, x: 0.82, X: 1 };
function steps(pat) {
  // 'x--.' → [[step, len, ch]] ; '-' 는 앞 음을 늘립니다.
  const out = [];
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '.' || c === '-' || c === ' ') continue;
    let len = 1;
    while (i + len < pat.length && pat[i + len] === '-') len++;
    out.push([i, len, c]);
  }
  return out;
}
const P = {
  four: 'x...x...x...x...',
  clap: '....x.......x...',
  off8: '..x...x...x...x.',
  h8: 'x.x.x.x.x.x.x.x.',
  h16: 'gogxgogxgogxgogx',
  shk: 'gogogogogogogogo',
  bar: 'x---------------',
  half: 'x-------x-------',
};

function makeCx(def, segs, chordAtSrc) {
  const ev = [];
  const swing = def.swing || 0;
  const at = (bar, step) => bar * 4 + step / 4 + (step % 2 ? swing / 4 : 0);
  let segI = 0;
  function chordAt(b) {
    if (!(segs[segI] && segs[segI].b0 <= b + 1e-6 && b < segs[segI].b1 - 1e-6)) {
      segI = segs.findIndex((s) => s.b0 <= b + 1e-6 && b < s.b1 - 1e-6);
      if (segI < 0) segI = segs.length - 1;
    }
    const s = segs[segI];
    return chordAtSrc(s.src + (b - s.b0));
  }
  let prevVoicing = {}, prevBass = {};
  const cx = {
    def, ev, at, chordAt,
    hit(bar, step, i, v = 0.85, o = {}) { ev.push({ b: at(bar, step), k: 'd', i, v, ...o }); },
    d(bar, pats, o = {}) {
      for (const [name, pat] of Object.entries(pats)) {
        if (!pat) continue;
        for (let s = 0; s < 16; s++) {
          const v = VEL[pat[s]];
          if (!v) continue;
          const e = { b: at(bar, s), k: 'd', i: name, v: v * (o.v ?? 1) };
          if (name === 'kick') { e.type = o.kick || def.kick || 'house'; if (o.sc) e.sc = o.sc; if (o.tune) e.tune = o.tune; }
          if (name === 'snare' && o.snareVerb) e.verb = o.snareVerb;
          if (name === 'clap' && o.clapVerb) e.verb = o.clapVerb;
          if (name === 'conga') e.f = pat[s] === 'X' || pat[s] === 'x' ? 400 : 290;
          ev.push(e);
        }
      }
    },
    b(bar, pat, inst, o = {}) {
      for (const [s, len, c] of steps(pat)) {
        const b = at(bar, s), ch = chordAt(b);
        let m = bassOf(ch, o.lo ?? 33) + 12 * (o.oct || 0);
        if (c === '5') m += 7; else if (c === 'o') m += 12; else if (c === '3') m += ch.ivs[1];
        const e = { b, k: 'n', i: inst, m, d: (len / 4) * (o.gateLen ?? 0.92), v: (VEL[c] || 0.85) * (o.v ?? 1) };
        if (o.glide && prevBass[inst] != null && prevBass[inst] !== m) e.gl = prevBass[inst];
        prevBass[inst] = m;
        ev.push(e);
      }
    },
    c(bar, pat, inst, o = {}) {
      for (const [s, len, c] of steps(pat)) {
        const b = at(bar, s), ch = chordAt(b);
        const ms = voicing(ch, o.center ?? 64, prevVoicing[inst], o.size || 0);
        prevVoicing[inst] = ms;
        const e = { b, k: 'c', i: inst, ms, d: (len / 4) * (o.gateLen ?? 0.95), v: (VEL[c] || 0.8) * (o.v ?? 1), top: ms[ms.length - 1] };
        if (o.chart) e.ch = 1;
        ev.push(e);
      }
    },
    // 아르페지오: 숫자는 화음 구성음 순서(0=근음…), '-' 는 늘이기
    arp(bar, pat, inst, o = {}) {
      for (const [s, len, c] of steps(pat)) {
        const b = at(bar, s), ch = chordAt(b);
        const pcs = chordPcs(ch);
        const k = +c;
        if (Number.isNaN(k)) continue;
        const base = (o.center ?? 60) + mod12(pcs[0] - (o.center ?? 60));
        const m = base + mod12(pcs[k % pcs.length] - pcs[0]) + 12 * Math.floor(k / pcs.length);
        ev.push({ b, k: 'n', i: inst, m, d: (len / 4) * 0.9, v: o.v ?? 0.6 });
      }
    },
    x(bar, step, i, beats, o = {}) { ev.push({ b: at(bar, step), k: 'x', i, d: beats, v: o.v ?? 0.8 }); },
    duck(bar, step, sc) { ev.push({ b: at(bar, step), k: 'd', i: 'duck', sc }); },
  };
  return cx;
}

// 스네어 롤: 4분음표 → 8분음표 → 16분음표로 빨라지며 커집니다.
function roll(cx, bar0, bars, o = {}) {
  const total = bars * 16;
  for (let st = 0; st < total; st++) {
    const fr = st / total;
    const rate = bars === 1 ? (fr < 0.5 ? 2 : 1) : fr < 0.5 ? 4 : fr < 0.75 ? 2 : 1;
    if (st % rate) continue;
    if (o.stopAt != null && st >= total - o.stopAt) continue;
    cx.hit(bar0 + Math.floor(st / 16), st % 16, o.inst || 'snare', 0.3 + 0.7 * fr, { f: 1600 + fr * 1800, dec: 0.12 });
  }
}
function fill(cx, bar, kind = 'snare') {
  if (kind === 'tom') [[12, 210], [13, 175], [14, 140], [15, 110]].forEach(([s, f], k) => cx.hit(bar, s, 'tom', 0.6 + k * 0.1, { f, verb: 0.35 }));
  else [12, 13, 14, 15].forEach((s, k) => cx.hit(bar, s, 'snare', 0.45 + k * 0.17, { f: 1900 + k * 300 }));
}

// ───────────── 장르 양식 ─────────────
// 각 양식은 악기 프리셋, 구간별 리드 악기, 마디마다 드럼·베이스·화음을 놓는 함수를 갖습니다.
const STYLES = {
  // 쓸쓸한 프로그레시브·트로피컬 하우스: 펠트 피아노, 보컬 찹 리드, 사이드체인 슈퍼소 드롭
  house: {
    kick: 'house',
    presets: {
      piano: { voice: 'piano', level: 0.3, cut: 2400, verb: 0.38, dly: 0.08 },
      pad: { voice: 'pad', level: 0.31, cut: 1400, a: 0.8, r: 1.5 },
      lead: { voice: 'chop', vowel: 'a', to: 'o', level: 0.23, verb: 0.3, dly: 0.2 },
      leadSoft: { voice: 'pluck', cut: 2600, level: 0.3, dec: 0.36, verb: 0.32, dly: 0.24 },
      leadPiano: { voice: 'piano', level: 0.34, cut: 3200, verb: 0.42 },
      saw: { voice: 'saw', level: 0.32, cut: 5200, det: 26, verb: 0.22, hp: 190, r: 0.14 },
      arp: { voice: 'pluck', cut: 3400, level: 0.14, dec: 0.17, verb: 0.25, dly: 0.3, pan: 0.25 },
      sub: { voice: 'sub', level: 0.28 },
      pb: { voice: 'pbass', level: 0.2, cut: 1300, dec: 0.14, s: 0.2 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'leadPiano', outro: 'leadPiano' },
    bar(cx, sec, i, bar) {
      const S = cx.def.styleOpt || {};
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.c(bar, 'x-----x---x-----', 'piano', { center: 62, size: 3, chart: !sec.mel });
        cx.b(bar, P.bar, 'piano', { lo: 38, v: 0.7 });
        if (i >= sec.bars / 2) { cx.c(bar, P.bar, 'pad', { center: 60 }); cx.d(bar, { shaker: 'g.g.o.g.g.g.o.g.' }); }
      } else if (sec.kind === 'build') {
        cx.c(bar, 'x-----x---x-----', 'piano', { center: 62, size: 3 });
        cx.b(bar, P.bar, 'sub', { v: 0.55 });
        if (!last) cx.d(bar, { kick: P.four, shaker: P.shk }, { sc: 0.25 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: P.clap, ohat: P.off8, shaker: S.busy ? P.h16 : P.shk }, { sc: 0.72 });
        cx.c(bar, S.chordPat || P.bar, 'saw', { center: 64, size: 4 });
        cx.b(bar, S.subPat || P.bar, 'sub', { v: 0.9 });
        cx.b(bar, '..x-..x-..x-..x-', 'pb', { oct: 1, v: 0.8 });
        if (sec.n > 0 || S.arpAlways) cx.arp(bar, '0.1.2.3.2.1.2.3.', 'arp', { center: 72, v: 0.55 });
        if (i % 4 === 3) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'piano', { center: 60, size: 3 });
        cx.b(bar, P.bar, 'piano', { lo: 38, v: 0.6 });
        cx.c(bar, P.bar, 'pad', { center: 62 });
        if (i >= sec.bars - 2) cx.d(bar, { shaker: P.shk });
      } else if (sec.kind === 'outro') {
        cx.c(bar, 'x-----x---x-----', 'piano', { center: 62, size: 3, chart: !sec.mel });
        cx.b(bar, P.bar, 'piano', { lo: 38, v: 0.6 });
        if (i < 2) cx.d(bar, { kick: P.four, ohat: P.off8 }, { sc: 0.45, v: 0.8 });
      }
    },
  },

  // 퓨처베이스: 하프타임 드럼, 음높이가 휘어 들어오는 와블 화음, 808, 밝은 보컬 찹
  future: {
    kick: 'sub',
    presets: {
      bell: { voice: 'bell', level: 0.22, dec: 1.0 },
      pad: { voice: 'pad', level: 0.31, cut: 1900, a: 0.6, r: 1.2 },
      fb: { voice: 'saw', level: 0.36, cut: 6500, det: 30, bend: -170, bendT: 0.1, a: 0.015, r: 0.1, verb: 0.24, hp: 220 },
      fbw: { voice: 'saw', level: 0.38, cut: 6500, det: 30, bend: -170, bendT: 0.1, a: 0.015, r: 0.1, verb: 0.24, hp: 220, wob: 2, wobDepth: 0.75 },
      lead: { voice: 'chop', vowel: 'e', to: 'i', level: 0.62, verb: 0.3, dly: 0.22, scoop: -130 },
      leadSoft: { voice: 'chop', vowel: 'u', to: 'e', level: 0.4, verb: 0.38, dly: 0.25, scoop: -90 },
      leadBell: { voice: 'bell', level: 0.24, dec: 0.9 },
      b8: { voice: 'b808', level: 0.32 },
      keys: { voice: 'keys', level: 0.3, verb: 0.3 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'leadBell', outro: 'leadBell' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.arp(bar, '0..1..2.3..2..1.', 'bell', { center: 72, v: 0.5 });
        if (i >= sec.bars / 2) cx.d(bar, { hat: 'o.g.o.g.o.g.o.g.' });
      } else if (sec.kind === 'build') {
        cx.c(bar, 'x--x--x---x-x---', 'keys', { center: 60, size: 4 });
        if (i < sec.bars - 4) cx.d(bar, { kick: 'x.........x.....', clap: '........x.......', hat: 'o.o.o.o.o.o.o.o.' }, { v: 0.85 });
        if (last) cx.d(bar, { hat: 'oooooooooooo....' });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: 'X.........x.....', clap: '........X.......', hat: i % 2 ? 'x.o.x.o.x.o.xoxx' : 'x.o.x.o.x.o.x.o.' }, { sc: 0.78 });
        cx.duck(bar, 8, 0.7);
        cx.c(bar, 'x--x--x---x-x---', sec.n > 0 && i >= 8 ? 'fbw' : 'fb', { center: 62, size: 4 });
        cx.b(bar, P.bar, 'b8', { lo: 33, glide: true });
        if (i % 4 === 3) cx.d(bar, { snare: '............ooxX' });
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'keys', { center: 60, size: 4 });
        cx.c(bar, P.bar, 'pad', { center: 64 });
        cx.arp(bar, '0..1..2.3..2..1.', 'bell', { center: 72, v: 0.35 });
      } else if (sec.kind === 'outro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: true });
        cx.arp(bar, '0..1..2.3..2..1.', 'bell', { center: 72, v: 0.4 });
      }
    },
  },

  // 트랜스: 구르는 16분 베이스, 게이트 슈퍼소, 아르페지오, 웅장한 리드
  trance: {
    kick: 'house',
    presets: {
      arp: { voice: 'pluck', cut: 3600, level: 0.14, dec: 0.2, verb: 0.25, dly: 0.28 },
      gate: { voice: 'saw', level: 0.34, cut: 6000, det: 22, gate: '1.11.11.1.11.111', r: 0.05, verb: 0.2, hp: 230 },
      pad: { voice: 'pad', level: 0.34, cut: 2200, a: 1.2, r: 2 },
      lead: { voice: 'saw', level: 0.5, cut: 7500, det: 18, voices: 5, a: 0.005, r: 0.18, verb: 0.3, dly: 0.24, hp: 260 },
      leadPluck: { voice: 'pluck', cut: 4200, level: 0.32, dec: 0.42, verb: 0.35, dly: 0.3 },
      leadPiano: { voice: 'piano', level: 0.34, cut: 3800, verb: 0.45 },
      rb: { voice: 'pbass', level: 0.38, cut: 1300, dec: 0.09, s: 0.15 },
    },
    mel: { intro: 'leadPluck', build: 'leadPluck', drop: 'lead', break: 'leadPiano', outro: 'leadPluck' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.d(bar, { kick: P.four, hat: i >= sec.bars / 2 ? P.off8 : null }, { sc: 0.35, v: 0.85 });
        cx.b(bar, '.xxx.xxx.xxx.xxx', 'rb', { v: 0.7 });
        cx.arp(bar, '0120312001203120', 'arp', { center: 69, v: 0.5 });
      } else if (sec.kind === 'build') {
        if (i < sec.bars - 2) cx.d(bar, { kick: P.four, ohat: P.off8 }, { sc: 0.35 });
        cx.arp(bar, '0120312001203120', 'arp', { center: 69, v: 0.55 + i * 0.03 });
        cx.c(bar, P.bar, 'pad', { center: 64 });
        if (!last) cx.b(bar, '.xxx.xxx.xxx.xxx', 'rb', { v: 0.6 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: P.clap, ohat: P.off8, hat: 'g.g.g.g.g.g.g.g.' }, { sc: 0.55 });
        cx.b(bar, '.xxx.xxx.xxx.xxx', 'rb');
        cx.c(bar, P.bar, 'gate', { center: 64, size: 4 });
        if (i % 8 === 7) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 64 });
        cx.arp(bar, '0.1.2.1.0.1.2.1.', 'arp', { center: 69, v: 0.3 });
      } else if (sec.kind === 'outro') {
        cx.d(bar, { kick: P.four, ohat: P.off8 }, { sc: 0.4, v: 0.85 });
        cx.b(bar, '.xxx.xxx.xxx.xxx', 'rb', { v: 0.6 });
        cx.arp(bar, '0120312001203120', 'arp', { center: 69, v: 0.4 });
        cx.c(bar, P.bar, 'pad', { center: 64, chart: !sec.mel });
      }
    },
  },

  // 빅룸: 굵은 킥과 박수, 짧고 큰 리드 스탭, 킥 롤 빌드업
  bigroom: {
    kick: 'big',
    presets: {
      lead: { voice: 'stab', level: 0.46, dec: 0.2, cut: 7000, verb: 0.34 },
      leadSoft: { voice: 'pluck', cut: 2600, level: 0.32, dec: 0.3, verb: 0.35, dly: 0.2 },
      pad: { voice: 'pad', level: 0.34, cut: 1600 },
      piano: { voice: 'piano', level: 0.32, cut: 3000, verb: 0.45 },
      sub: { voice: 'sub', level: 0.36 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'piano', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.d(bar, { kick: P.four, hat: P.off8, tom: i % 2 ? '..........o...o.' : null }, { sc: 0.3, v: 0.85 });
        cx.c(bar, P.bar, 'pad', { center: 60, chart: false });
      } else if (sec.kind === 'build') {
        if (i < sec.bars / 2) cx.d(bar, { kick: P.four }, { sc: 0.25, v: 0.8 });
        else if (last && sec.bars >= 4) cx.d(bar, { kick: 'xxxxxxxxxxxxxxxx' }, { kick: 'house', v: 0.75 });
        cx.c(bar, P.bar, 'pad', { center: 60 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: '....X.......X...', ohat: P.off8, tom: i % 4 === 1 ? '..............x.' : null }, { sc: 0.7, clapVerb: 0.4 });
        cx.b(bar, '..x...x...x...x.', 'sub', { v: 0.85, gateLen: 0.7 });
        if (i % 8 === 7) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.c(bar, 'x-------x-------', 'piano', { center: 58, size: 3 });
      } else if (sec.kind === 'outro') {
        cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.3, v: 0.8 });
        cx.c(bar, P.bar, 'pad', { center: 60, chart: true });
      }
    },
  },

  // 드럼 앤 베이스: 투스텝 브레이크, 리스 베이스, 넓은 패드
  dnb: {
    kick: 'dnb',
    presets: {
      pad: { voice: 'pad', level: 0.37, cut: 1500, a: 1, r: 1.5 },
      reese: { voice: 'reese', level: 0.2, cut: 700, cutMod: 380, lfo: 0.6 },
      lead: { voice: 'lead', level: 0.48, cut: 4200, verb: 0.3, dly: 0.24, vibDepth: 12 },
      leadSoft: { voice: 'pluck', cut: 3000, level: 0.32, dec: 0.4, verb: 0.4, dly: 0.3 },
      leadBell: { voice: 'bell', level: 0.24, dec: 1.2 },
      stab: { voice: 'pluck', cut: 2400, level: 0.3, dec: 0.25, wave2: 'sawtooth', verb: 0.3 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'leadBell', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: !sec.mel });
        cx.d(bar, { hat: 'o.g.o.g.o.g.o.g.', ride: i >= sec.bars / 2 ? 'x...x...x...x...' : null });
      } else if (sec.kind === 'build') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        if (i < sec.bars - 4) cx.d(bar, { kick: 'x.........x.....', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.' }, { v: 0.75 });
        else if (!last) cx.d(bar, { hat: 'oooooooooooooooo' }, { v: 0.6 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: 'X.........x.....', snare: '....X..g.g..X...', hat: 'x.o.x.o.x.o.x.oo', shaker: 'g.g.g.g.g.g.g.g.' }, { sc: 0.55 });
        cx.b(bar, 'x-----x---x-----', 'reese', { lo: 28 });
        cx.c(bar, '......x.......x.', 'stab', { center: 64, size: 3 });
        if (i % 8 === 7) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 64 });
        cx.b(bar, P.bar, 'reese', { lo: 28, v: 0.45 });
      } else if (sec.kind === 'outro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: true });
        if (i < sec.bars / 2) cx.d(bar, { kick: 'x.........x.....', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.' }, { v: 0.7 });
      }
    },
  },

  // 신스웨이브: 1·3 킥과 큰 잔향 스네어, 옥타브 베이스, 16분 아르페지오, 비브라토 리드
  synthwave: {
    kick: 'house',
    presets: {
      pad: { voice: 'pad', level: 0.37, cut: 2000, a: 0.4, r: 1.2, verb: 0.4 },
      ob: { voice: 'pbass', level: 0.34, cut: 1500, dec: 0.12, s: 0.3 },
      arp: { voice: 'pluck', cut: 3000, level: 0.18, dec: 0.16, verb: 0.2, dly: 0.34, wave2: 'sawtooth' },
      lead: { voice: 'lead', level: 0.44, cut: 3800, verb: 0.3, dly: 0.3, vibDepth: 20 },
      leadSoft: { voice: 'keys', level: 0.34, verb: 0.35, dly: 0.2 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'leadSoft', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      const arp = '0123210301232103';
      if (sec.kind === 'intro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: !sec.mel });
        cx.arp(bar, arp, 'arp', { center: 62, v: 0.45 + i * 0.05 });
      } else if (sec.kind === 'build') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.arp(bar, arp, 'arp', { center: 62, v: 0.55 });
        cx.b(bar, 'x-o-x-o-x-o-x-o-', 'ob', { lo: 33, v: 0.7 });
        if (i < sec.bars - 2) cx.d(bar, { kick: 'x.......x.......', hat: P.h8 }, { v: 0.85 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: 'x.......x.....x.', snare: '....X.......X...', hat: P.h8 }, { sc: 0.5, snareVerb: 0.55 });
        cx.b(bar, 'x-o-x-o-x-o-x-o-', 'ob', { lo: 33 });
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.arp(bar, arp, 'arp', { center: 74, v: 0.4 });
        if (i % 4 === 3) fill(cx, bar, 'tom');
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.arp(bar, arp, 'arp', { center: 62, v: 0.4 });
        if (i >= sec.bars / 2) cx.d(bar, { hat: 'o.o.o.o.o.o.o.o.' });
      } else if (sec.kind === 'outro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: true });
        cx.arp(bar, arp, 'arp', { center: 62, v: 0.45 - i * 0.07 });
      }
    },
  },

  // 일렉트로 하우스: 찌그러진 그롤 리프가 주인공, 짧은 슈퍼소 스탭
  electro: {
    kick: 'house',
    presets: {
      riff: { voice: 'growl', level: 0.23, cut: 3400, q: 7, subLevel: 0.5 },
      riffSoft: { voice: 'pluck', cut: 2200, level: 0.32, dec: 0.22, wave2: 'sawtooth' },
      stab: { voice: 'saw', level: 0.3, cut: 5000, det: 20, a: 0.003, r: 0.08, verb: 0.4, hp: 250 },
      pad: { voice: 'pad', level: 0.34, cut: 1600 },
      sub: { voice: 'sub', level: 0.3 },
      piano: { voice: 'piano', level: 0.32, cut: 2800, verb: 0.4 },
    },
    mel: { intro: 'riffSoft', build: 'riffSoft', drop: 'riff', break: 'piano', outro: 'riffSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      if (sec.kind === 'intro') {
        cx.d(bar, { kick: P.four, hat: P.off8, clap: i >= 2 ? P.clap : null }, { sc: 0.4, v: 0.85 });
      } else if (sec.kind === 'build') {
        if (i < sec.bars - 2) cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.3, v: 0.85 });
        cx.c(bar, P.bar, 'pad', { center: 60 });
        cx.b(bar, P.bar, 'sub', { v: last ? 0 : 0.5 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: P.clap, ohat: P.off8, hat: 'g.g.g.g.g.g.g.g.' }, { sc: 0.7 });
        if (i % 2 === 0) cx.c(bar, 'x---', 'stab', { center: 67, size: 3 });
        if (i % 8 === 7) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.b(bar, P.bar, 'sub', { v: 0.4 });
      } else if (sec.kind === 'outro') {
        cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.4, v: 0.8 });
        cx.c(bar, P.bar, 'pad', { center: 60, chart: !sec.mel });
      }
    },
  },

  // 로파이 하우스: 스윙 16분, 로즈 화음, 먼지 낀 판 소리, 부드러운 킥
  lofi: {
    kick: 'soft',
    presets: {
      keys: { voice: 'keys', level: 0.32, verb: 0.25 },
      bass: { voice: 'sub', level: 0.32, drive: 1.7, s: 0.8, r: 0.08 },
      lead: { voice: 'chop', vowel: 'o', to: 'u', level: 0.25, verb: 0.3, dly: 0.2, scoop: -50 },
      leadSoft: { voice: 'bell', level: 0.22, dec: 0.8 },
      pad: { voice: 'pad', level: 0.26, cut: 1200, wave: 'triangle' },
    },
    mel: { intro: 'leadSoft', build: 'lead', drop: 'lead', break: 'leadSoft', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const chordPat = 'x-----x-----x---';
      if (sec.kind === 'intro') {
        cx.c(bar, chordPat, 'keys', { center: 62, size: 4, chart: !sec.mel });
        cx.d(bar, { hat: '.g.o.g.o.g.o.g.o', shaker: i >= 2 ? P.shk : null });
      } else if (sec.kind === 'build') {
        cx.c(bar, chordPat, 'keys', { center: 62, size: 4 });
        cx.d(bar, { kick: P.four, hat: '.g.o.g.o.g.o.g.o' }, { sc: 0.3, v: 0.8 });
        cx.b(bar, 'x---....x---....', 'bass', { v: 0.7 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: P.clap, rim: '..............x.', hat: 'ogxgogxgogxgogxg', ohat: i % 2 ? '..........o.....' : null }, { sc: 0.6, v: 0.85 });
        cx.c(bar, chordPat, 'keys', { center: 62, size: 4 });
        cx.b(bar, 'x---..5-x---..o-', 'bass');
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'keys', { center: 62, size: 4 });
        cx.c(bar, P.bar, 'pad', { center: 60 });
        cx.d(bar, { hat: '.g.o.g.o.g.o.g.o' }, { v: 0.7 });
      } else if (sec.kind === 'outro') {
        cx.c(bar, chordPat, 'keys', { center: 62, size: 4, chart: !sec.mel });
      }
    },
  },

  // 하드스타일(가벼운): 근음에 맞춘 찌그러진 킥, 강한 사이드체인 슈퍼소 리드
  hardstyle: {
    kick: 'hard',
    presets: {
      lead: { voice: 'saw', level: 0.5, cut: 8000, det: 28, voices: 7, a: 0.004, r: 0.12, verb: 0.3, dly: 0.14, hp: 260 },
      chords: { voice: 'saw', level: 0.22, cut: 3800, det: 24, r: 0.2, verb: 0.3, hp: 260 },
      pad: { voice: 'pad', level: 0.37, cut: 2000, a: 0.8, r: 1.6 },
      piano: { voice: 'piano', level: 0.34, cut: 3600, verb: 0.45 },
      leadSoft: { voice: 'pluck', cut: 3200, level: 0.32, dec: 0.36, verb: 0.35, dly: 0.24 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'piano', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      const ch = cx.chordAt(bar * 4);
      const tune = 440 * Math.pow(2, ((29 + mod12(ch.root - 5)) - 69) / 12);
      if (sec.kind === 'intro') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        if (i >= sec.bars / 2) cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.5, tune, v: 0.8 });
      } else if (sec.kind === 'build') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        if (i < sec.bars / 2) cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.5, tune, v: 0.85 });
        else if (last) cx.d(bar, { kick: 'x.x.x.x.xxxxxxxx' }, { kick: 'house', v: 0.7 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, clap: P.clap, ohat: P.off8 }, { sc: 0.85, tune, v: 1 });
        cx.c(bar, P.bar, 'chords', { center: 62, size: 4 });
        if (i % 8 === 7) fill(cx, bar);
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
      } else if (sec.kind === 'outro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: !sec.mel });
        if (i < sec.bars - 1) cx.d(bar, { kick: P.four, hat: P.off8 }, { sc: 0.5, tune, v: 0.75 });
      }
    },
  },

  // 뭄바톤: 뎀보 리듬(3·3·2), 콩가, 트레시요 베이스, 보컬 찹
  moombah: {
    kick: 'house',
    presets: {
      lead: { voice: 'chop', vowel: 'a', to: 'e', level: 0.25, verb: 0.25, dly: 0.18, scoop: -90 },
      leadSoft: { voice: 'pluck', cut: 3200, level: 0.32, dec: 0.25, verb: 0.3, dly: 0.2 },
      bass: { voice: 'pbass', level: 0.28, cut: 900, dec: 0.18, s: 0.5 },
      stab: { voice: 'pluck', cut: 2600, level: 0.3, dec: 0.2, wave2: 'sawtooth', verb: 0.25 },
      pad: { voice: 'pad', level: 0.31, cut: 1600 },
    },
    mel: { intro: 'leadSoft', build: 'leadSoft', drop: 'lead', break: 'leadSoft', outro: 'leadSoft' },
    bar(cx, sec, i, bar) {
      const last = i === sec.bars - 1;
      const conga = 'o..x..o.o..x..o.';
      if (sec.kind === 'intro') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.d(bar, { conga, shaker: P.shk });
      } else if (sec.kind === 'build') {
        if (!last) cx.d(bar, { kick: P.four, rim: '...x..x....x..x.', conga }, { sc: 0.3, v: 0.8 });
        cx.c(bar, P.bar, 'pad', { center: 62 });
      } else if (sec.kind === 'drop') {
        cx.d(bar, { kick: P.four, snare: '...x..x....x..x.', hat: P.off8, conga }, { sc: 0.65 });
        cx.b(bar, 'x--x--x-x--x--x-', 'bass');
        cx.c(bar, '...x..x....x..x.', 'stab', { center: 64, size: 3 });
        if (i % 4 === 3) cx.d(bar, { tom: '............x.x.' });
      } else if (sec.kind === 'break') {
        cx.c(bar, P.bar, 'pad', { center: 62 });
        cx.d(bar, { conga, shaker: P.shk }, { v: 0.8 });
      } else if (sec.kind === 'outro') {
        cx.c(bar, P.bar, 'pad', { center: 62, chart: !sec.mel });
        cx.d(bar, { conga, kick: i < 2 ? P.four : null }, { sc: 0.3, v: 0.7 });
      }
    },
  },
};

// ───────────── 곡 목록 ─────────────
// form: [구간, 마디 수, { mel: 선율 이름(들), voice: 리드 프리셋, melFrom: 몇째 마디부터, shift: 반음 이동 }]
const DEFS = [
  {
    id: 'faint-lighthouse', title: '희미한 등대', en: 'Faint Lighthouse', genre: 'PROGRESSIVE HOUSE', mood: '쓸쓸하고 아련하게',
    style: 'house', bpm: 92, key: 'F#m', oct: 4, prog: ['F#m', 'D', 'A', 'E'], cover: { hue: 205, motif: 'lighthouse' },
    mels: {
      H1: '5:3 8:3 7:2 5:3 3:3 5:2 | 6:3 8:3 7:2 6:3 3:3 6:2 | 5:3 7:3 5:2 3:3 2:3 3:2 | 2:3 4:3 5:2 4:6 r:2',
      H2: '5:3 8:3 7:2 5:3 3:3 5:2 | 6:3 8:3 7:2 6:3 3:3 6:2 | 5:3 7:3 5:2 3:3 2:3 3:2 | 2:3 4:3 2:2 0:8',
    },
    form: [['intro', 4], ['build', 4, { mel: 'H1' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['break', 4, { mel: 'H1' }], ['build', 4, { mel: 'H2' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'cloud-whale', title: '구름 고래', en: 'Cloud Whale', genre: 'FUTURE BASS', mood: '말랑하고 반짝이게',
    style: 'future', bpm: 150, key: 'D', oct: 5, prog: ['Gmaj7', 'A', 'F#m7', 'Bm7'], cover: { hue: 300, motif: 'whale' },
    mels: {
      H1: '6:2 6:2 8:2 6:2 r:2 5:2 6:4 | 5:2 5:2 7:2 5:2 r:2 3:2 5:4 | 3:2 3:2 5:2 3:2 r:2 2:2 3:4 | 6:2 5:2 3:2 5:2 r:2 6:2 8:4',
      H2: '6:2 6:2 8:2 6:2 r:2 5:2 6:4 | 5:2 5:2 7:2 5:2 r:2 3:2 5:4 | 3:2 3:2 5:2 3:2 r:2 2:2 3:4 | 8:2 6:2 5:2 3:2 r:2 5:2 6:4',
    },
    form: [['intro', 8, { mel: 'H1', melFrom: 4 }], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'] }], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'dawn-runway', title: '새벽 활주로', en: 'Dawn Runway', genre: 'TRANCE', mood: '벅차고 웅장하게',
    style: 'trance', bpm: 138, key: 'Am', oct: 4, prog: ['Am', 'Am', 'G', 'G', 'F', 'F', 'E', 'E'], cover: { hue: 28, motif: 'beams' },
    mels: {
      H: '8:4 5:2 8:2 10:4 9:2 8:2 | 5:6 3:2 5:8 | 7:4 4:2 7:2 9:4 8:2 7:2 | 4:6 2:2 4:8 | 6:4 3:2 6:2 8:4 7:2 6:2 | 3:6 1:2 3:8 | 5:4 2:2 5:2 7#:4 9:2 7#:2 | 5:8 r:4 7#:2 9:2',
    },
    form: [['intro', 8], ['build', 8, { mel: 'H' }], ['drop', 16, { mel: 'H' }], ['break', 8, { mel: 'H' }], ['build', 4, { mel: 'H' }], ['drop', 16, { mel: 'H' }], ['outro', 4]],
  },
  {
    id: 'plaza-roar', title: '광장의 함성', en: 'Plaza Roar', genre: 'BIG ROOM', mood: '쾅쾅 크고 신나게',
    style: 'bigroom', bpm: 128, key: 'Gm', oct: 3, prog: ['Gm', 'Gm', 'Eb', 'F'], cover: { hue: 355, motif: 'crowd' },
    mels: {
      H1: '8:3 8:3 5:2 r:2 8:2 10:2 8:2 | 8:3 8:3 5:2 r:2 11:2 10:2 8:2 | 6:3 6:3 3:2 r:2 6:2 8:2 6:2 | 7:3 7:3 4:2 r:2 7:2 9:2 11:2',
      H2: '8:3 8:3 5:2 r:2 8:2 10:2 8:2 | 8:3 8:3 5:2 r:2 11:2 10:2 8:2 | 6:3 6:3 3:2 r:2 6:2 8:2 6:2 | 7:3 7:3 4:2 r:2 7:2 9:2 7:2',
    },
    form: [['intro', 4], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'] }], ['build', 4, { mel: 'H1' }], ['drop', 16, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'last-train', title: '막차 질주', en: 'Last Train Rush', genre: 'DRUM & BASS', mood: '빠르고 시원하게',
    style: 'dnb', bpm: 174, key: 'Em', oct: 4, prog: ['Em', 'Em', 'C', 'C', 'Am', 'Am', 'B', 'B'], cover: { hue: 180, motif: 'tunnel' },
    mels: {
      H: '5:4 8:4 10:2 8:2 5:4 | 7:2 8:10 r:4 | 3:4 6:4 8:2 6:2 3:4 | 5:2 6:10 r:4 | 4:4 6:4 8:2 6:2 4:4 | 3:2 4:10 r:4 | 5:4 7#:4 9:2 7#:2 5:4 | 9:4 7#:4 5:8',
    },
    form: [['intro', 8], ['build', 8, { mel: 'H' }], ['drop', 16, { mel: 'H' }], ['break', 8, { mel: 'H' }], ['build', 8, { mel: 'H' }], ['drop', 16, { mel: 'H' }], ['outro', 8]],
  },
  {
    id: 'neon-highway', title: '네온 고속도로', en: 'Neon Highway', genre: 'SYNTHWAVE', mood: '밤 드라이브처럼',
    style: 'synthwave', bpm: 108, key: 'Dm', oct: 4, prog: ['Dm', 'Bb', 'C', 'A'], cover: { hue: 320, motif: 'sun-grid' },
    mels: {
      H1: '5:6 8:2 10:4 8:4 | 10:6 9:2 8:4 6:4 | 7:6 9:2 11:4 9:4 | 9:6 7#:2 5:8',
      H2: '5:6 8:2 10:4 12:4 | 13:6 12:2 10:4 8:4 | 11:6 10:2 9:4 7:4 | 9:6 7#:2 5:8',
    },
    form: [['intro', 4], ['build', 4, { mel: 'H1' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'] }], ['build', 4, { mel: 'H2' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'static-pulse', title: '정전기 펄스', en: 'Static Pulse', genre: 'ELECTRO HOUSE', mood: '거칠고 짜릿하게',
    style: 'electro', bpm: 128, key: 'Fm', oct: 3, prog: ['Fm', 'Fm', 'Db', 'Eb'], cover: { hue: 95, motif: 'bolt' },
    mels: {
      H1: '1:2 r:1 1:1 8:2 1:2 r:2 7:2 8:2 r:2 | 1:2 r:1 1:1 8:2 1:2 r:2 10:2 8:2 6:2 | 6:2 r:1 6:1 13:2 6:2 r:2 12:2 13:2 r:2 | 7:2 r:1 7:1 14:2 7:2 r:2 11:2 9:2 11:2',
      H2: '1:2 r:1 1:1 8:2 1:2 r:2 7:2 8:2 r:2 | 1:2 r:1 1:1 8:2 1:2 r:2 10:2 8:2 6:2 | 6:2 r:1 6:1 13:2 6:2 r:2 12:2 13:2 r:2 | 7:2 r:1 7:1 14:2 7:2 r:2 12:2 11:2 9:2',
    },
    form: [['intro', 4, { mel: 'H1' }], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'], shift: 12 }], ['build', 4, { mel: 'H2' }], ['drop', 16, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'rainy-window', title: '비 오는 창가', en: 'Rainy Window', genre: 'LO-FI HOUSE', mood: '느긋하고 포근하게',
    style: 'lofi', bpm: 120, key: 'Eb', oct: 4, swing: 0.17, tone: 6500, prog: ['Fm7', 'Bb7', 'Ebmaj7', 'Cm7'], cover: { hue: 215, motif: 'rain' },
    mels: {
      H1: '6:4 4:2 2:2 6:4 8:4 | 5:4 4:2 2:2 5:8 | r:2 3:2 5:2 7:2 8:8 | 6:4 5:2 3:2 5:4 r:4',
      H2: '6:4 4:2 2:2 6:4 8:4 | 5:4 4:2 2:2 5:8 | r:2 3:2 5:2 7:2 9:8 | 8:4 7:2 6:2 5:4 r:4',
    },
    form: [['intro', 4], ['build', 4, { mel: 'H1' }], ['drop', 16, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'] }], ['build', 4, { mel: 'H2' }], ['drop', 16, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'flare-engine', title: '불꽃 엔진', en: 'Flare Engine', genre: 'HARDSTYLE', mood: '뜨겁고 힘차게',
    style: 'hardstyle', bpm: 150, key: 'Cm', oct: 4, prog: ['Cm', 'Ab', 'Bb', 'G'], cover: { hue: 15, motif: 'shards' },
    mels: {
      H1: '8:3 7:3 8:2 10:4 8:2 7:2 | 8:3 6:3 8:2 10:4 8:2 6:2 | 7:3 9:3 7:2 11:4 9:2 7:2 | 5:3 7#:3 9:2 12:6 r:2',
      H2: '8:3 7:3 8:2 10:4 8:2 7:2 | 8:3 6:3 8:2 10:4 8:2 6:2 | 7:3 9:3 7:2 11:4 9:2 7:2 | 5:3 7#:3 9:2 7#:4 5:4',
    },
    form: [['intro', 8, { mel: ['H1', 'H2'] }], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['break', 8, { mel: ['H1', 'H2'] }], ['build', 8, { mel: ['H1', 'H2'] }], ['drop', 16, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'palm-fiesta', title: '야자수 축제', en: 'Palm Fiesta', genre: 'MOOMBAHTON', mood: '흥겹고 느긋하게',
    style: 'moombah', bpm: 108, key: 'Bm', oct: 3, prog: ['Bm', 'Em', 'A', 'D'], cover: { hue: 140, motif: 'palms' },
    mels: {
      H1: '8:3 10:3 8:2 12:3 10:3 8:2 | 11:3 13:3 11:2 15:3 13:3 11:2 | 9:3 11:3 9:2 14:3 11:3 9:2 | 10:3 12:3 14:2 12:6 r:2',
      H2: '8:3 10:3 8:2 12:3 10:3 8:2 | 11:3 13:3 11:2 15:3 13:3 11:2 | 9:3 11:3 9:2 14:3 11:3 9:2 | 10:3 12:3 10:2 7:6 r:2',
    },
    form: [['intro', 4, { mel: 'H1' }], ['build', 4, { mel: 'H2' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['break', 4, { mel: 'H1' }], ['build', 4, { mel: 'H2' }], ['drop', 8, { mel: ['H1', 'H2'] }], ['outro', 4]],
  },
  {
    id: 'canon-drop', title: '캐논 드롭', en: 'Canon Drop', genre: 'CLASSIC REMIX', mood: '파헬벨 캐논을 클럽으로',
    remix: { song: 'canon', composer: '파헬벨', note: '파헬벨 「캐논」(퍼블릭 도메인) 선율·화음' },
    style: 'house', styleOpt: { arpAlways: true, busy: true }, bpm: 126, key: 'D', cover: { hue: 48, motif: 'score' },
    songMels: { V1: [0, 16], V2: [16, 32], V3: [32, 48], V4: [48, 64] },
    presets: { lead: { voice: 'saw', level: 0.5, cut: 7000, det: 20, voices: 5, a: 0.004, r: 0.14, verb: 0.28, dly: 0.22, hp: 250 } },
    form: [['intro', 8, { mel: ['V1', 'V2'] }], ['build', 4, { mel: 'V3' }], ['drop', 8, { mel: ['V3', 'V3'] }], ['break', 8, { mel: ['V1', 'V2'] }], ['build', 4, { mel: 'V3' }], ['drop', 16, { mel: ['V3', 'V4'] }], ['outro', 4, { mel: 'V1' }]],
  },
  {
    id: 'joy-trance', title: '환희 트랜스', en: 'Joy Trance', genre: 'CLASSIC REMIX', mood: '베토벤 환희의 송가를 트랜스로',
    remix: { song: 'ode-to-joy', composer: '베토벤', note: '베토벤 교향곡 9번 「환희의 송가」(퍼블릭 도메인) 선율·화음' },
    style: 'trance', bpm: 138, key: 'D', cover: { hue: 260, motif: 'rays' },
    songMels: { A: [0, 32, 12], B: [32, 64, 12], A2: [64, 96, 12] },
    form: [['intro', 4], ['build', 8, { mel: 'A' }], ['drop', 16, { mel: 'A' }], ['break', 8, { mel: 'B' }], ['build', 4, { mel: 'A2' }], ['drop', 16, { mel: ['B', 'A2'] }], ['outro', 4]],
  },
  {
    id: 'king-club', title: '산왕의 클럽', en: 'Mountain King Club', genre: 'CLASSIC REMIX', mood: '그리그 산왕의 궁전을 일렉트로로',
    remix: { song: 'mountain-king', composer: '그리그', note: '그리그 「산왕의 궁전에서」(퍼블릭 도메인) 선율·화음' },
    style: 'electro', bpm: 128, key: 'Bm', cover: { hue: 125, motif: 'castle' },
    songMels: { A: [0, 16], B: [16, 32] },
    form: [['intro', 4, { mel: 'A' }], ['build', 4, { mel: 'B' }], ['drop', 16, { mel: ['A', 'B'] }], ['break', 8, { mel: ['A', 'B'], shift: 12 }], ['build', 4, { mel: 'B' }], ['drop', 16, { mel: ['A', 'B'] }], ['outro', 4]],
  },
];

function barsOf(def) { return def.form.reduce((a, f) => a + f[1], 0); }
/** 고르기 화면용 곡 정보(이벤트 없이 가볍게) */
export const TRACKS = DEFS.map((d) => {
  const bars = barsOf(d);
  const lengthSec = Math.round(((bars * 4 * 60) / d.bpm) * 10) / 10;
  let firstDrop = 0, bar = 0;
  for (const [k, n] of d.form) { if (k === 'drop') { firstDrop = bar; break; } bar += n; }
  return {
    id: d.id, title: d.title, en: d.en, genre: d.genre, mood: d.mood, bpm: d.bpm, key: d.key, bars, beats: bars * 4, lengthSec,
    composer: d.remix ? `${d.remix.composer} 리믹스` : '게임룸 오리지널', artist: 'GAME ROOM SOUND', remix: d.remix || null,
    cover: d.cover, previewBeat: firstDrop * 4, style: d.style,
  };
});

const built = new Map();
/** 곡 하나를 이벤트까지 펼칩니다(캐시됨). */
export function getTrack(id) {
  if (built.has(id)) return built.get(id);
  const def = DEFS.find((d) => d.id === id);
  if (!def) return null;
  const t = buildTrack(def);
  built.set(id, t);
  return t;
}

export function buildTrack(def) {
  const style = STYLES[def.style];
  const key = parseKey(def.key);
  const meta = TRACKS.find((t) => t.id === def.id);
  const song = def.remix ? getSong(def.remix.song) : null;
  const mels = {};
  if (def.mels) {
    const tonic = key.tonic + 12 * (def.oct + 1);
    for (const [name, src] of Object.entries(def.mels)) mels[name] = parseMel(src, tonic, key.scale, `${def.id}.${name}`);
  }
  if (song) for (const [name, [b0, b1, shift]] of Object.entries(def.songMels)) mels[name] = songMel(song, b0, b1, shift || 0);
  let chordAtSrc;
  if (song) chordAtSrc = (x) => songChordAt(song, x);
  else {
    const prog = def.prog.map(parseChord);
    chordAtSrc = (x) => prog[Math.floor(Math.max(0, x) / 4 + 1e-6) % prog.length];
  }

  // 구간과 선율 조각(화음 위치) 계산
  const sections = [];
  const counts = {};
  let bar = 0;
  for (const [kind, bars, opt = {}] of def.form) {
    counts[kind] = counts[kind] || 0;
    sections.push({ kind, label: SECTION_LABEL[kind], bar0: bar, bars, b0: bar * 4, b1: (bar + bars) * 4, n: counts[kind]++, ...opt, mel: opt.mel ? [].concat(opt.mel) : null });
    bar += bars;
  }
  const segs = [];
  const firstSrc = song ? Object.values(mels)[0].src : 0;
  for (const s of sections) {
    let b = s.bar0;
    const end = s.bar0 + s.bars;
    if (s.melFrom) { segs.push({ b0: b * 4, b1: (b + s.melFrom) * 4, src: s.mel ? mels[s.mel[0]].src : firstSrc, sec: s }); b += s.melFrom; }
    let k = 0;
    while (b < end) {
      const m = s.mel ? mels[s.mel[k % s.mel.length]] : null;
      const nb = m ? Math.max(1, Math.round(m.steps / 16)) : 4;
      const len = Math.min(nb, end - b);
      segs.push({ b0: b * 4, b1: (b + len) * 4, src: m ? m.src : firstSrc, mel: m, sec: s });
      b += len; k++;
    }
  }

  const cx = makeCx(def, segs, chordAtSrc);
  // 마디마다 양식 함수
  for (const s of sections) for (let i = 0; i < s.bars; i++) style.bar(cx, s, i, s.bar0 + i);

  // 구간 공통 연출: 빌드업 라이저·롤·리버스, 드롭 임팩트·크래시, 아웃트로 다운리프터
  for (const s of sections) {
    if (s.kind === 'build') {
      const rb = Math.min(s.bars, s.bars >= 8 ? 8 : 4);
      cx.x(s.bar0 + s.bars - rb, 0, 'riser', rb * 4, { v: 0.75 });
      roll(cx, s.bar0 + s.bars - Math.min(4, s.bars), Math.min(4, s.bars), { inst: def.style === 'lofi' ? 'rim' : 'snare' });
      cx.x(s.bar0 + s.bars - 1, 12, 'reverse', 1, { v: 0.7 });
    } else if (s.kind === 'drop') {
      cx.x(s.bar0, 0, 'impact', 2, { v: 0.85 });
      for (let i = 0; i < s.bars; i += 8) cx.hit(s.bar0 + i, 0, 'crash', i ? 0.6 : 0.85);
    } else if (s.kind === 'break') {
      cx.x(s.bar0, 0, 'downlifter', 4, { v: 0.6 });
      cx.hit(s.bar0, 0, 'crash', 0.5);
    } else if (s.kind === 'outro') {
      cx.x(s.bar0, 0, 'downlifter', 4, { v: 0.55 });
      cx.hit(s.bar0, 0, 'crash', 0.5);
    }
  }
  if (def.style === 'lofi') cx.x(0, 0, 'crackle', bar * 4 + 2, { v: 0.6 });

  // 리드 선율
  for (const g of segs) {
    if (!g.mel) continue;
    const s = g.sec;
    const voice = s.voice || style.mel[s.kind];
    const shift = s.shift || 0;
    const lenSteps = (g.b1 - g.b0) * 4;
    const baseV = s.kind === 'drop' ? 0.88 : s.kind === 'break' ? 0.68 : 0.72;
    for (const n of g.mel.notes) {
      if (n.s >= lenSteps) continue;
      const b = cx.at(g.b0 / 4, n.s);
      const d = Math.min(n.l, lenSteps - n.s) / 4;
      cx.ev.push({ b, k: 'L', i: voice, m: n.m + shift, d: d * 0.96, v: baseV * (n.s % 16 === 0 ? 1 : 0.92) });
    }
  }

  const events = cx.ev.filter((e) => e.b < bar * 4 + 4).sort((a, b) => a.b - b.b || (a.k === 'd' ? -1 : 1));
  let id = 0;
  for (const e of events) if (e.k === 'L' || (e.k === 'c' && e.ch)) e.id = ++id;
  const presets = { ...style.presets, ...(def.presets || {}) };
  return {
    ...meta, key: def.key, events, sections, presets, tone: def.tone || 20000, swing: def.swing || 0,
    chordAt: cx.chordAt,
  };
}
