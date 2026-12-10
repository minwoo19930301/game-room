// 장독대 수비대 HUD: DOM over the canvas. Title, in-game bars, build and tower menus, hints,
// pause and result cards, number pops and coin flights, and every input that turns into a command.
// Numbers are drawn from state every frame; events only trigger pops, banners and flashes.
import * as THREE from 'three';
import { MAP, TOWERS, ENEMIES, WAVES, DIFFICULTY, CONST, TOWER_KINDS } from './data.js?v=1';
import { upgradeCost, sellValue } from './game.js?v=1';

const KIND_WORD = { sling: '하늘까지', ember: '무리', brazier: '느리게', gong: '기절' };
const KIND_NAME = { sling: '새총', ember: '쥐불', brazier: '화로', gong: '징' };
const DIFFS = ['easy', 'normal', 'hard'];
const BUILD_DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up sling, right ember, down brazier, left gong
const RING = 2 * Math.PI * 16;
const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const ICON = {
  crock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 6h10l-1 2c3 1.5 4 4 4 7 0 4-3.5 6-8 6s-8-2-8-6c0-3 1-5.5 4-7z" fill="#4a2a1a"/><rect x="6.5" y="3.5" width="11" height="3.2" rx="1.6" fill="#6b3e26"/><path d="M8 10.5c2.5 1 5.5 1 8 0" stroke="#8a5a3c" stroke-width="1.2" fill="none"/></svg>',
  coin: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#c89b3c" stroke="#8a6420" stroke-width="1.4"/><rect x="9" y="9" width="6" height="6" fill="#fff3d6" stroke="#8a6420" stroke-width="1.2"/></svg>',
  drum: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M12 31l-4 6M27 31l4 6M10 35h22" stroke="#5a4030" stroke-width="2.4" stroke-linecap="round"/><path d="M12 11h15a6 10 0 0 1 0 20H12z" fill="#b23a2e"/><path d="M16 11.4a4 9.6 0 0 1 0 19.2M24 11.4a4 9.6 0 0 1 0 19.2" stroke="#c89b3c" stroke-width="1.3" fill="none" stroke-dasharray="1.6 2"/><ellipse cx="12" cy="21" rx="6" ry="10" fill="#f1e6cc" stroke="#7d2a22" stroke-width="1.4"/><ellipse cx="12" cy="21" rx="3.4" ry="6" fill="none" stroke="#25877d" stroke-width="1.4"/><circle cx="12" cy="21" r="1.7" fill="#c8413a"/><path d="M34 4L22 15" stroke="#5a4030" stroke-width="2.6" stroke-linecap="round"/><circle cx="21.5" cy="15.5" r="2.6" fill="#f1e6cc" stroke="#5a4030" stroke-width="1"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="on" d="M16 8.5c1.2 1 1.8 2.2 1.8 3.5s-.6 2.5-1.8 3.5M18.6 6c2 1.7 3 3.7 3 6s-1 4.3-3 6" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/><path class="off" d="M16.5 9l5 6m0-6l-5 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  sky: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 10.5a3 3 0 0 1 .6-5.9 4 4 0 0 1 7.6 1.2 2.4 2.4 0 0 1 .3 4.7z" fill="#fff"/><path d="M8 13.5V8.2M5.8 10.2 8 8l2.2 2.2" stroke="#2f6fb0" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="#1c393e"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" stroke="#1c393e" stroke-width="1.8" fill="none"/><circle cx="8" cy="10.3" r="1.1" fill="#fff9e9"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6L2.5 9.3l6.6-.8z" fill="#ffcb58" stroke="#d79a28" stroke-width="1"/></svg>',
};

