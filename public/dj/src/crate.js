// 레코드 상자: 슬리브에 든 LP 가 나무 상자에 줄지어 꽂혀 있고, 끌거나 튕겨 넘기면 가운데 판이 상자에서 올라와
// 슬리브 밖으로 미끄러져 나와 돕니다. 멈추면 그 곡의 드롭을 미리 들려줍니다.
// phone-controller-games 의 public/common/disc-picker.js(CD 고르기)를 복사해 LP·상자 모양으로 고친 판입니다.
// 끌기·관성·자리 맞춤·휠·키보드·원격 조작(nudge/fling/select) 동작은 원본과 같습니다. 다른 파일을 불러오지 않습니다.
//
//   const crate = createCrate(el, { tracks, difficulty, chartInfo, preview, best, onSelect, onGesture });
//   crate.nudge(1); crate.fling(-6); crate.select(); crate.setDifficulty('hard');
//
// 순서는 페이지를 열 때마다 섞이고, 처음 가운데에 오는 판은 직전 방문과 겹치지 않습니다(localStorage).

const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
const CSS_ID = 'dj-crate-css';
const CSS = `
.cr-root{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:300px;color:#f4f6fb;user-select:none;-webkit-user-select:none;
  font-family:Pretendard,'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif;outline:none;overflow:hidden;--cr-accent:#7fd4ff}
.cr-stage{position:relative;flex:1 1 auto;min-height:150px;perspective:calc(var(--cr-w) * 4.4);perspective-origin:50% 30%;cursor:grab;touch-action:pan-y}
.cr-root.is-drag .cr-stage{cursor:grabbing}
.cr-row{position:absolute;left:50%;top:calc(100% - var(--cr-w) * .9);width:0;height:0;transform-style:preserve-3d}
.cr-item{position:absolute;left:calc(var(--cr-w) * -.5);top:calc(var(--cr-w) * -.5);width:var(--cr-w);height:var(--cr-w);transform-style:preserve-3d;will-change:transform}
.cr-sleeve{position:absolute;inset:0;transform-style:preserve-3d}
.cr-vinyl{position:absolute;inset:2%;border-radius:50%;transform:translate(calc(var(--slide,0) * 46%),calc(var(--slide,0) * -6%)) translateZ(-3px)}
.cr-face{position:absolute;inset:0;border-radius:50%;animation:cr-spin 1.8s linear infinite;animation-play-state:paused;
  background:radial-gradient(circle,#0000 0 30.5%,#0b0b0e 31% 33%,#0000 33.5%),repeating-radial-gradient(circle,#141418 0 1.1px,#1d1d23 1.6px 2.3px),#141418;
  box-shadow:0 calc(var(--cr-w) * .03) calc(var(--cr-w) * .09) #000a,inset 0 0 0 calc(var(--cr-w) * .012) #2b2b33}
.cr-label{position:absolute;inset:33%;border-radius:50%;background-size:cover;background-position:center;box-shadow:0 0 0 2px #0006}
.cr-label::after{content:'';position:absolute;left:46%;top:46%;width:8%;height:8%;border-radius:50%;background:#0b0b0e;box-shadow:0 0 0 1px #fff3}
.cr-shine{position:absolute;inset:0;border-radius:50%;pointer-events:none;
  background:conic-gradient(from 30deg,#fff0,#fff3 5%,#fff0 12%,#fff0 50%,#fff2 55%,#fff0 62%);mix-blend-mode:screen}
.cr-back{position:absolute;inset:0;border-radius:3px;background:linear-gradient(135deg,#2a2622,#14110f);box-shadow:0 calc(var(--cr-w) * .05) calc(var(--cr-w) * .14) #000b}
.cr-cover{position:absolute;inset:0;border-radius:3px;background-size:cover;background-position:center;box-shadow:inset 0 0 0 1px #ffffff26}
.cr-gloss{position:absolute;inset:0;border-radius:3px;pointer-events:none;
  background:linear-gradient(115deg,#ffffff38 0%,#ffffff0c 22%,#fff0 40%,#fff0 70%,#ffffff12 86%,#fff0 100%);box-shadow:inset 0 1px 0 #ffffff55}
.cr-wear{position:absolute;inset:0;border-radius:3px;pointer-events:none;background:radial-gradient(circle at 50% 50%,#fff0 44%,#ffffff10 45.5%,#fff0 47%)}
.cr-item.is-center .cr-face{animation-play-state:running}
.cr-root.is-playing .cr-item.is-center .cr-face{animation-duration:1.0s}
.cr-item.is-picked .cr-sleeve{animation:cr-pick .5s ease-out}
.cr-crate{position:absolute;left:1%;right:1%;bottom:0;height:calc(var(--cr-w) * .4);z-index:1500;pointer-events:none;border-radius:6px 6px 0 0;
  background:linear-gradient(180deg,#0000 0,#0000 8%,#8a5a34 8.5%,#6e4526 40%,#5c381f 100%);
  box-shadow:inset 0 2px 0 #c58b55,0 -12px 30px #0008}
.cr-crate::before{content:'';position:absolute;inset:8% 0 0;background:repeating-linear-gradient(90deg,#0000 0 22%,#00000030 22.3% 22.8%,#0000 23%),
  repeating-linear-gradient(180deg,#ffffff08 0 3px,#0000 3px 9px);border-radius:6px 6px 0 0}
.cr-crate::after{content:'DROP THE BEAT · RECORDS';position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);font:700 calc(var(--cr-w) * .06)/1 Anton,Impact,sans-serif;letter-spacing:.32em;color:#2e1a0c;text-shadow:0 1px 0 #b98450;white-space:nowrap}
.cr-handle{position:absolute;top:30%;width:12%;height:22%;border-radius:999px;background:#2e1a0c;box-shadow:inset 0 3px 6px #000c,0 1px 0 #b98450}
.cr-handle.l{left:5%}.cr-handle.r{right:5%}
.cr-nav{position:absolute;top:46%;transform:translateY(-50%);width:46px;height:66px;border:0;border-radius:14px;background:#0a0e18a0;color:#fff;font-size:30px;line-height:1;cursor:pointer;z-index:2000;opacity:.75;transition:opacity .2s,background .2s}
.cr-nav:hover{opacity:1;background:#1e283cc0}
.cr-prev{left:10px}.cr-next{right:10px}
.cr-root.is-touch .cr-nav{display:none}
.cr-info{position:relative;text-align:center;padding:6px 16px 10px;z-index:5}
.cr-name{font-weight:800;font-size:clamp(20px,2.6vw,36px);letter-spacing:-.02em;line-height:1.15;text-shadow:0 2px 18px #0008}
.cr-sub{margin-top:3px;font-size:clamp(12px,1.2vw,16px);color:#e8eefae0}
.cr-meta{margin-top:5px;font-size:clamp(11px,1vw,13px);color:#e8eefa99;display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap}
.cr-meta i{width:3px;height:3px;border-radius:50%;background:currentColor;display:inline-block}
.cr-meta b{color:#ffd35c;font-weight:700}
.cr-eq{display:inline-flex;gap:2px;align-items:flex-end;height:12px;margin-right:2px;opacity:.35;transition:opacity .25s}
.cr-eq s{display:block;width:3px;background:var(--cr-accent);border-radius:1px;height:30%;animation:cr-eq .7s ease-in-out infinite;animation-play-state:paused}
.cr-eq s:nth-child(2){animation-delay:-.3s}.cr-eq s:nth-child(3){animation-delay:-.5s}.cr-eq s:nth-child(4){animation-delay:-.15s}
.cr-root.is-playing .cr-eq{opacity:1}.cr-root.is-playing .cr-eq s{animation-play-state:running}
.cr-chips{display:flex;gap:10px;justify-content:center;margin-top:10px;flex-wrap:wrap}
.cr-chip{appearance:none;border:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;min-width:clamp(86px,9vw,124px);padding:8px 14px 7px;border-radius:14px;
  background:#0c121ec0;color:#f0f4fccc;box-shadow:inset 0 0 0 1.5px #ffffff24;font:inherit;transition:transform .15s,background .2s,box-shadow .2s,color .2s}
.cr-chip b{font-size:clamp(13px,1.2vw,16px);font-weight:800}
.cr-chip .cr-stars{font-size:clamp(10px,.9vw,12px);letter-spacing:1px;color:#ffd35c;white-space:nowrap}
.cr-chip .cr-stars em{font-style:normal;color:#ffffff2e}
.cr-chip small{font-size:clamp(10px,.85vw,12px);color:#e6ecf88c}
.cr-chip .cr-best{font:400 11px/1 Anton,Impact,sans-serif;letter-spacing:.06em;color:#ffffff9a}
.cr-chip.is-on{background:linear-gradient(180deg,#ffffff33,#ffffff12);color:#fff;box-shadow:inset 0 0 0 2px var(--cr-chip,#fff),0 6px 22px #0006;transform:translateY(-2px)}
.cr-chip[data-d=easy]{--cr-chip:#5ee07a}.cr-chip[data-d=normal]{--cr-chip:#ffc93c}.cr-chip[data-d=hard]{--cr-chip:#ff5a5f}
.cr-flash{position:absolute;inset:0;pointer-events:none;background:radial-gradient(40% 50% at 50% 42%,#fff6,#fff0);opacity:0;z-index:3000}
.cr-root.is-select .cr-flash{animation:cr-flash .6s ease-out}
.cr-root.is-disabled .cr-stage{cursor:default}
@keyframes cr-spin{to{transform:rotate(360deg)}}
@keyframes cr-eq{0%,100%{height:25%}50%{height:100%}}
@keyframes cr-pick{0%{transform:scale(1)}35%{transform:scale(1.07)}100%{transform:scale(1)}}
@keyframes cr-flash{0%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.cr-face{animation:none!important}}
`;

