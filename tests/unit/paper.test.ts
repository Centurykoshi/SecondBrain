import { test, expect } from "vitest";
import { paperMetrics, texture } from "../../src/editor/paper";

test("paper details thin out with zoom and each subdivision joins the next grid", () => {
  for (const spacing of [12,20,32,54]) {
    for (const zoom of [0.125,0.25,0.5,1,2,4,8,16]) {
      const before = paperMetrics(zoom * .9999, spacing);
      const next = paperMetrics(zoom, spacing);
      expect(before.fade).toBe(1);
      expect(next.fade).toBe(0);
      expect(before.step / 2).toBe(next.step);
      expect(next.step * zoom).toBe(spacing);
      expect(next.fine).toBeLessThanOrEqual(before.fine);
    }
  }
  expect(paperMetrics(4,32).fine).toBeLessThan(.7);
});

test("notebook uses one horizontal rule per row at normal and close zoom", () => {
  for (const zoom of [0.5, 1, 1.5, 2, 4, 8]) {
    const starts: number[] = [], ends: number[] = [];
    const ctx = {
      globalAlpha: 1,
      getTransform: () => ({ d: zoom, f: 0 }),
      save() {}, restore() {}, beginPath() {}, stroke() {},
      moveTo(x: number, y: number) { expect(x).toBe(0); starts.push(y); },
      lineTo(x: number, y: number) { expect(x).toBe(1800); ends.push(y); },
    } as unknown as CanvasRenderingContext2D;
    texture(ctx, { x: 0, y: 0, w: 1800, h: 310 }, "Notebook", zoom);
    expect(starts).toHaveLength(10);
    expect(ends).toEqual(starts);
    expect(starts[1] - starts[0]).toBeCloseTo(32);
    expect(ctx.lineWidth * zoom).toBeLessThan(1);
  }
});
