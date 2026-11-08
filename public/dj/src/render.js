// 클럽 화면 그리기(Canvas 2D): LED 벽, 무빙 라이트·레이저, 관객, DJ 컨트롤러(조그 휠·패드·턴테이블), 노트 길, HUD.
// 조명과 관객은 곡 이벤트(킥·스네어·하이햇·리드)에서 계산한 박자 에너지로 움직이므로 소리가 없어도(미리보기) 박자에 맞습니다.
import { SCRATCH, LANE_KEYS, DIFF_LABEL } from './chart.js';
import { drawCover } from './crate.js';

const LANE_COL = ['#f1f5ff', '#4fc6ff', '#4fc6ff', '#f1f5ff'];
const SCR_COL = '#ff4f7b';
const JUDGE_COL = { perfect: '#ffe27a', great: '#5ee0ff', good: '#8cff8a', miss: '#ff6b7a' };
const JUDGE_TXT = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };
const DIFF_COL = { easy: '#5ee07a', normal: '#ffc93c', hard: '#ff5a5f' };
const NUM = "Anton, Impact, 'Arial Narrow', sans-serif";
const KR = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const INTENSITY = { intro: 0.45, build: 0.55, drop: 1, break: 0.3, outro: 0.4 };

/** 곡 이벤트로 박자 에너지(킥·스네어·하이햇·리드)와 구간 세기를 계산합니다. */
export function createPulse(track) {
  const kicks = [], snares = [], hats = [], leads = [], crashes = [];
  for (const e of track.events) {
    if (e.k === 'd') {
      if (e.i === 'kick') kicks.push(e.b);
      else if (e.i === 'clap' || e.i === 'snare') snares.push(e.b);
      else if (e.i === 'hat' || e.i === 'ohat' || e.i === 'shaker' || e.i === 'ride') hats.push(e.b);
      else if (e.i === 'crash') crashes.push(e.b);
    } else if (e.k === 'L') leads.push(e.b);
  }
  const lastLE = (arr, b) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= b) lo = m + 1; else hi = m; } return lo ? arr[lo - 1] : null; };
  const secs = track.sections;
  const overview = [];
  for (let b = 0; b < track.beats; b += 2) {
    const s = secs.find((x) => b >= x.b0 && b < x.b1) || secs[0];
    const k = kicks.filter((x) => x >= b && x < b + 2).length, l = leads.filter((x) => x >= b && x < b + 2).length;
    overview.push({ kind: s.kind, v: clamp(INTENSITY[s.kind] * 0.6 + k * 0.08 + l * 0.04, 0.12, 1) });
  }
  return {
    overview,
    at(beat) {
      const env = (arr, rate) => { const x = lastLE(arr, beat); return x == null ? 0 : Math.exp(-(beat - x) * rate); };
      const s = secs.find((x) => beat >= x.b0 && beat < x.b1) || (beat < 0 ? secs[0] : secs[secs.length - 1]);
      const p = clamp((beat - s.b0) / (s.b1 - s.b0), 0, 1);
      let it = INTENSITY[s.kind];
      if (s.kind === 'build') it = 0.45 + p * 0.5;
      if (beat < 0 || beat > track.beats) it = 0.25;
      return { kick: env(kicks, 7), snare: env(snares, 6), hat: env(hats, 14), lead: env(leads, 5), crash: env(crashes, 1.1), intensity: it, section: s, progress: p };
    },
  };
}

function layoutOf(W, H, touch) {
  const portrait = H > W * 1.05;
  let lw, sw, hw, top, judge, padH;
  if (portrait) {
    hw = Math.min(W * 0.9, H * 0.62); sw = hw * 0.24; lw = (hw - sw) / 4;
    top = H * 0.14; judge = H * 0.73; padH = Math.min(H * 0.2, H - judge - 12);
  } else if (touch) {
    // 가로로 든 휴대폰: 왼쪽엔 곡 카드, 오른쪽엔 점수가 들어갈 자리를 남깁니다.
    hw = Math.min(W * 0.58, H * 1.3); sw = hw * 0.2; lw = (hw - sw) / 4;
    top = H * 0.08; judge = H * 0.7; padH = H * 0.25;
  } else {
    lw = clamp(H * 0.085, 40, 96); sw = lw * 1.32; hw = sw + lw * 4;
    top = H * 0.075; judge = H * 0.77; padH = clamp(H * 0.09, 30, 84);
  }
  const x0 = (W - hw) / 2;
  const laneX = (i) => (i === SCRATCH ? x0 : x0 + sw + i * lw);
  const laneW = (i) => (i === SCRATCH ? sw : lw);
  return { W, H, portrait, touch, x0, hw, sw, lw, top, judge, padTop: judge + 5, padH, laneX, laneW, compact: W < 700 || portrait };
}

