// 1200×900 무대 좌표. 그림(renderer)·입력(controls)·테스트가 같은 값을 씁니다.
export const WIDTH = 1200,
  HEIGHT = 900;
export const POT_POS = [
  { x: 208, y: 579 },
  { x: 478, y: 579 },
  { x: 208, y: 748 },
  { x: 478, y: 748 },
];
export const TOOL_POS = [
  { id: "noodle", x: 197, y: 243, w: 180, h: 115 },
  { id: "spice", x: 423, y: 243, w: 180, h: 115 },
  { id: "egg", x: 197, y: 365, w: 180, h: 105 },
  { id: "green", x: 423, y: 365, w: 180, h: 105 },
  { id: "water", x: 711, y: 636, w: 185, h: 218 },
  { id: "mitt", x: 786, y: 797, w: 99, h: 110 },
  { id: "wash", x: 648, y: 805, w: 116, h: 94 },
];
export const TRAY = { x: 1030, y: 755, w: 272, h: 145 };
// 주문표 두 장의 중심. 냄비를 주문표에 놓아도 서빙돼요.
export const TICKETS = [
  { x: 937, y: 433 },
  { x: 1076, y: 433 },
];
// 냄비를 들고 있을 때 "쟁반에 놓기"로 인정하는 넉넉한 구역: 오른쪽 카운터 전체.
// 쟁반 그림보다 훨씬 커서 냄비가 쟁반에 살짝 걸치기만 해도 서빙됩니다.
export const SERVE_ZONE = { x0: 820, y0: 500, x1: WIDTH, y1: HEIGHT };

export function hit(x, y) {
  if (
    x >= TRAY.x - TRAY.w / 2 &&
    x <= TRAY.x + TRAY.w / 2 &&
    y >= TRAY.y - 90 &&
    y <= TRAY.y + 70
  )
    return { kind: "tray" };
  for (const [slot, t] of TICKETS.entries()) {
    if (Math.abs(x - t.x) <= 68 && y >= t.y - 80 && y <= t.y + 62)
      return { kind: "ticket", slot };
  }
  for (const [index, p] of POT_POS.entries()) {
    if (Math.abs(x - p.x) < 111 && y > p.y - 83 && y < p.y + 78)
      return { kind: "pot", index };
  }
  for (const p of TOOL_POS) {
    if (Math.abs(x - p.x) < p.w / 2 && Math.abs(y - p.y) < p.h / 2)
      return { kind: "tool", id: p.id };
  }
  return null;
}

// 들고 있는 냄비를 여기에 놓으면 무엇을 하는지: 주문표/쟁반 = 서빙, 수세미 = 설거지, 그 밖 = 제자리로.
// 쟁반은 무대 오른쪽 아래 구석이라, 빠르게 끌다 무대 밖으로 살짝 넘겨도 서빙 구역으로 봐요 (위·왼쪽 경계만 있어요).
export function dropTarget(x, y) {
  const h = hit(x, y);
  if (h?.kind === "ticket" || h?.kind === "tray") return h;
  if (h?.kind === "tool" && h.id === "wash") return { kind: "wash" };
  if (x >= SERVE_ZONE.x0 && y >= SERVE_ZONE.y0) return { kind: "tray" };
  return null;
}
