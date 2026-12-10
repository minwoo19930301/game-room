// 장독대 수비대 boot: fixed-step loop, screens (title, play, result), speed, pause, storage, quality,
// preview loop, error capture and the test handle window.__jangdok.
import { createGame, step, applyCommand, drainEvents, hashState, DT, _testSpawn } from './game.js?v=1';
import { createBot } from './bot.js?v=1';
import { MAP, SPOT_KEYS, TOWER_KINDS, DIFFICULTY } from './data.js?v=1';
import { createView } from './view.js?v=1';

const q = new URLSearchParams(location.search);
const PREVIEW = q.get('preview') === '1';

// ------------------------------------------------------------------ errors
window.__errors = window.__errors || [];
let errEl = null;
const report = (msg) => {
  window.__errors.push(String(msg));
  if (errEl && !PREVIEW) errEl.textContent = window.__errors.slice(-3).join('\n');
};
window.addEventListener('error', (e) => report(e.message));
window.addEventListener('unhandledrejection', (e) => report((e.reason && e.reason.message) || e.reason));

// ------------------------------------------------------------------ storage (every write skipped in preview)
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { if (PREVIEW) return; try { localStorage.setItem(k, v); } catch (e) { /* storage off */ } },
  getJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : d; } catch (e) { return d; } },
  setJSON(k, v) { store.set(k, JSON.stringify(v)); },
};

// ------------------------------------------------------------------ quality
const fine = matchMedia('(pointer: fine)').matches && innerWidth >= 900;
const qTier = { low: 'low', med: 'medium', medium: 'medium', high: 'high' }[q.get('q')];
const savedTier = PREVIEW ? null : { low: 'low', medium: 'medium', high: 'high' }[store.get('jangdok-guard-quality')];
let tier = qTier || (PREVIEW ? 'medium' : savedTier || (fine ? 'high' : 'medium'));

const canvas = document.getElementById('stage');
const view = createView(canvas, { tier, preview: PREVIEW });
if (PREVIEW) view.forceKey(2);

// ------------------------------------------------------------------ run state
let state = null, bot = null, botEvery = 30, speed = 1, paused = false, acc = 0, last = 0, slow = 1;
let endT = 0, finished = false;
const log = [];
let hud = null, audio = null;

function tick(silent) {
  if (bot && state.tick % botEvery === 0) {
    const cmd = bot.think(state);
    if (cmd) applyCommand(state, cmd);
  }
  step(state);
  const evs = drainEvents(state);
  for (const e of evs) {
    e.tick = state.tick - 1;
    log.push(e);
    if (log.length > 400) log.shift();
  }
  return evs;
}
function dispatch(evs, silent = false) {
  if (!evs.length) return;
  view.onEvents(evs, silent);
  if (hud) hud.onEvents(evs, silent);
  if (audio && !silent) audio.onEvents(evs, { levelOf: (spot) => (state.towers[spot] ? state.towers[spot].level : 1) });
}
// A player (or bot) command between steps. Its events go out at once so a build shows and sounds while paused too.
function command(cmd) {
  if (!state) return { ok: false, reason: 'over' };
  const r = applyCommand(state, cmd);
  const evs = drainEvents(state);
  for (const e of evs) { e.tick = state.tick; log.push(e); }
  dispatch(evs);
  return r;
}

function newGame(difficulty, opts = {}) {
  const seed = opts.seed != null ? opts.seed : q.get('seed') != null && !newGame.used ? Number(q.get('seed')) : (Math.random() * 2 ** 32) >>> 0;
  newGame.used = true;
  const scenario = opts.scenario !== undefined ? opts.scenario : null;
  state = createGame({ seed, difficulty, scenario });
  drainEvents(state); // scenario builds: the view rebuilds them silently
  log.length = 0;
  acc = 0; endT = 0; finished = false;
  view.reset();
  view.sync(state, 1, true);
  return state;
}

function setBot(plan, opts = {}) {
  if (!plan) { bot = null; return null; }
  const preview = plan.startsWith('preview');
  bot = createBot({ plan, callEarly: preview, lead: 36, ...opts });
  botEvery = preview ? 20 : 30;
  return bot;
}

// ------------------------------------------------------------------ best scores
function bestAll() { return store.getJSON('jangdok-guard-best', {}); }
function bestFor(d) { const b = bestAll()[d]; return b && typeof b.score === 'number' ? b : null; }

