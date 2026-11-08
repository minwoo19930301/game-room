// 다 익은 라면을 쟁반으로 옮기는 입력 검사. 실제 화면과 같은 무대 좌표로 누르고 끌어요.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  startDay,
  addIngredient,
  tick,
  potStage,
  previewServe,
  select,
  isFinished,
  advance,
} from "../src/engine.js";
import { createUi, createControls, MOVE_SLOP } from "../src/controls.js";
import {
  POT_POS,
  TOOL_POS,
  TRAY,
  TICKETS,
  SERVE_ZONE,
  dropTarget,
} from "../src/layout.js";
import { serveHint } from "../src/renderer.js";

const toolAt = (id) => TOOL_POS.find((t) => t.id === id);
function kitchen(difficulty = "normal", practice = false) {
  const g = createGame({ difficulty });
  startDay(g, 1, practice);
  const ui = createUi();
  return { g, ui, c: createControls(g, ui) };
}
// 준비 단계는 엔진으로 바로 끓여요 (검사 대상은 서빙 입력).
function cookReady(g, index, recipe = { egg: false, green: false }) {
  for (const t of ["water", "noodle", "spice"]) addIngredient(g, index, t);
  tick(g, g.rules.boil + 0.2);
  if (recipe.egg) addIngredient(g, index, "egg");
  if (recipe.green) addIngredient(g, index, "green");
  tick(g, g.rules.perfectFrom - g.rules.boil + 0.2);
  assert.equal(potStage(g.pots[index]), "ready");
}
function drag(c, from, to, steps = 10) {
  c.down(from.x, from.y);
  for (let i = 1; i <= steps; i++)
    c.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  c.up(to.x, to.y);
}
function tap(c, at, jitter = 0) {
  c.down(at.x, at.y);
  if (jitter) c.move(at.x + jitter, at.y - jitter);
  c.up(at.x + jitter, at.y - jitter);
}

test("다 익은 냄비를 장갑 없이 바로 쟁반으로 끌면 서빙돼요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  select(g, "spice"); // 마지막으로 쓴 도구가 무엇이든 상관없어요
  drag(c, POT_POS[0], TRAY);
  assert.equal(g.served, 1);
  assert.equal(g.earned, 1000);
  assert.equal(ui.heldPot, null);
  assert.equal(potStage(g.pots[0]), "empty");
  assert.equal(ui.fx.at(-1).kind, "coin");
  assert.equal(ui.fx.at(-1).text, "+1,000원");
});

test("끄는 동안에는 냄비가 들려 있고 쟁반 구역이 받아 줄지 미리 알 수 있어요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  c.down(POT_POS[0].x, POT_POS[0].y);
  assert.equal(ui.heldPot, null, "누르기만 해서는 아직 안 들려요");
  c.move(POT_POS[0].x + 40, POT_POS[0].y - 10);
  assert.equal(ui.heldPot, 0);
  assert.equal(ui.carryMode, "drag");
  assert.equal(previewServe(g, 0).ok, true);
  c.cancel();
  assert.equal(ui.heldPot, null);
  assert.equal(g.served, 0);
});

test("쟁반 근처 넉넉한 구역 어디에 놓아도 서빙돼요", () => {
  const drops = [
    { x: TRAY.x - TRAY.w / 2 - 60, y: TRAY.y }, // 쟁반 왼쪽 바깥
    { x: TRAY.x + 80, y: TRAY.y + 120 }, // 쟁반 아래 카운터
    { x: SERVE_ZONE.x0 + 5, y: SERVE_ZONE.y0 + 5 }, // 구역 왼쪽 위 모서리
    { x: 1190, y: 890 }, // 오른쪽 아래 끝
    TICKETS[0], // 주문표
  ];
  for (const at of drops) {
    const { g, c } = kitchen();
    cookReady(g, 0);
    drag(c, POT_POS[0], at);
    assert.equal(g.served, 1, JSON.stringify(at));
  }
});

