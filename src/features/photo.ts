import { drawBinder } from "./binder";
import { railBounds } from "../editor/clip";
import type { Shape } from "../editor/model";
import type { Paint } from "../editor/render";
type C = CanvasRenderingContext2D;
function block(c: C, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
// Two maple jaws straddle the paper edge. All dimensions are relative to the print.
function rail(
  c: C,
  s: Shape,
  back: boolean,
  progress: number,
  detail: boolean,
  shadow: boolean,
) {
  const { x, y, w, h } = railBounds(s.w, s.h, s.photo!);
  c.save();
  c.translate(x, y - (1 - progress) * h * 1.05);
  c.scale(h, h);
  const len = w / h;
  if (back) {
    c.fillStyle = "#96552a";
    block(c, 0.04, -0.12, len - 0.08, 1.07, 0.16);
    c.fillStyle = "#f1c38e";
    block(c, 0.1, -0.12, len - 0.2, 0.09, 0.05);
    c.restore();
    return;
  }
  if (shadow) {
    c.fillStyle = "#3418051b";
    for (let i = 1; i <= 4; i++)
      block(c, i * 0.025, 0.42, len, 0.62 + i * 0.064, 0.14);
  }
  c.translate(0, -(1 - progress) * 0.29);
  c.fillStyle = "#87502a";
  block(c, 0.02, 0.08, len, 0.99, 0.16);
  const grain = c.createLinearGradient(0, 0, 0, 1);
  [
    "#a46a3e",
    "#ffe2b3",
    "#edc18c",
    "#e8b67b",
    "#dca363",
    "#ffc885",
    "#a16335",
  ].forEach((color, i) =>
    grain.addColorStop([0, 0.06, 0.17, 0.48, 0.83, 0.93, 1][i], color),
  );
  c.fillStyle = grain;
  block(c, 0, 0, len, 1, 0.15);
  if (detail) {
    c.save();
    c.clip();
    c.lineWidth = 0.018;
    for (let i = 0; i < 30; i++) {
      const yy = 0.07 + (i % 16) * 0.056,
        xx = (len * ((i * 41) % 33)) / 33;
      c.strokeStyle = i % 3 === 0 ? "#fff9d970" : "#90532c38";
      c.beginPath();
      c.moveTo(xx - len * 0.4, yy);
      c.bezierCurveTo(
        xx - len * 0.24,
        yy - 0.08,
        xx,
        yy + 0.12,
        xx + len * 0.32,
        yy,
      );
      c.stroke();
    }
    c.restore();
    c.fillStyle = "#fff9db66";
    block(c, 0.1, 0.06, len - 0.2, 0.04, 0.02);
  }
  for (const mid of [len * 0.19, len * 0.81]) {
    const metal = c.createLinearGradient(mid - 0.2, 0, mid + 0.2, 0);
    ["#514842", "#9c9690", "#f0ece6", "#bab7b1", "#766c63", "#4e4a45"].forEach(
      (color, i) => metal.addColorStop(i / 5, color),
    );
    c.fillStyle = "#653a2659";
    block(c, mid - 0.16, -0.01, 0.41, 1.1, 0.08);
    c.fillStyle = metal;
    block(c, mid - 0.19, -0.095, 0.38, 1.13, 0.075);
    c.fillStyle = "#ffffffa1";
    block(c, mid - 0.15, 0.01, 0.3, 0.047, 0.02);
    c.fillStyle = "#4b464680";
    block(c, mid - 0.16, 0.9, 0.32, 0.055, 0.02);
  }
  c.restore();
}

function peg(
  c: C,
  s: Shape,
  back: boolean,
  progress: number,
  detail: boolean,
  shadow: boolean,
) {
  const { clip, size, place } = s.photo!;
  if (clip === "None") return;
  if (clip === "Wood binder") {
    if (!back) drawBinder(c, s, progress, shadow);
    return;
  }
  if (clip === "Horizontal wood")
    return rail(c, s, back, progress, detail, shadow);
  const a = (Math.min(s.w, s.h) * size) / 1000;
  c.save();
  c.translate(s.w * { Left: 0.16, Center: 0.5, Right: 0.84 }[place], 0);
  c.scale(a, a);
  c.translate(0, -38 * (1 - progress));
  c.rotate(-0.046 + (1 - progress) * 0.12);
  const wood = clip.includes("wood"),
    dark = clip === "Dark wood";
  if (back) {
    if (wood) {
      c.fillStyle = dark ? "#513325" : "#a97541";
      block(c, -22, -37, 36, 142, 4);
      c.fillStyle = dark ? "#7a523e" : "#daab72";
      block(c, -22, -36, 6, 109, 3);
    }
    c.restore();
    return;
  }
  if (shadow) {
    c.save();
    c.fillStyle = "#28170721";
    if (wood) {
      for (let i = 3; i >= 1; i--)
        block(c, -17 + i * 2, 0, 35 + i, 115 + i * 2, 6);
    } else block(c, -24, 0, 52, 20, 6);
    c.restore();
  }
  if (wood) {
    c.translate((1 - progress) * 14, 0);
    const g = c.createLinearGradient(-18, 0, 18, 0);
    const tones = dark
      ? ["#3a2016", "#af7853", "#82543a", "#69402b", "#402417"]
      : ["#ae7840", "#ffe1a9", "#efc38a", "#e8b578", "#af763c"];
    tones.forEach((t, i) => g.addColorStop([0, 0.09, 0.21, 0.9, 1][i], t));
    c.fillStyle = dark ? "#371e14" : "#96632f";
    block(c, -17, -31, 36, 146, 4);
    c.fillStyle = g;
    block(c, -18, -34, 36, 146, 4);
    if (detail) {
      c.lineWidth = 0.65;
      for (let i = 0; i < 15; i++) {
        const x = i * 2 - 14,
          y = -32 + Math.sin(i * 831) * 11 + 12;
        c.strokeStyle = i % 3 ? "#74401632" : "#fff7ca68";
        c.beginPath();
        c.moveTo(x, y);
        c.bezierCurveTo(
          x + Math.sin(i) * 3,
          20,
          x - 2,
          54,
          x + 1,
          106 - 15 * Math.cos(i) ** 2,
        );
        c.stroke();
      }
      c.fillStyle = "#fff4cd91";
      block(c, -16, -34, 31, 2, 1);
      block(c, -15, 108, 29, 2, 1);
      c.fillStyle = "#693b1f52";
      block(c, -18, 37, 36, 6, 2);
    }
    const steel = c.createLinearGradient(0, 34, 0, 42);
    ["#363438", "#c4c4bf", "#fff", "#787776", "#333"].forEach((t, i) =>
      steel.addColorStop(i / 4, t),
    );
    c.fillStyle = steel;
    block(c, -21, 34, 43, 8, 3);
    for (let i = 0; i < 4; i++) {
      c.fillStyle = i % 2 ? "#464445" : "#a19e96";
      block(c, 18, 24 + i * 5, 6, 6, 2);
    }
    c.strokeStyle = "#514d49";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-19, 38);
    c.lineTo(-19, 20);
    c.stroke();
  } else if (clip === "Pushpin") {
    const g = c.createRadialGradient(-7, 4, 1, 0, 13, 25);
    g.addColorStop(0, "#ffb6a4");
    g.addColorStop(0.36, "#e84f34");
    g.addColorStop(1, "#a7241b");
    c.fillStyle = g;
    block(c, -22, -10, 44, 44, 22);
  } else if (clip.includes("tape")) {
    c.rotate(0.06);
    c.fillStyle = clip === "Clear tape" ? "#e2f0f582" : "#e8d6a7dd";
    block(c, -104, -28, 208, 65, 1);
    c.fillStyle = "#ffffff64";
    block(c, -104, -28, 208, 4, 1);
  } else if (clip === "Binder clip") {
    c.fillStyle = "#27272a";
    block(c, -45, -4, 90, 48, 4);
    c.strokeStyle = "#a7a9ae";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(-26, 4);
    c.bezierCurveTo(1, -14, -41, -48, 0, -48);
    c.bezierCurveTo(41, -48, -1, -14, 26, 4);
    c.stroke();
  } else {
    c.rotate(0.22);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(15, 11);
    c.lineTo(15, 70);
    c.bezierCurveTo(15, 95, -20, 95, -20, 70);
    c.lineTo(-20, -2);
    c.bezierCurveTo(-20, -27, 7, -27, 7, -2);
    c.lineTo(7, 59);
    c.bezierCurveTo(7, 74, -10, 74, -10, 59);
    c.lineTo(-10, 11);
    c.strokeStyle = "#717782";
    c.lineWidth = 6;
    c.stroke();
    c.strokeStyle = "#dadfe7";
    c.lineWidth = 3;
    c.stroke();
  }
  c.restore();
}
export function photo(c: C, s: Shape, o: Paint) {
  const p = s.photo!,
    { w, h } = s,
    m = Math.min(w, h),
    edge = m * p.border,
    detail = m * o.z > 145,
    shadow = o.shadows && p.shadow && detail;
  const img = o.image?.(s),
    t = o.motion?.(s) ?? 1;
  c.translate(0, m * ((1 - t) * -0.024 - (o.drag ? 0.012 : 0)));
  if (o.clips) peg(c, s, true, t, detail, false);
  c.save();
  if (shadow) {
    c.shadowBlur = m * o.z * (o.drag ? 0.06 : 0.027);
    c.shadowOffsetY = m * o.z * (o.drag ? 0.03 : 0.011);
    c.shadowColor = "#191e2a38";
  }
  c.fillStyle = "#fff";
  c.fillRect(0, 0, w, h);
  c.restore();
  if (img) {
    const { crop: r } = p;
    c.save();
    c.beginPath();
    c.rect(edge, edge, w - edge * 2, h - edge * 2);
    c.clip();
    if (
      p.brightness !== 1 ||
      p.contrast !== 1 ||
      p.grayscale ||
      p.blur ||
      p.saturation !== 1
    )
      c.filter =
        "brightness(" +
        p.brightness +
        ") contrast(" +
        p.contrast +
        ") saturate(" +
        p.saturation +
        ") grayscale(" +
        p.grayscale +
        ") blur(" +
        p.blur * o.z +
        "px)";
    c.drawImage(
      img,
      r.x * img.width,
      r.y * img.height,
      r.w * img.width,
      r.h * img.height,
      edge,
      edge,
      w - edge * 2,
      h - edge * 2,
    );
    c.restore();
  } else {
    c.fillStyle = "#e0e4e9";
    c.fillRect(edge, edge, w - 2 * edge, h - 2 * edge);
  }
  if (p.lift) {
    c.fillStyle = "#eee";
    c.beginPath();
    c.moveTo(w - m * 0.055, h);
    c.lineTo(w, h - m * 0.055);
    c.lineTo(w, h);
    c.fill();
  }
  if (o.clips) peg(c, s, false, t, detail, shadow);
}
