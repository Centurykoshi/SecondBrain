import { test, expect } from "vitest";
import {
  defaults,
  shape,
  camera,
  boardSchema,
  newBoard,
} from "../../src/editor/model";
import {
  anchored,
  world,
  screen,
  hit,
  split,
  pathShape,
} from "../../src/editor/geometry";
test("anchored zoom in negative world", () => {
  const c = { ...camera(), x: 3500, y: -900 },
    p = { x: 222, y: 312 };
  expect(world(anchored(c, p, 4), p)).toEqual(world(c, p));
  expect(screen(c, world(c, p))).toEqual(p);
});
const r = shape("rectangle", { x: 0, y: 0, w: 100, h: 10 }, defaults);
test("rotated selection", () => {
  const a = { ...r, rotation: Math.PI / 2 };
  expect(hit(a, { x: 50, y: 50 }, 1)).toBe(true);
  expect(hit(a, { x: 90, y: 5 }, 1)).toBe(false);
});
test("split across sparse points", () =>
  expect(
    split(
      pathShape({ ...r, kind: "draw" }, [
        [0, 0, 0.3],
        [100, 0, 0.8],
      ]),
      { x: 50, y: 0 },
      7,
    ),
  ).toHaveLength(2));
test("versioned documents", () => {
  expect(boardSchema.safeParse(newBoard()).success).toBe(true);
  expect(boardSchema.safeParse({ ...newBoard(), version: 3 }).success).toBe(
    false,
  );
});

import { railBounds } from "../../src/editor/clip";
import { natural } from "../../src/editor/model";
test("horizontal wooden clip stays on the print and can be grabbed above its edge", () => {
  for (const place of ["Left", "Center", "Right"] as const) {
    const photo = { ...natural, clip: "Horizontal wood" as const, place };
    const s = {
      ...shape("image", { x: 0, y: 0, w: 500, h: 350 }, defaults),
      photo,
    };
    const rail = railBounds(500, 350, photo);
    expect(rail.x).toBeGreaterThanOrEqual(0);
    expect(rail.x + rail.w).toBeLessThanOrEqual(500);
    expect(hit(s, { x: rail.x + rail.w * 0.9, y: rail.y + 1 }, 0)).toBe(true);
    expect(hit(s, { x: rail.x + rail.w + 10, y: rail.y + 1 }, 0)).toBe(false);
  }
});