test("주문표에 놓으면 그 손님께, 토핑이 다른 주문표에 놓아도 맞는 손님께 가요", () => {
  const { g, c } = kitchen();
  // 1일차 첫 주문: 1번 기본 라면, 2번 달걀 라면
  assert.deepEqual(g.orders.map((o) => o.recipe.id), ["classic", "egg"]);
  cookReady(g, 1, { egg: true, green: false });
  drag(c, POT_POS[1], TICKETS[1]);
  assert.equal(g.served, 1);
  assert.ok(!g.orders.some((o) => o.id === 2), "달걀 손님 서빙");
  cookReady(g, 0);
  drag(c, POT_POS[0], TICKETS[1]); // 기본 라면을 다른 손님 주문표에
  assert.equal(g.served, 2);
  assert.ok(!g.orders.some((o) => o.id === 1), "기본 라면 손님 서빙");
});

test("쟁반 밖에 놓으면 냄비가 제자리로 돌아가요 (사라지지 않아요)", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  drag(c, POT_POS[0], { x: 640, y: 300 });
  assert.equal(g.served, 0);
  assert.equal(ui.heldPot, null);
  assert.equal(potStage(g.pots[0]), "ready");
  assert.deepEqual(
    { pot: ui.snap.pot, x: ui.snap.x, y: ui.snap.y },
    { pot: 0, x: 640, y: 300 },
  );
  c.frame(0.016);
  tick(g, 0.5);
  c.frame(0.016);
  assert.equal(ui.snap, null, "돌아가는 애니메이션은 짧게 끝나요");
});

test("덜 익은 냄비는 이유를 알려 주고 제자리로 돌아가요", () => {
  const { g, ui, c } = kitchen();
  for (const t of ["water", "noodle", "spice"]) addIngredient(g, 0, t);
  tick(g, 3);
  drag(c, POT_POS[0], TRAY);
  assert.equal(g.served, 0);
  assert.equal(ui.heldPot, null);
  assert.match(ui.toast.message, /설익/);
  assert.equal(ui.fx.at(-1).kind, "reject");
  assert.ok(g.pots[0].water && g.pots[0].noodle, "냄비 내용은 그대로");
});

test("토핑이 다른 냄비는 쟁반 구역이 미리 '주문과 토핑이 달라요'로 알려요", () => {
  const { g } = kitchen();
  cookReady(g, 0, { egg: false, green: true });
  const check = previewServe(g, 0);
  assert.equal(check.ok, false);
  assert.equal(check.order, null);
});

test("탭 흐름: 다 익은 냄비 탭 → 쟁반 탭으로 서빙돼요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 2);
  tap(c, POT_POS[2]);
  assert.equal(ui.heldPot, 2);
  assert.equal(ui.carryMode, "lift");
  tap(c, TRAY);
  assert.equal(g.served, 1);
  assert.equal(ui.heldPot, null);
});

test("탭은 손가락이 조금 흔들려도 탭이에요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 3);
  tap(c, POT_POS[3], MOVE_SLOP / 2);
  assert.equal(ui.heldPot, 3);
  assert.equal(ui.carryMode, "lift");
  tap(c, { x: TRAY.x + 100, y: TRAY.y + 100 }, 4); // 쟁반 옆 카운터를 눌러도 서빙
  assert.equal(g.served, 1);
});

test("다 익은 냄비를 누를 때 마지막에 고른 재료가 잘못 들어가지 않아요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  select(g, "green");
  tap(c, POT_POS[0]);
  assert.equal(g.pots[0].green, false, "파가 들어가면 안 돼요");
  assert.equal(ui.heldPot, 0);
  // 들어 올린 냄비를 다시 누르면 내려놓아요
  tap(c, POT_POS[0]);
  assert.equal(ui.heldPot, null);
  // 빈 곳을 누르면 아무 일도 없어요
  tap(c, { x: 640, y: 300 });
  assert.equal(g.served, 0);
});

