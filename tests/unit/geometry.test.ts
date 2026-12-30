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

import { photoInnerBounds, tapeBounds } from "../../src/editor/clip";
import { natural } from "../../src/editor/model";
test("only visible centered tape extends photo hit testing; None and old off-center clip locations do not", () => {
  for (const place of ["Left", "Center", "Right"] as const) {
    const photo = { ...natural, clip: "Horizontal wood" as const, place };
    const s = { ...shape("image", { x: 0, y: 0, w: 500, h: 350 }, defaults), photo };
    const tape = tapeBounds(s.w, s.h, photo);
    expect(hit(s, { x: tape.mid, y: -tape.height * 0.4 }, 0)).toBe(true);
    expect(hit(s, { x: 60, y: -tape.height * 0.4 }, 0)).toBe(false);
    expect(hit({ ...s, photo: { ...photo, clip: "None" } }, { x: tape.mid, y: -tape.height * 0.4 }, 0)).toBe(false);
  }
});

test("frameless photos preserve the exact stored legacy image area and tape follows that edge", () => {
  const old = { ...natural, border: .024, clip: "Wood binder" as const };
  const r = photoInnerBounds(500, 350, old);
  expect(r.x).toBeCloseTo(8.4);
  expect(r.y).toBeCloseTo(8.4);
  expect(r.w).toBeCloseTo(483.2);
  expect(r.h).toBeCloseTo(333.2);
  expect(photoInnerBounds(500, 350, natural)).toEqual({ x: 0, y: 0, w: 500, h: 350 });
  const tape = tapeBounds(500, 350, old);
  expect(tape.mid).toBe(250);
  expect(tape.y).toBeCloseTo(r.y - tape.height * .04);
  const s = { ...shape("image", { x: 0, y: 0, w: 500, h: 350 }, defaults), photo: old };
  expect(hit(s, { x: tape.mid, y: tape.y - tape.height * .38 }, 0)).toBe(true);
  expect(old.border).toBe(.024);
  expect(photoInnerBounds(20, 1000, { ...natural, border: 1 }).w).toBeGreaterThan(0);
});
