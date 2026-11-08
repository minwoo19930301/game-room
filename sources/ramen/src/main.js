import "./styles.css";
import { createCookingPreview } from "./preview.js";
const PREVIEW = new URLSearchParams(location.search).get("preview") === "1";
if (PREVIEW) document.body.classList.add("is-preview");
import {
  createGame,
  startDay,
  tick,
  togglePause,
  advance,
  setDifficulty,
  dayGoal,
  orderWait,
  potStage,
  TOOLS,
  TOOL_NAMES,
  DAYS,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  DEFAULT_DIFFICULTY,
} from "./engine.js";
import { draw, serveHint, WIDTH, HEIGHT, POT_POS, TOOL_POS, TRAY, TICKETS, SERVE_ZONE } from "./renderer.js";
import { createUi, createControls } from "./controls.js";
const params = new URLSearchParams(location.search);
const DEBUG = params.has("debug");
// 난이도는 이 브라우저에 기억해요. 미리보기는 저장하지 않아요. ?difficulty=easy 로 이번만 바꿀 수 있어요.
const DIFF_KEY = "ramen-difficulty";
function savedDifficulty() {
  const fromUrl = params.get("difficulty");
  if (DIFFICULTIES[fromUrl]) return fromUrl;
  if (PREVIEW) return DEFAULT_DIFFICULTY;
  try {
    const v = localStorage.getItem(DIFF_KEY);
    return DIFFICULTIES[v] ? v : DEFAULT_DIFFICULTY;
  } catch {
    return DEFAULT_DIFFICULTY;
  }
}
function saveDifficulty(id) {
  if (PREVIEW) return;
  try {
    localStorage.setItem(DIFF_KEY, id);
  } catch {}
}
const host = document.querySelector("#app");
host.innerHTML = `<div class="cabinet"><header class="topline"><strong>보글보글 라면가게</strong><div class="top-actions"><button id="sound" aria-pressed="false">소리 켜기</button><button id="pause" aria-label="일시정지">잠깐 쉬기</button><button id="help">요리법</button></div></header><div class="stage"><canvas id="game" width="1200" height="900" tabindex="0" aria-label="보글보글 라면가게. W 물, N 면, S 스프, E 달걀, G 파. 재료 선택 후 숫자 1부터 4로 냄비에 넣습니다. 다 익은 냄비는 쟁반으로 끌어 서빙하고, 키보드는 M과 냄비 번호를 누른 다음 Enter로 서빙합니다."></canvas><section class="menu" aria-label="게임 메뉴"><div class="menu-panel"></div></section><div class="load-status">주방을 준비하고 있어요…</div></div><p class="hint-line" aria-hidden="true"></p><p class="caption">재료를 냄비로 끌어 넣고, 다 익은 냄비는 그대로 끌어서 쟁반에! 터치는 재료 → 냄비, 냄비 → 쟁반 순서로 눌러도 돼요.</p><details class="manual"><summary>키보드 조작과 요리법 펼치기</summary><p><span class="key">W</span> 물 · <span class="key">N</span> 면 · <span class="key">S</span> 스프 · <span class="key">E</span> 달걀 · <span class="key">G</span> 파 · <span class="key">X</span> 설거지<br>도구를 고르고 <span class="key">1–4</span> 냄비에 넣어요. <span class="key">M</span> 장갑 → <span class="key">1–4</span> 냄비 들기 → <span class="key">Enter</span> 서빙. <span class="key">Esc</span> 들고 있는 것 내려놓기 · <span class="key">P</span> 일시정지 · 시작 화면에서 <span class="key">D</span> 난이도.<br>마우스·터치는 다 익은 냄비를 그대로 끌어 오른쪽 쟁반(또는 주문표)에 놓으면 서빙돼요. 냄비를 한 번 누르고 쟁반을 눌러도 돼요.<br>끓기 시작하면 토핑을 넣고, 익힘 막대의 두 초록 선 사이에서 서빙하면 완벽해요. 주문과 토핑이 같아야 해요. 탄 냄비는 수세미로 교체해요.</p><div class="access-controls" aria-label="접근성 조리 도구">${TOOLS.map((t) => `<button data-tool="${t}">${TOOL_NAMES[t]}</button>`).join("")}</div><div class="access-controls" aria-label="접근성 냄비 조작">${[1, 2, 3, 4].map((n) => `<button data-pot="${n - 1}">${n}번 냄비</button>`).join("")}<button id="accessible-serve">쟁반에 서빙</button><button id="restart">처음부터</button></div></details><p class="sr-only" id="announcer" aria-live="polite"></p></div>`;
const canvas = host.querySelector("#game"),
  ctx = canvas.getContext("2d"),
  menu = host.querySelector(".menu"),
  panel = host.querySelector(".menu-panel"),
  loadStatus = host.querySelector(".load-status"),
  hintLine = host.querySelector(".hint-line");
