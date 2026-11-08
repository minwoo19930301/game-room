// 드롭 더 비트: 레코드 고르기 → 연주 → 결과. 소리는 브라우저에서 합성하고, 판정은 오디오 시계 기준입니다.
// 시험용: ?track=<id>&diff=<easy|normal|hard>&autoplay=1&at=<초>&mute=1&seed=<n>&lite=1, ?preview=1(홈 카드 자동 플레이), window.__dj
import { TRACKS, getTrack, SECTION_LABEL } from './tracks.js';
import { genChart, chartInfo, DIFF_LABEL, SCRATCH } from './chart.js';
import { createDeck, previewDrop } from './edm.js';
import { createRun, press, release, tick, finish, accuracy, score, autoInputs } from './game.js';
import { createCrate, drawCover } from './crate.js';
import { createRenderer, createPulse } from './render.js';

const Q = new URLSearchParams(location.search);
const PREVIEW = Q.get('preview') === '1';
const MUTE = PREVIEW || Q.get('mute') === '1';
document.body.classList.toggle('preview', PREVIEW);
const $ = (s) => document.querySelector(s);

// ── 저장(미리보기에서는 읽기만) ──
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { if (PREVIEW) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const SPEEDS = [1, 1.5, 2, 2.5, 3, 3.5, 4];
const settings = { speed: 2, offset: 0, difficulty: 'normal', ...store.get('dj-settings', {}) };
const saveSettings = () => store.set('dj-settings', settings);
let best = store.get('dj-best', {});
let soundOn = store.get('dj-sound', true);

// ── 소리 ──
let actx = null, master = null;
function audio() {
  if (MUTE) return null;
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } catch (e) { return null; }
    master = actx.createGain();
    master.gain.value = soundOn ? 0.9 : 0;
    master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
function setSound(on) {
  soundOn = on;
  store.set('dj-sound', on);
  $('#sound').textContent = on ? '소리 ON' : '소리 OFF';
  $('#sound').setAttribute('aria-pressed', String(on));
  if (master) master.gain.setTargetAtTime(on ? 0.9 : 0, actx.currentTime, 0.03);
}

// 오디오 시계는 일정한 덩어리로 갱신되므로, 마지막 갱신 뒤로는 performance.now 로 이어 붙여 부드럽게 씁니다.
let lastA = -1, lastAP = 0;
function audioNow(perf = performance.now()) {
  const a = actx.currentTime;
  if (a !== lastA) { lastA = a; lastAP = perf; }
  return a + Math.min(0.05, Math.max(0, perf - lastAP) / 1000);
}
const outLatency = () => (actx ? (actx.outputLatency || actx.baseLatency || 0) : 0);

// ── 화면 ──
const canvas = $('#club');
const renderer = createRenderer(canvas, { preview: PREVIEW });
const isTouch = () => matchMedia('(pointer: coarse)').matches;
// 휴대폰·저사양 기기: 슈퍼소 겹침을 줄여 소리가 끊기지 않게 합니다.
const LITE = Q.get('lite') === '1' || isTouch() || (navigator.hardwareConcurrency || 8) <= 4;
document.body.classList.toggle('touch', isTouch());
const resize = () => renderer.resize(isTouch());
new ResizeObserver(resize).observe(canvas);
resize();

let mode = PREVIEW ? 'play' : 'crate';
let G = null; // 지금 판
let crate = null;
let paused = false, pausedAt = 0;

// ── 판 시작 ──
function songTime(perf = performance.now()) {
  if (!G) return 0;
  if (paused) return pausedAt;
  if (G.deck && actx) return audioNow(perf) - G.deck.startTime - outLatency() - settings.offset / 1000;
  return (perf - G.perfStart) / 1000;
}
async function ensureAudio() {
  const c = audio();
  if (!c || c.state === 'running') return;
  try { await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]); } catch (e) {}
  if (c.state === 'running') return;
  // 브라우저가 소리를 막았으면 한 번 눌러 달라고 합니다.
  const v = $('#tap-view');
  v.classList.remove('hidden');
  await new Promise((res) => v.querySelector('button').addEventListener('click', () => { c.resume(); v.classList.add('hidden'); res(); }, { once: true }));
}