test("들어 올린 뒤 빈 곳을 누르면 내려놓아요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 1);
  tap(c, POT_POS[1]);
  assert.equal(ui.heldPot, 1);
  tap(c, { x: 640, y: 300 });
  assert.equal(ui.heldPot, null);
  assert.equal(potStage(g.pots[1]), "ready");
});

test("도구 탭 → 냄비 탭은 한 번만 넣고, 덜 된 냄비 탭은 다음 할 일을 알려 줘요", () => {
  const { g, ui, c } = kitchen();
  tap(c, toolAt("water"));
  assert.equal(ui.armed.tool, "water");
  tap(c, POT_POS[0]);
  assert.equal(g.pots[0].water, true);
  assert.equal(ui.armed, null);
  tap(c, POT_POS[1]);
  assert.equal(g.pots[1].water, false, "도구는 한 번 쓰면 내려놓아요");
  assert.match(ui.toast.message, /물부터/);
  tap(c, POT_POS[0]);
  assert.match(ui.toast.message, /면과 스프/);
  // 같은 도구를 두 번 누르면 선택이 풀려요
  tap(c, toolAt("noodle"));
  tap(c, toolAt("noodle"));
  assert.equal(ui.armed, null);
});

test("재료 끌어 넣기는 그대로 작동해요", () => {
  const { g, c } = kitchen();
  drag(c, toolAt("water"), POT_POS[3]);
  drag(c, toolAt("noodle"), POT_POS[3]);
  drag(c, toolAt("spice"), { x: POT_POS[3].x + 90, y: POT_POS[3].y - 60 });
  assert.ok(g.pots[3].water && g.pots[3].noodle && g.pots[3].spice);
  drag(c, toolAt("egg"), { x: 640, y: 120 }); // 허공에 놓으면 아무 일도 없어요
  assert.ok(g.pots.every((p) => !p.egg));
});

test("장갑을 냄비로 끌거나 장갑 탭 → 냄비 탭 → 쟁반 탭도 돼요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  drag(c, toolAt("mitt"), POT_POS[0]);
  assert.equal(ui.heldPot, 0);
  tap(c, TRAY);
  assert.equal(g.served, 1);
  cookReady(g, 1, { egg: true, green: false });
  tap(c, toolAt("mitt"));
  tap(c, POT_POS[1]);
  assert.equal(ui.heldPot, 1);
  tap(c, TICKETS[0]);
  assert.equal(g.served, 2);
});

test("키보드 M → 냄비 번호 → Enter 서빙은 그대로예요", () => {
  const { g, ui, c } = kitchen();
  for (const k of ["w", "1", "n", "1", "s", "1"]) c.key(k);
  assert.ok(g.pots[0].water && g.pots[0].noodle && g.pots[0].spice);
  tick(g, g.rules.perfectFrom + 0.3);
  c.key("m");
  c.key("1");
  assert.equal(ui.heldPot, 0);
  c.key("enter");
  assert.equal(g.served, 1);
  // Enter 만 누르면 안내만 해요
  c.key("enter");
  assert.equal(g.served, 1);
  assert.match(ui.toast.message, /M → 번호/);
  // Esc 는 들고 있던 것을 내려놓아요
  cookReady(g, 1);
  c.key("m");
  c.key("2");
  c.key("escape");
  assert.equal(ui.heldPot, null);
});

test("탄 냄비는 수세미로 끌어 가거나 수세미를 끌어 와서 교체해요", () => {
  const { g, ui, c } = kitchen();
  addIngredient(g, 0, "noodle");
  tick(g, g.rules.dryBurn + 0.1);
  assert.equal(potStage(g.pots[0]), "burnt");
  const spares = g.spares;
  drag(c, POT_POS[0], toolAt("wash"));
  assert.equal(potStage(g.pots[0]), "empty");
  assert.equal(g.spares, spares - 1);
  assert.equal(ui.heldPot, null);
  addIngredient(g, 1, "spice");
  tick(g, g.rules.dryBurn + 0.1);
  drag(c, toolAt("wash"), POT_POS[1]);
  assert.equal(potStage(g.pots[1]), "empty");
  assert.equal(dropTarget(toolAt("wash").x, toolAt("wash").y).kind, "wash");
});

