// 포인터·탭·키보드 입력을 조리 동작으로 바꾸는 순수 상태 기계입니다 (DOM 없음, 테스트 가능).
// 좌표는 모두 1200×900 무대 좌표입니다.
//
// 서빙 규칙 (장갑 단계 없음):
//   · 냄비를 눌러 끌면 바로 들려요. 오른쪽 카운터(쟁반·주문표 근처) 어디에 놓아도 서빙돼요.
//   · 다 익은 냄비를 한 번 누르면 들어 올려지고, 쟁반이나 주문표를 누르면 서빙돼요.
//   · 서빙이 안 되면(덜 익음·토핑 다름) 냄비는 제자리로 돌아오고 이유를 알려 줘요.
//   · 들고 있는 냄비를 수세미에 놓으면 탄 냄비만 새 냄비로 바꿔요. 다 익은 라면은 버리지 않아요.
//   · 손가락이 조금 흔들려도(화면 10px 안쪽, 또는 같은 냄비·도구 위에서 떼면) 탭이에요.
//   · 키보드: M → 냄비 번호 → Enter (기존 그대로).
import {
  select,
  addIngredient,
  serve,
  wash,
  isFinished,
  hasContents,
  potHint,
  TOOL_NAMES,
} from "./engine.js";
import { hit, dropTarget, TRAY } from "./layout.js";

// 이보다 덜 움직이면 탭으로 봐요 (무대 px, 가장 작은 값). 화면에 작게 보이는 무대(휴대폰)에서는
// main.js 가 화면 픽셀 기준(손가락 10px·마우스 6px)으로 바꾼 더 큰 값을 down() 에 넘겨요.
export const MOVE_SLOP = 12;
const BASE = ["water", "noodle", "spice"];
const KEYS = {
  w: "water",
  n: "noodle",
  s: "spice",
  e: "egg",
  g: "green",
  m: "mitt",
  x: "wash",
};

export function createUi(extra = {}) {
  return {
    preview: false,
    pointer: null,
    hover: null,
    pressed: null,
    drag: null, // 끌고 있는 도구 id
    heldPot: null, // 들고 있는 냄비 번호
    carryMode: null, // 'drag' 끌고 있음 | 'lift' 탭/키보드로 들어 올림
    armed: null, // 눌러서 고른 도구 (다음 냄비 탭에 한 번 사용)
    snap: null, // 놓친 냄비가 제자리로 돌아가는 애니메이션
    fx: [], // 서빙 동전·거절 흔들림
    pour: null,
    drop: null,
    toast: null,
    liftedAt: null, // 마지막으로 냄비를 든 시각 (서빙 동전 글씨를 빨리 걷어 내는 데 사용)
    textScale: 1, // 무대가 화면에 작게 보일 때 안내 글씨를 키우는 배율 (main.js 가 정해요)
    domHints: false, // 세로 휴대폰: 알림을 무대 아래 큰 글씨 줄로 보여 줘요 (main.js)
    reducedMotion: false,
    ...extra,
  };
}

