import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas, loadImage, GlobalFonts, Path2D } from "@napi-rs/canvas";
import {
  createGame,
  startDay,
  addIngredient,
  tick,
  togglePause,
} from "../src/engine.js";
import { draw } from "../src/renderer.js";
globalThis.Path2D = Path2D;
assert.ok(
  GlobalFonts.registerFromPath(
    new URL("../../../node_modules/galmuri/dist/Galmuri11.ttf", import.meta.url).pathname,
    "Galmuri",
  ),
);
const background = await loadImage("public/art/kitchen.png");
const ui = () => ({
  reducedMotion: false,
  hover: null,
  heldPot: null,
  pointer: null,
  drag: null,
  toast: null,
});
test("every cookware stage renders without mutating game state", () => {
  const g = createGame();
  startDay(g, 1, true);
  const canvas = createCanvas(1200, 900),
    ctx = canvas.getContext("2d");
  for (const stage of [
    "empty",
    "water",
    "noodle",
    "spice",
    "boil",
    "egg",
    "ready",
    "soft",
    "burnt",
  ]) {
    if (["water", "noodle", "spice", "egg"].includes(stage))
      addIngredient(g, 0, stage);
    if (stage === "boil") tick(g, 5.2);
    if (stage === "ready") tick(g, 2.1);
    if (stage === "soft") tick(g, 7);
    if (stage === "burnt") tick(g, 5);
    const before = JSON.stringify(g);
    draw(ctx, g, ui(), background);
    assert.equal(JSON.stringify(g), before, stage);
  }
  const png = canvas.toBuffer("image/png");
  assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
});
test("drag, pour, drop, reduced-motion and missing-background rendering are safe", () => {
  const g = createGame();
  startDay(g);
  addIngredient(g, 0, "water");
  const canvas = createCanvas(1200, 900),
    ctx = canvas.getContext("2d");
  for (const modifiers of [
    { pointer: { x: 600, y: 650 }, drag: "noodle" },
    { pointer: { x: 980, y: 650 }, heldPot: 0 },
    { pour: { pot: 0, start: g.clock } },
    { drop: { pot: 0, tool: "egg", start: g.clock } },
    { reducedMotion: true },
    { preview: true },
    // 작은 화면: 글씨 배율, 세로 휴대폰 안내 줄, 지난 날의 효과(시작 시각이 미래)도 안전해요
    { textScale: 1.6, toast: { message: "쟁반이나 주문표를 누르면 서빙!", time: 2 } },
    { domHints: true, toast: { message: "숨겨져요", time: 2 } },
    { fx: [{ kind: "reject", start: g.clock + 90 }, { kind: "coin", text: "+1,000원", grade: "완벽해요!", x: 1030, y: 735, start: g.clock + 90 }] },
    { pointer: { x: 1200, y: 900 }, heldPot: 0, carryMode: "drag", textScale: 1.5 },
  ])
    assert.doesNotThrow(() =>
      draw(ctx, g, { ...ui(), ...modifiers }, background),
    );
  togglePause(g);
  assert.doesNotThrow(() => draw(ctx, g, ui(), null));
});
