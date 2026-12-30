import { binderBounds } from "../editor/clip";
import type { Shape } from "../editor/model";

type Context = CanvasRenderingContext2D;

// Draw the finish once, at print resolution. Panning a board full of clips
// needs a single cached bitmap per clip, with no per-frame grain generation.
const levels = new Map<number, HTMLCanvasElement>();
function finish(scale: number): HTMLCanvasElement {
  const cached = levels.get(scale);
  if (cached) return cached;
  const bitmap = scale === 8 ? makeBinder() : document.createElement("canvas");
  if (scale !== 8) {
    bitmap.width = 104 * scale;
    bitmap.height = 122 * scale;
    bitmap
      .getContext("2d")!
      .drawImage(finish(scale * 2), 0, 0, bitmap.width, bitmap.height);
  }
  levels.set(scale, bitmap);
  return bitmap;
}

function gradient(c: Context, y: number, end: number, stops: string[]) {
  const g = c.createLinearGradient(0, y, 0, end);
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
  return g;
}

function oak(c: Context) {
  // Bent growth rings, dark vessels and pale rays follow the same two knots.
  let seed = 714;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const grain = new Path2D();
  const fiber = (x: number, y: number) => {
    const dy = y - 28;
    return (
      y +
      1.04 * Math.sin(x * 0.075 + y * 0.12) +
      0.55 * Math.sin(x * 0.13 - y * 0.16) +
      0.055 * x +
      0.26 * Math.sin(x * 0.2 + y * 0.75) +
      0.24 * dy * Math.exp(-((x + 24) ** 2 / 210 + (dy * dy) / 84)) -
      2.1 * Math.exp(-((x - 27) ** 2 / 150 + (y - 10) ** 2 / 106))
    );
  };
  for (let i = 0; i < 138; i++) {
    const y = -13 + i * 0.525 + rand() * 0.27;
    const band = new Path2D();
    for (let x = -52; x <= 52; x++) band.lineTo(x, fiber(x, y));
    if (i % 8 === 0) grain.addPath(band);
    c.strokeStyle =
      i % 4 === 0 ? "#ffe1a966" : i % 3 === 0 ? "#64331347" : "#8e461b38";
    c.lineWidth = 0.08 + rand() * 0.56;
    c.stroke(band);
  }
  c.strokeStyle = "#71391124";
  c.lineWidth = 1.65;
  c.stroke(grain);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * 106 - 56,
      y = rand() * 70 - 12,
      dx = 0.12 + rand() ** 4 * 9;
    c.beginPath();
    c.moveTo(x, fiber(x, y));
    c.quadraticCurveTo(
      x + dx / 2,
      fiber(x + dx / 2, y),
      x + dx,
      fiber(x + dx, y),
    );
    c.strokeStyle = rand() > 0.43 ? "#4b210d47" : "#fff0ba45";
    c.lineWidth = 0.055 + rand() * 0.22;
    c.stroke();
  }
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.ellipse(
      -24,
      27.4,
      1.7 + i * 2.55,
      0.35 + i * 0.55,
      0.035,
      0,
      Math.PI * 2,
    );
    c.lineWidth = 0.3;
    c.strokeStyle = i % 2 ? "#ffdd9347" : "#7132085e";
    c.stroke();
  }
}

function wire(c: Context, rear: boolean) {
  const path = new Path2D(
    "M -32 49 H -26 Q -23 49 -22 44 L -11 -17 C -8 -33 -24 -37 -24 -47 C -24 -66 24 -66 24 -47 C 24 -37 8 -33 11 -17 L 22 44 Q 23 49 26 49 H 32",
  );
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  if (rear) c.translate(2.15, -1.45);
  function pass(width: number, color: string | CanvasGradient, x = 0, y = 0) {
    c.save();
    c.translate(x, y);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(path);
    c.restore();
  }
  if (!rear) {
    c.save();
    c.beginPath();
    c.rect(-49, -6, 98, 59);
    c.clip();
    pass(7.2, "#2d130f35", 2, 2.2);
    pass(5.2, "#24151166", 1.2, 1.4);
    c.restore();
  }
  pass(4.9, "#292725");
  pass(
    4.1,
    gradient(c, -62, 51, [
      "#fffbf3",
      "#817d78",
      "#f9f8f5",
      "#494541",
      "#eee9df",
      "#9c9791",
      "#504f50",
      "#f2f0ec",
    ]),
  );
  pass(
    2.45,
    gradient(c, -62, 51, [
      "#786f65",
      "#d0ccc6",
      "#3e3935",
      "#f0ede9",
      "#544e44",
      "#989088",
      "#e6e4de",
      "#403b36",
    ]),
  );
  pass(1.12, "#ffffffed", -0.86, -0.83);
  pass(0.54, "#fffffff2", 1.45, 0.77);
  c.restore();
}

