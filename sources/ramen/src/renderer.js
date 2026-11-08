import {
  TOOL_NAMES,
  potStage,
  dayGoal,
  daySeconds,
  previewServe,
  isFinished,
  hasContents,
  missingText,
} from "./engine.js";
import {
  ellipse,
  round,
  text,
  path,
  tool,
  pot,
  burner,
  steam,
  tray,
  egg,
  scallion,
  mitt,
} from "./art.js";
import {
  WIDTH,
  HEIGHT,
  POT_POS,
  TOOL_POS,
  TRAY,
  TICKETS,
  SERVE_ZONE,
  hit,
} from "./layout.js";
export { WIDTH, HEIGHT, POT_POS, TOOL_POS, TRAY, TICKETS, SERVE_ZONE, hit };
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (k) => 1 - (1 - k) ** 3;
function badge(c, label, x, y, w = 170) {
  round(c, x - w / 2, y - 19, w, 38, 10, "#ffe8cd", "#c56b78", 2);
  text(c, label, x, y, 17);
}
// 물·면은 있는데 스프가 빠진 냄비: 면이 익어도 "완성"이 아니에요.
const needsSpice = (p) => p.water && p.noodle && !p.spice && !p.ruined;
function potStatus(p) {
  const r = p.rules,
    stage = potStage(p);
  if (needsSpice(p) && (stage === "ready" || stage === "soft"))
    return "스프를 넣어 주세요!";
  if (needsSpice(p) && stage === "cooking") return "스프도 넣어요!";
  return {
    empty: "물부터 부어 주세요",
    dry: "물이 없어요!",
    heating: `물 끓이는 중 · ${Math.max(1, Math.ceil(r.boil - p.age))}초`,
    boiling: p.noodle ? "보글보글!" : "보글보글! 면을 넣어요",
    cooking: `면 익는 중 · ${Math.max(1, Math.ceil(r.perfectFrom - p.noodleAge))}초`,
    ready: "완성! 쟁반으로 끌어요",
    soft: "면이 불어요! 빨리 서빙",
    burnt: "탄 냄비 · 수세미로 교체",
  }[stage];
}
// 냄비 아래 상태 알약: 다 익으면 초록, 불면 주황, 타면 검정으로 한눈에 보이게.
// 스프가 빠졌으면 면이 익었어도 빨간 알약으로 "스프를 넣어 주세요!".
// ts: 무대가 화면에 작게 보일 때 글씨 배율 (옆 냄비 알약과 겹치지 않게 1.3 까지만).
function statusPill(c, p, x, y, t, ts = 1) {
  const stage = potStage(p);
  const label = potStatus(p);
  const kind =
    needsSpice(p) && ["cooking", "ready", "soft"].includes(stage) ? "dry" : stage;
  const style = {
    ready: ["#2f7a45", "#fffbe8", "#1d4f2c"],
    soft: ["#e0823a", "#fff8ea", "#9a4f1d"],
    burnt: ["#3b3330", "#ffd9c7", "#1f1a18"],
    dry: ["#d9534f", "#fff5ef", "#8f2c2b"],
  }[kind] ?? ["#fff3dcee", "#8a3b4a", "#c58c86"];
  const k = Math.min(1.3, Math.max(1, ts)),
    size = 16 * k;
  c.font = `${size}px Galmuri, sans-serif`;
  const w = Math.min(200 * k, c.measureText(label).width + 26 * k);
  const grow = kind === "ready" ? 1 + Math.sin(t * 7) * 0.04 : 1;
  c.save();
  c.translate(x, y - (k - 1) * 8);
  c.scale(grow, grow);
  round(c, -w / 2, -12 * k, w, 24 * k, 12 * k, style[0], style[2], 2);
  text(c, label, 0, 1, size, style[1]);
  c.restore();
}
// 들고 있는 냄비를 놓으면 어떻게 될지 (상태를 바꾸지 않음).
// label: 무대 위 말풍선에 쓰는 짧은 말, text: 무대 밖 안내 줄(세로 휴대폰)에 쓰는 말.
// burnt: 탄 냄비는 쟁반 대신 수세미를 가리켜요.
export function serveHint(g, held) {
  const p = g.pots[held];
  if (!p || !hasContents(p)) return null;
  if (p.ruined)
    return {
      ok: false,
      burnt: true,
      check: null,
      label: "여기에 놓아 교체!",
      text: "탄 냄비는 수세미에 놓아 새 냄비로 바꿔요.",
    };
  const check = previewServe(g, held);
  if (check.ok)
    return {
      ok: true,
      check,
      label: "여기에 놓아요!",
      text: "쟁반이나 주문표에 놓으면 서빙돼요!",
    };
  const label =
    missingText(p) ??
    (check.result?.grade === "아직 설익었어요"
      ? `아직 덜 익었어요 · ${Math.max(1, Math.ceil(p.rules.perfectFrom - p.noodleAge))}초`
      : check.order
        ? (check.result?.grade ?? "서빙할 수 없어요")
        : "주문과 토핑이 달라요");
  return { ok: false, check, label, text: label };
}
// 서빙·교체 구역 위에 뜨는 말풍선과 아래 화살표. 화살표 끝이 (x, tipY) 를 가리켜요.
function callout(c, label, x, tipY, ok, ts, bob) {
  const fill = ok ? "#2f7a45" : "#b5532f",
    stroke = ok ? "#1d4f2c" : "#7c3015",
    size = 21 * ts;
  c.font = `${size}px Galmuri, sans-serif`;
  const w = c.measureText(label).width + 40 * ts,
    h = 40 * ts;
  const cx = Math.min(WIDTH - w / 2 - 6, Math.max(w / 2 + 6, x));
  const arrowTop = tipY - 20 * ts + bob,
    top = arrowTop - 15 * ts - h;
  round(c, cx - w / 2, top, w, h, h / 2, fill, stroke, 3);
  text(c, label, cx, top + h / 2 + 1, size, "#fffbe8");
  path(
    c,
    `M${x - 14 * ts} ${arrowTop}L${x + 14 * ts} ${arrowTop} ${x} ${tipY + bob}Z`,
    fill,
    null,
  );
}
function recipeIcons(c, recipe, x, y) {
  text(c, "면·스프", x, y, 14, "#95545b");
  if (recipe.egg) egg(c, x + (recipe.green ? -18 : 0), y + 21, 0.29, true);
  if (recipe.green) scallion(c, x + (recipe.egg ? 18 : 0), y + 21, 0.29, true);
}
// 이 도구를 이 냄비에 쓰면 받아 주는지 (도구를 고르거나 끌 때 냄비에 점선 고리로 표시)
function accepts(p, id) {
  if (!id) return false;
  if (id === "mitt") return isFinished(p);
  if (id === "wash") return p.ruined;
  if (p.ruined || p[id]) return false;
  // 물은 빈 냄비에, 나머지는 물이 있는 냄비에 (물 없이 넣으면 타요)
  return id === "water" ? true : p.water;
}
// 양손 장갑으로 냄비 손잡이를 잡은 모습
function carriedPot(c, p, x, y, t, s = 1) {
  ellipse(c, x, y + 52 * s, 92 * s, 20 * s, "#3a1d1438");
  pot(c, x, y, p, t, false, s);
  c.save();
  c.translate(x - 96 * s, y - 14 * s);
  c.scale(-1, 1);
  mitt(c, 0, 0, 0.62 * s, -0.5);
  c.restore();
  mitt(c, x + 96 * s, y - 14 * s, 0.62 * s, -0.5);
}
function dashedArrow(c, x0, y0, x1, y1, color, t) {
  const cx = (x0 + x1) / 2,
    cy = Math.min(y0, y1) - 120;
  c.save();
  c.strokeStyle = color;
  c.lineWidth = 6;
  c.lineCap = "round";
  c.setLineDash([16, 14]);
  c.lineDashOffset = -t * 40;
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(cx, cy, x1, y1);
  c.stroke();
  c.setLineDash([]);
  const a = Math.atan2(y1 - cy, x1 - cx);
  c.translate(x1, y1);
  c.rotate(a);
  path(c, "M8 0L-14-12-9 0-14 12Z", color, color, 4);
  c.restore();
}
export function draw(c, g, ui, bg) {
  c.clearRect(0, 0, WIDTH, HEIGHT);
  if (bg) c.drawImage(bg, 0, 0, WIDTH, HEIGHT);
  else {
    c.fillStyle = "#294138";
    c.fillRect(0, 0, WIDTH, HEIGHT);
  }
  const t = ui.reducedMotion ? 0 : g.clock;
  const pulse = 0.5 + 0.5 * Math.sin(t * 6);
  const held = ui.heldPot ?? null;
  const carrying = held !== null && g.pots[held] && hasContents(g.pots[held]);
  const dragging = carrying && ui.carryMode === "drag" && ui.pointer;
  const fx = ui.fx ?? [];
  const armed = ui.armed?.tool ?? null;
  const wanted = ui.drag ?? armed;
  const ts = ui.textScale ?? 1;
  const WASH = TOOL_POS.find((p) => p.id === "wash");
  // 들고 있는 냄비가 받아질지 미리 계산 (상태를 바꾸지 않음)
  const hint = carrying ? serveHint(g, held) : null;
  const check = hint?.check ?? null;
  const burntHeld = !!hint?.burnt;
  if (!ui.preview) {
    // Top strip is part of the kitchen, not a dashboard wrapper.
    path(
      c,
      "M0 0H1200V79Q1170 68 1140 79Q1110 68 1080 79Q1050 68 1020 79Q990 68 960 79Q930 68 900 79Q870 68 840 79Q810 68 780 79Q750 68 720 79Q690 68 660 79Q630 68 600 79Q570 68 540 79Q510 68 480 79Q450 68 420 79Q390 68 360 79Q330 68 300 79Q270 68 240 79Q210 68 180 79Q150 68 120 79Q90 68 60 79Q30 68 0 79Z",
      "#233e34",
      "#183027",
      3,
    );
    text(c, "보글보글 라면가게", 172, 36, 31, "#fff5d8");
    text(c, `${g.day}일차 · ${g.rules.name}`, 383, 22, 17, "#fff5d8");
    text(
      c,
      g.practice ? "연습 중" : `${Math.ceil(g.time)} 초`,
      383,
      52,
      23,
      "#fff5d8",
    );
    round(c, 450, 19, 248, 38, 14, "#102e25", "#b9bd91", 2);
    round(
      c,
      455,
      24,
      238 * (g.time / daySeconds(g)),
      28,
      10,
      "#b1c66c",
    );
    text(
      c,
      `${g.earned.toLocaleString("ko-KR")} / ${dayGoal(g).toLocaleString("ko-KR")} 원`,
      848,
      38,
      23,
      "#fff4c9",
    );
    text(c, `여분 냄비 ${Math.max(0, g.spares)}`, 1093, 23, 17, "#fff5df");
    text(
      c,
      g.combo > 1 ? `${g.combo} 연속 완벽!` : "정성 한 냄비",
      1093,
      51,
      18,
      "#fff5df",
    );
  }
  // Ingredient shelves contain live draggable sprites, not pictures baked into art.
  for (const p of TOOL_POS.slice(0, 4)) {
    if (armed === p.id || ui.drag === p.id) {
      c.save();
      c.shadowColor = "#ffe27a";
      c.shadowBlur = 22;
      round(
        c,
        p.x - p.w / 2 + 3,
        p.y - p.h / 2 + 3,
        p.w - 6,
        p.h - 4,
        14,
        `rgba(255,240,170,${0.3 + pulse * 0.25})`,
        "#ffe27a",
        5,
      );
      c.restore();
    } else if (g.selection === p.id) {
      round(
        c,
        p.x - p.w / 2 + 5,
        p.y - p.h / 2 + 6,
        p.w - 10,
        p.h - 8,
        12,
        "#fff0b84d",
        "#fff3bc",
        3,
      );
    }
    if (p.id === "egg") {
      egg(c, p.x - 30, p.y, 0.7);
      egg(c, p.x + 29, p.y + 5, 0.71);
    } else if (p.id === "green") {
      tool(c, p.id, p.x, p.y + 2, 0.9);
    } else {
      tool(c, p.id, p.x, p.y, 0.89);
    }
    if (!ui.preview)
      badge(
        c,
        `${TOOL_NAMES[p.id]}  [${{ noodle: "N", spice: "S", egg: "E", green: "G" }[p.id]}]`,
        p.x,
        p.y + 51,
        120,
      );
  }
  const matchSlot = check?.order ? g.orders.indexOf(check.order) : -1;
  // Handwritten order tickets are placed by the pass, leaving the chef visible.
  for (const [i, o] of g.orders.entries()) {
    const { x, y } = TICKETS[i] ?? { x: 937 + i * 139, y: 433 };
    if (i === matchSlot) {
      c.save();
      c.shadowColor = check.ok ? "#9cff9c" : "#ffb07a";
      c.shadowBlur = 24;
      round(
        c,
        x - 76,
        y - 86,
        152,
        156,
        14,
        null,
        check.ok ? "#7fe08a" : "#ffb07a",
        5 + pulse * 2,
      );
      c.restore();
    }
    c.save();
    c.translate(x, y);
    c.rotate(i ? 0.035 : -0.025);
    path(
      c,
      "M-68-71L68-71 68 60 59 53 49 60 39 53 29 60 19 53 9 60-1 53-11 60-21 53-31 60-41 53-51 60-60 53-68 60Z",
      "#fff5da",
      "#b76a71",
      2,
    );
    round(c, -13, -78, 26, 14, 3, "#da8c68", "#986341", 2);
    text(c, `주문 ${o.id}`, 0, -48, 16, "#b35568");
    text(
      c,
      o.recipe.name,
      0,
      -22,
      o.recipe.name.length > 7 ? 14 : 17,
      "#7a3443",
    );
    recipeIcons(c, o.recipe, 0, -3);
    round(c, -48, 40, 96, 9, 4, "#f0c4b1");
    round(
      c,
      -48,
      40,
      (96 * o.patience) / o.maxPatience,
      9,
      4,
      o.patience < 15 ? "#ea675c" : "#7fa579",
    );
    c.restore();
    if (i === matchSlot && check.ok) {
      const k = Math.min(1.4, ts),
        top = y - 88 - 28 * k;
      round(c, x - 44 * k, top, 88 * k, 28 * k, 14 * k, "#2f7a45", "#1d4f2c", 2);
      text(c, "이 손님!", x, top + 14 * k + 1, 15 * k, "#fffbe8");
      path(c, `M${x - 8} ${y - 89}L${x + 8} ${y - 89} ${x} ${y - 80}Z`, "#2f7a45", null);
    }
  }
  if (!ui.preview) {
    const speech = g.speechTime > 0 ? g.speech : "토핑은 물이 끓을 때!";
    round(c, 585, 105, 200, 111, 20, "#fff8e7", "#c57679", 3);
    path(c, "M773 179L802 198 776 162", "#fff8e7", "#c57679", 3);
    wrap(c, speech, 685, 134, 16, 172, 24);
  }
  // Stove enamel and individual burner rings are interactive foreground paths.
  path(c, "M74 498H595L614 819 57 819Z", "#244a3e", "#172f27", 3);
  path(c, "M60 818H615V853H55Z", "#183b30", "#11291f", 3);
  const snapK =
    ui.snap && !ui.reducedMotion
      ? clamp01((g.clock - ui.snap.start) / 0.28)
      : 1;
  for (const [i, pos] of POT_POS.entries()) {
    const p = g.pots[i],
      isHeld = carrying && held === i,
      snapping = ui.snap?.pot === i && snapK < 1,
      stage = potStage(p);
    burner(
      c,
      pos.x,
      pos.y + 9,
      !p.ruined && (p.water || p.noodle || p.spice),
      t,
    );
    if (isHeld) {
      // 비어 있는 화구: 돌아올 자리를 점선으로
      c.save();
      c.setLineDash([10, 9]);
      ellipse(c, pos.x, pos.y + 4, 92, 34, "#fff3c41f", "#fff3c4aa", 3);
      c.restore();
    } else if (!snapping) {
      // 노란 "다 됐어요" 빛은 스프까지 들어간 냄비에만
      const done = stage === "ready" && p.spice;
      if (done || (wanted && accepts(p, wanted))) {
        c.save();
        c.shadowColor = done ? "#ffe066" : "#fff6c8";
        c.shadowBlur = 26;
        if (wanted && accepts(p, wanted) && !done) c.setLineDash([12, 10]);
        ellipse(
          c,
          pos.x,
          pos.y - 2,
          116 + pulse * 5,
          70 + pulse * 3,
          done ? `rgba(255,226,102,${0.18 + pulse * 0.2})` : null,
          done ? "#ffe066" : "#fff6c8",
          4,
        );
        c.restore();
      }
      pot(
        c,
        pos.x,
        pos.y,
        p,
        t,
        ui.hover?.kind === "pot" && ui.hover.index === i,
      );
      if (p.ruined || (p.water && p.age >= p.rules.boil))
        steam(c, pos.x, pos.y, t, p.ruined);
    }
    ellipse(c, pos.x - 110, pos.y + 43, 15, 15, "#fff0ce", "#bc7381", 2);
    text(c, String(i + 1), pos.x - 110, pos.y + 43, 20, "#9a4261");
    const yy = pos.y + 84,
      r = p.rules;
    round(c, pos.x - 95, yy - 8, 190, 15, 6, "#eaa38e", "#a65f55", 1.5);
    if (p.water) {
      const pct = p.noodle
        ? Math.min(1, p.noodleAge / r.softTo)
        : Math.min(0.33, p.age / 15);
      round(
        c,
        pos.x - 93,
        yy - 6,
        186 * pct,
        11,
        5,
        stage === "ready"
          ? "#87b97e"
          : stage === "soft" || stage === "burnt"
            ? "#d45853"
            : "#ffd15d",
      );
    }
    if (p.noodle) {
      // 완벽 구간: 두 초록 선 사이를 옅은 초록으로 칠해 보여 줘요.
      const a = pos.x - 95 + (190 * r.perfectFrom) / r.softTo,
        b = pos.x - 95 + (190 * r.perfectTo) / r.softTo;
      c.fillStyle = "#87d39233";
      c.fillRect(a, yy - 8, b - a, 15);
      c.fillStyle = "#3f7f4b";
      c.fillRect(a, yy - 10, 3, 19);
      c.fillRect(b, yy - 10, 3, 19);
    }
    if (!isHeld) statusPill(c, p, pos.x, pos.y + 62, t, ts);
  }
  for (const id of ["water", "mitt", "wash"]) {
    const p = TOOL_POS.find((p) => p.id === id);
    if (id === "wash" && burntHeld) {
      // 탄 냄비를 들면 쟁반 대신 수세미가 빛나요.
      c.save();
      c.shadowColor = "#ffe066";
      c.shadowBlur = 40;
      ellipse(
        c,
        p.x,
        p.y + 4,
        84 + pulse * 6,
        58 + pulse * 4,
        `rgba(255,236,140,${0.35 + pulse * 0.2})`,
        "#ffe066",
        4,
      );
      c.restore();
    }
    const strong = armed === id || ui.drag === id;
    if (strong || g.selection === id) {
      c.save();
      if (strong) {
        c.shadowColor = "#ffe27a";
        c.shadowBlur = 22;
      }
      ellipse(
        c,
        p.x,
        p.y + 42,
        (id === "water" ? 91 : 61) + (strong ? pulse * 6 : 0),
        22,
        strong ? `rgba(255,236,150,${0.45 + pulse * 0.3})` : "#fff4caaa",
        strong ? "#ffe27a" : "#fff5c1",
        strong ? 5 : 3,
      );
      c.restore();
    }
    tool(c, id, p.x, p.y, id === "water" ? 0.93 : id === "mitt" ? 1.1 : 0.88);
    if (!ui.preview)
      badge(
        c,
        `${TOOL_NAMES[id]} [${{ water: "W", mitt: "M", wash: "X" }[id]}]`,
        p.x,
        p.y + (id === "water" ? 100 : 60),
        id === "water" ? 172 : 126,
      );
  }
  // 서빙 구역: 냄비를 들면 오른쪽 카운터 전체가 빛나요. 받을 수 없으면 주황빛과 이유.
  // 나이가 음수인(지난 날의) 효과는 쓰지 않아요. 흔들림 폭이 커지지 않게.
  const reject = fx.find(
    (f) => f.kind === "reject" && g.clock >= f.start && g.clock - f.start < 0.45,
  );
  const shake = reject
    ? Math.sin((g.clock - reject.start) * 60) *
      10 *
      (1 - (g.clock - reject.start) / 0.45)
    : 0;
  if (carrying && !burntHeld) {
    const ok = hint.ok;
    const glow = ok ? "#ffe066" : "#ffad66";
    c.save();
    c.setLineDash([18, 12]);
    c.lineDashOffset = -t * 30;
    round(
      c,
      SERVE_ZONE.x0 + 10,
      SERVE_ZONE.y0 + 8,
      SERVE_ZONE.x1 - SERVE_ZONE.x0 - 22,
      SERVE_ZONE.y1 - SERVE_ZONE.y0 - 18,
      28,
      ok
        ? `rgba(255,232,120,${0.1 + pulse * 0.08})`
        : `rgba(255,150,90,${0.08 + pulse * 0.06})`,
      glow,
      4,
    );
    c.restore();
    c.save();
    c.shadowColor = glow;
    c.shadowBlur = 46;
    ellipse(
      c,
      TRAY.x + shake,
      TRAY.y - 6,
      165 + pulse * 8,
      78 + pulse * 4,
      ok ? "rgba(255,236,140,0.55)" : "rgba(255,170,110,0.45)",
    );
    c.restore();
  }
  tray(c, TRAY.x + shake, TRAY.y, carrying);
  if (!ui.preview)
    badge(c, "완성 냄비를 여기로!", TRAY.x, TRAY.y + 88, 239);
  if (!carrying && !fx.some((f) => f.kind === "coin"))
    text(c, "SERVE", TRAY.x, TRAY.y - 105, 23, "#9a5465");
  if (
    g.phase === "play" &&
    !carrying &&
    (armed === "mitt" || (g.selection === "mitt" && !armed))
  )
    text(c, "냄비를 누르고 → 쟁반", 1030, 615, 17, "#8c4857");
  // Chef reactions are driven by cooking events (sparkle, blush, sweat, speech),
  // while the detailed character itself belongs to the original background plate.
  const event = g.events.at(-1);
  if (g.speechTime > 1.5 && event) {
    if (["error", "burn", "miss"].includes(event.type)) {
      path(
        c,
        "M877 286Q861 316 876 319Q895 320 877 286",
        "#a9dfe9",
        "#75aebe",
        2,
      );
    }
    if (["serve", "clear"].includes(event.type)) {
      for (const [xx, yy] of [
        [784, 244],
        [900, 216],
        [913, 297],
      ]) {
        path(
          c,
          `M${xx} ${yy - 13}L${xx + 4} ${yy - 3} ${xx + 13} ${yy} ${xx + 4} ${yy + 3} ${xx} ${yy + 13} ${xx - 4} ${yy + 3} ${xx - 13} ${yy} ${xx - 4} ${yy - 3}Z`,
          "#fff3ae",
          "#efb74b",
          1.5,
        );
      }
    }
  }
  if (ui.pour) {
    const age = g.clock - ui.pour.start;
    if (age < 0.65) {
      const pos = POT_POS[ui.pour.pot];
      c.save();
      c.strokeStyle = "#9ddce2";
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(pos.x + 20, pos.y - 148);
      c.quadraticCurveTo(pos.x + 3, pos.y - 103, pos.x, pos.y - 30);
      c.stroke();
      tool(c, "water", pos.x + 112, pos.y - 114, 0.63, -0.5);
      c.restore();
    }
  }
  if (ui.drop) {
    const age = g.clock - ui.drop.start;
    if (age < 0.5) {
      const pos = POT_POS[ui.drop.pot];
      const lift = (1 - age / 0.5) * 100;
      tool(c, ui.drop.tool, pos.x, pos.y - 30 - lift, 0.6);
    }
  }
  // 놓친 냄비가 화구로 미끄러져 돌아가요.
  if (ui.snap && snapK < 1 && g.pots[ui.snap.pot]) {
    const home = POT_POS[ui.snap.pot],
      k = easeOut(snapK);
    const x = ui.snap.x + (home.x - ui.snap.x) * k,
      y = ui.snap.y + (home.y - ui.snap.y) * k - Math.sin(k * Math.PI) * 40;
    pot(c, x, y, g.pots[ui.snap.pot], t, false, 0.85 + 0.15 * k);
  }
  if (carrying && !dragging) {
    // 탭·키보드로 들어 올린 냄비: 제자리에서 떠 있고 쟁반까지 점선 화살표
    const pos = POT_POS[held],
      float = Math.sin(t * 4) * 4;
    carriedPot(c, g.pots[held], pos.x, pos.y - 30 + float, t, 1);
    statusPill(c, g.pots[held], pos.x, pos.y + 62, t, ts);
    dashedArrow(
      c,
      pos.x + 120,
      pos.y - 70,
      burntHeld ? WASH.x - 30 : TRAY.x - 150,
      burntHeld ? WASH.y - 55 : TRAY.y - 30,
      hint.ok || burntHeld ? "#ffe066" : "#ffad66",
      t,
    );
  }
  // 끄는 냄비·도구는 포인터가 무대 끝에 닿아도 무대 안에 다 보이게 그려요.
  const inside = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  if (ui.pointer && ui.drag)
    tool(
      c,
      ui.drag,
      inside(ui.pointer.x, 60, WIDTH - 60),
      inside(ui.pointer.y, 60, HEIGHT - 50),
      0.73,
    );
  if (dragging) {
    const x = inside(ui.pointer.x, 112, WIDTH - 112),
      y = inside(ui.pointer.y - 12, 78, HEIGHT - 58);
    carriedPot(c, g.pots[held], x, y, t, 0.85);
  }
  // 놓을 곳 말풍선은 끄는 냄비 위에 그려 늘 읽히게 해요 (탄 냄비는 쟁반 대신 수세미를 가리켜요).
  if (carrying) {
    const bob = Math.sin(t * 5) * 5,
      labelScale = Math.min(1.5, ts);
    if (burntHeld) callout(c, hint.label, WASH.x, WASH.y - 50, true, labelScale, bob);
    else callout(c, hint.label, TRAY.x, 660, hint.ok, labelScale, bob);
  }
  // 서빙 성공: 동전과 금액이 쟁반 위로 떠올라요.
  for (const f of fx) {
    if (f.kind !== "coin") continue;
    const k = clamp01((g.clock - f.start) / 1.4);
    const y = f.y - 30 - easeOut(k) * 110;
    let alpha = 1 - k ** 3;
    // 다음 냄비를 바로 들면 금액 글씨가 "여기에 놓아요!" 말풍선과 겹치지 않게 0.2초 만에 걷어 내요.
    if (carrying)
      alpha *= clamp01(
        1 - (g.clock - Math.max(f.start, ui.liftedAt ?? f.start)) / 0.2,
      );
    if (alpha <= 0) continue;
    c.save();
    c.globalAlpha = alpha;
    ellipse(c, f.x - 62, y, 22, 22, "#ffd23f", "#b77a12", 4);
    text(c, "원", f.x - 62, y + 1, 18, "#8a5a07");
    c.lineWidth = 6;
    c.strokeStyle = "#3a1d14";
    c.font = "34px Galmuri, sans-serif";
    c.textAlign = "left";
    c.strokeText(f.text, f.x - 30, y);
    text(c, f.text, f.x - 30, y, 34, "#fff3a8", "left");
    text(c, f.grade, f.x + 30, y - 36, 19, "#fffbe8");
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + k * 2;
      const rr = 40 + easeOut(k) * 70;
      ellipse(
        c,
        f.x + Math.cos(a) * rr,
        f.y - 20 + Math.sin(a) * rr * 0.6,
        5,
        5,
        "#fff3ae",
        "#efb74b",
        2,
      );
    }
    c.restore();
  }
  // 세로 휴대폰(domHints)에서는 무대 아래 큰 글씨 줄이 대신 보여 줘요.
  if (ui.toast && ui.toast.time > 0 && !ui.domHints) {
    // 화구 아래 빈 자리에 띄워 도구 이름표를 가리지 않아요. 작은 화면에서는 글씨를 키워요.
    const size = (ui.toast.message.length > 28 ? 15 : 16) * ts;
    c.font = `${size}px Galmuri, sans-serif`;
    const w = Math.min(
      WIDTH - 20,
      540 * ts,
      Math.max(360, c.measureText(ui.toast.message).width + 44 * ts),
    );
    const h = 34 * ts,
      cx = Math.min(WIDTH - w / 2 - 10, Math.max(335, w / 2 + 10));
    round(c, cx - w / 2, 890 - h, w, h, 12, "#fff5dd", "#bf697b", 2);
    text(c, ui.toast.message, cx, 890 - h / 2, size, "#8f415a");
  }
}
function wrap(c, str, x, y, size, width, lineHeight) {
  let line = "",
    row = 0;
  for (const char of str) {
    c.font = `${size}px Galmuri, sans-serif`;
    if (c.measureText(line + char).width > width && line) {
      text(c, line, x, y + row * lineHeight, size);
      line = char;
      row++;
    } else line += char;
  }
  if (line) text(c, line, x, y + row * lineHeight, size);
}
