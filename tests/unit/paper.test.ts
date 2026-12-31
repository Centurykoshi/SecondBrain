import { test, expect } from "vitest";
import { paperMetrics } from "../../src/editor/paper";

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
