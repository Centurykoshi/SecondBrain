import { test, expect } from "@playwright/test";
import type { Editor } from "../../src/editor/Editor";

declare global {
  interface Window {
    paperboard: Editor;
  }
}

for (const width of [1366, 390]) {
  test(
    "sidebar never exposes a cleared canvas at " + width + "px",
    async ({ page }) => {
      await page.setViewportSize({ width, height: 768 });
      await page.goto("/?profile");
      await page.waitForFunction(() => window.paperboard?.ready);
      await page.evaluate(() =>
        window.paperboard.pref({ paper: "Custom", background: "#182c42" }),
      );
      await page.keyboard.press("d");
      await page.mouse.move(65, 240);
      await page.mouse.down();
      await page.mouse.move(215, 240, { steps: 12 });
      await page.mouse.up();
      const result = await page.evaluate(async () => {
        const e = window.paperboard;
        const tick = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
        const ctx = e.canvas.getContext("2d")!;
        const read = () =>
          [180, 240].map((y) =>
            Array.from(
              ctx.getImageData(130 * e.dpr, y * e.dpr, 1, 1).data,
            ).join(","),
          );
        await tick();
        await tick();
        const before = read(),
          paints = e.stats.paints;
        const frames: string[][] = [];
        const menu = document.querySelector<HTMLButtonElement>(
          'button[aria-label="Menu"]',
        )!;
        for (let i = 0; i < 6; i++) {
          menu.click();
          // Check immediately after the React commit as well as subsequent frames.
          await Promise.resolve();
          frames.push(read());
          await tick();
          frames.push(read());
          await tick();
          frames.push(read());
        }
        return { before, frames, paints: e.stats.paints - paints };
      });
      expect(result.before[0]).toBe("24,44,66,255");
      expect(result.before[1]).not.toBe(result.before[0]);
      for (const pixels of result.frames) expect(pixels).toEqual(result.before);
      if (width === 390) expect(result.paints).toBe(0);
    },
  );
}