test("빈 냄비는 끌어도 들리지 않아요", () => {
  const { ui, c } = kitchen();
  drag(c, POT_POS[0], TRAY);
  assert.equal(ui.heldPot, null);
  assert.match(ui.toast.message, /빈 냄비/);
});

test("일시정지되면 들고 있던 냄비를 내려놓아요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  c.down(POT_POS[0].x, POT_POS[0].y);
  c.move(POT_POS[0].x + 100, POT_POS[0].y);
  assert.equal(ui.heldPot, 0);
  c.reset();
  assert.equal(ui.heldPot, null);
  assert.equal(potStage(g.pots[0]), "ready");
  g.phase = "paused";
  c.down(POT_POS[0].x, POT_POS[0].y);
  assert.equal(ui.pressed, null, "멈춘 동안에는 입력을 받지 않아요");
});

test("목표를 채우는 마지막 그릇도 동전 효과와 함께 서빙돼요", () => {
  const { g, ui, c } = kitchen("easy");
  for (let i = 0; g.phase === "play" && i < 6; i++) {
    const order = g.orders[0];
    cookReady(g, 0, order.recipe);
    drag(c, POT_POS[0], TRAY);
  }
  assert.equal(g.phase, "day-clear");
  assert.equal(ui.fx.at(-1).kind, "coin");
  assert.match(ui.fx.at(-1).text, /^\+[\d,]+원$/);
});

// ── 리뷰에서 나온 문제들 ──

test("다음 날을 열면 지난 날의 동전·물 붓기·알림이 남지 않아요", () => {
  const { g, ui, c } = kitchen("easy");
  for (let i = 0; g.phase === "play" && i < 6; i++) {
    cookReady(g, 0, g.orders[0].recipe);
    drag(c, POT_POS[0], TRAY);
  }
  assert.equal(g.phase, "day-clear");
  ui.pour = { pot: 1, start: g.clock };
  ui.toast = { message: "아직 설익었어요! 6초만 더 기다려요.", time: 3 };
  // 결과 화면에서는 알림이 바로 사라지고, 동전은 실제 시간으로 마저 떠올라 사라져요.
  c.frame(0.016);
  assert.equal(ui.toast, null);
  assert.ok(ui.fx.some((f) => f.kind === "coin"), "막 서빙한 동전은 아직 보여요");
  for (let i = 0; i < 120; i++) c.frame(0.016);
  assert.deepEqual(ui.fx, []);
  assert.equal(ui.pour, null);
  advance(g);
  assert.equal(g.clock, 0);
  c.frame(0.016);
  assert.deepEqual(ui.fx, []);
});

test("시계가 0으로 돌아가면 시작 시각이 미래인 효과는 버려요 (재도전 때 쟁반이 흔들려 사라지지 않게)", () => {
  const { g, ui, c } = kitchen();
  tick(g, 40);
  ui.fx.push({ kind: "reject", start: g.clock });
  ui.fx.push({ kind: "coin", text: "+1,000원", grade: "완벽해요!", x: TRAY.x, y: TRAY.y, start: g.clock });
  ui.pour = { pot: 0, start: g.clock };
  ui.drop = { pot: 0, tool: "egg", start: g.clock };
  ui.toast = { message: "남은 알림", time: 2 };
  startDay(g, 1); // main.js 메뉴가 clearEffects 를 부르지 않았더라도
  c.frame(0.016);
  assert.deepEqual(ui.fx, []);
  assert.equal(ui.pour, null);
  assert.equal(ui.drop, null);
  // 메뉴가 부르는 clearEffects 는 알림까지 지워요.
  ui.toast = { message: "남은 알림", time: 2 };
  c.clearEffects();
  assert.equal(ui.toast, null);
});