// ------------------------------------------------------------------ screens
let mode = PREVIEW ? 'preview' : 'title';
function startRun(difficulty = 'normal', opts = {}) {
  newGame(difficulty, opts);
  mode = 'play';
  paused = false; speed = 1;
  resetTiming();
  view.setTitle(false);
  if (hud) hud.startPlay();
  return state;
}
function toTitle() {
  newGame(hud ? hud.difficulty() : 'normal');
  setBot(null);
  mode = 'title';
  paused = false; speed = 1;
  view.setTitle(true);
  if (hud) hud.showTitle();
}
function finishRun() {
  finished = true;
  const won = state.phase === 'won';
  const d = state.difficulty;
  const all = bestAll();
  const prev = all[d] && typeof all[d].score === 'number' ? all[d].score : 0;
  const record = state.score > prev;
  if (record) { all[d] = { score: state.score, wave: state.wave, crocks: Math.max(0, state.crocks) }; store.setJSON('jangdok-guard-best', all); }
  mode = 'result';
  if (hud) hud.showResult({ won, score: state.score, best: Math.max(prev, state.score), record, crocks: Math.max(0, state.crocks), chased: state.stats.chased, wave: state.wave });
  if (record && audio) audio.play('ui/ding', 0.6, 1, 0.35);
}

// ------------------------------------------------------------------ auto step-down (SPEC 5.7)
const ORDER = ['high', 'medium', 'low'];
let warm = 0, ft = [], cool = 0, autoTier = !qTier && !savedTier, skipTiming = 0;
// One long frame (audio start-up, a GC pause, a pulled-down notification shade) must not cost a tier
// for the whole session: frames over 100 ms count toward neither the warm-up nor the mean (review round 1).
function resetTiming(skip = 30) { warm = 0; ft = []; cool = 0; skipTiming = skip; }
function autoQuality(dtMs) {
  if (!autoTier || mode !== 'play' || paused) return;
  if (skipTiming > 0) { skipTiming--; return; }
  if (dtMs > 100) return;
  warm += dtMs;
  if (warm < 5000) return;
  if (cool > 0) { cool -= dtMs; return; }
  ft.push(dtMs);
  if (ft.length > 90) ft.shift();
  if (ft.length === 90) {
    const avg = ft.reduce((a, b) => a + b, 0) / 90;
    if (avg > 20) {
      const i = ORDER.indexOf(tier);
      if (i < ORDER.length - 1) { tier = ORDER[i + 1]; view.setQuality(tier); }
      ft = []; cool = 5000;
    }
  }
}

// ------------------------------------------------------------------ preview (CONVENTIONS section 2)
const pv = document.getElementById('pv');
const pvx = PREVIEW ? pv.getContext('2d') : null;
let pvScenario = q.get('scenario') === 'A' || q.get('scenario') === 'B' ? q.get('scenario') : Math.random() < 0.5 ? 'A' : 'B';
let pvT = 0, pvFade = 0, pvPhase = 'in', readySent = false, readyArm = 0, pvLabel = '';
function previewRun() {
  newGame('normal', { scenario: pvScenario });
  setBot('preview-' + pvScenario);
  const t0 = performance.now();
  const all = [];
  for (let i = 0; i < 240 && state.phase === 'play'; i++) all.push(...tick(true));
  view.onEvents(all, true);
  view.sync(state, 1, true);
  api.previewWarmMs = +(performance.now() - t0).toFixed(2);
  pvT = 0;
}
function drawPv(dt) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const W = innerWidth, H = innerHeight;
  if (pv.width !== Math.round(W * dpr) || pv.height !== Math.round(H * dpr)) { pv.width = Math.round(W * dpr); pv.height = Math.round(H * dpr); pvLabel = ''; }
  const label = `${state.wave} / 16 · 장독 ${Math.max(0, state.crocks)}`;
  if (label === pvLabel && pvFade <= 0 && !pv.__fading) return;
  pvLabel = label;
  pv.__fading = pvFade > 0;
  const x = pvx;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const fs = Math.max(11, Math.min(26, Math.round(H * 0.04)));
  x.font = `800 ${fs}px Inter, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif`;
  const tw = x.measureText(label).width;
  const ph = fs * 1.9, pw = tw + fs * 1.6, px = (W - pw) / 2, py = Math.max(8, H * 0.045);
  x.fillStyle = 'rgba(28,57,62,0.22)';
  roundRect(x, px, py + 2, pw, ph, ph / 2); x.fill();
  x.fillStyle = '#fff9e9';
  roundRect(x, px, py, pw, ph, ph / 2); x.fill();
  x.fillStyle = '#1c393e';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(label, W / 2, py + ph / 2 + 1);
  if (pvFade > 0) { x.fillStyle = `rgba(255,249,233,${Math.min(1, pvFade).toFixed(3)})`; x.fillRect(0, 0, W, H); }
}
function roundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function previewFrame(dt) {
  if (pvPhase === 'play') {
    pvT += dt;
    if (pvT >= 26 || state.phase !== 'play') { pvPhase = 'out'; }
  } else if (pvPhase === 'out') {
    pvFade = Math.min(1, pvFade + dt / 0.5);
    if (pvFade >= 1) { pvScenario = pvScenario === 'A' ? 'B' : 'A'; previewRun(); pvPhase = 'in'; }
  } else if (pvPhase === 'in') {
    pvFade = Math.max(0, pvFade - dt / 0.5);
    if (pvFade <= 0) pvPhase = 'play';
  }
}