async function startGame(id, difficulty = 'normal', opts = {}) {
  const track = getTrack(id);
  if (!track) return;
  stopGame();
  if (crate) { crate.stopPreview(); crate.setEnabled(false); }
  await ensureAudio();
  const chart = genChart(track, difficulty);
  const at = Math.max(0, opts.at || 0);
  const run = createRun({ ...chart, notes: chart.notes.filter((n) => n.t >= at - 0.02), fx: chart.fx.filter((z) => z.t0 >= at - 0.02) }, { difficulty });
  const lead = opts.lead ?? (at ? 1.2 : 3);
  const evById = new Map();
  for (const e of track.events) if (e.id) evById.set(e.id, e);
  G = { track, chart, run, difficulty, pulse: createPulse(track), evById, autoplay: !!opts.autoplay, down: new Set(), pointers: new Map(), at, section: null, ended: false, failT: null, jog: 0, startAt: at, fxHolding: false };
  const c = audio();
  if (c) {
    G.deck = createDeck(c, track, { destination: master, owned: chart.owned, lite: LITE });
    G.deck.start(at / G.deck.spb, c.currentTime + lead);
  } else G.perfStart = performance.now() + (lead - at) * 1000;
  paused = false;
  mode = 'play';
  renderer.reset();
  document.body.dataset.mode = 'play';
  $('#crate-view').classList.add('hidden');
  $('#result-view').classList.add('hidden');
  $('#pause-view').classList.add('hidden');
  $('#pause').disabled = PREVIEW;
  if (!PREVIEW) { $('#hint').classList.remove('hidden'); setTimeout(() => $('#hint').classList.add('hidden'), (lead + 2.5) * 1000); }
  announce(`${track.title} ${DIFF_LABEL[difficulty]} 시작`);
  settings.difficulty = difficulty; saveSettings();
}
function stopGame() {
  if (G && G.deck) G.deck.stop(0.08);
  G = null;
}
function toCrate() {
  stopGame();
  paused = false;
  mode = 'crate';
  document.body.dataset.mode = 'crate';
  $('#result-view').classList.add('hidden');
  $('#pause-view').classList.add('hidden');
  $('#crate-view').classList.remove('hidden');
  $('#pause').disabled = true;
  if (crate) { crate.setEnabled(true); crate.refresh(); crate.el.focus({ preventScroll: true }); }
}

// ── 판정 결과 처리 ──
function handle(r, lane) {
  if (!r || !G) return;
  const d = G.deck;
  switch (r.kind) {
    case 'note': {
      const n = r.note;
      renderer.judge(n.lane, r.judge, r.judge === 'perfect' ? null : r.dt < 0 ? 'FAST' : 'SLOW');
      if (d) {
        const when = d.beatTime(n.b);
        if (n.lane === SCRATCH) d.sfx('scratch', when, { v: 0.9 });
        else if (n.eid && G.evById.has(n.eid)) d.trigger(G.evById.get(n.eid), when);
      }
      break;
    }
    case 'empty':
      if (lane === SCRATCH && d) d.sfx('scratch', 0, { v: 0.45 });
      break;
    case 'miss': case 'break':
      renderer.judge(r.note.lane, 'miss');
      break;
    case 'holdOk':
      renderer.press(r.note.lane);
      break;
    case 'fx':
      G.fxHolding = true;
      if (d) { if (r.zone.kind === 'sweep') d.fx.sweep(d.beatTime(r.zone.b1)); else d.fx.wobble(); }
      break;
    case 'fxUp':
      G.fxHolding = false;
      if (d) d.fx.release();
      break;
    case 'fxEnd':
      G.fxHolding = false;
      renderer.judge(SCRATCH, r.judge);
      if (d) d.fx.release(!!r.drop);
      if (r.drop) { renderer.drop(); if (d) d.sfx('impact', d.beatTime(r.zone.b1), { v: 0.9 }); }
      break;
  }
}
function laneDown(lane, t) {
  if (!G || mode !== 'play' || paused || G.down.has(lane)) return;
  G.down.add(lane);
  renderer.press(lane);
  if (lane === SCRATCH) G.jogKick = 1;
  handle(press(G.run, lane, t), lane);
}
function laneUp(lane, t) {
  if (!G || !G.down.has(lane)) return;
  G.down.delete(lane);
  for (const r of release(G.run, lane, t)) handle(r, lane);
}
const eventTime = (e) => songTime() - Math.max(0, Math.min(0.1, (performance.now() - e.timeStamp) / 1000));