function rr(g, x, y, w, h, r) { if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; } r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export function createRenderer(canvas, { preview = false } = {}) {
  const g = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, L = null, touch = false;
  const sprites = {};
  let crowd = [];
  const fx = { parts: [], pops: [], rings: [], flash: 0, flashCol: '#fff', banner: null, combo: 0, comboPop: 0, dropText: 0, laneFlash: [0, 0, 0, 0, 0], judgeFlash: 0, fxHold: 0 };
  const coverImg = new Map();

  function sprite(key, w, h, col, kind) {
    const k = key + '|' + Math.round(w) + 'x' + Math.round(h);
    if (sprites[k]) return sprites[k];
    const pad = 14;
    const c = document.createElement('canvas');
    c.width = Math.ceil((w + pad * 2) * dpr); c.height = Math.ceil((h + pad * 2) * dpr);
    const s = c.getContext('2d');
    s.scale(dpr, dpr);
    s.shadowColor = col; s.shadowBlur = 12;
    const gr = s.createLinearGradient(0, pad, 0, pad + h);
    if (kind === 'scr') { gr.addColorStop(0, '#ff9ab3'); gr.addColorStop(0.5, col); gr.addColorStop(1, '#a3123b'); }
    else { gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, col); gr.addColorStop(1, kind === 'w' ? '#8d9ab8' : '#1e6fae'); }
    s.fillStyle = gr;
    rr(s, pad, pad, w, h, Math.min(6, h / 2.4)); s.fill();
    s.shadowBlur = 0;
    s.fillStyle = 'rgba(255,255,255,.75)';
    rr(s, pad + 3, pad + 2, w - 6, Math.max(2, h * 0.22), 2); s.fill();
    if (kind === 'scr') { s.strokeStyle = 'rgba(255,255,255,.85)'; s.lineWidth = 2; for (let i = -1; i <= 1; i++) { const cx = pad + w / 2 + i * h * 0.9; s.beginPath(); s.moveTo(cx - h * 0.28, pad + h * 0.3); s.lineTo(cx, pad + h * 0.72); s.lineTo(cx + h * 0.28, pad + h * 0.3); s.stroke(); } }
    sprites[k] = { c, pad };
    return sprites[k];
  }
  function cover(track) {
    if (!coverImg.has(track.id)) { const im = new Image(); im.src = drawCover(track, 160); coverImg.set(track.id, im); }
    return coverImg.get(track.id);
  }

  function buildCrowd() {
    crowd = [];
    let seed = 7;
    const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const rows = [[L.judge - L.H * 0.02, 0.62, 0.042], [L.judge + L.H * 0.03, 0.85, 0.052]];
    rows.forEach(([y, shade, size], ri) => {
      const r = L.H * size;
      for (let x = -r; x < W + r; x += r * (1.6 + R() * 0.7)) crowd.push({ x, y: y + R() * r * 0.4, r: r * (0.85 + R() * 0.3), shade, arm: R(), ph: R() * 6.28, row: ri, hue: R() });
    });
  }

  function resize(isTouch = touch) {
    touch = isTouch;
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (r.width * dpr > 2600) dpr = 2600 / r.width;
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    L = layoutOf(W, H, touch);
    for (const k in sprites) delete sprites[k];
    buildCrowd();
  }

  // ── 무대 배경 ──
  function drawStage(S, P) {
    const hue = S.track ? S.track.cover.hue : 220;
    const it = P.intensity;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, `hsl(${hue + 240},45%,${5 + it * 4}%)`);
    bg.addColorStop(0.6, `hsl(${hue + 260},50%,${7 + it * 3}%)`);
    bg.addColorStop(1, '#05060b');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // LED 벽 이퀄라이저(점 행렬): 곡 색을 따라 은은하게
    const cols = L.compact ? 22 : 40, rows = 16;
    const wallTop = H * 0.07, wallH = H * 0.44, cw = W / cols, ch = wallH / rows;
    const dot = Math.max(1.5, Math.min(cw, ch) * 0.34);
    const dim = S.mode === 'crate' ? 0.55 : 1;
    g.globalCompositeOperation = 'lighter';
    for (let c = 0; c < cols; c++) {
      const f = c / (cols - 1), mirror = Math.abs(f - 0.5) * 2;
      const lowW = Math.max(0, 1 - mirror * 1.8), hiW = Math.max(0, mirror * 1.5 - 0.5), midW = 1 - Math.abs(mirror - 0.5) * 1.6;
      let v = it * 0.3 + P.kick * lowW * 0.6 + P.snare * midW * 0.35 + P.hat * hiW * 0.45 + P.lead * midW * 0.3;
      v += Math.sin(S.beat * 3.1 + c * 1.7) * 0.05 + Math.sin(S.beat * 1.3 + c * 0.6) * 0.05;
      v = clamp(v, 0.04, 1);
      const lit = v * rows;
      for (let r = 0; r < rows; r++) {
        const on = r < lit;
        const a = on ? (0.1 + it * 0.1 + (r === Math.floor(lit) ? 0.12 : 0)) * dim * (1 - r / rows * 0.4) : 0.025 * dim;
        g.fillStyle = on ? `hsla(${hue - 30 + f * 70 + r * 3},95%,${55 + r * 1.5}%,${a})` : `hsla(${hue},40%,60%,${a})`;
        g.fillRect(c * cw + cw / 2 - dot, wallTop + wallH - (r + 0.5) * ch - dot, dot * 2, dot * 2);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // 트러스와 무빙 라이트
    const tY = H * 0.035;
    g.fillStyle = '#1b1f2b';
    g.fillRect(0, tY - 4, W, 8);
    g.strokeStyle = '#2c3242'; g.lineWidth = 1;
    g.beginPath(); for (let x = 0; x < W; x += 16) { g.moveTo(x, tY - 4); g.lineTo(x + 8, tY + 4); g.lineTo(x + 16, tY - 4); } g.stroke();
    const nb = L.compact ? 5 : 8;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < nb; i++) {
      const sx = (W * (i + 0.5)) / nb;
      const sw = S.mode === 'crate' ? 0.25 : 0.5 + it * 0.5;
      const ang = Math.sin(S.beat * (Math.PI / 8) * (it > 0.8 ? 2 : 1) + i * 1.1) * 0.55 * sw + (i - (nb - 1) / 2) * 0.05;
      const len = H * 1.05;
      const ex = sx + Math.sin(ang) * len, ey = tY + Math.cos(ang) * len;
      const bri = (0.05 + it * 0.1 + P.kick * it * 0.12) * (S.mode === 'crate' ? 0.7 : 1);
      const hh = hue + (i % 2 ? 40 : -30) + (it > 0.8 ? Math.floor(S.beat / 4) * 60 : 0);
      const gr = g.createLinearGradient(sx, tY, ex, ey);
      gr.addColorStop(0, `hsla(${hh},100%,70%,${bri * 2.2})`);
      gr.addColorStop(1, `hsla(${hh},100%,60%,0)`);
      g.fillStyle = gr;
      const wid = len * 0.09;
      g.beginPath(); g.moveTo(sx - 3, tY); g.lineTo(ex - Math.cos(ang) * wid, ey + Math.sin(ang) * wid); g.lineTo(ex + Math.cos(ang) * wid, ey - Math.sin(ang) * wid); g.lineTo(sx + 3, tY); g.fill();
      g.fillStyle = `hsla(${hh},100%,85%,${0.5 + P.kick * 0.5})`;
      g.beginPath(); g.arc(sx, tY + 6, 4, 0, 7); g.fill();
    }
    // 드롭 레이저
    if (it > 0.85 && S.mode !== 'crate') {
      const ox = W / 2, oy = H * 0.02;
      const n = L.compact ? 7 : 11;
      const lh = hue + 120 + Math.floor(S.beat / 2) * 50;
      g.lineWidth = 1.6;
      for (let i = 0; i < n; i++) {
        if ((Math.floor(S.beat * 2) + i) % 3 === 0) continue;
        const a = (i / (n - 1) - 0.5) * 1.6 + Math.sin(S.beat * 0.5) * 0.35;
        g.strokeStyle = `hsla(${lh},100%,62%,${0.28 + P.hat * 0.25})`;
        g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.sin(a) * H * 1.4, oy + Math.cos(a) * H * 1.4); g.stroke();
      }
    }
    // 무대 연기
    const haze = g.createRadialGradient(W / 2, H * 0.62, 0, W / 2, H * 0.62, W * 0.6);
    haze.addColorStop(0, `hsla(${hue + 200},80%,60%,${0.06 + it * 0.06 + P.kick * it * 0.05})`);
    haze.addColorStop(1, 'hsla(0,0%,0%,0)');
    g.fillStyle = haze;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  }

  function drawCrowd(S, P) {
    const it = P.intensity;
    const hue = S.track ? S.track.cover.hue : 220;
    for (const p of crowd) {
      const ph = S.beat * Math.PI + p.ph * 0.3;
      const jump = (S.mode === 'crate' ? 0.15 : it) * Math.abs(Math.sin(ph)) * p.r * (0.45 + P.kick * 0.5);
      const y = p.y - jump;
      g.fillStyle = `rgba(${Math.round(6 + p.shade * 6)},${Math.round(5 + p.shade * 5)},${Math.round(12 + p.shade * 8)},1)`;
      g.beginPath(); g.arc(p.x, y, p.r, 0, 7); g.fill();
      rr(g, p.x - p.r * 1.55, y + p.r * 0.85, p.r * 3.1, p.r * 4, p.r * 0.9); g.fill();
      if (p.arm < it * 0.75 && S.mode !== 'crate') {
        const side = p.arm < it * 0.37 ? -1 : 1;
        const wave = Math.sin(ph + p.ph) * 0.25;
        g.save(); g.translate(p.x + side * p.r * 1.05, y + p.r * 1.1); g.rotate(side * (0.25 + wave));
        rr(g, -p.r * 0.32, -p.r * 3.4, p.r * 0.64, p.r * 3.5, p.r * 0.3); g.fill();
        if (p.hue < 0.18 && it > 0.8) { g.fillStyle = `hsla(${hue + 160},100%,75%,${0.5 + P.kick * 0.5})`; g.fillRect(-p.r * 0.18, -p.r * 3.9, p.r * 0.36, p.r * 0.6); }
        g.restore();
      }
      g.strokeStyle = `hsla(${hue + 200},90%,70%,${S.mode === 'crate' ? 0.05 : 0.12 + it * 0.12})`;
      g.lineWidth = 1.5;
      g.beginPath(); g.arc(p.x, y, p.r, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    }
  }

  // ── DJ 데스크(컨트롤러) ──
  function drawDesk(S, P) {
    const { x0, hw, sw, judge, padTop, padH } = L;
    const top = judge - 2;
    const ext = L.portrait ? W * 0.04 : sw * 1.6;
    const lft = Math.max(-20, x0 - ext), rgt = Math.min(W + 20, x0 + hw + ext + (L.compact ? 0 : sw * 2.2));
    const dg = g.createLinearGradient(0, top, 0, H);
    dg.addColorStop(0, '#2a2f3d'); dg.addColorStop(0.08, '#1a1e28'); dg.addColorStop(1, '#0b0d12');
    g.fillStyle = dg;
    g.beginPath(); g.moveTo(lft + 12, top); g.lineTo(rgt - 12, top); g.lineTo(rgt + 30, H + 2); g.lineTo(lft - 30, H + 2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(lft + 12, top + 0.5); g.lineTo(rgt - 12, top + 0.5); g.stroke();
    // 앞쪽 LED 띠
    const hue = S.track ? S.track.cover.hue : 220;
    const ly = H - Math.max(6, H * 0.012);
    const lg = g.createLinearGradient(lft, 0, rgt, 0);
    for (let k = 0; k <= 6; k++) lg.addColorStop(k / 6, `hsla(${hue + k * 30 + S.beat * 10},100%,60%,${0.35 + P.kick * P.intensity * 0.5})`);
    g.fillStyle = lg;
    g.fillRect(lft, ly, rgt - lft, 3);

    // 패드(D F J K)
    for (let i = 0; i < 4; i++) {
      const x = L.laneX(i) + 4, w = L.laneW(i) - 8, y = padTop + 4, h = padH - 8;
      const down = S.down && S.down.has(i);
      const fl = fx.laneFlash[i];
      g.fillStyle = down ? LANE_COL[i] : '#20242f';
      rr(g, x, y + (down ? 2 : 0), w, h, 8); g.fill();
      if (!down) {
        const pg = g.createLinearGradient(0, y, 0, y + h);
        pg.addColorStop(0, 'rgba(255,255,255,.09)'); pg.addColorStop(1, 'rgba(0,0,0,.25)');
        g.fillStyle = pg; rr(g, x, y, w, h, 8); g.fill();
        g.strokeStyle = i === 1 || i === 2 ? 'rgba(79,198,255,.55)' : 'rgba(241,245,255,.35)';
        g.lineWidth = 1.5; rr(g, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 8); g.stroke();
      }
      if (fl > 0) { g.fillStyle = `rgba(255,255,255,${fl * 0.5})`; rr(g, x, y, w, h, 8); g.fill(); }
      g.fillStyle = down ? '#0b1020' : 'rgba(230,238,255,.75)';
      g.font = `400 ${Math.round(clamp(h * 0.34, 12, 26))}px ${NUM}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(L.touch ? '' : LANE_KEYS[i], x + w / 2, y + h / 2 + (down ? 2 : 0));
    }
    // 조그 휠(스크래치)
    const cx = L.laneX(SCRATCH) + sw / 2, cy = padTop + padH * 0.52;
    // 터치 화면에서는 휠이 스크래치 칸 안에만 보이게(보이는 곳 = 누르는 곳) 줄입니다.
    const R = Math.max(12, Math.min(L.touch || L.portrait ? sw * 0.5 - 4 : sw * 0.62, padH * 0.82, H - cy - 8));
    const sDown = S.down && S.down.has(SCRATCH);
    const spin = S.jogAngle || 0;
    g.save(); g.translate(cx, cy);
    g.fillStyle = '#0d0f15'; g.beginPath(); g.arc(0, 0, R + 5, 0, 7); g.fill();
    const fxOn = fx.fxHold > 0.01;
    g.strokeStyle = fxOn ? `rgba(200,110,255,${0.6 + fx.fxHold * 0.4})` : sDown ? SCR_COL : 'rgba(255,79,123,.45)';
    g.lineWidth = fxOn ? 4 : 2.5; g.beginPath(); g.arc(0, 0, R + 3, 0, 7); g.stroke();
    const jg = g.createRadialGradient(-R * 0.3, -R * 0.3, 0, 0, 0, R);
    jg.addColorStop(0, '#3a404f'); jg.addColorStop(1, '#151820');
    g.fillStyle = jg; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    g.rotate(spin);
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
    for (let k = 1; k < 6; k++) { g.beginPath(); g.arc(0, 0, R * (0.4 + k * 0.1), 0, 7); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.5)';
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.fillRect(Math.cos(a) * R * 0.88 - 1.5, Math.sin(a) * R * 0.88 - 1.5, 3, 3); }
    g.fillStyle = sDown || fxOn ? (fxOn ? '#c86eff' : SCR_COL) : '#3c2230';
    g.beginPath(); g.arc(0, 0, R * 0.32, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.fillRect(-1.5, -R * 0.95, 3, R * 0.25);
    g.restore();
    if (!L.touch) { g.fillStyle = 'rgba(255,200,215,.8)'; g.font = `600 ${Math.round(clamp(R * 0.2, 9, 13))}px ${KR}`; g.textAlign = 'center'; g.fillText('SPACE', cx, cy + R + 14 > H ? cy : cy + R * 0.02); }

    if (L.compact) return;
    // 오른쪽 턴테이블: 곡 표지 라벨이 돌고, 둘레는 곡 진행률
    const tx = x0 + hw + sw * 1.45, ty = judge + (H - judge) * 0.5, TR = Math.min(sw * 1.05, (H - judge) * 0.44);
    if (tx + TR < W - 6) {
      g.fillStyle = '#121520'; rr(g, tx - TR - 12, ty - TR - 10, TR * 2 + 24, TR * 2 + 20, 10); g.fill();
      g.fillStyle = '#07080c'; g.beginPath(); g.arc(tx, ty, TR, 0, 7); g.fill();
      g.save(); g.translate(tx, ty); g.rotate(S.beat * Math.PI * 0.5);
      g.strokeStyle = 'rgba(255,255,255,.06)';
      for (let k = 0; k < 8; k++) { g.beginPath(); g.arc(0, 0, TR * (0.45 + k * 0.065), 0, 7); g.stroke(); }
      if (S.track) { const im = cover(S.track); if (im.complete && im.naturalWidth) { g.save(); g.beginPath(); g.arc(0, 0, TR * 0.36, 0, 7); g.clip(); g.drawImage(im, -TR * 0.36, -TR * 0.36, TR * 0.72, TR * 0.72); g.restore(); } }
      g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, 3, 0, 7); g.fill();
      g.restore();
      const prog = clamp(S.progress || 0, 0, 1);
      g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 3; g.beginPath(); g.arc(tx, ty, TR + 5, 0, 7); g.stroke();
      g.strokeStyle = `hsl(${hue},95%,65%)`; g.beginPath(); g.arc(tx, ty, TR + 5, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); g.stroke();
      // 톤암
      g.strokeStyle = '#9aa3b5'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(tx + TR + 4, ty - TR + 2); g.lineTo(tx + TR * 0.55, ty + TR * 0.1 - prog * TR * 0.3); g.stroke(); g.lineCap = 'butt';
    }
    // VU 미터
    const vx = x0 - sw * 1.55, vy = judge + 10;
    if (vx > 10) {
      for (let ch = 0; ch < 2; ch++) {
        const lvl = clamp(P.intensity * 0.55 + P.kick * 0.4 + (ch ? P.snare : P.hat) * 0.2, 0, 1);
        for (let k = 0; k < 10; k++) {
          const on = k / 10 < lvl;
          g.fillStyle = on ? (k > 7 ? '#ff5a5f' : k > 5 ? '#ffc93c' : '#5ee07a') : 'rgba(255,255,255,.06)';
          g.fillRect(vx + ch * 9, vy + (H - vy - 16) * (1 - (k + 1) / 10), 6, (H - vy - 16) / 10 - 2);
        }
      }
    }
  }

  // ── 노트 길 ──
  function drawHighway(S, P) {
    const { x0, hw, sw, lw, top, judge } = L;
    const t = S.t, pps = (judge - top) / S.travel;
    const hue = S.track ? S.track.cover.hue : 220;
    // 유리판
    const bg = g.createLinearGradient(0, top, 0, judge);
    bg.addColorStop(0, 'rgba(6,8,16,.35)'); bg.addColorStop(0.25, 'rgba(6,8,16,.8)'); bg.addColorStop(1, 'rgba(8,10,20,.92)');
    g.fillStyle = bg;
    g.fillRect(x0, top, hw, judge - top);
    // 스크래치 레인 바탕
    g.fillStyle = 'rgba(255,79,123,.06)'; g.fillRect(x0, top, sw, judge - top);
    for (let i = 0; i < 4; i++) { g.fillStyle = i === 1 || i === 2 ? 'rgba(79,198,255,.045)' : 'rgba(255,255,255,.025)'; g.fillRect(L.laneX(i), top, lw, judge - top); }
    // 드롭 킥 펄스
    if (P.intensity > 0.8) { g.fillStyle = `hsla(${hue},100%,60%,${P.kick * 0.07})`; g.fillRect(x0, top, hw, judge - top); }
    // 박자선
    if (S.spb) {
      const b0 = Math.floor((t - S.travel * 0.1) / S.spb), b1 = Math.ceil((t + S.travel) / S.spb);
      for (let b = b0; b <= b1; b++) {
        const y = judge - (b * S.spb - t) * pps;
        if (y < top || y > judge) continue;
        g.fillStyle = b % 4 === 0 ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.05)';
        g.fillRect(x0, Math.round(y), hw, b % 4 === 0 ? 2 : 1);
      }
    }
    // 레인 구분선
    g.fillStyle = 'rgba(255,255,255,.1)';
    for (let i = 0; i <= 4; i++) g.fillRect(Math.round(x0 + sw + i * lw), top, 1, judge - top);
    g.fillStyle = 'rgba(255,79,123,.35)'; g.fillRect(Math.round(x0 + sw) - 1, top, 2, judge - top);
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.strokeRect(x0 - 0.5, top, hw + 1, judge - top);
    // 누름 빛기둥
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i <= SCRATCH; i++) {
      const on = S.down && S.down.has(i) ? 1 : 0;
      const v = Math.max(on * 0.75, fx.laneFlash[i]);
      if (v <= 0.01) continue;
      const x = L.laneX(i), w = L.laneW(i);
      const col = i === SCRATCH ? '255,79,123' : i === 1 || i === 2 ? '79,198,255' : '230,240,255';
      const gr = g.createLinearGradient(0, judge, 0, judge - (judge - top) * 0.55);
      gr.addColorStop(0, `rgba(${col},${0.42 * v})`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(x, judge - (judge - top) * 0.55, w, (judge - top) * 0.55);
    }
    g.globalCompositeOperation = 'source-over';

    g.save();
    g.beginPath(); g.rect(x0, top, hw, judge - top + 30); g.clip();
    // FX 구간
    const run = S.run;
    if (run) for (const z of run.fx) {
      const y1 = judge - (z.t0 - t) * pps, y0 = judge - (z.t1 - t) * pps;
      if (y1 < top || y0 > judge + 20) continue;
      const ya = Math.max(top, y0), yb = Math.min(judge, y1);
      if (yb - ya < 2) continue;
      const holding = z.state === 'holding';
      const gr = g.createLinearGradient(0, ya, 0, yb);
      gr.addColorStop(0, `rgba(255,79,216,${holding ? 0.5 : 0.28})`); gr.addColorStop(1, `rgba(140,90,255,${holding ? 0.62 : 0.34})`);
      g.fillStyle = gr;
      rr(g, x0 + 4, ya, sw - 8, yb - ya, 8); g.fill();
      g.save(); rr(g, x0 + 4, ya, sw - 8, yb - ya, 8); g.clip();
      g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 6;
      const off = (t * 90) % 24;
      for (let y = ya - 30 + off; y < yb + 30; y += 24) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + sw, y - sw * 0.6); g.stroke(); }
      g.restore();
      g.strokeStyle = z.state === 'done' ? 'rgba(255,255,255,.2)' : '#ff8be6'; g.lineWidth = 2;
      rr(g, x0 + 4, ya, sw - 8, yb - ya, 8); g.stroke();
      // 세로 글자
      g.save(); g.translate(x0 + sw / 2, (ya + yb) / 2); g.rotate(-Math.PI / 2);
      g.fillStyle = '#fff'; g.font = `800 ${Math.round(clamp(sw * 0.3, 11, 20))}px ${KR}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (yb - ya > 90) g.fillText(`FX ${z.label} · 꾹`, 0, 0);
      g.restore();
    }
    // 노트
    if (run) {
      const nH = clamp(lw * 0.26, 9, 20);
      for (let i = run.cursor; i < run.notes.length; i++) {
        const n = run.notes[i];
        const y = judge - (n.t - t) * pps;
        if (y < top - 40) break;
        if (n.state === 'hit' || (n.state === 'miss' && y > judge + 30)) continue;
        const x = L.laneX(n.lane), w = L.laneW(n.lane);
        const scr = n.lane === SCRATCH;
        const col = scr ? SCR_COL : LANE_COL[n.lane];
        if (n.len) {
          const yE = judge - (n.end - t) * pps;
          const yHead = n.state === 'holding' ? judge : y;
          const bodyTop = Math.max(top - 20, yE), bodyBot = Math.min(yHead, judge + 30);
          if (bodyBot > bodyTop) {
            const broken = n.state === 'broken' || n.state === 'miss';
            g.fillStyle = broken ? 'rgba(120,120,140,.35)' : n.state === 'holding' ? `${col}cc` : `${col}55`;
            rr(g, x + w * 0.22, bodyTop, w * 0.56, bodyBot - bodyTop, 4); g.fill();
            if (n.state === 'holding') { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x + w * 0.46, bodyTop, w * 0.08, bodyBot - bodyTop); }
            const sp = sprite('n' + n.lane, w - 8, nH * 0.7, col, n.lane === 1 || n.lane === 2 ? 'b' : 'w');
            g.drawImage(sp.c, x + 4 - sp.pad, yE - nH * 0.35 - sp.pad, sp.c.width / dpr, sp.c.height / dpr);
          }
          if (n.state === 'holding') continue;
        }
        const sp = sprite((scr ? 's' : 'n') + n.lane, w - 8, scr ? nH * 1.15 : nH, col, scr ? 'scr' : n.lane === 1 || n.lane === 2 ? 'b' : 'w');
        g.globalAlpha = n.state === 'miss' || n.state === 'broken' ? 0.3 : 1;
        g.drawImage(sp.c, x + 4 - sp.pad, y - (scr ? nH * 1.15 : nH) / 2 - sp.pad, sp.c.width / dpr, sp.c.height / dpr);
        g.globalAlpha = 1;
      }
    }
    g.restore();
    // 판정선
    const jf = fx.judgeFlash;
    g.fillStyle = `hsla(${hue},100%,${70 + jf * 25}%,1)`;
    g.shadowColor = `hsla(${hue},100%,60%,1)`; g.shadowBlur = 10 + jf * 16;
    g.fillRect(x0 - 4, judge - 2, hw + 8, 4);
    g.shadowBlur = 0;
    // 위쪽 흐림
    const fade = g.createLinearGradient(0, top, 0, top + 40);
    fade.addColorStop(0, 'rgba(5,6,11,.9)'); fade.addColorStop(1, 'rgba(5,6,11,0)');
    g.fillStyle = fade; g.fillRect(x0, top, hw, 40);
  }

  // ── 진행 막대·HUD ──
  function drawHud(S, P) {
    const { x0, hw, sw, top, judge } = L;
    // 글자 크기 단위: 레인 폭과 노트 길 높이 중 작은 쪽(가로로 든 휴대폰처럼 낮은 화면에서 겹치지 않게)
    const u = Math.min(L.lw, (judge - top) / 3.2);
    const track = S.track, run = S.run;
    const hue = track ? track.cover.hue : 220;
    const small = L.compact;
    // 곡 진행 개요(파형처럼)
    if (S.pulse) {
      const ov = S.pulse.overview, bw = hw / ov.length, by = top - 8;
      const kc = { intro: 'rgba(160,180,220,', build: 'rgba(255,201,60,', drop: `hsla(${hue},100%,62%,`, break: 'rgba(120,150,255,', outro: 'rgba(160,180,220,' };
      for (let i = 0; i < ov.length; i++) {
        const v = ov[i], h = 3 + v.v * 12, past = (i * 2) / track.beats < S.progress;
        g.fillStyle = kc[v.kind] + (past ? '.95)' : '.35)');
        g.fillRect(x0 + i * bw, by - h, Math.max(1, bw - 0.6), h);
      }
      g.fillStyle = '#fff'; g.fillRect(x0 + hw * clamp(S.progress, 0, 1) - 1, by - 18, 2, 20);
    }
    // 왼쪽 위: 곡 카드
    if (track) {
      const cx = small ? 10 : 22, cy = small ? 10 : 22, cs = small ? 40 : 64;
      const im = cover(track);
      if (im.complete && im.naturalWidth) { g.save(); rr(g, cx, cy, cs, cs, 6); g.clip(); g.drawImage(im, cx, cy, cs, cs); g.restore(); }
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      const tx = cx + cs + 10;
      const maxW = L.portrait ? W * 0.62 - tx : small ? Math.max(60, x0 - tx - 4) : Math.max(120, x0 - tx - 30);
      if (maxW > 50) {
        g.fillStyle = '#fff'; g.font = `800 ${small ? 13 : 20}px ${KR}`;
        g.fillText(fit(track.title, maxW), tx, cy + (small ? 15 : 24));
        g.fillStyle = 'rgba(230,236,250,.6)'; g.font = `400 ${small ? 10 : 13}px ${NUM}`;
        g.fillText(fit(`${track.en.toUpperCase()} · ${track.bpm} BPM`, maxW), tx, cy + (small ? 28 : 43));
        const d = S.difficulty;
        if (d) { g.fillStyle = DIFF_COL[d]; g.font = `800 ${small ? 10 : 12}px ${KR}`; const lw2 = g.measureText(DIFF_LABEL[d]).width + 14; rr(g, tx, cy + (small ? 33 : 51), lw2, small ? 15 : 19, 9); g.fill(); g.fillStyle = '#10131c'; g.fillText(DIFF_LABEL[d], tx + 7, cy + (small ? 44 : 65)); }
      }
    }
    if (!run) return;
    // 오른쪽 위: 점수
    const rx = W - (small ? 10 : 24);
    g.textAlign = 'right';
    g.fillStyle = 'rgba(230,236,250,.55)'; g.font = `400 ${small ? 10 : 13}px ${NUM}`;
    g.fillText('SCORE', rx, small ? 20 : 34);
    const sc = String(S.score || 0).padStart(7, '0');
    g.font = `400 ${small ? 24 : 42}px ${NUM}`;
    const lead = sc.match(/^0*/)[0].length;
    const dimPart = sc.slice(0, lead), live = sc.slice(lead);
    g.fillStyle = '#fff'; g.fillText(live, rx, small ? 44 : 78);
    const lwv = g.measureText(live).width;
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillText(dimPart, rx - lwv, small ? 44 : 78);
    g.font = `400 ${small ? 10 : 14}px ${NUM}`; g.fillStyle = 'rgba(230,236,250,.7)';
    g.fillText(`${(S.accuracy * 100).toFixed(2)}%   MAX ${run.maxCombo}`, rx, small ? 58 : 100);
    // 판정 수
    if (!small && W - (x0 + hw) > 210) {
      const rows = [['PERFECT', run.counts.perfect, JUDGE_COL.perfect], ['GREAT', run.counts.great, JUDGE_COL.great], ['GOOD', run.counts.good, JUDGE_COL.good], ['MISS', run.counts.miss, JUDGE_COL.miss], ['FAST / SLOW', `${run.fast} / ${run.slow}`, '#c9d2e6']];
      g.font = `400 13px ${NUM}`;
      rows.forEach(([k, v, c], i) => { const y = 140 + i * 20; g.fillStyle = c; g.textAlign = 'left'; g.fillText(k, rx - 150, y); g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText(String(v), rx, y); });
    }
    // 게이지(VU 모양)
    const gx = x0 + hw + (L.portrait ? 3 : small ? 4 : 10), gw = L.portrait ? Math.min(7, (W - x0 - hw) - 6) : small ? 7 : 12, gy0 = top + 10, gy1 = judge;
    const segs = 25, gv = clamp(run.gauge / 100, 0, 1);
    const blink = run.gauge < 20 && Math.floor(S.now / 180) % 2;
    for (let k = 0; k < segs; k++) {
      const on = (k + 0.5) / segs <= gv;
      const y = gy1 - ((k + 1) / segs) * (gy1 - gy0);
      g.fillStyle = on ? (blink ? '#ff5a5f' : `hsl(${190 + (k / segs) * 140},95%,${55 + (k / segs) * 10}%)`) : 'rgba(255,255,255,.07)';
      g.fillRect(gx, y + 1, gw, (gy1 - gy0) / segs - 2);
    }
    if (!small) { g.save(); g.translate(gx + gw + 12, gy1); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(230,236,250,.55)'; g.font = `400 12px ${NUM}`; g.textAlign = 'left'; g.fillText(`LIFE ${Math.round(run.gauge)}%`, 0, 0); g.restore(); }

    // 콤보
    const mid = x0 + sw + (hw - sw) / 2;
    if (run.combo >= 3 && fx.dropText <= 0) {
      const pop = 1 + fx.comboPop * 0.18;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(mid, top + (judge - top) * 0.34); g.scale(pop, pop);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = `400 ${Math.round(clamp(u * 0.88, 26, 74))}px ${NUM}`;
      g.fillText(String(run.combo), 0, 0);
      g.fillStyle = `hsla(${hue},100%,75%,.85)`; g.font = `400 ${Math.round(clamp(u * 0.22, 10, 16))}px ${NUM}`;
      g.fillText('C O M B O', 0, clamp(u * 0.54, 20, 46));
      g.restore();
    }
    // 판정 글자
    for (const p of fx.pops) {
      const a = clamp(p.life / 0.5, 0, 1), s = 1 + (1 - clamp((0.55 - p.life) / 0.08, 0, 1)) * 0.25;
      g.save(); g.translate(mid, top + (judge - top) * 0.72 - (0.55 - p.life) * 16); g.scale(s, s);
      g.globalAlpha = a; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `400 ${Math.round(clamp(u * 0.52, 18, 40))}px ${NUM}`;
      g.fillStyle = JUDGE_COL[p.judge]; g.shadowColor = JUDGE_COL[p.judge]; g.shadowBlur = 14;
      g.fillText(JUDGE_TXT[p.judge], 0, 0);
      g.shadowBlur = 0;
      if (p.timing) { g.font = `400 ${Math.round(clamp(u * 0.18, 10, 14))}px ${NUM}`; g.fillStyle = p.timing === 'FAST' ? '#7fd4ff' : '#ffb36b'; g.fillText(p.timing, 0, clamp(u * 0.42, 16, 30)); }
      g.restore();
    }
    g.globalAlpha = 1;
    // FX 안내
    if (run) {
      const z = run.fx.find((f) => f.state !== 'done' && S.t > f.t0 - 2.2 && S.t < f.t1);
      if (z) {
        const holding = z.state === 'holding';
        const p = holding ? clamp((z.held + (S.t - z.downAt)) / (z.t1 - z.t0), 0, 1) : clamp(z.held / (z.t1 - z.t0), 0, 1);
        const msg = holding ? `${z.label} ${Math.round(p * 100)}%` : S.t < z.t0 ? `곧 FX! ${L.touch ? '턴테이블' : 'SPACE'}를 꾹 누르세요` : `${L.touch ? '턴테이블' : 'SPACE'} 꾹 → ${z.label}`;
        g.font = `800 ${small ? 12 : 16}px ${KR}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const tw = g.measureText(msg).width + 28, bx = mid, byy = top + (judge - top) * 0.14;
        g.fillStyle = holding ? 'rgba(200,80,255,.85)' : 'rgba(20,10,40,.8)';
        rr(g, bx - tw / 2, byy - 16, tw, 32, 16); g.fill();
        g.strokeStyle = '#ff8be6'; g.lineWidth = 1.5; rr(g, bx - tw / 2, byy - 16, tw, 32, 16); g.stroke();
        if (holding) { g.fillStyle = 'rgba(255,255,255,.25)'; rr(g, bx - tw / 2, byy - 16, tw * p, 32, 16); g.fill(); }
        g.fillStyle = '#fff'; g.fillText(msg, bx, byy + 1);
      }
    }
    // 구간 배너
    if (fx.banner && fx.banner.life > 0) {
      const b = fx.banner, a = clamp(b.life / 0.4, 0, 1) * clamp((1.6 - b.life) / 0.2 + 0.0001, 0, 1);
      g.globalAlpha = a;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `400 ${Math.round(clamp(u * 0.62, 20, 52))}px ${NUM}`;
      g.fillStyle = b.text === 'DROP' ? `hsl(${hue},100%,72%)` : 'rgba(255,255,255,.85)';
      g.fillText(b.text, mid, top + (judge - top) * 0.2);
      g.globalAlpha = 1;
    }
    if (fx.dropText > 0) {
      const a = clamp(fx.dropText / 0.3, 0, 1), s = 1 + (1.2 - fx.dropText) * 0.4;
      g.save(); g.translate(mid, top + (judge - top) * 0.36); g.scale(s, s); g.globalAlpha = a;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `400 ${Math.round(clamp(u * 1.1, 34, 90))}px ${NUM}`;
      g.fillStyle = '#fff'; g.shadowColor = '#ff4fd8'; g.shadowBlur = 30; g.fillText('DROP!', 0, 0);
      g.restore(); g.shadowBlur = 0; g.globalAlpha = 1;
    }
  }
  function fit(text, w) { if (g.measureText(text).width <= w) return text; let s = text; while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }

  function drawParticles(dt) {
    g.globalCompositeOperation = 'lighter';
    for (const r of fx.rings) {
      r.life -= dt;
      const k = 1 - r.life / 0.35;
      g.strokeStyle = r.col; g.globalAlpha = clamp(r.life / 0.35, 0, 1);
      g.lineWidth = 3; g.beginPath(); g.ellipse(r.x, r.y, r.w * (0.5 + k * 0.5), 6 + k * 20, 0, 0, 7); g.stroke();
    }
    fx.rings = fx.rings.filter((r) => r.life > 0);
    for (const p of fx.parts) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt;
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.col;
      g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    fx.parts = fx.parts.filter((p) => p.life > 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  let lastNow = 0;
  function draw(S) {
    if (!L) resize();
    const now = S.now;
    const dt = clamp((now - (lastNow || now)) / 1000, 0, 0.05);
    lastNow = now;
    for (let i = 0; i < 5; i++) fx.laneFlash[i] = Math.max(0, fx.laneFlash[i] - dt * 4);
    fx.judgeFlash = Math.max(0, fx.judgeFlash - dt * 5);
    fx.comboPop = Math.max(0, fx.comboPop - dt * 7);
    fx.flash = Math.max(0, fx.flash - dt * 2.2);
    fx.dropText = Math.max(0, fx.dropText - dt);
    fx.fxHold += ((S.fxHolding ? 1 : 0) - fx.fxHold) * Math.min(1, dt * 10);
    for (const p of fx.pops) p.life -= dt;
    fx.pops = fx.pops.filter((p) => p.life > 0);
    if (fx.banner) fx.banner.life -= dt;
    const P = S.pulse ? S.pulse.at(S.beat) : { kick: 0, snare: 0, hat: 0, lead: 0, crash: 0, intensity: 0.3, progress: 0 };
    if (S.mode === 'crate' || S.mode === 'idle') P.intensity = S.previewing ? 0.75 : 0.32;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const shake = fx.flash > 0.3 && S.mode === 'play' ? (fx.flash - 0.3) * 6 : 0;
    if (shake) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawStage(S, P);
    if (S.mode === 'crate' || S.mode === 'idle') {
      drawCrowd(S, P);
      g.fillStyle = 'rgba(4,5,10,.35)'; g.fillRect(0, 0, W, H);
    } else {
      drawCrowd(S, P);
      drawDesk(S, P);
      drawHighway(S, P);
      drawParticles(dt);
      drawHud(S, P);
    }
    if (fx.flash > 0) { g.fillStyle = fx.flashCol; g.globalAlpha = fx.flash * 0.5; g.fillRect(-10, -10, W + 20, H + 20); g.globalAlpha = 1; }
    if (S.countdown != null && S.countdown > 0) {
      const n = Math.ceil(S.countdown), f = S.countdown - Math.floor(S.countdown);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.globalAlpha = clamp(f * 1.4, 0, 1);
      g.font = `400 ${Math.round(Math.min(L.lw, (L.judge - L.top) / 3.2) * 1.6)}px ${NUM}`; g.fillStyle = '#fff';
      g.fillText(n > 3 ? 'READY' : String(n), L.x0 + L.sw + (L.hw - L.sw) / 2, L.top + (L.judge - L.top) * 0.45);
      g.globalAlpha = 1;
    }
  }

  return {
    resize, draw,
    get layout() { return L; },
    /** 판정 연출 */
    judge(lane, judge, timing) {
      if (!L) return;
      fx.pops = [{ judge, timing, life: 0.55 }];
      if (judge === 'miss') return;
      fx.comboPop = 1;
      fx.judgeFlash = judge === 'perfect' ? 1 : 0.6;
      fx.laneFlash[lane] = 1;
      const x = L.laneX(lane) + L.laneW(lane) / 2, y = L.judge;
      const col = judge === 'perfect' ? '#ffe9a0' : judge === 'great' ? '#9ff0ff' : '#b8ffb0';
      fx.rings.push({ x, y, w: L.laneW(lane), col, life: 0.35 });
      const n = judge === 'perfect' ? 14 : 8;
      for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 180 + Math.random() * 320; fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.3, max: 0.6, s: 2 + Math.random() * 3, col: lane === SCRATCH ? '#ff8aa8' : col }); }
    },
    press(lane) { fx.laneFlash[lane] = Math.max(fx.laneFlash[lane], 0.5); },
    banner(text) { if (text === 'DROP' && fx.dropText > 0.5) return; if (text === 'STAGE FAILED') fx.dropText = 0; fx.banner = { text, life: 1.6 }; },
    drop() { fx.flash = 1; fx.flashCol = '#ffffff'; fx.dropText = 1.2; fx.banner = null; if (L) for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, v = 200 + Math.random() * 500; fx.parts.push({ x: L.x0 + L.hw / 2, y: L.judge, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, life: 0.6 + Math.random() * 0.5, max: 1.1, s: 3 + Math.random() * 4, col: `hsl(${280 + Math.random() * 80},100%,75%)` }); } },
    flash(col = '#fff', v = 0.6) { fx.flash = v; fx.flashCol = col; },
    reset() { fx.parts = []; fx.pops = []; fx.rings = []; fx.banner = null; fx.flash = 0; fx.dropText = 0; },
    /** 터치 좌표 → 레인(노트 길 열 기준, 스크래치는 왼쪽 바깥까지) */
    laneAt(x, y) {
      if (!L || y < L.top + (L.judge - L.top) * 0.25) return -1;
      if (x < L.x0 + L.sw) return SCRATCH;
      if (x >= L.x0 + L.hw) return x < L.x0 + L.hw + L.lw ? 3 : -1;
      return clamp(Math.floor((x - L.x0 - L.sw) / L.lw), 0, 3);
    },
  };
}
