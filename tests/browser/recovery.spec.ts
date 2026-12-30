import { test, expect, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}
const load = async (p: Page) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.waitForTimeout(210);
};
test("offline HTML reload restores local text and image", async ({
  page,
  context,
}) => {
  await context.setOffline(true);
  await page.goto("file://" + resolve("Second-Brain.html") + "?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.keyboard.press("t");
  await page.mouse.click(310, 205);
  await page.locator("textarea").fill("Offline text");
  await page.keyboard.press("Control+Enter");
  await page
    .locator("input[multiple]")
    .setInputFiles("tests/fixtures/flower.jpg");
  await page.waitForFunction(() => window.paperboard.cache.bytes > 0);
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.cache.bytes > 0);
  expect(await page.evaluate(() => window.paperboard.shapes[0].text)).toBe(
    "Offline text",
  );
});
test("unavailable storage shows a warning", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw Error("denied");
      },
    }),
  );
  await page.goto("/?profile");
  await expect(page.locator("main [role=alert]")).toContainText(
    "storage unavailable",
  );
});
test("multiple tabs preserve the newer save", async ({ page, context }) => {
  await load(page);
  await page.evaluate(() => window.paperboard.flush());
  const other = await context.newPage();
  await load(other);
  await page.keyboard.press("r");
  await page.mouse.click(203, 130);
  await page.evaluate(() => window.paperboard.flush());
  await other.keyboard.press("o");
  await other.mouse.click(350, 360);
  await expect(other.locator("main [role=alert]")).toContainText("Another tab");
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  expect(await page.evaluate(() => window.paperboard.shapes[0].kind)).toBe(
    "rectangle",
  );
});
test("worker validates type, compresses high entropy image, preserves original and thumbnails", async ({
  page,
}) => {
  await load(page);
  const values = await page.evaluate(async () => {
    const e = window.paperboard,
      c = document.createElement("canvas");
    c.width = 2100;
    c.height = 1100;
    const ctx = c.getContext("2d")!,
      data = ctx.createImageData(c.width, c.height);
    let seed = 9;
    for (let i = 0; i < data.data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      data.data[i] = i % 4 === 3 ? 255 : seed % 255;
    }
    ctx.putImageData(data, 0, 0);
    const b = await new Promise<Blob>((r) => c.toBlob((b) => r(b!)));
    e.pref({ original: true });
    await e.importFiles([new File([b], "noise.png", { type: "image/png" })]);
    const a = await e.repo.get(e.shapes[0].asset!);
    return [
      a!.file.type,
      a!.file.size,
      a!.w,
      a!.thumb.size,
      a!.original!.size === b.size,
    ] as const;
  });
  expect(values[0]).toBe("image/webp");
  expect(values[1]).toBeLessThanOrEqual(200000);
  expect(values[2]).toBeLessThanOrEqual(1600);
  expect(values[3]).toBeLessThanOrEqual(20000);
  expect(values[4]).toBe(true);
});
test("ink feedback, idle redraws and lost capture", async ({ page }) => {
  await load(page);
  await page.keyboard.press("d");
  await page.mouse.move(270, 200);
  await page.mouse.down();
  await page.mouse.move(271, 201);
  const delay = await page.evaluate(async () => {
    const e = window.paperboard;
    const times: number[] = [];
    for (let i = 0; i < 35; i++) {
      const t = performance.now();
      e.top.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: e.gesture!.id,
          clientX: 275 + i * 6,
          clientY: 200 + Math.sin(i / 5) * 45,
          buttons: 1,
          pointerType: "mouse",
        }),
      );
      await new Promise(requestAnimationFrame);
      times.push(performance.now() - t);
    }
    e.top.releasePointerCapture(e.gesture!.id);
    return times.sort((a, b) => a - b);
  });
  await page.mouse.move(515, 210);
  await page.mouse.up();
  await page.waitForTimeout(400);
  const a = await page.evaluate(() => window.paperboard.stats.paints);
  await page.waitForTimeout(600);
  const b = await page.evaluate(() => window.paperboard.stats.paints);
  writeFileSync(
    "evidence/ink.json",
    JSON.stringify(
      {
        sampleMs: delay,
        median: delay[17],
        p95: delay[33],
        idleRedraws: b - a,
      },
      null,
      2,
    ),
  );
  expect(b - a).toBe(0);
  expect(await page.evaluate(() => window.paperboard.shapes.length)).toBe(0);
});
test("touch tool navigation and pinch", async ({ browser }) => {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  await load(p);
  await p.getByRole("button", { name: "Styles", exact: true }).tap();
  await expect(p.getByLabel("Styles panel")).toBeVisible();
  await p.getByRole("button", { name: "Styles", exact: true }).tap();
  const c = await p.context().newCDPSession(p);
  const touch = (x: number, id: number) => ({ x, y: 340, id });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [touch(130, 1), touch(250, 2)],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [touch(90, 1), touch(290, 2)],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  expect(await p.evaluate(() => window.paperboard.cam.zoom)).toBeGreaterThan(1);
  await p.close();
});