test("세로 휴대폰처럼 탭 허용 흔들림이 크면(32 무대 px) 손가락이 흔들려도 탭이에요", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 0);
  const slop = 32; // 390px 폭 화면에서 손가락 10px ≈ 32 무대 px
  c.down(POT_POS[0].x, POT_POS[0].y, slop);
  c.move(POT_POS[0].x + 16, POT_POS[0].y - 16); // 화면 5px 정도
  c.up(POT_POS[0].x + 16, POT_POS[0].y - 16);
  assert.equal(ui.heldPot, 0);
  assert.equal(ui.carryMode, "lift");
  c.down(TRAY.x, TRAY.y, slop);
  c.move(TRAY.x + 18, TRAY.y + 14);
  c.up(TRAY.x + 18, TRAY.y + 14);
  assert.equal(g.served, 1);
  // 도구도 마찬가지
  c.down(toolAt("noodle").x, toolAt("noodle").y, slop);
  c.move(toolAt("noodle").x - 15, toolAt("noodle").y + 15);
  c.up(toolAt("noodle").x - 15, toolAt("noodle").y + 15);
  assert.equal(ui.armed?.tool, "noodle");
});

test("허용보다 더 흔들려도 같은 냄비·도구 위에서 떼면 탭, 들린 냄비로 쟁반을 누르다 미끄러져도 서빙", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 1);
  const p = POT_POS[1];
  c.down(p.x, p.y);
  c.move(p.x + 30, p.y + 20); // 기본 허용(12)보다 많이 흔들림 → 끌기로 들려요
  assert.equal(ui.carryMode, "drag");
  c.up(p.x + 30, p.y + 20); // 그래도 제 냄비 위에서 뗐으니 탭: 들어 올린 채로
  assert.equal(ui.heldPot, 1);
  assert.equal(ui.carryMode, "lift");
  // 들린 냄비를 다시 흔들리게 누르면 내려놓아요
  c.down(p.x, p.y);
  c.move(p.x - 25, p.y + 25);
  c.up(p.x - 25, p.y + 25);
  assert.equal(ui.heldPot, null);
  assert.equal(g.served, 0);
  // 다시 들고, 쟁반을 누른 채 미끄러져도 서빙
  tap(c, p);
  assert.equal(ui.heldPot, 1);
  c.down(TRAY.x - 40, TRAY.y);
  c.move(TRAY.x + 40, TRAY.y + 30);
  c.up(TRAY.x + 40, TRAY.y + 30);
  assert.equal(g.served, 1);
  // 도구를 누르고 많이 흔들려도 그 도구 위에서 떼면 고르기
  const egg = toolAt("egg");
  c.down(egg.x - 40, egg.y);
  c.move(egg.x + 40, egg.y + 10);
  c.up(egg.x + 40, egg.y + 10);
  assert.equal(ui.armed?.tool, "egg");
});

test("다 익은 냄비를 수세미에 놓거나 들고 수세미를 눌러도 버리지 않아요 (탄 냄비만 교체)", () => {
  const { g, ui, c } = kitchen();
  cookReady(g, 3);
  const earned = g.earned;
  drag(c, POT_POS[3], { x: 650, y: 790 }); // 냄비 4 → 쟁반 길목의 수세미
  assert.equal(potStage(g.pots[3]), "ready", "라면이 그대로예요");
  assert.equal(g.earned, earned, "재료비도 안 빠져요");
  assert.equal(ui.heldPot, null);
  assert.equal(ui.snap.pot, 3, "화구로 돌아가요");
  assert.match(ui.toast.message, /버리지 않아요/);
  // 탭으로 들고 수세미를 눌러도 그대로 들고 있어요
  tap(c, POT_POS[3]);
  tap(c, toolAt("wash"));
  assert.equal(ui.heldPot, 3);
  assert.equal(potStage(g.pots[3]), "ready");
  tap(c, TRAY);
  assert.equal(g.served, 1);
  // 일부러 버리기: 수세미를 냄비로 끌면 돼요
  for (const t of ["water", "noodle", "spice"]) addIngredient(g, 2, t);
  drag(c, toolAt("wash"), POT_POS[2]);
  assert.equal(potStage(g.pots[2]), "empty");
});