// ── 키보드 ──
const KEYMAP = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, Space: SCRATCH, ShiftLeft: SCRATCH, ShiftRight: SCRATCH, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
window.addEventListener('keydown', (e) => {
  if (PREVIEW) return;
  if (mode === 'play') {
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); togglePause(); return; }
    if (paused) {
      if (e.code === 'KeyR') { e.preventDefault(); retry(); }
      else if (e.code === 'KeyQ') { e.preventDefault(); toCrate(); }
      return;
    }
    const lane = KEYMAP[e.code];
    if (lane != null) { e.preventDefault(); if (!e.repeat) laneDown(lane, eventTime(e)); }
  } else if (mode === 'result') {
    if (e.code === 'Enter' || e.code === 'KeyR') { e.preventDefault(); retry(); }
    else if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); toCrate(); }
  }
});
window.addEventListener('keyup', (e) => {
  const lane = KEYMAP[e.code];
  if (lane != null && mode === 'play') { e.preventDefault(); laneUp(lane, eventTime(e)); }
});
window.addEventListener('blur', () => { if (G) for (const l of [...G.down]) laneUp(l, songTime()); });

// ── 터치(노트 길의 열을 누르면 그 레인) ──
canvas.addEventListener('pointerdown', (e) => {
  if (PREVIEW || mode !== 'play' || !G) return;
  const r = canvas.getBoundingClientRect();
  const lane = renderer.laneAt(e.clientX - r.left, e.clientY - r.top);
  if (lane < 0) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  G.pointers.set(e.pointerId, lane);
  laneDown(lane, eventTime(e));
});
const pointerUp = (e) => { if (!G) return; const lane = G.pointers.get(e.pointerId); if (lane == null) return; G.pointers.delete(e.pointerId); if (![...G.pointers.values()].includes(lane)) laneUp(lane, eventTime(e)); };
canvas.addEventListener('pointerup', pointerUp);
canvas.addEventListener('pointercancel', pointerUp);

