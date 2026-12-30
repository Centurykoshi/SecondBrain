import { test, expect } from "vitest";
import { shape, defaults } from "../../src/editor/model";
import { pathShape } from "../../src/editor/geometry";
import { strokeSamples } from "../../src/editor/render";
test("pressure changes stroke thickness", () => {
  const width = (p: number) =>
    Math.max(
      ...strokeSamples(
        pathShape(shape("draw", { x: 0, y: 0, w: 20, h: 1 }, defaults), [
          [0, 0, p],
          [10, 0, p],
          [20, 0, p],
        ]),
      ).map((v) => v[1]),
    );
  expect(width(0.9)).toBeGreaterThan(width(0.1));
});