// ------------------------------------------------------------------ the loop
function frame(now) {
  const dtMs = last ? now - last : 16.7;
  const dt = Math.min(dtMs / 1000, 0.25) * slow;
  last = now;
  const running = (mode === 'play' || mode === 'preview') && !paused && state.phase === 'play' && (mode !== 'preview' || pvPhase !== 'out');
  if (running) {
    acc += dt * speed;
    const cap = 4 * speed;
    let n = 0;
    const all = [];
    while (acc >= DT && n < cap) { all.push(...tick()); acc -= DT; n++; }
    if (n >= cap) acc = 0;
    dispatch(all);
  }
  if (mode === 'play' && state.phase !== 'play' && !finished) {
    endT += dt;
    if (endT >= (state.phase === 'won' ? 1.8 : 1.4)) finishRun();
  }
  const intent = bot && bot.intent && bot.intent.untilTick > state.tick ? bot.intent.spot : null;
  view.setCursor(intent != null ? intent : hud ? hud.cursor() : null);
  view.sync(state, paused || !running ? 1 : acc / DT);
  view.render(dt);
  if (hud) hud.frame(dt);
  if (audio) audio.frame(dt, state, mode === 'play' && !paused && state.phase === 'play');
  if (PREVIEW) {
    previewFrame(dt);
    drawPv(dt);
    if (!readySent) {
      // after compile and the first real frame, on the next rAF
      if (readyArm === 1) {
        readySent = true;
        document.documentElement.dataset.previewReady = 'true';
        try { window.parent.postMessage({ type: 'game-preview-ready' }, location.origin); } catch (e) { /* no parent */ }
      } else readyArm = 1;
    }
  }
  autoQuality(dtMs);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ debug showcases (render-only sandboxes)
function showTowers(kind) {
  const kinds = kind ? [kind] : TOWER_KINDS;
  const spots = ['B', 'D', 'G', 'A', 'E', 'H', 'I', 'J', 'C', 'F'];
  const builds = [];
  let i = 0;
  for (const k of kinds) for (let l = 1; l <= 3; l++) if (i < 10) builds.push([spots[i++], k, l]);
  startRun('normal', { seed: 1, scenario: { startWave: 1, coins: 99999, crocks: 10, drum: 0, builds } });
  paused = true;
  setBot(null);
  return builds.map(([s, k, l]) => `${s}:${k}${l}`).join(' ');
}
function showEnemies() {
  startRun('normal', { seed: 1, scenario: { startWave: 1, coins: 0, crocks: 10, drum: 0, builds: [] } });
  setBot(null);
  const list = [['mouse', 2.0], ['raccoon', 3.3], ['hedgehog', 4.6], ['fox', 7.0], ['boar', 9.6], ['bigboar', 13.2]];
  for (const [t, s] of list) _testSpawn(state, t, s);
  _testSpawn(state, 'crow', { a: 3.0, x0: -2, cx: 0 });
  for (const e of state.enemies) { e.px = e.x; e.py = e.y; e.pz = e.z; }
  state.countdown = -1;
  paused = true;
  view.sync(state, 1);
  return state.enemies.map((e) => `${e.type}@${e.x.toFixed(2)},${e.z.toFixed(2)}`).join(' ');
}

const api = {
  state: () => state,
  command: (cmd) => command(cmd),
  setSpeed: (n) => { speed = n === 2 ? 2 : 1; return speed; },
  pause: (b = true) => { if (hud && mode === 'play') hud.setPaused(!!b); else paused = !!b; return paused; },
  start: (difficulty = 'normal', opts = {}) => startRun(difficulty, opts),
  toTitle: () => toTitle(),
  mode: () => mode,
  bot: (plan, opts) => setBot(plan, opts),
  stepTicks: (n = 1) => {
    // fast-forward: effects are skipped, the view and HUD reconcile from state on the next frame
    const all = [];
    for (let i = 0; i < n && state.phase === 'play'; i++) all.push(...tick(true));
    dispatch(all, true);
    skipTiming = 3;
    return state.tick;
  },
  events: () => log.slice(),
  hash: () => hashState(state),
  map: MAP,
  spots: SPOT_KEYS,
  previewWarmMs: null,
  view,
  cam: view.cam,
  quality: (t) => { if (t) { tier = t; autoTier = false; view.setQuality(t); } return view.quality(); },
  drawCalls: () => view.stats().calls,
  fps: () => { const s = view.stats(); return s.frameAvgMs ? +(1000 / s.frameAvgMs).toFixed(1) : 0; },
  stats: () => view.stats(),
  showTowers,
  showEnemies,
  lightKey: (k) => view.forceKey(k),
  slowmo: (k = 1) => { slow = k; return slow; },
  best: () => bestAll(),
  get hud() { return hud; },
  get audio() { return audio; },
  speed: () => speed,
  paused: () => paused,
  loop: () => ({ mode, paused, finished, endT: +endT.toFixed(3), acc: +acc.toFixed(4), tier, slow }),
};
window.__jangdok = api;

// ------------------------------------------------------------------ boot
async function boot() {
  if (PREVIEW) {
    previewRun();
    view.sync(state, 1, true);
    view.renderer.compile(view.scene, view.camera);
    pvPhase = 'play';
    requestAnimationFrame(frame);
    return;
  }
  const [{ createHud }, { createAudio }, { renderPortraits }] = await Promise.all([import('./hud.js?v=1'), import('./audio.js?v=1'), import('./portraits.js?v=1')]);
  audio = createAudio({ preview: false, muted: store.get('jangdok-guard-muted') === '1' });
  let portraits = null;
  try { portraits = renderPortraits(view); } catch (e) { report('portraits: ' + e.message); }
  const root = document.getElementById('ui');
  hud = createHud(root, {
    view, PREVIEW, portraits, store, audio,
    getState: () => state,
    command,
    startRun: (d) => { audio.unlock(); startRun(d); },
    toTitle,
    setSpeed: (n) => { speed = n === 2 ? 2 : 1; },
    getSpeed: () => speed,
    setPaused: (b) => { if (paused && !b) resetTiming(); paused = b; },
    toggleMute: () => { const m = !audio.muted(); audio.setMuted(m); store.set('jangdok-guard-muted', m ? '1' : '0'); hud.paintMute(); if (!m) audio.click(); },
    isMuted: () => audio.muted(),
    quality: () => view.quality(),
    setQuality: (t) => { tier = t; autoTier = false; view.setQuality(t); store.set('jangdok-guard-quality', t); },
    bestFor,
  });
  errEl = hud.errLine;
  if (window.__errors.length) errEl.textContent = window.__errors.slice(-3).join('\n');
  // the first gesture anywhere unlocks sound
  const unlock = () => { const had = !!audio.ctx; audio.unlock(); if (!had && audio.ctx) resetTiming(); };
  addEventListener('pointerdown', unlock, { capture: true });
  addEventListener('keydown', unlock, { capture: true });
  // pause on blur and on a hidden tab (never in preview)
  addEventListener('blur', () => { if (mode === 'play' && state.phase === 'play') hud.setPaused(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && state.phase === 'play') hud.setPaused(true); });

  const planQ = q.get('bot');
  const diffQ = DIFFICULTY[q.get('difficulty')] ? q.get('difficulty') : 'normal';
  if (planQ || q.get('autostart') === '1') {
    const sc = q.get('scenario');
    startRun(diffQ, sc ? { scenario: sc } : {});
    if (planQ) setBot(planQ, q.get('kinds') ? { kinds: q.get('kinds').split(',') } : {});
  } else {
    toTitle();
  }
  requestAnimationFrame(frame);
}
boot().catch((e) => report(e && e.message ? e.message : e));