// ── 일시정지·다시 하기 ──
function togglePause() {
  if (!G || mode !== 'play' || G.failT != null || G.ended) return;
  if (!paused) {
    pausedAt = songTime();
    paused = true;
    if (actx) actx.suspend();
    for (const l of [...G.down]) laneUp(l, pausedAt);
    $('#pause-view').classList.remove('hidden');
    $('#pause-view button').focus({ preventScroll: true });
  } else {
    $('#pause-view').classList.add('hidden');
    if (actx) actx.resume().then(() => { paused = false; lastA = -1; });
    else { G.perfStart = performance.now() - pausedAt * 1000; paused = false; }
  }
}
function retry() { if (G || lastPlayed) { const p = G ? { id: G.track.id, d: G.difficulty } : lastPlayed; startGame(p.id, p.d); } }
$('#pause').addEventListener('click', () => togglePause());
$('#pause-view').addEventListener('click', (e) => {
  const a = e.target.closest('button')?.dataset.act;
  if (a === 'resume') togglePause(); else if (a === 'retry') { if (actx) actx.resume(); retry(); } else if (a === 'crate') { if (actx) actx.resume(); toCrate(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && !paused && !PREVIEW) togglePause(); });
$('#sound').addEventListener('click', () => { setSound(!soundOn); audio(); });

// ── 결과 ──
let lastPlayed = null;
function showResult() {
  const g0 = G;
  const s = finish(g0.run);
  const key = `${g0.track.id}|${g0.difficulty}`;
  const prev = best[key];
  const isNew = !s.failed && (!prev || s.score > prev.score);
  if (isNew) { best[key] = { score: s.score, grade: s.grade }; store.set('dj-best', best); }
  lastPlayed = { id: g0.track.id, d: g0.difficulty };
  mode = 'result';
  document.body.dataset.mode = 'result';
  $('#pause').disabled = true;
  const v = $('#result-view');
  v.querySelector('.r-cover').style.backgroundImage = `url(${drawCover(g0.track, 360)})`;
  v.querySelector('.r-title').textContent = g0.track.title;
  v.querySelector('.r-sub').textContent = `${g0.track.en} · ${DIFF_LABEL[g0.difficulty]} · ${g0.track.bpm} BPM`;
  const gr = v.querySelector('.r-grade');
  gr.textContent = s.grade;
  gr.dataset.grade = s.grade;
  v.querySelector('.r-state').textContent = s.failed ? '실패 · 게이지가 바닥났어요' : s.fullCombo ? 'FULL COMBO!' : 'CLEAR';
  v.querySelector('.r-state').dataset.state = s.failed ? 'fail' : s.fullCombo ? 'fc' : 'clear';
  v.querySelector('.r-score').textContent = s.score.toLocaleString();
  v.querySelector('.r-new').classList.toggle('hidden', !isNew);
  v.querySelector('.r-acc').textContent = (s.accuracy * 100).toFixed(2) + '%';
  v.querySelector('.r-combo').textContent = s.maxCombo;
  v.querySelector('.r-fx').textContent = `${s.fxOk} / ${s.fxTotal}`;
  v.querySelector('.r-fs').textContent = `${s.fast} / ${s.slow}`;
  for (const k of ['perfect', 'great', 'good', 'miss']) v.querySelector(`.r-${k}`).textContent = s.counts[k];
  const h = s.history.length ? s.history : [s.gauge];
  const pts = h.map((y, i) => `${(i / Math.max(1, h.length - 1)) * 300},${60 - (y / 100) * 56}`).join(' ');
  v.querySelector('.r-graph').innerHTML = `<polyline points="0,60 ${pts} 300,60" fill="url(#rg)" stroke="none"/><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2"/><defs><linearGradient id="rg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>`;
  v.style.setProperty('--accent', `hsl(${g0.track.cover.hue},95%,66%)`);
  v.classList.remove('hidden');
  v.querySelector('[data-act=retry]').focus({ preventScroll: true });
  announce(`결과 ${s.grade}, 점수 ${s.score}`);
  if (g0.deck) g0.deck.fadeOut(1.5);
  setTimeout(() => { if (g0.deck) g0.deck.stop(0.1); }, 1700);
  G = { ...g0, deck: g0.deck, finished: true };
}
$('#result-view').addEventListener('click', (e) => {
  const a = e.target.closest('button')?.dataset.act;
  if (a === 'retry') retry(); else if (a === 'crate') toCrate();
});

// ── 고르기 화면 ──
function chartInfoFor(meta, d) { return chartInfo(getTrack(meta.id), d); }
function setupCrate() {
  const seed = Q.get('seed') != null ? +Q.get('seed') >>> 0 : undefined;
  crate = createCrate($('#crate'), {
    tracks: TRACKS, difficulty: settings.difficulty, seed,
    chartInfo: chartInfoFor,
    best: (m, d) => best[`${m.id}|${d}`] || null,
    preview: (m) => { const c = audio(); if (!c || !soundOn) return null; return previewDrop(c, getTrack(m.id), { destination: master, seconds: 11, lite: LITE }); },
    onGesture: () => audio(),
    onDifficulty: (d) => { settings.difficulty = d; saveSettings(); },
    onSelect: (m, d) => startGame(m.id, d),
    persist: !PREVIEW,
  });
  const speedVal = () => { $('#speed-val').textContent = settings.speed.toFixed(1); };
  const offsetVal = () => { $('#offset-val').textContent = `${settings.offset > 0 ? '+' : ''}${settings.offset}ms`; };
  speedVal(); offsetVal();
  document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
    const i = SPEEDS.indexOf(settings.speed);
    settings.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 2 : i) + +b.dataset.speed))];
    speedVal(); saveSettings();
  }));
  document.querySelectorAll('[data-offset]').forEach((b) => b.addEventListener('click', () => {
    settings.offset = Math.max(-150, Math.min(150, settings.offset + 10 * +b.dataset.offset));
    offsetVal(); saveSettings();
  }));
}