test("탄 냄비를 들면 쟁반 대신 수세미를 가리키고, 탭으로 든 탄 냄비는 수세미 탭으로 교체해요", () => {
  const { g, ui, c } = kitchen();
  addIngredient(g, 0, "noodle");
  tick(g, g.rules.dryBurn + 0.1);
  const spares = g.spares;
  tap(c, toolAt("mitt"));
  tap(c, POT_POS[0]);
  assert.equal(ui.heldPot, 0);
  const h = serveHint(g, 0);
  assert.equal(h.burnt, true);
  assert.match(h.text, /수세미/);
  tap(c, toolAt("wash"));
  assert.equal(potStage(g.pots[0]), "empty");
  assert.equal(g.spares, spares - 1);
});

test("스프가 빠진 냄비는 '완성'이 아니에요: 들리지 않고 스프를 넣으라고 알려요", () => {
  const { g, ui, c } = kitchen();
  addIngredient(g, 0, "water");
  addIngredient(g, 0, "noodle");
  tick(g, g.rules.perfectFrom + 0.3);
  assert.equal(potStage(g.pots[0]), "ready", "면은 익었어요");
  assert.equal(isFinished(g.pots[0]), false);
  tap(c, POT_POS[0]);
  assert.equal(ui.heldPot, null, "탭으로 들리지 않아요");
  assert.match(ui.toast.message, /스프를 넣어/);
  drag(c, POT_POS[0], TRAY);
  assert.equal(g.served, 0);
  assert.match(ui.toast.message, /스프가 빠졌어요/);
  // 끄는 동안 쟁반 말풍선도 이유를 알려요
  c.down(POT_POS[0].x, POT_POS[0].y);
  c.move(POT_POS[0].x + 100, POT_POS[0].y);
  assert.equal(serveHint(g, 0).label, "스프가 빠졌어요");
  c.cancel();
  // 스프를 넣으면 바로 완성
  addIngredient(g, 0, "spice");
  assert.equal(isFinished(g.pots[0]), true);
  drag(c, POT_POS[0], TRAY);
  assert.equal(g.served, 1);
});

test("무대 오른쪽·아래 끝을 넘겨 놓아도 서빙돼요", () => {
  assert.equal(dropTarget(1235, 800)?.kind, "tray");
  assert.equal(dropTarget(1100, 960)?.kind, "tray");
  assert.equal(dropTarget(1300, 1000)?.kind, "tray");
  assert.equal(dropTarget(700, 300), null, "왼쪽 위는 여전히 서빙 구역이 아니에요");
  const { g, c } = kitchen();
  cookReady(g, 0);
  drag(c, POT_POS[0], { x: 1235, y: 800 });
  assert.equal(g.served, 1);
});

test("터치·마우스로 든 냄비에는 Enter 안내가 없고, 키보드로 들면 있어요", () => {
  const { g, c, ui } = kitchen();
  cookReady(g, 0);
  tap(c, POT_POS[0]);
  assert.equal(ui.heldPot, 0);
  assert.doesNotMatch(ui.toast.message, /Enter/);
  c.key("escape");
  c.key("m");
  c.key("1");
  assert.equal(ui.heldPot, 0);
  assert.match(ui.toast.message, /Enter/);
});

test("영업이 끝나면(시간 초과) 들고 있던 냄비와 알림을 치워요", () => {
  const { g, ui, c } = kitchen("hard");
  cookReady(g, 0);
  tap(c, POT_POS[0]);
  assert.equal(ui.heldPot, 0);
  tick(g, 400);
  assert.equal(g.phase, "failed");
  c.frame(0.016);
  assert.equal(ui.heldPot, null);
  assert.equal(ui.toast, null);
});
