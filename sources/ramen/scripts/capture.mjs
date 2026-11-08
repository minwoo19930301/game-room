// CPU-only art preview. This script never opens or controls a browser.
import { createCanvas, loadImage, GlobalFonts, Path2D } from "@napi-rs/canvas";
import { writeFile, mkdir } from "node:fs/promises";
import { createGame, startDay, addIngredient, tick } from "../src/engine.js";
import { draw } from "../src/renderer.js";
import { createUi } from "../src/controls.js";
globalThis.Path2D = Path2D;
// Skia's CPU binding does not decode WOFF2; the official OFL font package supplies
// the equivalent TTF. Browsers continue using our bundled WOFF2 without a CDN.
// npm 워크스페이스는 galmuri 를 저장소 루트 node_modules 에 설치합니다 (render.test.js 와 같은 경로).
if (
  !GlobalFonts.registerFromPath(
    new URL("../../../node_modules/galmuri/dist/Galmuri11.ttf", import.meta.url)
      .pathname,
    "Galmuri",
  )
)
  throw new Error("CPU Galmuri font did not load");
const canvas = createCanvas(1200, 900),
  ctx = canvas.getContext("2d");
// 실제 게임(main.js)과 같은 배경 그림
const background = await loadImage("public/art/noodle-kitchen.png");
const game = createGame();
startDay(game);
for (const tool of ["water", "noodle", "spice"]) addIngredient(game, 0, tool);
for (const tool of ["water", "noodle", "spice"]) addIngredient(game, 1, tool);
tick(game, 5.2);
addIngredient(game, 1, "egg");
addIngredient(game, 2, "water");
tick(game, 2.1);
// 다 익은 1번 냄비를 쟁반으로 끌고 가는 순간: 쟁반 구역과 맞는 주문표가 빛나요.
draw(
  ctx,
  game,
  createUi({ heldPot: 0, carryMode: "drag", pointer: { x: 960, y: 700 } }),
  background,
);
await mkdir("docs/previews", { recursive: true });
await writeFile("docs/previews/kitchen-cpu.png", canvas.toBuffer("image/png"));
console.log(
  "CPU art preview: docs/previews/kitchen-cpu.png (not browser verification)",
);