// ── 조작법 ──
function toggleHelp(show) {
  const h = $('#howto');
  const on = show ?? h.classList.contains('hidden');
  h.classList.toggle('hidden', !on);
  if (crate) crate.setEnabled(!on && mode === 'crate');
  if (on) h.querySelector('button').focus({ preventScroll: true });
}
$('#help').addEventListener('click', () => { if (mode === 'crate') toggleHelp(); });
$('#help-t').addEventListener('click', () => { if (mode === 'crate') toggleHelp(); });
$('#howto button').addEventListener('click', () => { toggleHelp(false); store.set('dj-help-seen', true); });

// ── 프레임 ──
let lastBanner = null, previewStart = 0, readySent = false;
function frame(now) {
  requestAnimationFrame(frame);
  let S;
  if (G && (mode === 'play' || mode === 'result')) {
    const t = mode === 'play' ? songTime(now) : G.lastT || 0;
    const tr = G.track, spb = 60 / tr.bpm;
    if (mode === 'play' && !paused && !G.finished) {
      G.lastT = t;
      if (G.autoplay) for (const a of autoInputs(G.run, t, G.down)) { if (a.down) laneDown(a.lane, a.t); else laneUp(a.lane, t); }
      for (const r of tick(G.run, t)) handle(r);
      const beat = t / spb;
      const sec = tr.sections.find((s) => beat >= s.b0 && beat < s.b1);
      if (sec && sec !== G.section) {
        G.section = sec;
        if (t > G.at + 0.3 || sec.b0 * spb >= G.at - 0.01) { renderer.banner(sec.kind === 'drop' ? 'DROP' : SECTION_LABEL[sec.kind]); if (sec.kind === 'drop') renderer.flash('#ffffff', 0.35); }
      }
      if (G.run.failed && G.failT == null) {
        G.failT = now;
        if (G.deck) G.deck.fx.powerDown();
        renderer.flash('#ff2040', 0.6);
        renderer.banner('STAGE FAILED');
      }
      if (G.failT != null && now - G.failT > 2400) showResult();
      else if (G.failT == null && t > tr.lengthSec + 1.2) {
        if (PREVIEW) { nextPreview(); } else { G.ended = true; showResult(); }
      }
      if (PREVIEW && G && t - G.startAt > 26) nextPreview();
    }
    if (!G) { S = { mode: 'idle', now, beat: now / 500 }; renderer.draw(S); return; }
    const beat = t / spb;
    G.jog = (G.jog || 0) + (G.down.has(SCRATCH) ? 0.35 : 0.04) * (G.fxHolding ? 2 : 1);
    S = {
      mode: 'play', now, t, beat, spb, track: tr, run: G.run, pulse: G.pulse, difficulty: G.difficulty,
      travel: 2.4 / settings.speed, down: G.down, progress: Math.max(0, t / tr.lengthSec),
      score: score(G.run), accuracy: accuracy(G.run), jogAngle: G.jog, fxHolding: G.fxHolding,
      countdown: !PREVIEW && t < G.at ? Math.min(3.99, G.at - t) : null,
    };
  } else {
    const m = crate ? crate.track : null;
    const bpm = m ? m.bpm : 120;
    S = { mode: 'crate', now, beat: (now / 1000) * (bpm / 60), track: m, previewing: crate ? crate.playing : false };
  }
  renderer.draw(S);
  if (PREVIEW && !readySent) { readySent = true; document.documentElement.dataset.previewReady = 'true'; parent.postMessage({ type: 'game-preview-ready' }, location.origin); }
}

