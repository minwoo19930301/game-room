// 실제 헤드리스 크롬에서 마우스·터치·키보드로 라면을 끓여 쟁반에 옮기는 검증 스크립트입니다.
// 게임 상태를 바꾸지 않고 CDP 입력 이벤트만 보냅니다. 결과는 화면 아래 알림(#announcer)과 HUD 로 읽습니다.
//
// 사용: node scripts/browser-serve.mjs <url> [mouse,touch,tap,keyboard,easyday,drift,edge,scrub,spice,nextday,retry,portrait,coin|all] [스크린샷 접두사]
//   예: node scripts/browser-serve.mjs "http://127.0.0.1:3620/ramen/" all /tmp/ramen-serve
// 환경 변수: CHROME (크롬 실행 파일 경로)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [, , url, which = "all", shotPrefix = ""] = process.argv;
if (!url) {
  console.error("사용: node scripts/browser-serve.mjs <url> [mouse,touch,tap,keyboard,easyday|all] [스크린샷 접두사]");
  process.exit(2);
}
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 냄비·도구·쟁반의 1200×900 무대 좌표 (renderer.js 와 같은 값)
const P = {
  water: [711, 636], noodle: [197, 243], spice: [423, 243], egg: [197, 365], green: [423, 365],
  mitt: [786, 797], wash: [648, 805], pots: [[208, 579], [478, 579], [208, 748], [478, 748]], tray: [1030, 755],
};

// 동시에 여는 크롬마다 서로 다른 디버깅 포트를 씁니다 (무작위로 고르면 가끔 겹쳐요).
const PORT_BASE = 9900 + Math.floor(Math.random() * 18) * 5;
let sessions = 0;
async function session({ touch = false, width = 1400, height = 1000 } = {}) {
  const port = PORT_BASE + (sessions++ % 5);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "ramen-qa-"));
  const proc = spawn(CHROME, ["--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`,
    `--window-size=${width},${height}`, `--user-data-dir=${prof}`, "about:blank"], { stdio: "ignore" });
  let list = null;
  for (let i = 0; i < 80 && !list; i++) {
    await sleep(200);
    try { list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()); } catch {}
  }
  if (!list) throw new Error("크롬을 띄우지 못했습니다");
  const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m.error); pending.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
  await send("Runtime.enable");
  await send("Page.enable");
  if (touch) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  }
  await send("Page.navigate", { url });
  for (let i = 0; i < 60; i++) {
    await sleep(150);
    if (await evaluate("!!document.querySelector('[data-action=practice]') && !document.querySelector('[data-action=practice]').disabled")) break;
  }
  const rect = await evaluate("(()=>{const r=document.querySelector('#game').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()");
  const at = ([x, y]) => ({ x: rect.x + (x * rect.w) / 1200, y: rect.y + (y * rect.h) / 900 });
  async function press(type, p) {
    if (touch) {
      await send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: p.x, y: p.y, id: 1 }] });
    } else {
      await send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    }
  }
  // 누른 채로 여러 번 나눠 움직이는 실제 드래그
  async function drag(from, to, steps = 14) {
    const a = at(from), b = at(to);
    await press(touch ? "touchStart" : "mousePressed", a);
    for (let i = 1; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      if (touch) await press("touchMove", p);
      else await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "left", buttons: 1 });
      await sleep(16);
    }
    await sleep(30);
    await press(touch ? "touchEnd" : "mouseReleased", b);
    await sleep(120);
  }
  async function tap(pt) {
    const a = at(pt);
    await press(touch ? "touchStart" : "mousePressed", a);
    await sleep(60);
    await press(touch ? "touchEnd" : "mouseReleased", a);
    await sleep(140);
  }
  // 손가락이 화면에서 (dx, dy) CSS px 만큼 흔들린 탭
  async function tapDrift(pt, dx = 5, dy = -2) {
    const a = at(pt), b = { x: a.x + dx, y: a.y + dy };
    await press(touch ? "touchStart" : "mousePressed", a);
    await sleep(30);
    if (touch) await press("touchMove", { x: a.x + dx / 2, y: a.y + dy / 2 });
    else await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a.x + dx / 2, y: a.y + dy / 2, button: "left", buttons: 1 });
    await sleep(20);
    if (touch) await press("touchMove", b);
    else await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: b.x, y: b.y, button: "left", buttons: 1 });
    await sleep(30);
    await press(touch ? "touchEnd" : "mouseReleased", b);
    await sleep(140);
  }
  // 누른 채 끌고 멈춤 (떼지 않음): 끄는 중 화면을 찍을 때
  async function hold(from, to, steps = 14) {
    const a = at(from), b = at(to);
    await press(touch ? "touchStart" : "mousePressed", a);
    for (let i = 1; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      if (touch) await press("touchMove", p);
      else await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "left", buttons: 1 });
      await sleep(16);
    }
    await sleep(200);
  }
  async function release(to) {
    await press(touch ? "touchEnd" : "mouseReleased", at(to));
    await sleep(150);
  }
  async function key(k) {
    const code = /^[0-9]$/.test(k) ? `Digit${k}` : k === "Enter" ? "Enter" : `Key${k.toUpperCase()}`;
    const keyCode = k === "Enter" ? 13 : k.toUpperCase().charCodeAt(0);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: keyCode });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: keyCode });
    await sleep(90);
  }
  // 메뉴 버튼은 검증 대상이 아니므로 DOM click 으로 누릅니다 (작은 화면에서 잘려도 진행).
  async function clickButton(selector) {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await sleep(250);
  }
  // 실제 포인터로 버튼 누르기 (난이도 고르기 검증용)
  async function clickReal(selector) {
    const b = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await press(touch ? "touchStart" : "mousePressed", b);
    await sleep(50);
    await press(touch ? "touchEnd" : "mouseReleased", b);
    await sleep(250);
  }
  async function reload() {
    await send("Page.reload", {});
    for (let i = 0; i < 60; i++) {
      await sleep(150);
      if (await evaluate("!!window.__ramen && !document.querySelector('[data-action=practice]')?.disabled")) break;
    }
  }
  async function shot(name) {
    if (!shotPrefix) return;
    const s = await send("Page.captureScreenshot", { format: "png" });
    fs.mkdirSync(path.dirname(path.resolve(shotPrefix)), { recursive: true });
    fs.writeFileSync(`${shotPrefix}-${name}.png`, Buffer.from(s.data, "base64"));
  }
  const announce = () => evaluate("document.querySelector('#announcer').textContent");
  // 크롬이 완전히 끝난 뒤 임시 프로필을 지워요. 정리 실패가 검증 결과를 망치지 않게 예외는 삼킵니다.
  const close = async () => {
    ws.close();
    const exited = new Promise((r) => proc.once("exit", r));
    try { proc.kill("SIGKILL"); } catch {}
    await Promise.race([exited, sleep(2000)]);
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  const state = () => evaluate("__ramen.state");
  return { drag, tap, tapDrift, hold, release, key, clickButton, clickReal, reload, shot, announce, evaluate, state, errors, close };
}

