import { expect, it } from "vitest";
import { extract, hex } from "../../src/features/imagePalette";
import { View } from "../../src/editor/View";
import { shape, uid } from "../../src/editor/model";
const red = [255, 0, 0, 255],
  blue = [0, 0, 255, 255];
it("keeps exact colors and weights visible pixels", () => {
  expect(
    extract(
      new Uint8ClampedArray([...red, ...blue, ...red, ...red, 0, 0, 0, 0]),
      6,
    ),
  ).toEqual([
    { hex: "#FF0000", share: 0.75 },
    { hex: "#0000FF", share: 0.25 },
  ]);
});
it("does not invent colors for empty or solid images", () => {
  expect(extract(new Uint8ClampedArray(64), 8)).toEqual([]);
  expect(extract(new Uint8ClampedArray(red), 32)).toEqual([
    { hex: "#FF0000", share: 1 },
  ]);
  expect(hex(0, 9, 15)).toBe("#00090F");
});
it("uses opacity for partially transparent samples", () => {
  expect(
    extract(new Uint8ClampedArray([...red, 0, 0, 255, 85]), 3)[0].share,
  ).toBe(0.75);
});
it("returns repeatable 32-color results at maximum sample size", () => {
  const data = new Uint8ClampedArray(128 * 128 * 4);
  for (let i = 0; i < data.length; i += 4)
    data.set([i % 256, Math.floor(i / 256), i % 153, 255], i);
  const rows = extract(data, 32);
  expect(rows).toHaveLength(32);
  expect(rows.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
  expect(rows).toEqual(extract(data, 32));
});
it("undoes grouped color chips as one edit", () => {
  const v = new View();
  v.schedule = () => {};
  v.ready = true;
  v.repo = { volatile: false } as View["repo"];
  const group = uid();
  v.add(
    ["#FF0000", "#0000FF"].map((color, i) => ({
      ...shape(
        "rectangle",
        { x: i * 40, y: 10, w: 40, h: 40 },
        { ...v.prefs.style, color, fill: "Solid", width: 0.1 },
      ),
      group,
    })),
  );
  expect(v.shapes.length).toBe(2);
  v.undo();
  expect(v.shapes.length).toBe(0);
});