// ── 홈 카드 미리보기: 소리 없이 자동 연주, 빌드업부터 드롭까지 보여 주고 다음 곡으로 ──
let previewIdx = Math.floor(Math.random() * TRACKS.length);
function nextPreview() {
  const m = TRACKS[previewIdx++ % TRACKS.length];
  const tr = getTrack(m.id);
  const build = tr.sections.find((s) => s.kind === 'build');
  const at = Math.max(0, (build.b1 - 16) * (60 / tr.bpm));
  startGame(m.id, 'normal', { autoplay: true, at, lead: 0.6 });
}

function announce(t) { $('#status').textContent = t; }

// ── 시험용 손잡이 ──
window.__dj = {
  get mode() { return mode; },
  get paused() { return paused; },
  state() {
    if (!G) return { mode, crate: crate ? { index: crate.index, track: crate.track.id, difficulty: crate.difficulty, order: crate.tracks.map((t) => t.id) } : null };
    const r = G.run;
    return { mode, track: G.track.id, difficulty: G.difficulty, t: +songTime().toFixed(3), combo: r.combo, maxCombo: r.maxCombo, counts: { ...r.counts }, gauge: Math.round(r.gauge), score: score(r), accuracy: +accuracy(r).toFixed(4), failed: r.failed, notes: r.notes.length, fx: r.fx.map((z) => ({ kind: z.kind, state: z.state, result: z.result })), section: G.section && G.section.kind, audio: actx ? actx.state : 'none', owned: G.chart.owned.size };
  },
  tracks: TRACKS.map((t) => t.id),
  start: (id, diff = 'normal', opts = {}) => startGame(id, diff, opts),
  press: (lane) => laneDown(lane, songTime()),
  release: (lane) => laneUp(lane, songTime()),
  tap(lane, ms = 60) { laneDown(lane, songTime()); setTimeout(() => laneUp(lane, songTime()), ms); },
  autoplay(on = true) { if (G) G.autoplay = on; },
  pause: () => togglePause(),
  finish() { if (G && mode === 'play') showResult(); },
  toCrate,
  get crate() { return crate; },
  chart: () => (G ? G.chart : null),
  setSpeed(v) { settings.speed = v; },
  help: (on) => toggleHelp(on),
  lite: LITE,
  /** 지금 눌린 레인 */
  down: () => (G ? [...G.down] : []),
  /** DJ 필터 상태(FX 를 누르면 소리가 실제로 바뀌는지 확인용) */
  fxNodes() { if (!G || !G.deck) return null; const n = G.deck.eng.nodes; return { hp: Math.round(n.djHP.frequency.value), lp: Math.round(n.djLP.frequency.value), q: +n.djHP.Q.value.toFixed(2) }; },
  /** 레인 가운데의 화면 좌표(터치 시험용) */
  laneCenter(lane) { const L = renderer.layout, r = canvas.getBoundingClientRect(); return { x: r.left + L.laneX(lane) + L.laneW(lane) / 2, y: r.top + L.padTop + L.padH / 2 }; },
};

// ── 시작 ──
if (PREVIEW) {
  document.body.dataset.mode = 'play';
  $('#crate-view').classList.add('hidden');
  nextPreview();
} else {
  document.body.dataset.mode = 'crate';
  setSound(soundOn);
  setupCrate();
  if (!store.get('dj-help-seen', false) && !Q.get('track')) toggleHelp(true);
  if (Q.get('track')) startGame(Q.get('track'), Q.get('diff') || 'normal', { autoplay: Q.get('autoplay') === '1', at: +(Q.get('at') || 0) });
}
requestAnimationFrame(frame);