async function cookFirstPot(s, how) {
  if (how === "keyboard") {
    for (const k of ["w", "1", "n", "1", "s", "1"]) await s.key(k);
  } else {
    await s.drag(P.water, P.pots[0]);
    await s.drag(P.noodle, P.pots[0]);
    await s.drag(P.spice, P.pots[0]);
  }
  // 기본 라면 주문(주문 1)에 맞춰 면이 익을 때까지 실제 시간으로 기다립니다.
  await sleep(8200);
}

// 주문을 보고 마우스·터치 드래그만으로 목표를 채울 때까지 요리해요 (상태는 읽기만).
async function playUntilClear(s, limitMs = 120000) {
  const RECIPE = { classic: {}, egg: { egg: true }, green: { green: true }, special: { egg: true, green: true } };
  const started = Date.now(), assigned = new Map();
  let drags = 0;
  while (Date.now() - started < limitMs) {
    const st = await s.state();
    if (st.phase !== "play") break;
    for (const [pot, id] of assigned) if (!st.orders.some((o) => o.id === id)) assigned.delete(pot);
    for (const o of st.orders) {
      if ([...assigned.values()].includes(o.id)) continue;
      const free = [0, 1, 2, 3].find((i) => !assigned.has(i) && st.pots[i].stage === "empty");
      if (free !== undefined) assigned.set(free, o.id);
    }
    let acted = false;
    for (const [pot, id] of assigned) {
      const p = st.pots[pot], o = st.orders.find((x) => x.id === id), want = RECIPE[o.recipe];
      if (p.stage === "ready" && p.egg === !!want.egg && p.green === !!want.green) {
        await s.drag(P.pots[pot], P.tray);
      } else {
        const base = ["water", "noodle", "spice"].find((t) => !p[t]);
        const boiling = !["empty", "dry", "heating"].includes(p.stage);
        const top = boiling && ["egg", "green"].find((t) => want[t] && !p[t]);
        if (base) await s.drag(P[base], P.pots[pot]);
        else if (top) await s.drag(P[top], P.pots[pot]);
        else continue;
      }
      drags++;
      acted = true;
      break;
    }
    if (!acted) await sleep(250);
  }
  return { drags, seconds: Math.round((Date.now() - started) / 1000) };
}