// ───────────── 무작위(씨앗) ─────────────
function rngOf(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ───────────── 표지 그리기 ─────────────
const coverCache = new Map();
const KR = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";
const NUM = "Anton, Impact, 'Arial Narrow', sans-serif";
function motif(g, kind, S, R, hue) {
  const W = (a) => `rgba(255,255,255,${a})`;
  const H = (dh, s, l, a) => `hsla(${hue + dh},${s}%,${l}%,${a})`;
  g.save();
  if (kind === 'lighthouse') {
    g.fillStyle = H(20, 60, 75, 0.12);
    g.beginPath(); g.moveTo(S * 0.62, S * 0.27); g.lineTo(S * 1.2, S * 0.05); g.lineTo(S * 1.2, S * 0.5); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(S * 0.62, S * 0.27); g.lineTo(-S * 0.1, S * 0.12); g.lineTo(-S * 0.1, S * 0.36); g.closePath(); g.fill();
    g.fillStyle = W(0.85); g.beginPath(); g.moveTo(S * 0.58, S * 0.3); g.lineTo(S * 0.66, S * 0.3); g.lineTo(S * 0.7, S * 0.62); g.lineTo(S * 0.54, S * 0.62); g.closePath(); g.fill();
    g.fillStyle = H(0, 70, 45, 0.9); g.fillRect(S * 0.555, S * 0.4, S * 0.13, S * 0.03); g.fillRect(S * 0.545, S * 0.5, S * 0.15, S * 0.03);
    g.fillStyle = H(40, 100, 85, 1); g.beginPath(); g.arc(S * 0.62, S * 0.27, S * 0.03, 0, 7); g.fill();
    for (let k = 0; k < 6; k++) { g.strokeStyle = W(0.08 + k * 0.03); g.lineWidth = S * 0.006; g.beginPath(); for (let x = 0; x <= S; x += 6) g.lineTo(x, S * (0.64 + k * 0.035) + Math.sin(x / S * 14 + k) * S * 0.008); g.stroke(); }
    for (let i = 0; i < 40; i++) { g.fillStyle = W(0.2 + R() * 0.5); g.beginPath(); g.arc(R() * S, R() * S * 0.25, R() * 1.3 + 0.3, 0, 7); g.fill(); }
  } else if (kind === 'whale') {
    for (let i = 0; i < 6; i++) { g.fillStyle = W(0.06 + R() * 0.08); g.beginPath(); const x = R() * S, y = S * (0.15 + R() * 0.45), r = S * (0.08 + R() * 0.1); g.arc(x, y, r, 0, 7); g.arc(x + r, y + r * 0.2, r * 0.8, 0, 7); g.arc(x - r * 0.9, y + r * 0.3, r * 0.7, 0, 7); g.fill(); }
    g.translate(S * 0.52, S * 0.36); g.fillStyle = W(0.9);
    g.beginPath(); g.moveTo(-S * 0.28, 0); g.bezierCurveTo(-S * 0.25, -S * 0.15, S * 0.12, -S * 0.17, S * 0.22, -S * 0.02);
    g.bezierCurveTo(S * 0.27, S * 0.03, S * 0.32, -S * 0.08, S * 0.36, -S * 0.1); g.lineTo(S * 0.33, S * 0.02); g.lineTo(S * 0.38, S * 0.1);
    g.bezierCurveTo(S * 0.3, S * 0.07, S * 0.26, S * 0.06, S * 0.2, S * 0.06); g.bezierCurveTo(S * 0.05, S * 0.12, -S * 0.2, S * 0.1, -S * 0.28, 0); g.fill();
    g.fillStyle = H(0, 60, 30, 0.9); g.beginPath(); g.arc(-S * 0.17, -S * 0.03, S * 0.012, 0, 7); g.fill();
    g.strokeStyle = W(0.5); g.lineWidth = S * 0.006; g.beginPath(); g.moveTo(-S * 0.25, S * 0.03); g.quadraticCurveTo(-S * 0.05, S * 0.08, S * 0.12, S * 0.05); g.stroke();
    g.strokeStyle = W(0.6); g.beginPath(); g.moveTo(-S * 0.1, -S * 0.13); g.quadraticCurveTo(-S * 0.13, -S * 0.22, -S * 0.07, -S * 0.26); g.moveTo(-S * 0.1, -S * 0.13); g.quadraticCurveTo(-S * 0.05, -S * 0.21, -S * 0.12, -S * 0.27); g.stroke();
  } else if (kind === 'beams') {
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const x = S * (0.05 + i * 0.11), a = -0.5 + R();
      const gr = g.createLinearGradient(x, S * 0.7, x + Math.sin(a) * S, -S * 0.1);
      gr.addColorStop(0, H(i * 12, 100, 70, 0.55)); gr.addColorStop(1, H(i * 12, 100, 70, 0));
      g.fillStyle = gr; g.beginPath(); g.moveTo(x - S * 0.01, S * 0.7); g.lineTo(x + Math.sin(a) * S - S * 0.06, -S * 0.1); g.lineTo(x + Math.sin(a) * S + S * 0.06, -S * 0.1); g.lineTo(x + S * 0.01, S * 0.7); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = W(0.85); g.beginPath(); g.moveTo(S * 0.3, S * 0.3); g.lineTo(S * 0.75, S * 0.18); g.lineTo(S * 0.78, S * 0.2); g.lineTo(S * 0.35, S * 0.33); g.fill();
    g.beginPath(); g.moveTo(S * 0.52, S * 0.22); g.lineTo(S * 0.62, S * 0.12); g.lineTo(S * 0.64, S * 0.13); g.lineTo(S * 0.58, S * 0.24); g.fill();
  } else if (kind === 'crowd') {
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) { const x = S * (0.1 + i * 0.2); const gr = g.createRadialGradient(x, 0, 0, x, 0, S * 0.6); gr.addColorStop(0, H(i * 30, 100, 65, 0.45)); gr.addColorStop(1, H(0, 100, 50, 0)); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(8,6,14,.88)';
    for (let i = 0; i < 16; i++) {
      const x = (i / 15) * S * 1.1 - S * 0.05, y = S * (0.56 + R() * 0.06), r = S * 0.035;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillRect(x - r * 1.5, y + r * 0.8, r * 3, S);
      if (R() < 0.55) { g.save(); g.translate(x + r * 0.9, y + r); g.rotate(-0.3 - R() * 0.4); g.fillRect(-r * 0.3, -r * 4, r * 0.6, r * 4); g.restore(); }
    }
  } else if (kind === 'tunnel') {
    for (let k = 14; k > 0; k--) {
      const r = S * 0.04 * k * (1 + k * 0.05);
      g.strokeStyle = H(k * 6, 90, 60 + k, 0.08 + (14 - k) * 0.04); g.lineWidth = S * 0.012;
      g.beginPath(); for (let a = 0; a < 6; a++) { const t = (a / 6) * Math.PI * 2 + k * 0.08; g.lineTo(S * 0.5 + Math.cos(t) * r, S * 0.36 + Math.sin(t) * r * 0.8); } g.closePath(); g.stroke();
    }
    g.fillStyle = W(0.9); g.beginPath(); g.arc(S * 0.5, S * 0.36, S * 0.02, 0, 7); g.fill();
  } else if (kind === 'sun-grid') {
    const sun = g.createLinearGradient(0, S * 0.08, 0, S * 0.5);
    sun.addColorStop(0, '#ffe46b'); sun.addColorStop(1, '#ff3d9a');
    g.fillStyle = sun; g.beginPath(); g.arc(S * 0.5, S * 0.42, S * 0.24, Math.PI, 0); g.fill();
    g.fillStyle = H(0, 70, 18, 1);
    for (let k = 0; k < 6; k++) g.fillRect(S * 0.2, S * (0.3 + k * 0.022) + k * k * S * 0.002, S * 0.6, S * (0.004 + k * 0.003));
    g.fillStyle = 'rgba(10,5,30,.85)'; g.fillRect(0, S * 0.42, S, S * 0.58);
    g.strokeStyle = 'rgba(255,90,220,.7)'; g.lineWidth = S * 0.004;
    for (let k = 0; k < 9; k++) { const y = S * 0.42 + Math.pow(k / 8, 2) * S * 0.58; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let k = -8; k <= 8; k++) { g.beginPath(); g.moveTo(S * 0.5 + k * S * 0.02, S * 0.42); g.lineTo(S * 0.5 + k * S * 0.16, S); g.stroke(); }
  } else if (kind === 'bolt') {
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = H(k * 40, 100, 70, 0.7 - k * 0.2); g.lineWidth = S * (0.03 - k * 0.008);
      g.beginPath(); let x = S * (0.55 + R() * 0.2), y = -S * 0.02; g.moveTo(x, y);
      while (y < S * 0.7) { x += (R() - 0.5) * S * 0.18; y += S * (0.05 + R() * 0.07); g.lineTo(x, y); } g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 26; i++) { g.fillStyle = W(0.1 + R() * 0.25); g.fillRect(R() * S, R() * S * 0.7, S * 0.03, S * 0.004); }
  } else if (kind === 'rain') {
    g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(S * 0.18, S * 0.08, S * 0.64, S * 0.58);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = S * 0.012; g.strokeRect(S * 0.18, S * 0.08, S * 0.64, S * 0.58);
    g.beginPath(); g.moveTo(S * 0.5, S * 0.08); g.lineTo(S * 0.5, S * 0.66); g.moveTo(S * 0.18, S * 0.37); g.lineTo(S * 0.82, S * 0.37); g.stroke();
    for (let i = 0; i < 40; i++) { const x = S * (0.2 + R() * 0.6), y = S * (0.1 + R() * 0.54); g.strokeStyle = W(0.2 + R() * 0.3); g.lineWidth = S * 0.004; g.beginPath(); g.moveTo(x, y); g.lineTo(x - S * 0.004, y + S * (0.02 + R() * 0.03)); g.stroke(); }
    g.fillStyle = H(30, 90, 70, 0.9); g.beginPath(); g.arc(S * 0.3, S * 0.75, S * 0.035, 0, 7); g.fill();
    g.fillStyle = 'rgba(20,14,30,.8)'; g.fillRect(S * 0.27, S * 0.78, S * 0.06, S * 0.05);
  } else if (kind === 'shards') {
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 3 ? W(0.08 + R() * 0.2) : H(20 + R() * 30, 100, 60, 0.7);
      g.beginPath(); const x = R() * S, y = R() * S * 0.7, r = S * (0.05 + R() * 0.12);
      g.moveTo(x, y - r); g.lineTo(x + r * (0.3 + R() * 0.4), y + r * 0.6); g.lineTo(x - r * (0.3 + R() * 0.4), y + r * 0.4); g.fill();
    }
    const fl = g.createRadialGradient(S * 0.5, S * 0.35, 0, S * 0.5, S * 0.35, S * 0.3);
    fl.addColorStop(0, 'rgba(255,240,180,.9)'); fl.addColorStop(0.3, 'rgba(255,140,40,.5)'); fl.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = fl; g.fillRect(0, 0, S, S);
  } else if (kind === 'palms') {
    const sun = g.createRadialGradient(S * 0.5, S * 0.42, 0, S * 0.5, S * 0.42, S * 0.25);
    sun.addColorStop(0, 'rgba(255,240,170,.95)'); sun.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = sun; g.fillRect(0, 0, S, S);
    const palm = (x, y, h, lean) => {
      g.strokeStyle = 'rgba(10,20,15,.9)'; g.lineWidth = S * 0.018; g.beginPath(); g.moveTo(x, S * 0.75); g.quadraticCurveTo(x + lean * 0.5, y + h * 0.5, x + lean, y); g.stroke();
      g.fillStyle = 'rgba(10,20,15,.9)';
      for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (k - 2.5) * 0.55; g.save(); g.translate(x + lean, y); g.rotate(a); g.beginPath(); g.ellipse(S * 0.08, 0, S * 0.09, S * 0.018, 0.25, 0, 7); g.fill(); g.restore(); }
    };
    palm(S * 0.2, S * 0.28, S * 0.4, S * 0.05); palm(S * 0.84, S * 0.34, S * 0.35, -S * 0.06);
  } else if (kind === 'score') {
    g.strokeStyle = W(0.35); g.lineWidth = S * 0.004;
    for (let st = 0; st < 2; st++) for (let k = 0; k < 5; k++) { const y = S * (0.16 + st * 0.22 + k * 0.022); g.beginPath(); g.moveTo(S * 0.06, y); g.lineTo(S * 0.94, y); g.stroke(); }
    for (let i = 0; i < 12; i++) {
      const st = i % 2, x = S * (0.12 + (i >> 1) * 0.14 + st * 0.07), y = S * (0.16 + st * 0.22) + Math.floor(R() * 9) * S * 0.011;
      g.fillStyle = W(0.8); g.beginPath(); g.ellipse(x, y, S * 0.016, S * 0.011, -0.4, 0, 7); g.fill(); g.fillRect(x + S * 0.013, y - S * 0.065, S * 0.004, S * 0.065);
    }
    g.globalCompositeOperation = 'lighter';
    const gl = g.createLinearGradient(0, S * 0.5, 0, S * 0.75); gl.addColorStop(0, H(0, 100, 60, 0)); gl.addColorStop(1, H(0, 100, 60, 0.5));
    g.fillStyle = gl; g.fillRect(0, S * 0.5, S, S * 0.25);
    g.globalCompositeOperation = 'source-over';
  } else if (kind === 'rays') {
    g.translate(S * 0.5, S * 0.32);
    for (let i = 0; i < 24; i++) { g.rotate((Math.PI * 2) / 24); g.fillStyle = W(i % 2 ? 0.05 : 0.14); g.beginPath(); g.moveTo(0, 0); g.lineTo(S, -S * 0.07); g.lineTo(S, S * 0.07); g.fill(); }
    g.fillStyle = W(0.9); g.beginPath(); g.arc(0, 0, S * 0.08, 0, 7); g.fill();
  } else if (kind === 'castle') {
    g.fillStyle = 'rgba(8,14,10,.9)';
    g.beginPath(); g.moveTo(0, S * 0.66); g.lineTo(S * 0.18, S * 0.4); g.lineTo(S * 0.32, S * 0.52); g.lineTo(S * 0.5, S * 0.3); g.lineTo(S * 0.7, S * 0.5); g.lineTo(S * 0.85, S * 0.38); g.lineTo(S, S * 0.55); g.lineTo(S, S); g.lineTo(0, S); g.fill();
    g.fillStyle = H(60, 100, 65, 0.9);
    for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(S * (0.3 + R() * 0.4), S * (0.5 + R() * 0.12), S * 0.008, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) { g.strokeStyle = H(i * 50, 100, 60, 0.6); g.lineWidth = S * 0.006; g.beginPath(); g.moveTo(S * 0.5, S * 0.32); g.lineTo(S * (0.1 + i * 0.27), -S * 0.05); g.stroke(); }
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}
function wrap(g, text, maxW) {
  const out = [];
  let cur = '';
  for (const w of text.split(' ')) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; } }
  if (cur) out.push(cur);
  return out;
}
/** 곡 표지(캔버스 → data URL). text=false 면 그림만(LP 가운데 라벨용) */
export function drawCover(track, size = 360, { text = true } = {}) {
  const key = track.id + '|' + size + (text ? '' : '|art');
  if (coverCache.has(key)) return coverCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const hue = track.cover && track.cover.hue != null ? track.cover.hue : hashStr(track.id) % 360;
  const R = rngOf(hashStr(track.id));
  const bg = g.createLinearGradient(0, 0, size * 0.4, size);
  bg.addColorStop(0, `hsl(${hue},75%,46%)`);
  bg.addColorStop(0.55, `hsl(${hue + 35},70%,24%)`);
  bg.addColorStop(1, `hsl(${hue + 60},70%,9%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, size, size);
  const glow = g.createRadialGradient(size * 0.7, size * 0.2, 0, size * 0.7, size * 0.2, size * 0.75);
  glow.addColorStop(0, `hsla(${hue - 25},100%,72%,.5)`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  motif(g, (track.cover && track.cover.motif) || 'rays', size, R, hue);
  // 낡은 종이 결
  for (let i = 0; i < size * 1.4; i++) { g.fillStyle = `rgba(255,255,255,${R() * 0.035})`; g.fillRect(R() * size, R() * size, 1, 1); }
  if (!text) { const u = c.toDataURL('image/jpeg', 0.85); coverCache.set(key, u); return u; }
  const shade = g.createLinearGradient(0, size * 0.5, 0, size);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.72)');
  g.fillStyle = shade;
  g.fillRect(0, 0, size, size);
  const pad = size * 0.07;
  // 장르 띠
  g.font = `400 ${Math.round(size * 0.045)}px ${NUM}`;
  const gw = g.measureText(track.genre).width + size * 0.05;
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillRect(pad, pad, gw, size * 0.066);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(track.genre, pad + size * 0.025, pad + size * 0.035);
  // BPM 스티커
  g.save();
  g.translate(size - pad - size * 0.07, pad + size * 0.07);
  g.rotate(0.18);
  g.fillStyle = `hsl(${hue + 180},90%,62%)`;
  g.beginPath(); g.arc(0, 0, size * 0.075, 0, 7); g.fill();
  g.fillStyle = '#10131c';
  g.textAlign = 'center';
  g.font = `400 ${Math.round(size * 0.05)}px ${NUM}`;
  g.fillText(String(track.bpm), 0, -size * 0.008);
  g.font = `400 ${Math.round(size * 0.024)}px ${NUM}`;
  g.fillText('BPM', 0, size * 0.032);
  g.restore();
  // 제목
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  let fs = size * 0.12;
  g.font = `800 ${Math.round(fs)}px ${KR}`;
  let lines = wrap(g, track.title, size - pad * 2);
  if (lines.length > 1 || g.measureText(track.title).width > size - pad * 2) { fs = size * 0.095; g.font = `800 ${Math.round(fs)}px ${KR}`; lines = wrap(g, track.title, size - pad * 2).slice(0, 2); }
  let y = size - pad - size * 0.075 - (lines.length - 1) * fs * 1.1;
  g.fillStyle = '#fff';
  g.shadowColor = 'rgba(0,0,0,.4)';
  g.shadowBlur = size * 0.02;
  for (const l of lines) { g.fillText(l, pad, y); y += fs * 1.1; }
  g.shadowBlur = 0;
  g.font = `400 ${Math.round(size * 0.05)}px ${NUM}`;
  g.fillStyle = 'rgba(255,255,255,.82)';
  g.fillText(track.en.toUpperCase(), pad, size - pad);
  const url = c.toDataURL('image/jpeg', 0.88);
  coverCache.set(key, url);
  return url;
}

function fmtTime(sec) { const s = Math.round(sec); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/**
 * @param {HTMLElement} container
 * @param {object} o tracks, difficulty, chartInfo(track, d) → {stars,count}, best(track, d) → {grade,score}|null,
 *   preview(track) → stop 함수, onChange, onSettle, onSelect(track, diff), onDifficulty, onGesture, seed, storageKey, keyboard, persist
 */
export function createCrate(container, opts = {}) {
  if (!document.getElementById(CSS_ID)) { const st = document.createElement('style'); st.id = CSS_ID; st.textContent = CSS; document.head.appendChild(st); }
  const o = { difficulties: ['easy', 'normal', 'hard'], difficulty: 'normal', previewDelay: 520, previewSeconds: 11, keyboard: true, wheel: true, shuffle: true, storageKey: 'dj-crate', persist: true, ...opts };
  const seed = o.seed ?? ((typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 2 ** 32)) >>> 0);
  let items = o.tracks.slice();
  if (o.shuffle) {
    const R = rngOf(seed);
    for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  }
  const n = items.length;
  let start = o.startId ? Math.max(0, items.findIndex((s) => s.id === o.startId)) : Math.floor((n - 1) / 2);
  const firstKey = o.storageKey + ':first';
  if (o.shuffle && !o.startId && n > 1) {
    let last = null;
    try { last = localStorage.getItem(firstKey); } catch (e) {}
    if (items[start].id === last) { const k = start + 1 < n ? start + 1 : start - 1; [items[start], items[k]] = [items[k], items[start]]; }
    if (o.persist) try { localStorage.setItem(firstKey, items[start].id); } catch (e) {}
  }

  const root = el('div', 'cr-root');
  root.tabIndex = 0;
  if (matchMedia && matchMedia('(pointer: coarse)').matches) root.classList.add('is-touch');
  const stage = el('div', 'cr-stage');
  const row = el('div', 'cr-row');
  const crateBox = el('div', 'cr-crate', '<i class="cr-handle l"></i><i class="cr-handle r"></i>');
  const prev = el('button', 'cr-nav cr-prev', '‹'), next = el('button', 'cr-nav cr-next', '›');
  prev.type = next.type = 'button';
  prev.setAttribute('aria-label', '이전 레코드');
  next.setAttribute('aria-label', '다음 레코드');
  stage.append(row, crateBox, prev, next);
  const info = el('div', 'cr-info', `<div class="cr-name"></div><div class="cr-sub"></div><div class="cr-meta"></div><div class="cr-chips"></div>`);
  const flash = el('div', 'cr-flash');
  root.append(stage, info, flash);
  container.appendChild(root);
  const $ = (s) => root.querySelector(s);

  const nodes = items.map((s, i) => {
    const it = el('div', 'cr-item');
    it.dataset.i = i;
    it.innerHTML = `<div class="cr-sleeve"><div class="cr-vinyl"><div class="cr-face"><div class="cr-label"></div><div class="cr-shine"></div></div></div><div class="cr-back"></div><div class="cr-cover"></div><div class="cr-wear"></div><div class="cr-gloss"></div></div>`;
    row.appendChild(it);
    return it;
  });
  const paint = () => items.forEach((s, i) => {
    nodes[i].querySelector('.cr-cover').style.backgroundImage = `url(${drawCover(s)})`;
    nodes[i].querySelector('.cr-label').style.backgroundImage = `url(${drawCover(s, 160, { text: false })})`;
  });
  paint();
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { for (const s of items) coverCache.delete(s.id + '|360'); paint(); });

  const chips = o.difficulties.map((d) => {
    const b = el('button', 'cr-chip', `<b>${DIFF_LABEL[d] || d}</b><span class="cr-stars"></span><small></small><span class="cr-best"></span>`);
    b.type = 'button';
    b.dataset.d = d;
    b.addEventListener('click', (e) => { e.stopPropagation(); gesture(); if (enabled) api.setDifficulty(d); });
    $('.cr-chips').appendChild(b);
    return b;
  });

  let W = 240, pos = start, vel = 0, target = start, dragging = false, raf = 0, last = 0;
  let open = 0, liveIndex = -1, settledIndex = -1, enabled = true, difficulty = o.difficulty;
  let stopPrev = null, prevTimer = 0, playTimer = 0, gestured = false;

  function gesture() { if (!gestured) { gestured = true; if (o.onGesture) o.onGesture(); } }
  function measure() {
    const r = stage.getBoundingClientRect();
    const rw = root.getBoundingClientRect().width || 800;
    W = Math.round(Math.max(100, Math.min(340, Math.min(r.height * 0.62, rw * (rw < 640 ? 0.42 : 0.2)))));
    root.style.setProperty('--cr-w', W + 'px');
    layout();
  }
  function layout() {
    const center = Math.round(pos);
    for (let i = 0; i < n; i++) {
      const d = i - pos, ad = Math.abs(d), it = nodes[i];
      if (ad > 7.5) { if (it.style.visibility !== 'hidden') it.style.visibility = 'hidden'; continue; }
      it.style.visibility = '';
      const s = Math.max(-1, Math.min(1, d)), as = Math.abs(s), sign = d < 0 ? -1 : 1;
      const x = s * W * 0.8 + (d - s) * W * 0.27 + sign * as * open * W * 0.32 - (1 - as) * open * W * 0.22;
      const z = -as * W * 0.62 - Math.max(0, ad - 1) * W * 0.05 + (1 - as) * W * 0.06;
      const lift = (1 - as) * (0.04 + open * 0.16) * W;
      const y = W * 0.08 - lift + as * W * 0.06;
      const ry = -s * 58, rx = as * 6;
      it.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg)`;
      it.style.zIndex = String(1000 - Math.round(ad * 10));
      it.style.opacity = ad > 5 ? String(Math.max(0, 1 - (ad - 5) * 0.4)) : '1';
      it.style.setProperty('--slide', i === center ? (open * Math.max(0, 1 - ad * 2)).toFixed(3) : '0');
      it.classList.toggle('is-center', i === center && ad < 0.5);
    }
    if (center !== liveIndex && center >= 0 && center < n) { liveIndex = center; renderInfo(); if (o.onChange) o.onChange(items[center], center); }
  }
  function renderInfo() {
    const s = items[liveIndex];
    if (!s) return;
    $('.cr-name').textContent = s.title;
    $('.cr-sub').textContent = `${s.en} · ${s.composer}`;
    $('.cr-meta').innerHTML = `<span class="cr-eq"><s></s><s></s><s></s><s></s></span><span>${esc(s.genre)}</span><i></i><span>${s.bpm} BPM</span><i></i><span>${esc(s.key)}</span><i></i><span>${fmtTime(s.lengthSec)}</span><i></i><span>${esc(s.mood)}</span>`;
    root.style.setProperty('--cr-accent', `hsl(${s.cover.hue},90%,65%)`);
    chips.forEach((b) => {
      const d = b.dataset.d;
      b.classList.toggle('is-on', d === difficulty);
      const ci = o.chartInfo ? o.chartInfo(s, d) : null;
      const st = b.querySelector('.cr-stars'), sm = b.querySelector('small'), be = b.querySelector('.cr-best');
      if (ci) {
        const k = Math.max(1, Math.min(10, ci.stars | 0)), tot = k <= 5 ? 5 : 10;
        st.innerHTML = '★'.repeat(k) + `<em>${'★'.repeat(Math.max(0, tot - k))}</em>`;
        sm.textContent = `노트 ${ci.count}`;
      }
      const best = o.best ? o.best(s, d) : null;
      be.textContent = best ? `BEST ${best.grade} · ${best.score.toLocaleString()}` : '';
    });
  }
  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moving = false;
    if (!dragging) {
      const k = 110, c = 2 * Math.sqrt(k) * 0.92;
      vel += (-k * (pos - target) - c * vel) * dt;
      pos += vel * dt;
      if (Math.abs(pos - target) < 0.0015 && Math.abs(vel) < 0.02) { pos = target; vel = 0; } else moving = true;
    } else moving = true;
    const settled = !moving && !dragging;
    const want = settled ? 1 : 0, prevOpen = open;
    open += (want - open) * Math.min(1, dt * (want ? 7 : 14));
    if (Math.abs(open - want) < 0.002) open = want;
    if (open !== want) moving = true;
    layout();
    if (settled && settledIndex !== Math.round(pos)) onSettled();
    if (moving || prevOpen !== open) raf = requestAnimationFrame(frame);
  }
  function onSettled() { settledIndex = Math.round(pos); if (o.onSettle) o.onSettle(items[settledIndex], settledIndex); schedulePreview(); }
  function schedulePreview() {
    clearTimeout(prevTimer);
    if (!o.preview || !enabled) return;
    const i = settledIndex;
    prevTimer = setTimeout(() => { if (i === settledIndex && !dragging) startPreview(items[i]); }, o.previewDelay);
  }
  function startPreview(s) {
    stopPreview();
    try { stopPrev = o.preview(s) || null; } catch (e) { console.error(e); stopPrev = null; }
    if (!stopPrev) return;
    root.classList.add('is-playing');
    clearTimeout(playTimer);
    playTimer = setTimeout(() => root.classList.remove('is-playing'), o.previewSeconds * 1000);
  }
  function stopPreview() {
    clearTimeout(prevTimer); clearTimeout(playTimer);
    root.classList.remove('is-playing');
    if (stopPrev) { const f = stopPrev; stopPrev = null; try { f(); } catch (e) {} }
  }
  const clampI = (i) => Math.max(0, Math.min(n - 1, i));
  function moved() { if (settledIndex !== -1 && Math.round(target) !== settledIndex) { stopPreview(); settledIndex = -1; } }

  let down = null;
  stage.addEventListener('pointerdown', (e) => {
    gesture();
    if (!enabled || e.target.closest('.cr-nav') || (e.button != null && e.button > 0)) return;
    if (e.pointerType === 'touch') root.classList.add('is-touch');
    down = { id: e.pointerId, x: e.clientX, pos, samples: [{ t: performance.now(), x: e.clientX }], moved: false, target: e.target };
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
  });
  stage.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x;
    if (!down.moved && Math.abs(dx) > 6) { down.moved = true; dragging = true; root.classList.add('is-drag'); stopPreview(); settledIndex = -1; }
    if (!down.moved) return;
    let p = down.pos - dx / (W * 0.5);
    if (p < 0) p *= 0.35;
    if (p > n - 1) p = n - 1 + (p - n + 1) * 0.35;
    pos = p;
    down.samples.push({ t: performance.now(), x: e.clientX });
    if (down.samples.length > 6) down.samples.shift();
    kick();
  });
  const up = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    try { stage.releasePointerCapture(e.pointerId); } catch (err) {}
    if (!d.moved) {
      const it = d.target.closest && d.target.closest('.cr-item');
      if (it) { const i = Number(it.dataset.i); if (i === Math.round(pos)) api.select(); else api.goTo(i); }
      return;
    }
    dragging = false;
    root.classList.remove('is-drag');
    const s = d.samples, a = s[0], b = s[s.length - 1];
    const idle = performance.now() - b.t > 90;
    const vx = !idle && b.t - a.t > 5 ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0;
    api.fling(-vx / (W * 0.5));
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  prev.addEventListener('click', (e) => { e.stopPropagation(); gesture(); api.nudge(-1); });
  next.addEventListener('click', (e) => { e.stopPropagation(); gesture(); api.nudge(1); });
  let wheelAcc = 0, wheelT = 0;
  if (o.wheel) stage.addEventListener('wheel', (e) => {
    if (!enabled) return;
    e.preventDefault();
    const dlt = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const now = performance.now();
    if (now - wheelT > 300) wheelAcc = 0;
    wheelT = now;
    wheelAcc += dlt;
    while (Math.abs(wheelAcc) >= 100) { api.nudge(wheelAcc > 0 ? 1 : -1); wheelAcc -= Math.sign(wheelAcc) * 100; }
  }, { passive: false });
  const onKey = (e) => {
    if (!enabled || !root.isConnected || root.offsetParent === null || e.repeat && (e.key === 'Enter' || e.key === ' ')) return;
    const tg = e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable || (tg.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ') && !root.contains(tg)))) return;
    let used = true;
    if (e.key === 'ArrowLeft') api.nudge(-1);
    else if (e.key === 'ArrowRight') api.nudge(1);
    else if (e.key === 'Enter' || e.key === ' ') api.select();
    else if (e.key === 'ArrowUp') api.cycleDifficulty(-1);
    else if (e.key === 'ArrowDown') api.cycleDifficulty(1);
    else used = false;
    if (used) { gesture(); e.preventDefault(); }
  };
  if (o.keyboard) window.addEventListener('keydown', onKey);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
  if (ro) ro.observe(root); else window.addEventListener('resize', measure);

  const api = {
    el: root, seed,
    get tracks() { return items; },
    get index() { return Math.round(dragging ? pos : target); },
    get track() { return items[Math.round(target)]; },
    get position() { return pos; },
    get difficulty() { return difficulty; },
    nudge(d = 1) { if (!enabled) return; target = clampI(Math.round(target) + Math.sign(d) * Math.max(1, Math.abs(Math.round(d)))); moved(); kick(); },
    fling(v = 0) { if (!enabled) return; vel = Math.max(-30, Math.min(30, v)); target = clampI(Math.round(pos + vel * 0.26)); moved(); kick(); },
    goTo(i, { instant = false } = {}) { target = clampI(i); if (instant) { pos = target; vel = 0; } moved(); kick(); },
    goToId(id, o2) { const i = items.findIndex((s) => s.id === id); if (i >= 0) api.goTo(i, o2); },
    select() {
      if (!enabled) return;
      const i = Math.round(target);
      if (Math.abs(pos - i) > 0.02) api.goTo(i);
      const it = nodes[i];
      it.classList.remove('is-picked'); void it.offsetWidth; it.classList.add('is-picked');
      root.classList.remove('is-select'); void root.offsetWidth; root.classList.add('is-select');
      stopPreview();
      if (o.onSelect) o.onSelect(items[i], difficulty, i);
    },
    setDifficulty(d) { if (!o.difficulties.includes(d)) return; if (d !== difficulty) { difficulty = d; renderInfo(); if (o.onDifficulty) o.onDifficulty(d); } else renderInfo(); },
    cycleDifficulty(step = 1) { const L = o.difficulties; api.setDifficulty(L[(L.indexOf(difficulty) + step + L.length) % L.length]); },
    setEnabled(v) { enabled = !!v; root.classList.toggle('is-disabled', !enabled); if (!enabled) stopPreview(); else if (settledIndex >= 0) schedulePreview(); },
    refresh() { renderInfo(); measure(); },
    preview() { if (o.preview) startPreview(items[Math.round(target)]); },
    stopPreview,
    get playing() { return !!stopPrev; },
    destroy() { stopPreview(); cancelAnimationFrame(raf); if (o.keyboard) window.removeEventListener('keydown', onKey); if (ro) ro.disconnect(); root.remove(); },
  };
  measure();
  kick();
  return api;
}