const g = createGame({ difficulty: savedDifficulty() });
const preview = PREVIEW ? createCookingPreview(g) : null;
if (PREVIEW) { canvas.tabIndex = -1; canvas.setAttribute("aria-hidden", "true"); }
const ui = createUi({
  preview: PREVIEW,
  reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const controls = createControls(g, ui);
const abort = new AbortController();
// 세로 휴대폰: 무대가 화면 폭의 작은 그림이 되므로 알림을 무대 아래 큰 글씨 줄로 보여 줘요 (styles.css 와 같은 조건).
const PORTRAIT = matchMedia("(orientation: portrait) and (max-width: 700px)");
const listen = (el, name, fn, options = {}) =>
  el.addEventListener(name, (event) => {
    if (PREVIEW && /^(pointer|key|click|lostpointer)/.test(name)) return;
    fn(event);
  }, { ...options, signal: abort.signal });
let last = performance.now(),
  frame = 0,
  loaded = false,
  background = null,
  lastPhase = "",
  helpOpen = false,
  audio = null,
  sound = false,
  suspended = false,
  lastEvent = null,
  disposed = false,
  fontsLoaded = false,
  previewReady = false;
const image = new Image();
image.src = "./art/noodle-kitchen.png";
image.onload = () => {
  background = image;
  loaded = true;
  loadStatus.hidden = true;
  renderMenu(true);
};
image.onerror = () => {
  loadStatus.textContent =
    "주방 그림을 불러오지 못했어요. 페이지를 새로고침해 주세요.";
};
function beep(type) {
  if (PREVIEW || !sound) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    const o = audio.createOscillator(),
      gain = audio.createGain();
    o.connect(gain);
    gain.connect(audio.destination);
    o.type = type === "error" ? "triangle" : "sine";
    o.frequency.setValueAtTime(
      type === "serve"
        ? 660
        : type === "error"
          ? 160
          : type === "water"
            ? 340
            : 480,
      audio.currentTime,
    );
    o.frequency.exponentialRampToValueAtTime(
      type === "serve" ? 990 : 240,
      audio.currentTime + 0.13,
    );
    gain.gain.setValueAtTime(0.055, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2);
    o.start();
    o.stop(audio.currentTime + 0.22);
  } catch {
    sound = false;
  }
}
function feedback() {
  const ev = g.events.at(-1);
  if (ev === lastEvent) return;
  lastEvent = ev;
  if (!ev) return;
  host.querySelector("#announcer").textContent = ev.message;
  beep(ev.type === "ingredient" ? ev.tool : ev.type);
  if (ev.type === "ingredient") {
    if (ev.tool === "water") ui.pour = { pot: ev.pot, start: g.clock };
    else ui.drop = { pot: ev.pot, tool: ev.tool, start: g.clock };
  }
}
// 한 번에 한 손가락(포인터)만 따라가요. 두 번째 손가락은 무시합니다.
let activePointer = null;
function cancelDrag() {
  controls.reset();
  activePointer = null;
  canvas.classList.remove("dragging");
}
// 화면 좌표 → 무대 좌표. 끌다가 무대 밖으로 나가도 무대 끝에 붙여요 (쟁반은 오른쪽 아래 구석이에요).
function point(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.min(WIDTH, Math.max(0, ((e.clientX - r.left) * WIDTH) / r.width)),
    y: Math.min(HEIGHT, Math.max(0, ((e.clientY - r.top) * HEIGHT) / r.height)),
  };
}
// 탭으로 봐 주는 흔들림을 화면 픽셀로 정해요: 손가락 10px, 마우스·펜 6px.
// 휴대폰처럼 무대가 작게 보이면 무대 px 로는 훨씬 커져요 (390px 폭 세로 화면에서 약 32 무대 px).
function slopFor(e) {
  const r = canvas.getBoundingClientRect();
  return ((e.pointerType === "touch" ? 10 : 6) * WIDTH) / (r.width || WIDTH);
}
// 무대가 화면에 작게 보일수록 안내 글씨를 키워요 (16 무대 px 글씨가 화면에서 11.5px 이상이 되게, 최대 1.6배).
function measure() {
  if (PREVIEW) return;
  const w = canvas.getBoundingClientRect().width || WIDTH;
  ui.textScale = Math.min(1.6, Math.max(1, 11.5 / ((16 * w) / WIDTH)));
  ui.domHints = PORTRAIT.matches;
}
const resizeObserver = new ResizeObserver(measure);
resizeObserver.observe(canvas);
listen(PORTRAIT, "change", measure);
measure();
// 세로 휴대폰의 무대 아래 안내 줄: 끄는 중이면 놓을 곳, 아니면 마지막 알림, 할 말이 없으면 가로 화면 권유.
let hintKey = "";
function updateHintLine() {
  if (!ui.domHints) return;
  const held = ui.heldPot;
  const h = held !== null ? serveHint(g, held) : null;
  const toast = ui.toast?.time > 0 ? ui.toast.message : null;
  let text = "휴대폰을 가로로 돌리면 주방이 더 크게 보여요.",
    kind = "idle";
  if (g.phase === "play") {
    if (h && (ui.carryMode === "drag" || !toast)) {
      text = h.text;
      kind = h.ok || h.burnt ? "ok" : "warn";
    } else if (toast) {
      text = toast;
      kind = "toast";
    }
  }
  const key = kind + text;
  if (key === hintKey) return;
  hintKey = key;
  hintLine.textContent = text;
  hintLine.dataset.kind = kind;
}
listen(canvas, "pointerdown", (e) => {
  if (g.phase !== "play" || activePointer !== null) return;
  e.preventDefault();
  canvas.focus({ preventScroll: true });
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
  activePointer = e.pointerId;
  const p = point(e);
  controls.down(p.x, p.y, slopFor(e));
  canvas.classList.add("dragging");
  feedback();
});
listen(canvas, "pointermove", (e) => {
  if (activePointer !== null && e.pointerId !== activePointer) return;
  const p = point(e);
  controls.move(p.x, p.y);
});
listen(canvas, "pointerup", (e) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  const p = point(e);
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {}
  canvas.classList.remove("dragging");
  controls.up(p.x, p.y);
  feedback();
});
listen(canvas, "pointercancel", (e) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  controls.cancel();
  canvas.classList.remove("dragging");
});
listen(canvas, "lostpointercapture", (e) => {
  // pointerup 없이 캡처를 잃은 경우(브라우저 제스처 등)만 정리
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  controls.cancel();
  canvas.classList.remove("dragging");
});
listen(canvas, "pointerleave", () => {
  ui.hover = null;
  if (activePointer === null && ui.carryMode !== "drag") ui.pointer = null;
});
listen(document, "keydown", (e) => {
  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return;
  if (e.target instanceof HTMLButtonElement && ["Enter", " "].includes(e.key))
    return;
  const key = e.key.toLowerCase();
  if (key === "p") {
    e.preventDefault();
    pause();
    return;
  }
  if (key === "escape") {
    e.preventDefault();
    if (helpOpen) {
      closeHelp();
    } else cancelDrag();
    return;
  }
  if (key === "d" && !helpOpen && canChangeDifficulty()) {
    e.preventDefault();
    const i = DIFFICULTY_ORDER.indexOf(g.difficulty);
    chooseDifficulty(DIFFICULTY_ORDER[(i + 1) % DIFFICULTY_ORDER.length]);
    return;
  }
  if (g.phase !== "play") return;
  if (activePointer !== null) return;
  if (controls.key(key)) {
    e.preventDefault();
    feedback();
  }
});
const canChangeDifficulty = () => ["title", "failed", "won"].includes(g.phase);
function chooseDifficulty(id) {
  if (!setDifficulty(g, id)) return;
  saveDifficulty(id);
  renderMenu(true);
  host.querySelector("#announcer").textContent =
    `난이도 ${DIFFICULTIES[id].name}`;
  menu.querySelector(`[data-difficulty="${id}"]`)?.focus({ preventScroll: true });
}
function pause() {
  if (PREVIEW) return;
  cancelDrag();
  if (helpOpen) {
    closeHelp();
    return;
  }
  togglePause(g);
  renderMenu(true);
}
listen(host.querySelector("#pause"), "click", pause);
listen(host.querySelector("#sound"), "click", () => {
  sound = !sound;
  host.querySelector("#sound").textContent = sound ? "소리 끄기" : "소리 켜기";
  host.querySelector("#sound").setAttribute("aria-pressed", String(sound));
  beep("ingredient");
});
listen(host.querySelector("#help"), "click", () => {
  cancelDrag();
  if (g.phase === "play") {
    togglePause(g);
    suspended = true;
  } else suspended = false;
  helpOpen = true;
  renderMenu(true);
});
function closeHelp() {
  helpOpen = false;
  if (suspended && g.phase === "paused") togglePause(g);
  suspended = false;
  renderMenu(true);
}
for (const button of host.querySelectorAll("[data-tool]"))
  listen(button, "click", () => controls.chooseTool(button.dataset.tool));
