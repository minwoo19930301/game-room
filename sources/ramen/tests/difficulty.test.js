import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  startDay,
  addIngredient,
  tick,
  serve,
  scorePot,
  potStage,
  isFinished,
  advance,
  setDifficulty,
  togglePause,
  dayGoal,
  daySeconds,
  orderWait,
  RECIPES,
  DAYS,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
} from "../src/engine.js";

const game = (difficulty, practice = false) => {
  const g = createGame({ difficulty });
  startDay(g, 1, practice);
  return g;
};

test("기본 난이도는 보통이고 세 단계가 있어요", () => {
  assert.equal(createGame().difficulty, "normal");
  assert.deepEqual(DIFFICULTY_ORDER, ["easy", "normal", "hard"]);
  assert.deepEqual(
    DIFFICULTY_ORDER.map((id) => DIFFICULTIES[id].name),
    ["쉬움", "보통", "어려움"],
  );
  assert.equal(createGame({ difficulty: "nope" }).difficulty, "normal");
});

test("어려움은 원래 영업 규칙 그대로예요", () => {
  const g = game("hard");
  assert.deepEqual(
    [1, 2, 3].map((d) => dayGoal(g, d)),
    DAYS.map((d) => d.goal),
  );
  assert.deepEqual(
    [1, 2, 3].map((d) => orderWait(g, d)),
    DAYS.map((d) => d.orderWait),
  );
  assert.deepEqual(
    [1, 2, 3].map((d) => daySeconds(g, d)),
    DAYS.map((d) => d.seconds),
  );
  const r = g.rules;
  assert.deepEqual(
    [r.boil, r.perfectFrom, r.perfectTo, r.softTo, r.waterBurn, r.dryBurn, r.spares],
    [5, 7, 13, 18, 34, 6, 3],
  );
});

test("쉬움 > 보통 > 어려움 순으로 모든 축이 너그러워요", () => {
  const [easy, normal, hard] = DIFFICULTY_ORDER.map((id) => DIFFICULTIES[id]);
  const window = (r) => r.perfectTo - r.perfectFrom;
  for (const [a, b] of [
    [easy, normal],
    [normal, hard],
  ]) {
    assert.ok(a.patience > b.patience, "손님 인내심");
    assert.ok(a.time > b.time, "영업시간");
    assert.ok(a.goal < b.goal, "목표 매출");
    assert.ok(window(a) > window(b), "완벽 구간 길이");
    assert.ok(a.softTo > b.softTo, "면이 타기까지");
    assert.ok(a.waterBurn > b.waterBurn && a.dryBurn > b.dryBurn, "냄비가 타기까지");
    assert.ok(a.spares > b.spares, "여분 냄비");
    assert.ok(a.boil <= b.boil, "끓는 시간");
  }
  // 보통은 지금(어려움)보다 확실히 쉬워요: 손님 30%↑, 목표 30%↓, 완벽 구간 6초→9초
  assert.ok(normal.patience >= 1.3 && normal.goal <= 0.7);
  assert.ok(window(normal) >= window(hard) + 3);
});

test("같은 냄비라도 난이도에 따라 완벽·불음 판정이 달라요", () => {
  for (const [id, stage, value] of [
    ["easy", "ready", 1000],
    ["normal", "ready", 1000],
    ["hard", "soft", 700],
  ]) {
    const g = game(id, true);
    for (const t of ["water", "noodle", "spice"]) addIngredient(g, 0, t);
    tick(g, 14.5); // 면 넣고 14.5초
    assert.equal(potStage(g.pots[0]), stage, id);
    assert.equal(scorePot(g.pots[0], RECIPES[0]).value, value, id);
  }
});

test("손님 인내심: 어려움은 70초에 떠나고 보통·쉬움은 더 기다려요", () => {
  for (const [id, leaves] of [
    ["hard", 70],
    ["normal", 95],
    ["easy", 119],
  ]) {
    const g = game(id);
    tick(g, leaves - 0.5);
    assert.equal(g.missed, 0, `${id} 아직 기다림`);
    tick(g, 1);
    assert.equal(g.missed, 2, `${id} 떠남`);
  }
});