function makeBinder() {
  const bitmap = document.createElement("canvas");
  bitmap.width = 104 * 8;
  bitmap.height = 122 * 8;
  const c = bitmap.getContext("2d")!;
  c.scale(8, 8);
  c.translate(52, 66);
  wire(c, true);

  // A folded jaw with two cut-outs where the handle enters the rolled lip.
  const jaw = new Path2D(
    "M-50 -4 Q-50 -6 -48 -6 H48 Q50 -6 50 -4 V49 Q50 53 47 53 H28 L25 46 H20 L16 52 H-16 L-20 46 H-25 L-28 53 H-47 Q-50 53 -50 49 Z",
  );
  c.save();
  c.translate(0, 1.15);
  c.fillStyle = "#3d2115";
  c.fill(jaw);
  c.restore();
  c.fillStyle = gradient(c, -6, 53, [
    "#8e4d22",
    "#f5bd7b",
    "#e1a05e",
    "#dfa066",
    "#cf8346",
    "#a45a2d",
  ]);
  c.fill(jaw);
  c.save();
  c.clip(jaw);
  oak(c);
  const sheen = c.createLinearGradient(-50, 0, 50, 0);
  ["#5428099c", "#ffffff29", "#ffffff00", "#35130021", "#30120598"].forEach(
    (v, i) => sheen.addColorStop([0, 0.035, 0.39, 0.965, 1][i], v),
  );
  c.fillStyle = sheen;
  c.fill(jaw);
  c.strokeStyle = "#5a301aae";
  c.lineWidth = 1.5;
  c.stroke(jaw);
  c.fillStyle = gradient(c, -6, -2, [
    "#562b12",
    "#e4ad76",
    "#ffe5b8",
    "#fdd59532",
  ]);
  c.fillRect(-50, -6, 100, 4);
  c.restore();

  wire(c, false);
  for (const x of [-50, 27]) {
    c.fillStyle = gradient(c, 44, 54, [
      "#97532c00",
      "#663516",
      "#a16036",
      "#efb77b",
      "#cf844a",
      "#7d3b19",
      "#462112",
    ]);
    c.beginPath();
    c.roundRect(x, 44, 23, 10, 1.75);
    c.fill();
    c.fillStyle = "#25140b";
    c.beginPath();
    c.ellipse(x < 0 ? -27.8 : 27.8, 49, 1.14, 3.85, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = gradient(c, 47, 51, [
      "#433b36",
      "#fff",
      "#b1ada8",
      "#484341",
    ]);
    c.fillRect(x < 0 ? -28 : 25, 47, 3, 4);
  }
  return bitmap;
}

export function drawBinder(
  c: Context,
  s: Shape,
  progress: number,
  shadow: boolean,
) {
  const { mid, width } = binderBounds(s.w, s.h, s.photo!);
  c.save();
  c.translate(mid, 0);
  c.scale(width / 100, width / 100);
  c.translate(0, -(1 - progress) * 24);
  if (shadow) {
    c.fillStyle = "#2a150d13";
    for (let n = 1; n <= 9; n++) {
      const i = n * 0.48;
      c.beginPath();
      c.roundRect(
        -50 + i * 0.35,
        1,
        100 + i * 0.78,
        52 + i * 1.68,
        3 + i * 0.8,
      );
      c.fill();
    }
  }
  const m = c.getTransform();
  const level = Math.min(
    8,
    Math.max(0.5, 2 ** Math.ceil(Math.log2(Math.hypot(m.a, m.b)))),
  );
  c.drawImage(finish(level), -52, -66, 104, 122);
  c.restore();
}
