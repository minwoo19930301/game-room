export const TOOLS = [
  "water",
  "noodle",
  "spice",
  "egg",
  "green",
  "mitt",
  "wash",
];
export const TOOL_NAMES = {
  water: "주전자",
  noodle: "면",
  spice: "스프",
  egg: "달걀",
  green: "파",
  mitt: "주방장갑",
  wash: "설거지",
};
export const RECIPES = [
  { id: "classic", name: "기본 라면", egg: false, green: false, price: 1000 },
  { id: "egg", name: "달걀 라면", egg: true, green: false, price: 1300 },
  { id: "green", name: "파송송 라면", egg: false, green: true, price: 1200 },
  { id: "special", name: "파송송 달걀탁", egg: true, green: true, price: 1600 },
];
export const DAYS = [
  { seconds: 150, goal: 6000, orderWait: 70 },
  { seconds: 150, goal: 10000, orderWait: 62 },
  { seconds: 160, goal: 14000, orderWait: 56 },
];
// 난이도별 규칙. 어려움 = 원래 영업 그대로(목표·인내심·익힘 구간 모두 기존 값).
// boil: 물이 끓기까지(초), perfectFrom–perfectTo: 면 넣은 뒤 완벽 구간, softTo: 이때 면이 타요,
// waterBurn: 물만 끓이다 타는 시간, dryBurn: 물 없이 타는 시간,
// time/patience/goal: DAYS 의 영업시간·손님 인내심·목표 매출에 곱하는 배율.
export const DIFFICULTIES = {
  easy: {
    id: "easy",
    name: "쉬움",
    blurb: "손님이 오래 기다리고 익힘 구간이 넉넉해요",
    boil: 4,
    perfectFrom: 6,
    perfectTo: 18,
    softTo: 25,
    waterBurn: 48,
    dryBurn: 9,
    time: 1.3,
    patience: 1.7,
    goal: 0.5,
    spares: 5,
    earlyPenalty: 0.1,
  },
  normal: {
    id: "normal",
    name: "보통",
    blurb: "조금 여유 있는 보통 영업",
    boil: 5,
    perfectFrom: 7,
    perfectTo: 16,
    softTo: 22,
    waterBurn: 40,
    dryBurn: 7.5,
    time: 1.2,
    patience: 1.35,
    goal: 0.7,
    spares: 4,
    earlyPenalty: 0.15,
  },
  hard: {
    id: "hard",
    name: "어려움",
    blurb: "원래 영업 그대로, 빠듯해요",
    boil: 5,
    perfectFrom: 7,
    perfectTo: 13,
    softTo: 18,
    waterBurn: 34,
    dryBurn: 6,
    time: 1,
    patience: 1,
    goal: 1,
    spares: 3,
    earlyPenalty: 0.2,
  },
};
export const DIFFICULTY_ORDER = ["easy", "normal", "hard"];
export const DEFAULT_DIFFICULTY = "normal";
const rulesFor = (id) => DIFFICULTIES[id] ?? DIFFICULTIES[DEFAULT_DIFFICULTY];
export function dayGoal(g, day = g.day) {
  return Math.round((DAYS[day - 1].goal * g.rules.goal) / 100) * 100;
}
export function daySeconds(g, day = g.day) {
  return Math.round(DAYS[day - 1].seconds * g.rules.time);
}
export function orderWait(g, day = g.day) {
  return Math.round(DAYS[day - 1].orderWait * g.rules.patience);
}
// 영업 중(play·paused)에는 바꿀 수 없어요. 3일 영업 사이(day-clear)도 잠급니다.
export function setDifficulty(g, id) {
  if (!DIFFICULTIES[id] || ["play", "paused", "day-clear"].includes(g.phase))
    return false;
  g.difficulty = id;
  g.rules = rulesFor(id);
  // 시작 화면 뒤에 보이는 HUD(영업시간·여분 냄비)도 새 난이도로 맞춰요.
  if (g.phase === "title") {
    g.time = daySeconds(g, 1);
    g.spares = g.rules.spares;
  }
  return true;
}
// 냄비는 자기가 끓는 규칙(난이도)을 함께 들고 있어 potStage·scorePot 이 g 없이도 판단합니다.
const emptyPot = (rules = rulesFor(DEFAULT_DIFFICULTY)) => ({
  rules,
  water: false,
  noodle: false,
  spice: false,
  egg: false,
  green: false,
  age: 0,
  noodleAge: 0,
  eggAt: null,
  greenAt: null,
  ruined: false,
  spill: false,
});
export function createGame({ difficulty = DEFAULT_DIFFICULTY } = {}) {
  const rules = rulesFor(difficulty);
  return {
    difficulty: rules.id,
    rules,
    phase: "title",
    previousPhase: "play",
    day: 1,
    time: Math.round(DAYS[0].seconds * rules.time),
    earned: 0,
    total: 0,
    served: 0,
    missed: 0,
    combo: 0,
    spares: rules.spares,
    pots: Array.from({ length: 4 }, () => emptyPot(rules)),
    orders: [],
    orderSerial: 0,
    events: [],
    clock: 0,
    selection: "water",
    focus: 0,
    speech: "어서 와요! 오늘도 맛있게 끓여볼까요?",
    speechTime: 6,
    practice: false,
  };
}
export function emit(g, type, message, details = {}) {
  g.events.push({ type, message, ...details });
  if (g.events.length > 30) g.events.shift();
  g.speech = message;
  g.speechTime = 3.5;
}
function addOrder(g) {
  const pool =
    g.day === 1 ? [0, 1, 2, 3] : g.day === 2 ? [1, 2, 3, 3] : [3, 1, 3, 2];
  const recipe = RECIPES[pool[g.orderSerial % pool.length]];
  g.orders.push({
    id: ++g.orderSerial,
    recipe,
    patience: orderWait(g),
    maxPatience: orderWait(g),
  });
}
export function startDay(g, day = 1, practice = false) {
  Object.assign(g, {
    phase: "play",
    day,
    time: daySeconds(g, day),
    earned: 0,
    served: 0,
    missed: 0,
    combo: 0,
    spares: g.rules.spares,
    pots: Array.from({ length: 4 }, () => emptyPot(g.rules)),
    orders: [],
    orderSerial: 0,
    clock: 0,
    events: [],
    practice,
    selection: "water",
    focus: 0,
  });
  if (day === 1) g.total = 0;
  addOrder(g);
  addOrder(g);
  emit(
    g,
    "start",
    practice
      ? "연습 영업이에요. 시간과 손님은 기다려 줍니다."
      : "물 → 면·스프 → 보글보글 → 토핑 → 쟁반!",
  );
}
export function select(g, tool) {
  if (TOOLS.includes(tool)) g.selection = tool;
}
export function potStage(p) {
  const r = p.rules;
  if (p.ruined) return "burnt";
  if (!p.water) return p.noodle || p.spice ? "dry" : "empty";
  if (p.age < r.boil) return "heating";
  if (!p.noodle) return "boiling";
  if (p.noodleAge < r.perfectFrom) return "cooking";
  if (p.noodleAge <= r.perfectTo) return "ready";
  if (p.noodleAge < r.softTo) return "soft";
  return "burnt";
}
// 쟁반에 올릴 만큼 다 됐는지: 면이 익었고(완벽 또는 조금 분 상태) 스프까지 들어갔어요.
// 스프가 빠진 냄비는 "완성"으로 보이거나 들리지 않게 합니다.
export function isFinished(p) {
  const stage = potStage(p);
  return (stage === "ready" || stage === "soft") && p.spice;
}
// 물·면·스프 중 빠진 것을 짧게 알려 줘요 ("스프가 빠졌어요"). 다 있으면 null.
export function missingText(p) {
  const names = { water: "물", noodle: "면", spice: "스프" };
  const miss = ["water", "noodle", "spice"].filter((k) => !p[k]).map((k) => names[k]);
  if (!miss.length) return null;
  return `${miss.join("·")}${miss.at(-1) === "스프" ? "가" : "이"} 빠졌어요`;
}
export function hasContents(p) {
  return p.water || p.noodle || p.spice || p.ruined;
}
// 다음에 할 일을 짧게 알려 줘요. 냄비를 눌렀는데 할 일이 없을 때 씁니다.
export function potHint(p) {
  const r = p.rules,
    stage = potStage(p);
  if (stage === "burnt") return "탄 냄비예요. 수세미를 끌어 와 교체해요.";
  if (stage === "empty") return "물부터! 주전자를 냄비로 끌어 와요.";
  if (stage === "dry") return "물이 없어요! 주전자를 끌어 와요.";
  if (!p.noodle || !p.spice)
    return !p.noodle && !p.spice
      ? "면과 스프를 넣어 주세요."
      : !p.noodle
        ? "면을 넣어 주세요."
        : "스프를 넣어 주세요.";
  if (stage === "heating")
    return `물이 끓는 중 · ${Math.max(1, Math.ceil(r.boil - p.age))}초`;
  if (stage === "cooking")
    return `면이 익는 중 · ${Math.max(1, Math.ceil(r.perfectFrom - p.noodleAge))}초 뒤 완성`;
  return "다 익었어요! 쟁반으로 끌어 와요.";
}
export function addIngredient(g, index, tool) {
  if (g.phase !== "play") return false;
  const p = g.pots[index];
  if (!p) return false;
  g.focus = index;
  if (tool === "wash") return wash(g, index);
  if (tool === "mitt") {
    emit(g, "hint", "냄비 손잡이를 잡아 오른쪽 쟁반으로 옮겨 주세요.");
    return false;
  }
  if (p.ruined) {
    emit(g, "error", "탄 냄비는 설거지 도구로 교체해요.");
    return false;
  }
  if (!["water", "noodle", "spice", "egg", "green"].includes(tool))
    return false;
  if (p[tool]) {
    emit(
      g,
      "error",
      tool === "water" ? "물은 이미 충분해요!" : "그 재료는 이미 넣었어요.",
    );
    return false;
  }
  if ((tool === "egg" || tool === "green") && !p.water) {
    emit(g, "error", "먼저 물을 부어야 해요.");
    return false;
  }
  p[tool] = true;
  if (tool === "water") p.age = 0;
  if (tool === "noodle") p.noodleAge = 0;
  if (tool === "egg") p.eggAt = p.age;
  if (tool === "green") p.greenAt = p.age;
  const boiling = p.age >= p.rules.boil;
  emit(
    g,
    "ingredient",
    {
      water: "쪼르르! 물을 채웠어요.",
      noodle: "꼬들꼬들 면 투하!",
      spice: "스프가 사르르 녹아요.",
      egg: boiling
        ? "달걀 탁! 지금이 딱 좋아요."
        : "조금 일찍 넣었어요. 끓을 때 넣으면 더 맛있어요.",
      green: boiling
        ? "파송송! 향긋한 냄새가 나요."
        : "파는 물이 끓을 때 넣어 주세요.",
    }[tool],
    { pot: index, tool },
  );
  return true;
}
export function wash(g, index) {
  if (g.phase !== "play") return false;
  const p = g.pots[index];
  if (!p || (!p.water && !p.noodle && !p.spice && !p.ruined)) {
    emit(g, "hint", "이 냄비는 이미 깨끗해요.");
    return false;
  }
  if (p.ruined) {
    g.spares--;
    if (g.spares < 0) {
      g.phase = "failed";
      emit(g, "fail", "여분 냄비가 다 떨어졌어요. 다시 도전해요!");
      return true;
    }
  } else {
    g.earned = Math.max(0, g.earned - 100);
    g.combo = 0;
  }
  g.pots[index] = emptyPot(g.rules);
  emit(
    g,
    "wash",
    p.ruined ? "새 냄비로 교체했어요!" : "반짝반짝! 재료비 100원을 사용했어요.",
    { pot: index },
  );
  return true;
}
export function scorePot(p, recipe) {
  const r = p.rules;
  if (!p.water || !p.noodle || !p.spice)
    return {
      value: 0,
      grade: "미완성",
      reason: `${missingText(p)}! 물·면·스프가 모두 필요해요.`,
    };
  if (p.ruined || p.noodleAge >= r.softTo)
    return {
      value: 0,
      grade: "새까맣게 탔어요",
      reason: "탄 라면은 손님께 드릴 수 없어요.",
    };
  if (p.noodleAge < r.perfectFrom)
    return {
      value: 0,
      grade: "아직 설익었어요",
      reason: "면이 익을 때까지 조금 더 기다려요.",
    };
  if (p.egg !== recipe.egg || p.green !== recipe.green)
    return {
      value: 0,
      grade: "주문이 달라요",
      reason: "주문표의 달걀과 파를 확인해 주세요.",
    };
  let quality = p.noodleAge <= r.perfectTo ? 1 : 0.65;
  if ((p.egg && p.eggAt < r.boil) || (p.green && p.greenAt < r.boil))
    quality -= r.earlyPenalty;
  const value = Math.round((recipe.price * quality) / 100) * 100;
  return {
    value,
    grade:
      quality === 1
        ? "완벽해요!"
        : quality >= 0.7
          ? "맛있어요!"
          : "조금 아쉬워요",
    reason:
      quality === 1
        ? "꼬들꼬들, 주문도 딱 맞아요."
        : "토핑은 끓을 때, 면은 초록 구간에 꺼내요.",
  };
}
// 토핑이 맞는 주문을 찾아요. 같은 토핑 주문이 둘이면 더 오래 기다린 손님부터.
export function findOrderFor(g, p) {
  return (
    g.orders
      .filter((o) => o.recipe.egg === p.egg && o.recipe.green === p.green)
      .sort((a, b) => a.patience - b.patience)[0] ?? null
  );
}
// 서빙하면 어떻게 될지 상태를 바꾸지 않고 미리 알려 줘요 (쟁반 안내·주문표 강조에 사용).
export function previewServe(g, index, orderId = null) {
  const p = g.pots[index];
  if (!p) return { ok: false, order: null, reason: "냄비가 없어요." };
  let order = orderId ? g.orders.find((o) => o.id === orderId) : null;
  // 다른 손님 주문표에 놓아도 토핑이 맞는 손님이 있으면 그 손님께 드려요.
  if (!order || order.recipe.egg !== p.egg || order.recipe.green !== p.green)
    order = findOrderFor(g, p) ?? order;
  if (!order)
    return {
      ok: false,
      order: null,
      reason: "이 토핑을 주문한 손님이 없어요. 주문표를 봐주세요.",
    };
  const result = scorePot(p, order.recipe);
  return {
    ok: result.value > 0,
    order,
    result,
    reason: result.value > 0 ? result.grade : result.reason,
  };
}
export function serve(g, index, orderId = null) {
  if (g.phase !== "play") return false;
  const p = g.pots[index];
  if (!p) return false;
  const check = previewServe(g, index, orderId);
  const { order, result } = check;
  if (!order) {
    emit(g, "error", check.reason, { pot: index });
    return false;
  }
  if (!result.value) {
    emit(g, "error", result.reason, { pot: index });
    return false;
  }
  g.combo = result.grade === "완벽해요!" ? g.combo + 1 : 0;
  const tip =
    result.grade === "완벽해요!" ? Math.min(300, (g.combo - 1) * 100) : 0;
  const earned = result.value + tip;
  g.earned += earned;
  g.total += earned;
  g.served++;
  g.pots[index] = emptyPot(g.rules);
  g.orders = g.orders.filter((o) => o.id !== order.id);
  addOrder(g);
  emit(
    g,
    "serve",
    `${result.grade} +${earned.toLocaleString("ko-KR")}원${tip ? ` (연속 팁 ${tip}원)` : ""}`,
    { pot: index, value: earned, grade: result.grade, order: order.id },
  );
  if (!g.practice && g.earned >= dayGoal(g)) {
    g.phase = g.day === 3 ? "won" : "day-clear";
    emit(
      g,
      "clear",
      g.day === 3
        ? "별 세 개 라면가게 달성! 고마워요!"
        : `${g.day}일차 목표 달성! 다음 영업도 부탁해요.`,
    );
  }
  return true;
}
export function tick(g, dt) {
  if (g.phase !== "play" || !Number.isFinite(dt) || dt <= 0) return;
  // Integrate bounded slices: CPU tests and real frames share identical heat semantics.
  let remaining = Math.min(dt, 300);
  while (remaining > 1e-8 && g.phase === "play") {
    const step = Math.min(remaining, 0.05);
    remaining -= step;
    g.clock += step;
    g.speechTime = Math.max(0, g.speechTime - step);
    if (!g.practice) g.time = Math.max(0, g.time - step);
    for (const [index, p] of g.pots.entries()) {
      if (p.ruined) continue;
      if (p.water) {
        p.age += step;
        if (p.noodle) p.noodleAge += step;
        if (p.age >= p.rules.waterBurn || p.noodleAge >= p.rules.softTo) {
          p.ruined = true;
          g.combo = 0;
          emit(g, "burn", "앗, 냄비가 탔어요! 새 냄비로 교체해요.", {
            pot: index,
          });
        }
      } else if (p.noodle || p.spice) {
        p.age += step;
        if (p.age >= p.rules.dryBurn) {
          p.ruined = true;
          emit(g, "burn", "물을 넣지 않으면 냄비가 타요!", { pot: index });
        }
      }
    }
    if (!g.practice) {
      for (const order of [...g.orders]) {
        order.patience = Math.max(0, order.patience - step);
        if (order.patience <= 0) {
          g.orders = g.orders.filter((o) => o !== order);
          g.missed++;
          g.combo = 0;
          addOrder(g);
          emit(g, "miss", "손님이 떠났어요. 다음 주문은 서둘러요!");
        }
      }
      if (g.time <= 0) {
        g.phase = "failed";
        emit(g, "fail", "영업시간이 끝났어요. 목표를 향해 다시 도전!");
      }
    }
  }
}
export function togglePause(g) {
  if (g.phase === "play") {
    g.previousPhase = "play";
    g.phase = "paused";
  } else if (g.phase === "paused") {
    g.phase = "play";
  }
}
export function advance(g) {
  if (g.phase === "day-clear") startDay(g, g.day + 1);
}