export function createControls(g, ui) {
  const say = (message, time = 2.4) => (ui.toast = { message, time });

  function putDown(from = null) {
    if (ui.heldPot !== null && from)
      ui.snap = { pot: ui.heldPot, x: from.x, y: from.y, start: g.clock };
    ui.heldPot = null;
    ui.carryMode = null;
  }
  // keyboard: 키보드·접근성 버튼으로 들었을 때만 Enter 안내를 보여 줘요 (터치에는 뜻이 없어요).
  function lift(index, mode, keyboard = false) {
    const p = g.pots[index];
    if (!p || !hasContents(p)) {
      say("빈 냄비예요. 주전자를 끌어 와 물부터!");
      return false;
    }
    ui.heldPot = index;
    ui.carryMode = mode;
    ui.armed = null;
    ui.snap = null;
    ui.liftedAt = g.clock;
    g.focus = index;
    if (mode === "lift")
      say(
        isFinished(p)
          ? keyboard
            ? "Enter 로 서빙! (쟁반을 눌러도 돼요)"
            : "쟁반이나 주문표를 누르면 서빙!"
          : p.ruined
            ? "탄 냄비예요. 수세미를 누르면 새 냄비로 바꿔요."
            : `${potHint(p)} 다시 누르면 내려놓아요.`,
        3,
      );
    return true;
  }
  function serveHeld(target = { kind: "tray" }, from = null) {
    if (ui.heldPot === null) {
      say("다 익은 냄비를 쟁반으로 끌어 오세요. (키보드는 M → 번호)");
      return false;
    }
    const index = ui.heldPot;
    const orderId =
      target.kind === "ticket" ? (g.orders[target.slot]?.id ?? null) : null;
    if (serve(g, index, orderId)) {
      // 목표를 채운 그릇은 serve 뒤에 clear 이벤트가 붙으므로 마지막 serve 를 찾아요.
      const ev = g.events.findLast((e) => e.type === "serve");
      ui.fx.push({
        kind: "coin",
        text: `+${ev.value.toLocaleString("ko-KR")}원`,
        grade: ev.grade,
        x: TRAY.x,
        y: TRAY.y - 20,
        start: g.clock,
      });
      ui.heldPot = null;
      ui.carryMode = null;
      ui.snap = null;
      return true;
    }
    ui.fx.push({ kind: "reject", start: g.clock });
    const p = g.pots[index];
    say(
      p.water && p.noodle && p.spice && !p.ruined && p.noodleAge < p.rules.perfectFrom
        ? `아직 설익었어요! ${Math.max(1, Math.ceil(p.rules.perfectFrom - p.noodleAge))}초만 더 기다려요.`
        : g.speech,
      3,
    );
    putDown(from ?? { x: TRAY.x, y: TRAY.y - 30 });
    return false;
  }
  function washHeld() {
    const index = ui.heldPot;
    putDown(null);
    wash(g, index);
  }
  // 들고 있는 냄비를 수세미에 놓거나 수세미를 누르면: 탄 냄비만 새 냄비로 바꿔요.
  // 수세미는 냄비 4번과 쟁반 사이, 끄는 길목에 있어서 다 익은 라면을 실수로 버리지 않게 막아요.
  // 일부러 버리려면 수세미를 냄비로 끌거나 수세미 → 냄비 순서로 누르면 돼요.
  function dropOnWash(from) {
    const p = g.pots[ui.heldPot];
    if (p?.ruined) return void washHeld();
    say(
      isFinished(p)
        ? "다 익은 라면은 버리지 않아요. 쟁반으로 옮겨요!"
        : "수세미는 탄 냄비만 바꿔요. 버리려면 수세미를 냄비로 끌어요.",
      2.8,
    );
    if (from) putDown(from); // 끌던 냄비는 화구로 돌아가고, 탭으로 든 냄비는 계속 들고 있어요.
  }
  // 도구 위에서 누르고 뗀 경우 (손가락이 조금 흔들려도 같은 도구 위면 탭이에요)
  function tapTool(tool) {
    // 들어 올린 냄비가 있을 때 수세미를 누르면 그 냄비를 설거지해요 (탄 냄비만).
    if (tool === "wash" && ui.heldPot !== null) return dropOnWash(null);
    // 도구 탭 = 고르기. 같은 도구를 다시 누르면 풀려요.
    if (ui.armed?.tool === tool) {
      ui.armed = null;
      say(`${TOOL_NAMES[tool]} 내려놓기`, 1.4);
      return;
    }
    putDown();
    ui.armed = { tool };
    say(
      tool === "wash"
        ? "수세미 들기 · 바꿀 냄비를 눌러요"
        : tool === "mitt"
          ? "장갑 끼기 · 들 냄비를 눌러요"
          : `${TOOL_NAMES[tool]} 들기 · 넣을 냄비를 눌러요`,
      3,
    );
  }
  // 도구를 냄비에 쓰기. 다 익은 냄비에 기본 재료를 또 쓰려 하면 "들기"로 알아들어요.
  function applyTool(tool, index) {
    const p = g.pots[index];
    if (!p) return;
    if (tool === "mitt") return void lift(index, "lift");
    if (BASE.includes(tool) && isFinished(p)) return void lift(index, "lift");
    addIngredient(g, index, tool);
  }
  function tapPot(index) {
    const p = g.pots[index];
    if (ui.heldPot === index) {
      putDown();
      say("냄비를 내려놓았어요.", 1.6);
      return;
    }
    if (ui.armed) {
      const tool = ui.armed.tool;
      ui.armed = null;
      putDown();
      applyTool(tool, index);
      return;
    }
    if (isFinished(p)) {
      lift(index, "lift");
      return;
    }
    putDown();
    g.focus = index;
    say(potHint(p), 2.2);
  }
  const serves = (where) => where?.kind === "tray" || where?.kind === "ticket";

  return {
    // slop: 이번 누름의 탭 허용 흔들림(무대 px). MOVE_SLOP 보다 작게는 안 써요.
    down(x, y, slop = MOVE_SLOP) {
      if (g.phase !== "play") return;
      ui.pointer = { x, y };
      const target = hit(x, y);
      ui.pressed = {
        target,
        start: { x, y },
        moved: false,
        slop: Math.max(MOVE_SLOP, slop),
        // 이미 들어 올린 냄비를 다시 누른 것인지 (흔들린 탭이면 내려놓기로 봐요)
        wasHeld: target?.kind === "pot" && ui.heldPot === target.index,
      };
      if (target?.kind === "tool") {
        select(g, target.id);
        ui.drag = target.id;
      }
    },
    move(x, y) {
      ui.pointer = { x, y };
      ui.hover = hit(x, y);
      const pr = ui.pressed;
      if (!pr || pr.moved) return;
      if (Math.hypot(x - pr.start.x, y - pr.start.y) <= pr.slop) return;
      pr.moved = true;
      // 냄비를 누른 채 움직이면 장갑 없이 바로 들려요.
      if (pr.target?.kind === "pot" && !ui.drag) lift(pr.target.index, "drag");
    },
    up(x, y) {
      const pr = ui.pressed;
      ui.pressed = null;
      if (g.phase !== "play") return this.cancel();
      ui.pointer = { x, y };
      if (!pr) return;
      const target = hit(x, y);
      if (ui.drag) {
        const tool = ui.drag;
        ui.drag = null;
        if (!pr.moved || (target?.kind === "tool" && target.id === tool))
          return tapTool(tool);
        if (target?.kind === "pot") applyTool(tool, target.index);
        else say("재료와 도구는 냄비 위에서 놓아 주세요.", 1.8);
        return;
      }
      if (ui.heldPot !== null && ui.carryMode === "drag") {
        const index = ui.heldPot;
        const where = dropTarget(x, y);
        if (serves(where)) serveHeld(where, { x, y });
        else if (where?.kind === "wash") dropOnWash({ x, y });
        else if (target?.kind === "pot" && target.index === index) {
          // 제 냄비 위에서 뗐으면 손가락이 흔들린 탭이에요: 탭처럼 들어 올리거나 내려놓아요.
          putDown();
          if (pr.wasHeld) say("냄비를 내려놓았어요.", 1.6);
          else tapPot(index);
        } else {
          putDown({ x, y });
          if (isFinished(g.pots[index]))
            say("쟁반 쪽(오른쪽 아래)에 놓아야 서빙돼요.", 2.4);
        }
        return;
      }
      if (pr.moved) {
        // 들어 올린 냄비가 있으면 쟁반·주문표를 누르다 미끄러져도 서빙으로 봐요.
        if (ui.heldPot !== null && serves(dropTarget(x, y)))
          serveHeld(dropTarget(x, y), null);
        return;
      }
      if (target?.kind === "pot") return tapPot(target.index);
      const where = dropTarget(x, y);
      if (serves(where)) {
        if (ui.heldPot !== null) serveHeld(where, null);
        else
          say("다 익은 냄비를 끌어 오거나, 냄비 → 쟁반 순서로 눌러요.", 2.6);
        return;
      }
      if (where?.kind === "wash" && ui.heldPot !== null) return dropOnWash(null);
      if (ui.heldPot !== null) {
        putDown();
        say("냄비를 내려놓았어요.", 1.6);
      }
      ui.armed = null;
    },
    cancel() {
      ui.drag = null;
      ui.pressed = null;
      if (ui.heldPot !== null && ui.carryMode === "drag") putDown(ui.pointer);
    },
    // 일시정지·창 전환 때 모두 내려놓기
    reset() {
      ui.drag = null;
      ui.pressed = null;
      ui.armed = null;
      ui.heldPot = null;
      ui.carryMode = null;
      ui.snap = null;
    },
    // 새 영업일·처음 화면으로 갈 때: 지난 날의 동전·흔들림·물 붓기·알림을 모두 지워요.
    // (startDay 가 g.clock 을 0으로 되돌리므로 남겨 두면 효과가 멈춘 채 화면에 남아요.)
    clearEffects() {
      this.reset();
      ui.fx = [];
      ui.pour = null;
      ui.drop = null;
      ui.toast = null;
      ui.hover = null;
      ui.liftedAt = null;
    },
    // 키보드: W N S E G M X 로 고르고 1–4 로 냄비, Enter 서빙, Esc 취소
    key(k) {
      if (g.phase !== "play") return false;
      if (k === "escape") {
        this.reset();
        return true;
      }
      if (KEYS[k]) {
        ui.drag = null;
        ui.armed = null;
        putDown();
        select(g, KEYS[k]);
        say(
          g.selection === "mitt"
            ? "장갑 · 냄비 번호를 누르고 Enter 로 서빙"
            : `${TOOL_NAMES[g.selection]} 선택 · 냄비 1–4`,
          2,
        );
        return true;
      }
      if (/^[1-4]$/.test(k)) {
        this.pot(Number(k) - 1);
        return true;
      }
      if (k === "enter") {
        serveHeld();
        return true;
      }
      return false;
    },
    // 키보드·접근성 버튼의 냄비 지정: 고른 도구(g.selection)를 씁니다.
    pot(index) {
      if (g.phase !== "play" || !g.pots[index]) return;
      if (g.selection === "mitt") {
        if (ui.heldPot === index) {
          putDown();
          say("냄비를 내려놓았어요.", 1.6);
        } else lift(index, "lift", true);
      } else {
        putDown();
        addIngredient(g, index, g.selection);
      }
    },
    serve: () => serveHeld(),
    chooseTool(tool) {
      ui.drag = null;
      ui.armed = null;
      putDown();
      select(g, tool);
    },
    // 프레임마다: 끝난 효과 정리. 렌더러는 상태를 바꾸지 않으므로 여기서 지웁니다.
    frame(dt) {
      const timed = [...ui.fx, ui.pour, ui.drop, ui.snap].filter(Boolean);
      if (g.phase === "play") {
        if (ui.toast) ui.toast.time -= dt;
      } else if (g.phase !== "paused") {
        // 영업이 끝난 화면(결과·처음): 알림과 들고 있던 것은 치우고, 남은 동전 효과는
        // 게임 시계가 멈춰 있으니 실제 시간으로 마저 흘려보내요.
        ui.toast = null;
        this.reset();
        for (const e of timed) e.start -= dt;
      }
      // 시작 시각이 지금보다 뒤인 효과(시계가 0으로 돌아간 지난 날의 것)는 버려요.
      const live = (e, life) =>
        e && g.clock - e.start >= -1e-6 && g.clock - e.start < life;
      if (ui.fx.length) ui.fx = ui.fx.filter((f) => live(f, 1.6));
      if (!live(ui.pour, 0.65)) ui.pour = null;
      if (!live(ui.drop, 0.5)) ui.drop = null;
      if (!live(ui.snap, 0.4)) ui.snap = null;
      if (ui.liftedAt !== null && ui.liftedAt > g.clock + 1e-6) ui.liftedAt = null;
      // 서빙·설거지로 비워진 냄비를 계속 들고 있지 않게
      if (ui.heldPot !== null && !hasContents(g.pots[ui.heldPot]))
        putDown(null);
    },
  };
}