for (const button of host.querySelectorAll("[data-pot]"))
  listen(button, "click", () => {
    controls.pot(Number(button.dataset.pot));
    feedback();
  });
listen(host.querySelector("#accessible-serve"), "click", () => {
  controls.serve();
  feedback();
});
listen(host.querySelector("#restart"), "click", () => {
  cancelDrag();
  controls.clearEffects();
  g.phase = "title";
  renderMenu(true);
});
listen(menu, "click", (e) => {
  const diff = e.target.closest("button")?.dataset.difficulty;
  if (diff) {
    chooseDifficulty(diff);
    return;
  }
  const action = e.target.closest("button")?.dataset.action;
  if (!action) return;
  cancelDrag();
  if (action === "start" || action === "practice")
    startDay(g, 1, action === "practice");
  if (action === "resume") togglePause(g);
  if (action === "next") advance(g);
  if (action === "retry") startDay(g, g.day, g.practice);
  if (action === "title") {
    g.phase = "title";
  }
  // 새 영업일·처음 화면: startDay 가 시계를 0으로 되돌리므로 지난 날의 동전·흔들림·알림을 지워요.
  if (["start", "practice", "next", "retry", "title"].includes(action))
    controls.clearEffects();
  if (action === "help-close") closeHelp();
  renderMenu(true);
  feedback();
  if (g.phase === "play") canvas.focus({ preventScroll: true });
});
// 난이도 고르기: 시작·실패·완주 화면에서만 (영업 중에는 잠겨요)
function difficultyPicker() {
  const r = g.rules;
  const goals = [1, 2, 3]
    .map((d) => dayGoal(g, d).toLocaleString("ko-KR"))
    .join(" · ");
  const pills = DIFFICULTY_ORDER.map((id, i) => {
    const d = DIFFICULTIES[id],
      on = id === g.difficulty;
    const heat = [0, 1, 2]
      .map((k) => `<span class="${k <= i ? "lit" : ""}"></span>`)
      .join("");
    return `<button type="button" role="radio" aria-checked="${on}" data-difficulty="${id}" class="${on ? "on" : ""}" tabindex="${on ? 0 : -1}"><b>${d.name}</b><i aria-hidden="true">${heat}</i></button>`;
  }).join("");
  return `<div class="difficulty" role="radiogroup" aria-label="난이도">${pills}</div><p class="difficulty-note"><strong>${r.blurb}</strong><br><span class="nb">목표 ${goals}원</span> · <span class="nb">손님 ${Math.round(DAYS[0].orderWait * r.patience)}초 기다림</span> · <span class="nb">완벽 구간 ${r.perfectFrom}–${r.perfectTo}초</span> · <span class="nb"><span class="key">D</span> 바꾸기</span></p>`;
}
listen(menu, "keydown", (e) => {
  const id = e.target.closest?.("[data-difficulty]")?.dataset.difficulty;
  if (!id || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
    return;
  e.preventDefault();
  const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
  const i = DIFFICULTY_ORDER.indexOf(id);
  chooseDifficulty(DIFFICULTY_ORDER[(i + step + 3) % 3]);
});
function renderMenu(force = false) {
  if (PREVIEW) { menu.hidden = true; return; }
  const key = helpOpen ? "help" : g.phase;
  if (!force && key === lastPhase) return;
  lastPhase = key;
  menu.hidden = key === "play";
  if (menu.hidden) return;
  let title = "",
    body = "",
    eyebrow = "",
    buttons = "";
  const button = (label, action, secondary = false) =>
    `<button data-action="${action}" class="${secondary ? "secondary" : ""}" ${!loaded && ["start", "practice"].includes(action) ? "disabled" : ""}>${label}</button>`;
  const r = g.rules;
  if (key === "title") {
    eyebrow = "냄비 네 개, 정성은 가득!";
    title = "보글보글 <br>라면가게";
    body =
      "<p class=\"flavor\">뜨끈한 냄비를 들고 찾아온<br>작은 가게의 바쁜 영업 이야기</p>" +
      difficultyPicker();
    buttons =
      button("가게 열기", "start") + button("느긋한 연습", "practice", true);
  } else if (key === "help") {
    eyebrow = `우리 가게 비밀 레시피 · ${r.name}`;
    title = "맛있는 한 냄비";
    body = `<ol><li>주전자를 냄비로 끌어 물을 붓고 면과 스프를 넣어요.</li><li>${r.boil}초 후 보글보글! 주문표를 보고 달걀·파를 넣어요.</li><li>익힘 막대가 초록 구간(면 넣고 ${r.perfectFrom}–${r.perfectTo}초)일 때 냄비를 그대로 끌어 쟁반에! 냄비 → 쟁반 순서로 눌러도 돼요.</li><li>토핑이 맞는 손님께 자동 서빙. 완벽한 라면은 연속 팁!</li><li>탄 냄비는 수세미로 교체. 여분 냄비는 하루 ${r.spares}개예요.</li></ol>`;
    buttons = button("알겠어요!", "help-close");
  } else if (key === "paused") {
    eyebrow = "불도, 손님도 잠깐 기다려요";
    title = "잠깐 쉬는 시간";
    body = "<p>준비되면 다시 이어서 요리해요.</p>";
    buttons =
      button("계속 끓이기", "resume") + button("처음 화면", "title", true);
  } else if (key === "day-clear") {
    eyebrow = `${g.day}일차 영업 종료`;
    title = "오늘도 잘 먹었습니다!";
    body = `<p>${g.served}그릇 · 매출 ${g.earned.toLocaleString("ko-KR")}원<br>다음 날 목표 ${dayGoal(g, g.day + 1).toLocaleString("ko-KR")}원. 더 다양한 주문이 기다려요.</p>`;
    buttons = button("다음 날 가게 열기", "next");
  } else if (key === "won") {
    eyebrow = "별 셋! 우리 동네 소문난 맛집";
    title = "사장님, 최고!";
    body =
      `<p>3일 영업을 모두 마쳤어요 (${r.name}).<br>누적 매출 ${g.total.toLocaleString("ko-KR")}원</p>` +
      difficultyPicker();
    buttons =
      button("다시 영업하기", "start") + button("연습하기", "practice", true);
  } else {
    eyebrow = `${g.day}일차 영업 종료`;
    title = "내일은 더 맛있게!";
    body =
      `<p>${g.speech}<br>${g.served}그릇 · 매출 ${g.earned.toLocaleString("ko-KR")}원</p>` +
      difficultyPicker();
    buttons =
      button("이 날 다시 도전", "retry") + button("연습하기", "practice", true);
  }
  panel.innerHTML = `<p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${body}<div class="menu-buttons">${buttons}</div>`;
}
listen(document, "visibilitychange", () => {
  if (!PREVIEW && document.hidden && g.phase === "play") {
    cancelDrag();
    togglePause(g);
    renderMenu(true);
  }
});
listen(window, "blur", () => {
  if (!PREVIEW && g.phase === "play") {
    cancelDrag();
    togglePause(g);
    renderMenu(true);
  }
});
listen(window, "pagehide", (e) => {
  if (e.persisted) {
    if (!PREVIEW && g.phase === "play") togglePause(g);
    cancelDrag();
  } else dispose();
});
listen(window, "pageshow", () => {
  last = performance.now();
  renderMenu(true);
});
function loop(now) {
  if (disposed) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (PREVIEW) { if (loaded) preview.step(dt); } else tick(g, dt);
  controls.frame(dt);
  feedback();
  draw(ctx, g, ui, background);
  updateHintLine();
  if (PREVIEW && loaded && fontsLoaded && !previewReady) {
    previewReady = true;
    document.documentElement.dataset.previewReady = "true"; window.parent.postMessage({ type: "game-preview-ready" }, location.origin);
  }
  renderMenu();
  frame = requestAnimationFrame(loop);
}
function dispose() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frame);
  abort.abort();
  resizeObserver.disconnect();
  cancelDrag();
  image.onload = null;
  image.onerror = null;
  audio?.close().catch(() => {});
}
if (import.meta.hot) import.meta.hot.dispose(dispose);
// 검증용 창구: 상태 읽기·무대 좌표 변환. 시간 건너뛰기는 ?debug 에서만.
window.__ramen = {
  get state() {
    return {
      phase: g.phase,
      difficulty: g.difficulty,
      day: g.day,
      time: Math.round(g.time * 10) / 10,
      earned: g.earned,
      goal: dayGoal(g),
      total: g.total,
      served: g.served,
      missed: g.missed,
      spares: g.spares,
      practice: g.practice,
      selection: g.selection,
      armed: ui.armed?.tool ?? null,
      held: ui.heldPot,
      carryMode: ui.carryMode,
      toast: ui.toast?.time > 0 ? ui.toast.message : null,
      fx: ui.fx.map((f) => f.kind),
      pour: !!ui.pour,
      textScale: Math.round(ui.textScale * 100) / 100,
      hintLine: ui.domHints ? hintLine.textContent : null,
      speech: g.speech,
      orderWait: orderWait(g),
      pots: g.pots.map((p) => ({
        stage: potStage(p),
        water: p.water,
        noodle: p.noodle,
        spice: p.spice,
        egg: p.egg,
        green: p.green,
        noodleAge: Math.round(p.noodleAge * 10) / 10,
      })),
      orders: g.orders.map((o) => ({
        id: o.id,
        recipe: o.recipe.id,
        patience: Math.round(o.patience),
      })),
    };
  },
  layout: { WIDTH, HEIGHT, POT_POS, TOOL_POS, TRAY, TICKETS, SERVE_ZONE },
  toClient(x, y) {
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (x * r.width) / WIDTH, y: r.top + (y * r.height) / HEIGHT };
  },
  setDifficulty: (id) => (canChangeDifficulty() ? (chooseDifficulty(id), g.difficulty === id) : false),
  skip(seconds) {
    if (!DEBUG) return "skip 은 ?debug 에서만 써요";
    tick(g, seconds);
    return g.phase;
  },
};
renderMenu(true);
document.fonts.ready.then(() => {
  fontsLoaded = true;
  if (!disposed) draw(ctx, g, ui, background);
});
frame = requestAnimationFrame(loop);