const scenarios = {
  // 다 익은 냄비를 바로 쟁반으로 끌기 (마우스)
  async mouse() {
    const s = await session();
    await s.clickButton("[data-action=practice]");
    await cookFirstPot(s, "mouse");
    await s.shot("mouse-ready");
    await s.drag(P.pots[0], P.tray);
    await s.shot("mouse-after");
    const r = { scenario: "mouse drag pot → tray", announce: await s.announce(), errors: s.errors };
    await s.close();
    return r;
  },
  // 같은 흐름을 터치로 (가로 휴대폰 크기)
  async touch() {
    const s = await session({ touch: true, width: 844, height: 390 });
    await s.clickButton("[data-action=practice]");
    await cookFirstPot(s, "touch");
    await s.drag(P.pots[0], P.tray);
    await s.shot("touch-after");
    const r = { scenario: "touch drag pot → tray", announce: await s.announce(), errors: s.errors };
    await s.close();
    return r;
  },
  // 냄비 탭 → 쟁반 탭 (터치)
  async tap() {
    const s = await session({ touch: true, width: 844, height: 390 });
    await s.clickButton("[data-action=practice]");
    await cookFirstPot(s, "touch");
    await s.tap(P.pots[0]);
    await s.shot("tap-lifted");
    await s.tap(P.tray);
    const r = { scenario: "touch tap pot → tap tray", announce: await s.announce(), errors: s.errors };
    await s.close();
    return r;
  },
  // 쉬움을 실제 클릭으로 고르고, 마우스 드래그만으로 1일차 영업을 끝까지(목표 달성) 한 뒤 새로고침해 난이도 기억 확인
  async easyday() {
    const s = await session();
    await s.clickReal("[data-difficulty=easy]");
    const picked = await s.evaluate("__ramen.state.difficulty");
    await s.shot("easyday-title");
    await s.clickReal("[data-action=start]");
    const { drags, seconds } = await playUntilClear(s);
    const end = await s.state();
    await s.shot("easyday-clear");
    await s.reload();
    const remembered = await s.evaluate("__ramen.state.difficulty");
    const r = { scenario: "easy day 1 by mouse drags", picked, phase: end.phase, earned: end.earned, goal: end.goal, served: end.served, missed: end.missed, drags, seconds, rememberedAfterReload: remembered, errors: s.errors };
    await s.close();
    return r;
  },
  // 키보드만: W 1 N 1 S 1 → M 1 Enter
  async keyboard() {
    const s = await session();
    await s.clickButton("[data-action=practice]");
    await cookFirstPot(s, "keyboard");
    for (const k of ["m", "1", "Enter"]) await s.key(k);
    const r = { scenario: "keyboard M 1 Enter", announce: await s.announce(), errors: s.errors };
    await s.close();
    return r;
  },
  // 세로 휴대폰(390×844) 터치: 손가락이 5px 흔들린 탭으로 도구 고르기 → 냄비, 냄비 들기 → 쟁반
  async drift() {
    const s = await session({ touch: true, width: 390, height: 844 });
    await s.clickButton("[data-action=practice]");
    await s.tapDrift(P.water);
    const armed = (await s.state()).armed;
    await s.tapDrift(P.pots[0], -4, 4);
    await s.tapDrift(P.noodle);
    await s.tapDrift(P.pots[0]);
    await s.tapDrift(P.spice, 5, 3);
    await s.tapDrift(P.pots[0], 3, -5);
    await sleep(8200);
    await s.tapDrift(P.pots[0]);
    const lifted = await s.state();
    await s.shot("drift-lifted");
    await s.tapDrift(P.tray, -5, 2);
    const end = await s.state();
    await s.shot("drift-served");
    const r = { scenario: "touch 390x844 taps with 5px drift", armedAfterToolTap: armed, held: lifted.held, carryMode: lifted.carryMode, hintLine: lifted.hintLine, served: end.served, earned: end.earned, errors: s.errors };
    await s.close();
    return r;
  },
  // 1280×720 마우스: 쟁반 쪽으로 빠르게 끌다 무대 오른쪽 끝을 넘겨 놓기
  async edge() {
    const s = await session({ width: 1280, height: 720 });
    await s.clickButton("[data-action=practice]");
    await cookFirstPot(s, "mouse");
    await s.hold(P.pots[0], [1235, 800], 8);
    await s.shot("edge-holding");
    await s.release([1235, 800]);
    const end = await s.state();
    await s.shot("edge-after");
    const r = { scenario: "mouse drag overshooting stage edge", served: end.served, earned: end.earned, announce: await s.announce(), errors: s.errors };
    await s.close();
    return r;
  },
  // 가로 휴대폰 터치: 다 익은 냄비 4를 쟁반 길목의 수세미에 놓기 → 버려지지 않아야 해요
  async scrub() {
    const s = await session({ touch: true, width: 844, height: 390 });
    await s.clickButton("[data-action=practice]");
    await s.drag(P.water, P.pots[3]);
    await s.drag(P.noodle, P.pots[3]);
    await s.drag(P.spice, P.pots[3]);
    await sleep(8200);
    await s.hold(P.pots[3], [650, 790]);
    await s.shot("scrub-over");
    await s.release([650, 790]);
    await sleep(100);
    const after = await s.state();
    await s.shot("scrub-after");
    await s.drag(P.pots[3], P.tray);
    const end = await s.state();
    const r = { scenario: "touch drop finished pot on scrubber", stageAfterScrub: after.pots[3].stage, earnedAfterScrub: after.earned, toast: after.toast, servedAfter: end.served, errors: s.errors };
    await s.close();
    return r;
  },
  // 스프를 빠뜨린 냄비: 완성으로 보이지 않고, 눌러도 들리지 않으며, 스프를 넣으면 서빙돼요
  async spice() {
    const s = await session();
    await s.clickButton("[data-action=practice]");
    await s.drag(P.water, P.pots[0]);
    await s.drag(P.noodle, P.pots[0]);
    await sleep(8200);
    await s.shot("spice-missing");
    await s.tap(P.pots[0]);
    const tapped = await s.state();
    await s.hold(P.pots[0], P.tray);
    await s.shot("spice-drag-missing");
    await s.release(P.tray);
    const refused = await s.state();
    await s.drag(P.spice, P.pots[0]);
    await s.drag(P.pots[0], P.tray);
    const end = await s.state();
    const r = { scenario: "pot without spice", tapHeld: tapped.held, tapToast: tapped.toast, refusedServed: refused.served, refusedToast: refused.toast, servedAfterSpice: end.served, errors: s.errors };
    await s.close();
    return r;
  },
  // 1일차를 끝내고 다음 날을 열면 지난 날의 동전·알림이 남지 않아요
  async nextday() {
    const s = await session({ width: 1600, height: 900 });
    await s.clickReal("[data-difficulty=easy]");
    await s.clickReal("[data-action=start]");
    await playUntilClear(s);
    const clear = await s.state();
    await s.shot("nextday-clear-0s");
    await sleep(1800);
    const clearLater = await s.state();
    await s.shot("nextday-clear-2s");
    await s.clickReal("[data-action=next]");
    await sleep(600);
    const day2 = await s.state();
    await s.shot("nextday-day2-start");
    await sleep(6000);
    await s.shot("nextday-day2-6s");
    const r = { scenario: "day clear → next day", clearPhase: clear.phase, fxAtClear: clear.fx, toastAtClear: clear.toast, fxAfter2s: clearLater.fx, day: day2.day, phase: day2.phase, fxDay2: day2.fx, toastDay2: day2.toast, pourDay2: day2.pour, errors: s.errors };
    await s.close();
    return r;
  },
  // 마지막 순간에 덜 익은 냄비를 쟁반에 놓아 거절된 뒤 시간이 끝나고 "이 날 다시 도전" (?debug 로 시간만 넘김)
  async retry() {
    const s = await session({ width: 1600, height: 900 });
    await s.clickReal("[data-action=start]");
    const left = (await s.state()).time;
    await s.evaluate(`__ramen.skip(${Math.max(0, left - 2.2)})`);
    await s.drag(P.water, P.pots[0], 4);
    await s.drag(P.noodle, P.pots[0], 4);
    await s.drag(P.spice, P.pots[0], 4);
    await s.drag(P.pots[0], P.tray, 4);
    const rejected = await s.state();
    // 거절 효과가 남아 있는 채로 영업시간이 끝나기를 기다려요.
    for (let i = 0; i < 40 && (await s.state()).phase === "play"; i++) await sleep(100);
    const failed = await s.state();
    await s.shot("retry-failed");
    await s.clickReal("[data-action=retry]");
    await sleep(700);
    const retry = await s.state();
    await s.shot("retry-start");
    await sleep(3000);
    await s.shot("retry-3s");
    const r = { scenario: "reject at last second → retry", timeAtReject: rejected.time, fxAtReject: rejected.fx, failedPhase: failed.phase, fxAtFail: failed.fx, toastAtFail: failed.toast, phase: retry.phase, fxRetry: retry.fx, toastRetry: retry.toast, errors: s.errors };
    await s.close();
    return r;
  },
  // 세로 휴대폰: 무대 아래 안내 줄이 알림과 놓을 곳을 큰 글씨로 보여 줘요
  async portrait() {
    const s = await session({ touch: true, width: 390, height: 844 });
    await s.clickButton("[data-action=practice]");
    const idle = await s.state();
    await s.shot("portrait-idle");
    await s.drag(P.water, P.pots[0]);
    await s.drag(P.noodle, P.pots[0]);
    await s.drag(P.spice, P.pots[0]);
    await sleep(8200);
    await s.tap(P.pots[0]);
    const lifted = await s.state();
    await s.shot("portrait-lifted");
    await s.tap(P.pots[0]);
    await s.hold(P.pots[0], P.tray);
    const dragging = await s.state();
    await s.shot("portrait-dragging");
    await s.release(P.tray);
    const end = await s.state();
    const r = { scenario: "portrait hint line", textScale: idle.textScale, idleHint: idle.hintLine, liftedHint: lifted.hintLine, dragHint: dragging.hintLine, served: end.served, errors: s.errors };
    await s.close();
    return r;
  },
  // 서빙하자마자 다음 냄비를 쟁반 위로 끌면 금액 글씨가 말풍선과 겹치지 않아요
  async coin() {
    const s = await session({ width: 1600, height: 900 });
    await s.clickButton("[data-action=practice]");
    for (const pot of [0, 1]) {
      await s.drag(P.water, P.pots[pot]);
      await s.drag(P.noodle, P.pots[pot]);
      await s.drag(P.spice, P.pots[pot]);
    }
    await s.evaluate("void 0");
    await sleep(7600);
    // 1번은 기본 라면, 2번 냄비도 기본 라면이라 주문 3(새 손님)이 받을 수도 있어요. 안 받으면 거절 말풍선이 떠요.
    await s.drag(P.pots[0], P.tray, 8);
    await s.hold(P.pots[1], [1030, 700], 8);
    await sleep(250);
    const st = await s.state();
    await s.shot("coin-next-pot");
    await s.release([1030, 700]);
    const r = { scenario: "grab next pot right after serving", fxWhileCarrying: st.fx, held: st.held, errors: s.errors };
    await s.close();
    return r;
  },
};

// retry 는 시간을 넘겨야 해서 ?debug 주소에서만 all 에 넣어요.
const allNames = Object.keys(scenarios).filter((n) => n !== "retry" || /[?&]debug\b/.test(url));
const names = which.split(",").flatMap((n) => (n === "all" ? allNames : [n]));
const unknown = names.filter((n) => !scenarios[n]);
if (unknown.length) {
  console.error(`모르는 시나리오: ${unknown.join(", ")} (가능: ${Object.keys(scenarios).join(", ")}, all)`);
  process.exit(2);
}
// 디버깅 포트를 5개씩 돌려 쓰므로 크롬은 한 번에 5개까지만 띄워요.
const results = [];
for (let i = 0; i < names.length; i += 5)
  results.push(...(await Promise.all(names.slice(i, i + 5).map((n) => scenarios[n]()))));
for (const r of results) console.log(JSON.stringify(r));
process.exit(0);