test("목표 매출과 여분 냄비가 난이도를 따라요", () => {
  assert.deepEqual(
    [1, 2, 3].map((d) => dayGoal(game("easy"), d)),
    [3000, 5000, 7000],
  );
  assert.deepEqual(
    [1, 2, 3].map((d) => dayGoal(game("normal"), d)),
    [4200, 7000, 9800],
  );
  assert.equal(game("easy").spares, 5);
  assert.equal(game("normal").spares, 4);
  // 쉬움 1일차는 3,000원이면 바로 영업 종료(목표 달성)
  const g = game("easy");
  for (let i = 0; g.phase === "play" && i < 10; i++) {
    const order = g.orders[0];
    for (const t of ["water", "noodle", "spice"]) addIngredient(g, 0, t);
    tick(g, 4.2);
    if (order.recipe.egg) addIngredient(g, 0, "egg");
    if (order.recipe.green) addIngredient(g, 0, "green");
    tick(g, 2.2);
    serve(g, 0, order.id);
  }
  assert.equal(g.phase, "day-clear");
  assert.ok(g.earned >= 3000 && g.earned < 6000);
});

test("난이도는 영업 중·일시정지·날 사이에 잠겨요", () => {
  const g = createGame();
  assert.equal(setDifficulty(g, "easy"), true);
  assert.equal(g.time, daySeconds(g, 1), "시작 화면 HUD 도 새 영업시간");
  assert.equal(g.spares, 5);
  assert.equal(setDifficulty(g, "hard"), true);
  startDay(g, 1);
  assert.equal(g.spares, 3);
  assert.equal(setDifficulty(g, "easy"), false);
  togglePause(g);
  assert.equal(setDifficulty(g, "easy"), false);
  togglePause(g);
  g.phase = "day-clear";
  assert.equal(setDifficulty(g, "easy"), false);
  g.phase = "failed";
  assert.equal(setDifficulty(g, "easy"), true);
  startDay(g, g.day);
  assert.equal(g.rules.id, "easy");
  assert.equal(g.pots[0].rules.id, "easy");
  assert.equal(g.spares, 5);
  assert.equal(setDifficulty(g, "alien"), false);
});

// 사람처럼 느린 요리사: 동작 하나에 action초, 한 번에 냄비 하나만. 규칙대로만 조리해요.
function slowCook(difficulty, action) {
  const g = createGame({ difficulty });
  startDay(g, 1);
  const cleared = [];
  let pot = null; // { index, orderId }
  const act = () => tick(g, action);
  for (let guard = 0; guard < 5000; guard++) {
    if (g.phase === "day-clear") {
      cleared.push(g.day);
      advance(g);
      pot = null;
      continue;
    }
    if (g.phase !== "play") break;
    if (pot && !g.orders.some((o) => o.id === pot.orderId)) pot = null;
    if (!pot) pot = { index: 0, orderId: g.orders[0].id };
    const p = g.pots[pot.index],
      o = g.orders.find((x) => x.id === pot.orderId);
    if (p.ruined) addIngredient(g, pot.index, "wash");
    else if (isFinished(p) && p.egg === o.recipe.egg && p.green === o.recipe.green) {
      serve(g, pot.index, o.id);
      pot = null;
    } else {
      const base = ["water", "noodle", "spice"].find((t) => !p[t]);
      const top =
        p.age >= p.rules.boil && ["egg", "green"].find((t) => o.recipe[t] && !p[t]);
      if (base) addIngredient(g, pot.index, base);
      else if (top) addIngredient(g, pot.index, top);
      else {
        tick(g, action / 2);
        continue;
      }
    }
    act();
  }
  if (g.phase === "won") cleared.push(3);
  return cleared;
}

test("느린 요리사로 해 본 난이도 사다리", () => {
  // 동작마다 3초: 모든 난이도 3일 완주
  for (const id of DIFFICULTY_ORDER)
    assert.deepEqual(slowCook(id, 3), [1, 2, 3], `3초 ${id}`);
  // 동작마다 4.5초: 쉬움은 완주, 보통은 이틀, 어려움은 첫날 시간 초과
  assert.deepEqual(slowCook("easy", 4.5), [1, 2, 3]);
  assert.deepEqual(slowCook("normal", 4.5), [1, 2]);
  assert.deepEqual(slowCook("hard", 4.5), []);
  // 동작마다 5초도 쉬움은 완주
  assert.deepEqual(slowCook("easy", 5), [1, 2, 3]);
});