export function createHud(root, ctx) {
  const fine = matchMedia('(pointer: fine)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { view } = ctx;
  root.classList.toggle('fine', fine);
  root.classList.toggle('coarse', !fine);
  root.innerHTML = `
  <div class="top">
    <div class="pill res" id="res"><span class="ic">${ICON.crock}</span><b id="crocks">10</b><span class="ic coin-ic">${ICON.coin}</span><b id="coins">0</b></div>
    <div class="wave" id="wave"><div class="wave-n"><b id="waveN">0</b><span> / 16</span></div><div class="bar"><i id="waveBar"></i></div>
      <div class="boss" id="boss" hidden><span id="bossName">멧돼지</span><div class="bar"><i id="bossBar"></i></div></div></div>
    <div class="tools">
      <button class="tool" id="speed" type="button" aria-label="속도 바꾸기">1배</button>
      <button class="tool" id="pauseBtn" type="button" aria-label="잠시 멈춤">Ⅱ</button>
      <button class="tool snd" id="mute" type="button" aria-label="소리 켜기/끄기" aria-pressed="true">${ICON.sound}</button>
    </div>
  </div>
  <div class="bottom">
    <div class="chip" id="chip">
      <div class="cd"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" class="track"/><circle cx="20" cy="20" r="16" class="fill" id="cdRing"/></svg><span id="cdNum"></span><span class="hold" id="cdHold" title="멧돼지가 지나가면 다음 무리가 와요"><img id="cdHoldImg" alt="멧돼지"><i>${ICON.lock}</i></span></div>
      <div class="icons" id="chipIcons"></div>
      <button class="call" id="call" type="button" hidden>지금 부르기 +0</button>
    </div>
    <button class="drum" id="drum" type="button" aria-label="큰북 치기">
      <svg class="meter" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" class="track"/><circle cx="20" cy="20" r="16" class="fill" id="drumRing"/></svg>
      <span class="drum-ic">${ICON.drum}</span><span class="kb">B</span>
    </button>
  </div>
  <svg class="leader" id="leader" aria-hidden="true"><line id="leaderLine" x1="0" y1="0" x2="0" y2="0"/></svg>
  <div class="menu" id="menu" hidden></div>
  <div class="stats" id="statsLine" hidden></div>
  <div class="bubble" id="hint" hidden><span id="hintText"></span></div>
  <div class="banner" id="banner" hidden></div>
  <div class="sbanner" id="sbanner" hidden></div>
  <div class="fxl" id="fxl"></div>
  <div class="vig" id="vig"></div>
  <section class="title" id="title" hidden>
    <div class="card">
      <p class="eyebrow">DUSK TO DAWN / 3D DEFENSE</p>
      <h1>장독대<br><em>수비대.</em></h1>
      <p class="tag">해가 지면 산짐승이 내려와요.<br>지킴이를 세워 장독을 지켜 주세요.</p>
      <div class="seg" id="diffSeg" role="radiogroup" aria-label="난이도">
        ${DIFFS.map((d) => `<button type="button" role="radio" data-diff="${d}">${DIFFICULTY[d].label}</button>`).join('')}
      </div>
      <p class="best" id="titleBest">아직 기록이 없어요</p>
      <p class="kbd"><kbd>클릭 · 탭</kbd><kbd>방향키 · Enter</kbd><kbd>B 큰북</kbd></p>
      <button class="cta" id="startBtn" type="button">장독 지키러 가기 →</button>
    </div>
  </section>
  <section class="overlay" id="pause" hidden>
    <div class="card small">
      <h2>잠시 멈춤</h2>
      <button class="cta" id="resume" type="button">계속하기</button>
      <button class="ghost" id="restart" type="button">처음부터</button>
      <button class="ghost" id="toTitle1" type="button">난이도 바꾸기</button>
      <button class="ghost q" id="qualityBtn" type="button">화질 높음</button>
    </div>
  </section>
  <section class="overlay" id="result" hidden>
    <div class="card small">
      <p class="record" id="record" hidden>새 기록!</p>
      <h2 id="resultTitle">장독을 지켰어요.</h2>
      <dl class="lines">
        <div><dt>점수</dt><dd id="rScore">0</dd></div>
        <div><dt>최고</dt><dd id="rBest">0</dd></div>
        <div><dt>남은 장독</dt><dd id="rCrocks">0</dd></div>
        <div><dt>쫓아낸 짐승</dt><dd id="rChased">0</dd></div>
        <div><dt>도달한 무리</dt><dd id="rWave">0 / 16</dd></div>
      </dl>
      <button class="cta" id="again" type="button">다시하기</button>
      <button class="ghost" id="toTitle2" type="button">난이도 바꾸기</button>
      <p class="hintline">스페이스 키로도 다시 시작할 수 있어요</p>
    </div>
  </section>
  <a class="back" id="back" href="../index.html">← 게임 모음</a>
  <pre class="err" id="err"></pre>`;

  const $ = (id) => root.querySelector('#' + id);
  const el = {};
  for (const id of ['res', 'crocks', 'coins', 'wave', 'waveN', 'waveBar', 'boss', 'bossName', 'bossBar', 'speed', 'pauseBtn', 'mute', 'chip', 'cdRing', 'cdNum', 'cdHold', 'cdHoldImg', 'chipIcons', 'call', 'drum', 'drumRing',
    'leader', 'leaderLine', 'menu', 'statsLine', 'hint', 'hintText', 'banner', 'sbanner', 'fxl', 'vig', 'title', 'diffSeg', 'titleBest', 'startBtn', 'pause', 'resume', 'restart', 'toTitle1',
    'qualityBtn', 'result', 'record', 'resultTitle', 'rScore', 'rBest', 'rCrocks', 'rChased', 'rWave', 'again', 'toTitle2', 'back', 'err']) el[id] = $(id);
  el.cdRing.style.strokeDasharray = el.drumRing.style.strokeDasharray = RING.toFixed(2);

  // ---------------------------------------------------------------- local UI state
  const ui = {
    mode: 'title', // title | play | result
    paused: false,
    difficulty: 'normal',
    cursor: 1, // mat B
    showCursor: false,
    menu: null, // { type: 'build'|'tower', spot, hl, opened }
    hover: -1,
    runT: 0,
    kb: false, // last board input came from the keyboard
    seen: {},
    hints: ctx.store.getJSON('jangdok-guard-hints', {}),
    hint: null, // { kind, spot, t }
    cdTotal: 0, lastCd: -1,
    last: {},
  };

  // ---------------------------------------------------------------- small helpers
  function setText(node, v) { if (node.__v !== v) { node.__v = v; node.textContent = v; } }
  function show(node, b) { if (node.hidden === b) node.hidden = !b; }
  function blurAfterPointer(e) { if (e && e.detail > 0 && e.currentTarget && e.currentTarget.blur) e.currentTarget.blur(); }
  function on(node, fn) { node.addEventListener('click', (e) => { blurAfterPointer(e); ctx.audio.unlock(); fn(e); }); }
  const portrait = () => root.classList.contains('portrait');
  function reserves() { return portrait() ? { top: 112, bottom: 120 } : root.classList.contains('short') ? { top: 12, bottom: 12, side: 110 } : { top: 64, bottom: 96 }; }
  // safe-area insets, read from a probe whose padding is env(safe-area-inset-*)
  const probe = document.createElement('div');
  probe.className = 'probe';
  root.appendChild(probe);
  function insets() {
    const cs = getComputedStyle(probe);
    return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  }
  let ins = { t: 0, r: 0, b: 0, l: 0 };
  let menuOpt = 56, menuOff = 64;
  function layout() {
    const W = innerWidth, H = innerHeight;
    root.classList.toggle('portrait', W / H < 0.8);
    root.classList.toggle('short', H < 500 && W / H >= 0.8);
    ins = insets();
    // build and tower menus grow with the viewport on desktop (56 px at the spec size, up to 72 px)
    menuOpt = fine && !root.classList.contains('short') ? Math.round(clamp(H * 0.07, 56, 72)) : 56;
    menuOff = menuOpt + 8;
    root.style.setProperty('--opt', menuOpt + 'px');
  }
  addEventListener('resize', layout);
  layout();

  // ---------------------------------------------------------------- portraits and chip icons
  const P = ctx.portraits || { tower: {}, animal: {} };
  function chipFor(n) {
    if (n < 1 || n > WAVES.length) return [];
    const agg = {};
    for (const [type, count] of WAVES[n - 1]) agg[type] = (agg[type] || 0) + count;
    return Object.entries(agg);
  }
  let chipWave = -1;
  function renderChip(n) {
    if (chipWave === n) return;
    chipWave = n;
    el.chipIcons.innerHTML = chipFor(n).map(([t, c]) => `<span class="ani${ENEMIES[t].boss ? ' boss' : ''}${ENEMIES[t].flying ? ' sky' : ''}" title="${ENEMIES[t].name}"><img alt="${ENEMIES[t].name}" src="${P.animal[t] || ''}">${ENEMIES[t].flying ? `<i class="skyb">${ICON.sky}</i>` : ''}<b>×${c}</b></span>`).join('');
  }

  // ---------------------------------------------------------------- top tools
  on(el.speed, () => { ctx.setSpeed(ctx.getSpeed() === 2 ? 1 : 2); ctx.audio.click(); });
  on(el.pauseBtn, () => { if (ui.mode === 'play') setPaused(true); });
  on(el.mute, () => { ctx.toggleMute(); });
  on(el.call, () => callWave());
  on(el.drum, () => drum());
  on(el.resume, () => setPaused(false));
  on(el.restart, () => { ctx.audio.click(); ctx.startRun(ui.difficulty); });
  on(el.toTitle1, () => { ctx.audio.click(); ctx.toTitle(); });
  on(el.toTitle2, () => { ctx.audio.click(); ctx.toTitle(); });
  on(el.again, () => { ctx.audio.click(); ctx.startRun(ui.difficulty); });
  on(el.startBtn, () => { ctx.startRun(ui.difficulty); });
  on(el.qualityBtn, () => {
    const order = ['high', 'medium', 'low'];
    const next = order[(order.indexOf(ctx.quality()) + 1) % 3];
    ctx.setQuality(next);
    ctx.audio.click();
    paintQuality();
  });
  function paintQuality() { setText(el.qualityBtn, '화질 ' + ({ high: '높음', medium: '보통', low: '낮음' }[ctx.quality()] || '보통')); }
  el.diffSeg.querySelectorAll('button').forEach((b) => on(b, () => { setDifficulty(b.dataset.diff); ctx.audio.click(); }));
  function setDifficulty(d) {
    ui.difficulty = d;
    ctx.store.set('jangdok-guard-difficulty', d);
    el.diffSeg.querySelectorAll('button').forEach((b) => { const sel = b.dataset.diff === d; b.classList.toggle('on', sel); b.setAttribute('aria-checked', sel ? 'true' : 'false'); });
    const best = ctx.bestFor(d);
    setText(el.titleBest, best && best.score > 0 ? `최고 ${fmt(best.score)}점` : '아직 기록이 없어요');
  }
  const savedDiff = ctx.store.get('jangdok-guard-difficulty');
  setDifficulty(DIFFS.includes(savedDiff) ? savedDiff : 'normal');

  function paintMute() {
    const m = ctx.isMuted();
    el.mute.classList.toggle('muted', m);
    el.mute.setAttribute('aria-pressed', m ? 'false' : 'true');
  }
  paintMute();

  // ---------------------------------------------------------------- commands
  function state() { return ctx.getState(); }
  function shakeCoins() {
    el.res.classList.remove('shake'); void el.res.offsetWidth; el.res.classList.add('shake');
    ctx.audio.play('ui/click', 0.5, 0.7);
  }
  function callWave() {
    const r = ctx.command({ type: 'callWave' });
    return r;
  }
  function drum() {
    const s = state();
    if (!s || s.phase !== 'play' || ui.mode !== 'play') return;
    const r = ctx.command({ type: 'drum' });
    if (!r.ok) ctx.audio.click(0.8, 0.3);
  }
  function build(spot, kind) {
    const s = state();
    const cost = TOWERS[kind].levels[0].cost;
    if (s.coins < cost) { shakeCoins(); return false; }
    const r = ctx.command({ type: 'build', spot, kind });
    if (r.ok) closeMenu(true);
    return r.ok;
  }
  function upgrade(spot) {
    const s = state(), t = s.towers[spot];
    if (!t) return false;
    const c = upgradeCost(t.kind, t.level);
    if (c == null) { ctx.audio.click(0.8, 0.3); return false; }
    if (s.coins < c) { shakeCoins(); return false; }
    const r = ctx.command({ type: 'upgrade', spot });
    if (r.ok) { if (ui.menu) ui.menu.built = null; paintMenu(true); }
    return r.ok;
  }
  function sell(spot) {
    const r = ctx.command({ type: 'sell', spot });
    if (r.ok) closeMenu(true);
    return r.ok;
  }

  // ---------------------------------------------------------------- menus
  function openMenu(spot, viaKey = false) {
    const s = state();
    if (!s || s.phase !== 'play') return;
    ui.cursor = spot; ui.showCursor = true;
    const type = s.towers[spot] ? 'tower' : 'build';
    ui.menu = { type, spot, hl: viaKey ? 0 : -1, t: 0, built: null };
    paintMenu(true);
    updateMenu(s); // place it now, so it never shows a frame at the corner
    ctx.audio.click();
  }
  function closeMenu(silent) {
    if (!ui.menu) return;
    ui.menu = null;
    el.menu.hidden = true;
    el.menu.innerHTML = '';
    el.statsLine.hidden = true;
    el.leader.style.display = 'none';
    if (!silent) ctx.audio.click();
  }
  // Build the menu DOM (when opened or when the tower level changes); prices and states are refreshed every frame.
  function paintMenu(rebuild) {
    const m = ui.menu;
    if (!m) return;
    const s = state();
    const t = s.towers[m.spot];
    if (m.type === 'build' && t) { closeMenu(true); return; }
    if (m.type === 'tower' && !t) { closeMenu(true); return; }
    const sig = m.type + (t ? t.kind + t.level : '');
    if (!rebuild && m.sig === sig) return;
    m.sig = sig;
    if (m.type === 'build') {
      el.menu.innerHTML = TOWER_KINDS.map((k, i) => `
        <button type="button" class="opt${TOWERS[k].air ? ' air' : ''}" data-i="${i}" style="--dx:${BUILD_DIRS[i][0] * menuOff}px;--dy:${BUILD_DIRS[i][1] * menuOff}px" aria-label="${TOWERS[k].name} ${TOWERS[k].levels[0].cost}">
          <img alt="" src="${P.tower[k + 1] || ''}"><span class="price">${TOWERS[k].levels[0].cost}</span><span class="key">${i + 1}</span><span class="word">${KIND_WORD[k]}</span>${TOWERS[k].air ? `<i class="skyb">${ICON.sky}</i>` : ''}
        </button>`).join('');
    } else {
      const next = t.level < 3 ? t.level + 1 : null;
      el.menu.innerHTML = `
        <button type="button" class="opt up${next ? '' : ' max'}" data-i="0" style="--dx:${-(menuOff + 4)}px;--dy:0px" ${next ? '' : 'disabled'} aria-label="강화">
          <img alt="" src="${next ? P.tower[t.kind + next] || '' : P.tower[t.kind + 3] || ''}"><span class="price"></span><span class="key">1</span><span class="word">${next ? '강화' : '최고'}</span>
        </button>
        <button type="button" class="opt sell" data-i="1" style="--dx:${menuOff + 4}px;--dy:0px" aria-label="판매">
          <svg class="undo" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" class="fill"/></svg>
          <span class="sell-l">판매</span><span class="price"></span><span class="key">2</span>
        </button>`;
    }
    el.menu.hidden = false;
    const crowsNear = [s.wave, s.wave + 1].some((n) => n >= 1 && n <= WAVES.length && WAVES[n - 1].some(([type]) => ENEMIES[type].flying));
    el.menu.classList.toggle('words', m.type === 'build' && (!ui.wordsSeen || crowsNear));
    el.menu.classList.toggle('sky', m.type === 'build' && crowsNear);
    if (m.type === 'build') ui.wordsSeen = true;
    el.menu.classList.remove('opening'); void el.menu.offsetWidth; el.menu.classList.add('opening');
    el.menu.querySelectorAll('.opt').forEach((b) => {
      const i = +b.dataset.i;
      b.addEventListener('click', (e) => { blurAfterPointer(e); ctx.audio.unlock(); choose(i); });
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && ui.menu) ui.menu.hl = i; });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && ui.menu && ui.menu.hl === i) ui.menu.hl = -1; });
      b.addEventListener('focus', () => { if (ui.menu) ui.menu.hl = i; });
    });
    if (m.type === 'tower' && fine) { el.statsLine.hidden = false; }
  }
  function choose(i) {
    const m = ui.menu;
    if (!m) return;
    if (m.type === 'build') build(m.spot, TOWER_KINDS[i]);
    else if (i === 0) upgrade(m.spot);
    else sell(m.spot);
  }
  function updateMenu(s) {
    const m = ui.menu;
    if (!m) return;
    paintMenu(false);
    if (!ui.menu) return;
    const t = s.towers[m.spot];
    const mat = MAP.mats[m.spot];
    const c = view.project(mat.x, m.type === 'tower' ? 0.45 : 0.05, mat.z);
    // clamp the 184 x 184 box into the safe rect (viewport minus insets, 12 px, HUD bars), order kept
    const res = reserves();
    const half = menuOff + menuOpt / 2; // 92 at the spec size (64 + 28)
    // The build menu's lower button carries a price pill and a word label about 30 px under it (review round 2).
    const below = half + (m.type === 'build' ? 30 : 0);
    const x0 = ins.l + 12 + (res.side || 0) + half, x1 = innerWidth - ins.r - 12 - (res.side || 0) - half;
    const y0 = ins.t + 12 + res.top + half, y1 = innerHeight - ins.b - 12 - res.bottom - below;
    const mx = clamp(c.x, x0, Math.max(x0, x1)), my = clamp(c.y, y0, Math.max(y0, y1));
    el.menu.style.transform = `translate(${mx.toFixed(1)}px, ${my.toFixed(1)}px)`;
    const shift = Math.hypot(mx - c.x, my - c.y);
    if (shift > 8) {
      el.leader.style.display = 'block';
      el.leaderLine.setAttribute('x1', c.x.toFixed(1)); el.leaderLine.setAttribute('y1', c.y.toFixed(1));
      el.leaderLine.setAttribute('x2', mx.toFixed(1)); el.leaderLine.setAttribute('y2', my.toFixed(1));
    } else el.leader.style.display = 'none';
    const btns = el.menu.querySelectorAll('.opt');
    if (m.type === 'build') {
      TOWER_KINDS.forEach((k, i) => {
        const b = btns[i]; if (!b) return;
        const cost = TOWERS[k].levels[0].cost;
        const short = s.coins < cost;
        b.classList.toggle('poor', short);
        b.classList.toggle('hl', m.hl === i);
        setText(b.querySelector('.price'), short ? '−' + (cost - s.coins) : String(cost));
      });
    } else if (t) {
      const c2 = upgradeCost(t.kind, t.level);
      const up = btns[0], sl = btns[1];
      if (up) {
        up.classList.toggle('hl', m.hl === 0);
        if (c2 != null) { const short = s.coins < c2; up.classList.toggle('poor', short); setText(up.querySelector('.price'), short ? '−' + (c2 - s.coins) : String(c2)); }
        else setText(up.querySelector('.price'), `${t.level}단계`);
      }
      if (sl) {
        sl.classList.toggle('hl', m.hl === 1);
        const v = sellValue(s, m.spot);
        setText(sl.querySelector('.price'), '+' + v);
        const left = CONST.undoTicks - (s.tick - t.lastActionTick);
        const ring = sl.querySelector('.undo');
        if (left > 0) { ring.style.display = 'block'; ring.querySelector('.fill').style.strokeDashoffset = ((1 - left / CONST.undoTicks) * 113.1).toFixed(1); }
        else ring.style.display = 'none';
      }
      if (fine) {
        const g = view.project(mat.x, -0.05, mat.z);
        setText(el.statsLine, `${KIND_NAME[t.kind]} ${t.level}단계`);
        el.statsLine.style.transform = `translate(${g.x.toFixed(1)}px, ${(g.y + 14).toFixed(1)}px)`;
      }
    }
  }

  // range rings and hover glow, drawn into the scene's decal layer every frame
  view.overlay = (fx) => {
    const s = state();
    if (!s || ui.mode !== 'play') return;
    const m = ui.menu;
    if (m) {
      const mat = MAP.mats[m.spot];
      if (m.type === 'build') {
        const show = m.hl >= 0 ? m.hl : -1;
        if (show >= 0) {
          const r = TOWERS[TOWER_KINDS[show]].levels[0].range;
          fx.decals.add(mat.x, 0.07, mat.z, r, 1.0, 0.95, 0.82, 0.95, 1 - 0.05 / r, 0.012, 48, 0.12);
        }
      } else {
        const t = s.towers[m.spot];
        if (t) {
          const r = TOWERS[t.kind].levels[t.level - 1].range;
          fx.decals.add(mat.x, 0.07, mat.z, r, 1.0, 0.97, 0.88, 0.9, 1 - 0.05 / r, 0.012, 0, 0.1);
          if (t.level < 3) { const r2 = TOWERS[t.kind].levels[t.level].range; fx.decals.add(mat.x, 0.075, mat.z, r2, 1.0, 0.8, 0.35, 0.95, 1 - 0.045 / r2, 0.012, 56, 0); }
        }
      }
    }
    if (fine && ui.hover >= 0 && (!m || m.spot !== ui.hover)) {
      const h = MAP.mats[ui.hover];
      fx.decals.add(h.x, 0.07, h.z, 0.6, 1.0, 0.92, 0.6, 0.55, 0.55, 0.35, 0, 0);
    }
  };

  // ---------------------------------------------------------------- picking (screen space)
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitP = new THREE.Vector3();
  function pick(x, y) {
    const s = state();
    let best = -1, bd = 1e9;
    for (let i = 0; i < 10; i++) {
      const m = MAP.mats[i];
      const pts = [[0.05, 0.4]];
      if (s && s.towers[i]) pts.push([0.45, 0.45]);
      for (const [h, rad] of pts) {
        const c = view.project(m.x, h, m.z);
        const ex = view.project(m.x + rad, h, m.z), ez = view.project(m.x, h, m.z + rad);
        const pr = Math.max(22, Math.hypot(ex.x - c.x, ex.y - c.y), Math.hypot(ez.x - c.x, ez.y - c.y));
        const d = Math.hypot(x - c.x, y - c.y);
        if (d <= pr && d < bd) { bd = d; best = i; }
      }
    }
    if (best >= 0) return best;
    // otherwise raycast to the ground and snap to the nearest mat within 0.8
    const cam = view.camera;
    ray.setFromCamera({ x: (x / innerWidth) * 2 - 1, y: -(y / innerHeight) * 2 + 1 }, cam);
    if (!ray.ray.intersectPlane(plane, hitP)) return -1;
    let d0 = 0.8;
    for (let i = 0; i < 10; i++) {
      const m = MAP.mats[i];
      const d = Math.hypot(hitP.x - m.x, hitP.z - m.z);
      if (d <= d0) { d0 = d; best = i; }
    }
    return best;
  }

  const canvas = view.renderer.domElement;
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (ctx.PREVIEW) return;
    ctx.audio.unlock();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    ui.kb = false;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (ctx.PREVIEW || !down || down.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 14) return;
    tap(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  canvas.addEventListener('pointermove', (e) => {
    if (ctx.PREVIEW || !fine || e.pointerType !== 'mouse') return;
    ui.hover = ui.mode === 'play' && !ui.paused ? pick(e.clientX, e.clientY) : -1;
    canvas.style.cursor = ui.hover >= 0 ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', () => { ui.hover = -1; });
  // one meaning per tap: with a menu open, a tap on the board only closes it
  function tap(x, y) {
    if (ui.mode !== 'play' || ui.paused) return;
    const s = state();
    if (!s || s.phase !== 'play') return;
    if (ui.menu) { closeMenu(); return; }
    const spot = pick(x, y);
    if (spot >= 0) openMenu(spot);
  }

  // ---------------------------------------------------------------- keyboard
  function nearestInDirection(dx, dy) {
    const from = MAP.mats[ui.cursor];
    const a = view.project(from.x, 0.05, from.z);
    let best = -1, bd = 1e9;
    for (const cone of [Math.PI / 6, Math.PI * 0.42]) {
      for (let i = 0; i < 10; i++) {
        if (i === ui.cursor) continue;
        const m = MAP.mats[i];
        const b = view.project(m.x, 0.05, m.z);
        const vx = b.x - a.x, vy = b.y - a.y;
        const d = Math.hypot(vx, vy);
        if (d < 1) continue;
        const ang = Math.acos(clamp((vx * dx + vy * dy) / d, -1, 1));
        if (ang <= cone && d < bd) { bd = d; best = i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  const DIR = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  addEventListener('keydown', (e) => {
    if (ctx.PREVIEW) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    ctx.audio.unlock();
    const k = e.code || e.key;
    const onButton = e.target && (e.target.tagName === 'BUTTON' || e.target.tagName === 'A');
    const enter = k === 'Enter' || k === 'NumpadEnter' || k === 'Space' || e.key === ' ';
    if (ui.mode === 'title') {
      if (enter && (!onButton || e.target === el.startBtn)) { e.preventDefault(); ctx.startRun(ui.difficulty); return; }
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
        const i = clamp(DIFFS.indexOf(ui.difficulty) + (k === 'ArrowLeft' ? -1 : 1), 0, 2);
        setDifficulty(DIFFS[i]); ctx.audio.click();
      }
      if (k === 'KeyM') { ctx.toggleMute(); }
      return;
    }
    if (ui.mode === 'result') {
      if (enter && (!onButton || e.target === el.again)) { e.preventDefault(); ctx.startRun(ui.difficulty); }
      if (k === 'KeyM') ctx.toggleMute();
      return;
    }
    // play
    if (ui.paused) {
      if (k === 'Escape' || k === 'KeyP' || (enter && !onButton)) { e.preventDefault(); setPaused(false); }
      if (k === 'KeyM') ctx.toggleMute();
      return;
    }
    if (enter && onButton) return; // the focused button clicks itself
    const wasKb = ui.kb;
    if (DIR[k] || k === 'Tab' || enter || /^(Digit|Numpad)[1-4]$/.test(k)) ui.kb = true;
    const s = state();
    if (k === 'Escape') { e.preventDefault(); if (ui.menu) closeMenu(); else setPaused(true); return; }
    if (k === 'KeyP') { e.preventDefault(); setPaused(true); return; }
    if (k === 'KeyM') { ctx.toggleMute(); return; }
    if (k === 'KeyF') { ctx.setSpeed(ctx.getSpeed() === 2 ? 1 : 2); ctx.audio.click(); return; }
    if (k === 'KeyB') { drum(); return; }
    if (k === 'KeyN') { const r = callWave(); if (!r || !r.ok) ctx.audio.click(0.8, 0.3); return; }
    if (!s || s.phase !== 'play') return;
    if (DIR[k]) {
      e.preventDefault();
      const [dx, dy] = DIR[k];
      if (ui.menu) {
        if (ui.menu.type === 'build') ui.menu.hl = BUILD_DIRS.findIndex(([a, b]) => a === dx && b === dy);
        else if (dx !== 0) ui.menu.hl = dx < 0 ? 0 : 1;
        ctx.audio.click(1.2, 0.25);
        return;
      }
      ui.showCursor = true;
      if (!wasKb) { ctx.audio.click(1.3, 0.25); return; } // the first arrow only shows where the cursor is
      const n = nearestInDirection(dx, dy);
      if (n >= 0) { ui.cursor = n; ctx.audio.click(1.3, 0.25); }
      return;
    }
    if (k === 'Tab') {
      e.preventDefault();
      if (ui.menu) closeMenu(true);
      ui.showCursor = true;
      ui.cursor = (ui.cursor + (e.shiftKey ? 9 : 1)) % 10;
      ctx.audio.click(1.3, 0.25);
      return;
    }
    if (enter) {
      e.preventDefault();
      if (ui.menu) { if (ui.menu.hl >= 0) choose(ui.menu.hl); else ui.menu.hl = 0; }
      else openMenu(ui.cursor, true);
      return;
    }
    const digit = /^Digit[1-4]$|^Numpad[1-4]$/.test(k) ? +k.slice(-1) : 0;
    if (digit) {
      e.preventDefault();
      // after mouse or touch play the cursor is hidden: the first digit only shows where it is
      if (!ui.menu && !wasKb) { ui.showCursor = true; ctx.audio.click(1.3, 0.25); return; }
      const spot = ui.menu ? ui.menu.spot : ui.cursor;
      const t = s.towers[spot];
      if (!t) build(spot, TOWER_KINDS[digit - 1]);
      else if (digit === 1) upgrade(spot);
      else if (digit === 2) sell(spot);
    }
  });

  // ---------------------------------------------------------------- pause
  function setPaused(b) {
    if (ui.mode !== 'play') b = false;
    if (ui.paused === b) return;
    ui.paused = b;
    root.classList.toggle('paused', b);
    ctx.setPaused(b);
    if (b) closeMenu(true);
    el.pause.hidden = !b;
    paintQuality();
    paintBack();
    ctx.audio.click();
    if (b && !fine) el.resume.focus({ preventScroll: true });
  }
  function paintBack() { el.back.hidden = !(ui.mode !== 'play' || ui.paused); }

  // ---------------------------------------------------------------- pops, coin flights, name tags, banners
  const pops = [];
  function pop(x, y, text, cls = '') {
    let p = pops.find((q) => !q.live);
    if (!p) {
      if (pops.length < 24) { p = { node: document.createElement('div') }; p.node.className = 'pop'; el.fxl.appendChild(p.node); pops.push(p); }
      else p = pops.reduce((a, b) => (a.t0 < b.t0 ? a : b));
    }
    const live = pops.filter((q) => q.live);
    if (live.length >= 8) { const old = live.reduce((a, b) => (a.t0 < b.t0 ? a : b)); old.live = false; old.node.style.opacity = '0'; }
    p.live = true; p.t0 = performance.now(); p.x = x; p.y = y;
    p.node.className = 'pop ' + cls;
    p.node.textContent = text;
    p.node.style.opacity = '1';
    p.node.style.transform = `translate(${x}px, ${y}px)`;
  }
  const coins = [];
  function coinFlight(x, y) {
    let c = coins.find((q) => !q.live);
    if (!c) {
      if (coins.length >= 24) return;
      c = { node: document.createElement('div') };
      c.node.className = 'flycoin'; c.node.innerHTML = ICON.coin; el.fxl.appendChild(c.node); coins.push(c);
    }
    c.live = true; c.t0 = performance.now(); c.x0 = x; c.y0 = y;
    c.node.style.opacity = '1';
  }
  const tags = [];
  function nameTag(id, type) {
    const n = document.createElement('div');
    n.className = 'tag-name'; n.textContent = ENEMIES[type].name;
    el.fxl.appendChild(n);
    tags.push({ id, type, node: n, t: 0, x: 0, y: 0 });
  }
  let bannerT = -1, sbannerT = -1;
  function banner(text, boss) {
    el.banner.textContent = text;
    el.banner.classList.toggle('boss', !!boss);
    el.banner.hidden = false;
    el.banner.classList.remove('in'); void el.banner.offsetWidth; el.banner.classList.add('in');
    bannerT = 0;
  }
  function sbanner(html) {
    el.sbanner.innerHTML = html;
    el.sbanner.hidden = false;
    el.sbanner.classList.remove('in'); void el.sbanner.offsetWidth; el.sbanner.classList.add('in');
    sbannerT = 0;
  }
  function pillCenter(node) { const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function bump(node) { node.classList.remove('bump'); void node.offsetWidth; node.classList.add('bump'); }
  function flashRed() { el.res.classList.remove('leak'); void el.res.offsetWidth; el.res.classList.add('leak'); }

  function onEvents(events, silent) {
    if (!events.length) return;
    const s = state();
    const heavy = silent || events.length > 150;
    for (const e of events) {
      switch (e.type) {
        case 'spawn':
          if (!ui.seen[e.enemyType]) { ui.seen[e.enemyType] = true; if (!heavy) nameTag(e.id, e.enemyType); }
          break;
        case 'chased': {
          if (heavy) break;
          if (s && s.drum.meter >= s.drum.max && e.bounty > 0) { el.drum.classList.remove('spill'); void el.drum.offsetWidth; el.drum.classList.add('spill'); }
          const p = view.project(e.x, (e.y || 0) + 0.5, e.z);
          const bounty = e.bounty || 0;
          if (bounty > 0) { pop(p.x, p.y - 8, '+' + bounty, 'gold'); coinFlight(p.x, p.y); }
          break;
        }
        case 'leak':
          if (heavy) break;
          flashRed();
          if (!reduced) { el.vig.classList.remove('on'); void el.vig.offsetWidth; el.vig.classList.add('on'); }
          break;
        case 'sell': {
          if (heavy) break;
          const m = MAP.mats[e.spot];
          const p = view.project(m.x, 0.6, m.z);
          pop(p.x, p.y, (e.undo ? '↺ ' : '') + '+' + e.refund, 'cream');
          break;
        }
        case 'callWave': {
          if (heavy) break;
          const c = pillCenter(el.coins);
          pop(c.x, c.y + 46, '+' + e.bonus, 'gold');
          bump(el.res);
          break;
        }
        case 'waveStart':
          if (heavy) break;
          if (e.boss) banner(e.n === 16 ? '큰 멧돼지가 와요' : '멧돼지가 와요', true);
          else banner(`${e.n}번째 무리`, false);
          break;
        case 'waveClear':
          if (heavy) break;
          sbanner(`물리쳤어요 +${e.bonus}${e.perfect ? ` <span class="st">${ICON.star}</span>` : ''}`);
          break;
        case 'build':
          if (ui.hint && ui.hint.kind === 'build') hideHint();
          break;
        case 'upgrade':
          if (ui.hint && ui.hint.kind === 'upgrade') hideHint();
          break;
        default: break;
      }
    }
    void s;
  }

  // ---------------------------------------------------------------- hints (exactly two, each shown once ever)
  function showHint(kind, spot, text) {
    ui.hint = { kind, spot, t: 0 };
    el.hintText.textContent = text;
    el.hint.hidden = false;
    ui.hints[kind] = true;
    ctx.store.setJSON('jangdok-guard-hints', ui.hints);
  }
  function hideHint() { ui.hint = null; el.hint.hidden = true; }
  function updateHints(s, dt) {
    if (!ui.hint) {
      if (!ui.hints.build && ui.runT >= 0.8 && !s.firstBuild && !s.towers.some(Boolean)) showHint('build', 1, '빈 멍석을 눌러 지킴이를 세워요');
      else if (!ui.hints.upgrade && s.wave >= 1 && bannerT < 0 && (s.wave >= 2 || s.towers.filter(Boolean).length >= 2)) { // after the banner; from wave 2, or once a second guardian stands (review round 2: a one-guardian player never saw it)
        const t = s.towers.find((q) => q && q.level < 3 && s.coins >= upgradeCost(q.kind, q.level));
        if (t) showHint('upgrade', t.spot, '지킴이를 누르면 강화할 수 있어요');
      }
    }
    if (!ui.hint) return;
    ui.hint.t += dt;
    if (ui.hint.kind === 'build' && s.towers.some(Boolean)) { hideHint(); return; }
    if (ui.hint.kind === 'upgrade' && (ui.hint.t > 8 || !s.towers[ui.hint.spot])) { hideHint(); return; }
    const m = MAP.mats[ui.hint.spot];
    const p = view.project(m.x, ui.hint.kind === 'build' ? 0.1 : 1.05, m.z);
    const hide = !!ui.menu; // a menu on a nearby mat would cut through the bubble
    el.hint.style.visibility = hide || ui.paused ? 'hidden' : 'visible';
    const hw = el.hint.offsetWidth / 2;
    const x = clamp(p.x, ins.l + 8 + hw, innerWidth - ins.r - 8 - hw);
    el.hint.style.transform = `translate(${x.toFixed(1)}px, ${(p.y - (ui.hint.kind === 'build' ? 34 : 14)).toFixed(1)}px) translate(-50%, -100%)`;
    el.hint.style.setProperty('--tail', `${(p.x - x).toFixed(1)}px`);
  }

  // ---------------------------------------------------------------- per-frame
  function frame(dt) {
    const s = state();
    const now = performance.now();
    // pops: rise 24 px over 0.6 s, then fade
    for (const p of pops) {
      if (!p.live) continue;
      const t = (now - p.t0) / 1000;
      if (t > 0.9) { p.live = false; p.node.style.opacity = '0'; continue; }
      const k = Math.min(1, t / 0.6);
      p.node.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - 24 * (1 - (1 - k) * (1 - k))).toFixed(1)}px) translate(-50%, -50%)`;
      p.node.style.opacity = t < 0.6 ? '1' : String(1 - (t - 0.6) / 0.3);
    }
    if (coins.some((c) => c.live)) {
      const target = pillCenter(el.coins);
      for (const c of coins) {
        if (!c.live) continue;
        const k = Math.min(1, (now - c.t0) / 450);
        const e = k * k * (3 - 2 * k);
        const x = c.x0 + (target.x - c.x0) * e, y = c.y0 + (target.y - c.y0) * e - Math.sin(k * Math.PI) * 40;
        c.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${(1 - 0.3 * k).toFixed(2)})`;
        if (k >= 1) { c.live = false; c.node.style.opacity = '0'; bump(el.res); }
      }
    }
    if (bannerT >= 0) { bannerT += dt; if (bannerT > 1.5) { bannerT = -1; el.banner.hidden = true; } }
    if (sbannerT >= 0) { sbannerT += dt; if (sbannerT > 1.3) { sbannerT = -1; el.sbanner.hidden = true; } }
    if (!s) return;
    // name tags follow their animal for 1.6 s
    for (let i = tags.length - 1; i >= 0; i--) {
      const g = tags[i];
      g.t += dt;
      const e = s.enemies.find((q) => q.id === g.id);
      if (e) { const h = ENEMIES[g.type].boss ? (g.type === 'bigboar' ? 1.6 : 1.25) : g.type === 'crow' ? 1.6 : 0.75; const p = view.project(e.x, h, e.z); g.x = p.x; g.y = p.y; }
      const a = g.t < 0.15 ? g.t / 0.15 : g.t > 1.3 ? Math.max(0, (1.6 - g.t) / 0.3) : 1;
      g.node.style.opacity = a.toFixed(2);
      g.node.style.transform = `translate(${g.x.toFixed(1)}px, ${(g.y - g.t * 6).toFixed(1)}px) translate(-50%, -100%)`;
      if (g.t >= 1.6 || (!e && g.t > 0.2)) { g.node.remove(); tags.splice(i, 1); }
    }
    if (ui.mode !== 'play') return;
    if (!ui.paused) ui.runT += dt;
    // top: crocks, coins, wave, boss
    setText(el.crocks, String(Math.max(0, s.crocks)));
    setText(el.coins, fmt(s.coins));
    setText(el.waveN, String(s.wave));
    el.waveBar.style.width = (s.wave / 16 * 100).toFixed(1) + '%';
    const boss = s.enemies.find((e) => e.boss && e.hp > 0);
    show(el.boss, !!boss);
    root.classList.toggle('bossy', !!boss);
    if (boss) { setText(el.bossName, ENEMIES[boss.type].name); el.bossBar.style.width = clamp(boss.hp / boss.maxHp * 100, 0, 100).toFixed(1) + '%'; }
    setText(el.speed, ctx.getSpeed() === 2 ? '2배' : '1배');
    el.speed.classList.toggle('on', ctx.getSpeed() === 2);
    // chip: next wave, countdown ring, early call
    const next = s.wave + 1;
    show(el.chip, next <= 16 && s.phase === 'play');
    if (next <= 16) {
      renderChip(next);
      const cd = s.countdown;
      if (cd > 0) {
        if (ui.lastCd <= 0 || cd > ui.lastCd) ui.cdTotal = cd;
        const frac = clamp(cd / Math.max(1, ui.cdTotal), 0, 1);
        el.cdRing.style.strokeDashoffset = ((1 - frac) * RING).toFixed(1);
        setText(el.cdNum, String(Math.ceil(cd / 60)));
        let remain = cd / 60;
        if (s.wave === 0) remain = Math.min(remain, CONST.callCapOpening);
        const bonus = Math.floor(CONST.callPayPerSec * remain);
        show(el.call, s.wave > 0 || s.firstBuild); // before the first build the hint, not the call, leads
        setText(el.call, root.classList.contains('short') ? `+${bonus}` : `지금 부르기 +${bonus}`);
        el.call.setAttribute('aria-label', `지금 부르기 엽전 ${bonus}`);
        el.chip.classList.toggle('last3', cd <= 180);
        el.chip.classList.remove('held');
      } else {
        el.cdRing.style.strokeDashoffset = RING.toFixed(1);
        setText(el.cdNum, '');
        show(el.call, false);
        el.chip.classList.remove('last3');
        // review round 2: while a boss holds the countdown, say why with the boss and a lock
        const held = !!s.countdownBlockedByBoss;
        if (held && !el.cdHoldImg.getAttribute('src')) {
          const b = s.enemies.find((q) => q.boss);
          const src = P.animal[b ? b.type : 'boar'];
          if (src) el.cdHoldImg.setAttribute('src', src);
        }
        el.chip.classList.toggle('held', held);
      }
      ui.lastCd = cd;
    }
    // drum
    const dk = clamp(s.drum.meter / s.drum.max, 0, 1);
    el.drumRing.style.strokeDashoffset = ((1 - dk) * RING).toFixed(1);
    el.drum.classList.toggle('ready', dk >= 1 && s.phase === 'play');
    el.drum.classList.toggle('locked', s.drum.lockT > 0);
    // menus, hints, cursor
    updateMenu(s);
    updateHints(s, dt);
  }

  // ---------------------------------------------------------------- screens
  function setMode(mode) {
    ui.mode = mode;
    root.dataset.mode = mode;
    el.title.hidden = mode !== 'title';
    el.result.hidden = mode !== 'result';
    if (mode !== 'play') { closeMenu(true); ui.paused = false; root.classList.remove('paused'); el.pause.hidden = true; hideHint(); root.classList.remove('bossy'); }
    paintBack();
  }
  function showTitle() {
    setDifficulty(ui.difficulty);
    setMode('title');
    if (fine) el.startBtn.focus({ preventScroll: true });
  }
  function startPlay() {
    setMode('play');
    // a restart from the pause card must clear the pause too (setMode only clears it outside play)
    ui.paused = false; root.classList.remove('paused'); el.pause.hidden = true; ctx.setPaused(false); closeMenu(true); paintBack();
    ui.runT = 0; ui.seen = {}; ui.cursor = 1; ui.showCursor = true; ui.kb = false; ui.lastCd = -1; ui.cdTotal = 0; chipWave = -1;
    for (const g of tags) g.node.remove();
    tags.length = 0;
    for (const p of pops) { p.live = false; p.node.style.opacity = '0'; }
    for (const c of coins) { c.live = false; c.node.style.opacity = '0'; }
    bannerT = sbannerT = -1; el.banner.hidden = el.sbanner.hidden = true;
    hideHint();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  function showResult(r) {
    setMode('result');
    el.result.classList.toggle('won', r.won);
    setText(el.resultTitle, r.won ? '장독을 지켰어요.' : '장독이 모두 열렸어요.');
    el.record.hidden = !r.record;
    setText(el.rScore, fmt(r.score));
    setText(el.rBest, fmt(r.best));
    setText(el.rCrocks, String(r.crocks));
    setText(el.rChased, fmt(r.chased));
    setText(el.rWave, `${r.wave} / 16`);
    if (fine) el.again.focus({ preventScroll: true });
  }

  return {
    frame, onEvents, showTitle, startPlay, showResult, setPaused, paintMute, paintQuality, closeMenu, openMenu,
    mode: () => ui.mode,
    paused: () => ui.paused,
    difficulty: () => ui.difficulty,
    // the cursor ring shows for keyboard play and under an open menu, not after a mouse or touch tap
    cursor: () => (ui.mode === 'play' && !ui.paused && (ui.menu ? true : ui.kb && ui.showCursor) ? (ui.menu ? ui.menu.spot : ui.cursor) : null),
    menu: () => (ui.menu ? { type: ui.menu.type, spot: ui.menu.spot, hl: ui.menu.hl } : null),
    hint: () => (ui.hint ? { ...ui.hint, text: el.hintText.textContent } : null),
    pick, tap,
    errLine: el.err,
    ui,
  };
}
