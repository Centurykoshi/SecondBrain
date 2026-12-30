import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Editor } from "../../src/editor/Editor";
import type { Sample } from "../../src/editor/model";
declare global {
  interface Window {
    paperboard: Editor;
  }
}

test.use({ hasTouch: true });

const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function load(page: Page) {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
}
async function exportHash(page: Page) {
  const wait = page.waitForEvent("download");
  await page.evaluate(() => window.paperboard.exportImage("download"));
  const path = await (await wait).path();
  return createHash("sha256").update(readFileSync(path!)).digest("hex");
}
async function drag(
  page: Page,
  x: number,
  y: number,
  X: number,
  Y: number,
  steps: number,
) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(X, Y, { steps });
  await page.mouse.up();
}
const norm = (raw: Sample[]) => {
  const x = Math.min(...raw.map((p) => p[0])),
    y = Math.min(...raw.map((p) => p[1]));
  return raw.map(([a, b, c]) => [a - x, b - y, c]);
};

test("stabilization starts Off in drawing tools, has readable strength, persists in settings, and stays accessible on narrow dark UI", async ({
  page,
}) => {
  await load(page);
  await page.keyboard.press("d");
  const slider = page.getByRole("slider", {
    name: "Stroke stabilization",
    exact: true,
  });
  await expect(slider).toBeVisible();
  await expect(slider).toHaveValue("0");
  await expect(slider).toHaveAttribute("aria-valuetext", "Off");
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("100");
  await expect(slider).toHaveAttribute("aria-valuetext", "100% · Strong");
  expect(await page.evaluate(() => window.paperboard.prefs.stabilization)).toBe(
    1,
  );
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.keyboard.press("d");
  await expect(slider).toHaveValue("100");
  await btn(page, "Menu").click();
  await btn(page, "Settings").click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("button", { name: "Drawing", exact: true }).click();
  const settingsSlider = dialog.getByRole("slider", {
    name: "Stabilization",
    exact: true,
  });
  await expect(settingsSlider).toHaveValue("100");
  await expect(dialog.getByText("Smoothing", { exact: true })).toBeVisible();
  await page.evaluate(() => window.paperboard.pref({ theme: "Dark" }));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(settingsSlider).toBeVisible();
  await settingsSlider.focus();
  await settingsSlider.press("Home");
  await expect(settingsSlider).toHaveValue("0");
  await expect(settingsSlider).toHaveAttribute("aria-valuetext", "Off");
  expect(await page.evaluate(() => window.paperboard.shapes.length)).toBe(0);
  const bounds = await settingsSlider.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: "evidence/stabilization-settings-narrow-dark.png",
  });
});

test("optional stabilization reduces synthetic pen jitter with bounded screen lag, preserves old ink, raw pressure, new endpoint, and survives actual editing/export", async ({
  page,
  context,
}) => {
  await load(page);
  await page.evaluate(() => {
    const e = window.paperboard;
    e.camera({ version: 1, x: 0, y: 0, zoom: 1 });
    e.tool("draw");
  });
  // Actual ordinary Chromium mouse drawing with the default Off state.
  await drag(page, 300, 180, 540, 225, 18);
  await page.waitForFunction(() => window.paperboard.shapes.length === 1);
  const old = await page.evaluate(() =>
    structuredClone(window.paperboard.shapes[0]),
  );
  expect(old.points?.length).toBe(19);
  const oldPng = await exportHash(page);
  const slider = page.getByRole("slider", {
    name: "Stroke stabilization",
    exact: true,
  });
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("100");
  expect(await page.evaluate(() => window.paperboard.shapes[0])).toEqual(old);
  expect(await exportHash(page)).toBe(oldPng);
  // New enabled ordinary and longer real Chromium mouse paths still commit.
  await drag(page, 300, 260, 590, 300, 18);
  await page.waitForFunction(() => window.paperboard.shapes.length === 2);
  expect(
    await page.evaluate(() => window.paperboard.shapes[1].points?.length),
  ).toBe(19);
  await drag(page, 300, 340, 650, 365, 120);
  await page.waitForFunction(() => window.paperboard.shapes.length === 3);
  expect(
    await page.evaluate(() => window.paperboard.shapes[2].points?.length),
  ).toBeGreaterThan(60);
  // Synthetic coalesced pen pressure fixture over 6,000 actual dispatched
  // samples; screen-position jitter is measured, not physical tablet FPS.
  await page.mouse.move(150, 460);
  await page.mouse.down();
  const proof = await page.evaluate(async () => {
    const e = window.paperboard,
      frame = () => new Promise((r) => requestAnimationFrame(r)),
      base = performance.now() + 1;
    let maxPreview = 0;
    const paints: number[] = [];
    for (let group = 0; group < 6; group++) {
      const samples = Array.from({ length: 1000 }, (_, j) => {
          const i = group * 1000 + j;
          return {
            clientX: 150 + i * 0.065,
            clientY: 460 + (i % 2 ? 2 : -2),
            pointerType: "pen",
            pressure: (i % 101) / 100,
            timeStamp: base + (i * 1000) / 120,
          };
        }),
        last = samples.at(-1)!;
      const event = new PointerEvent("pointermove", {
        pointerId: e.gesture!.id,
        clientX: last.clientX,
        clientY: last.clientY,
        buttons: 1,
        pointerType: "pen",
        pressure: last.pressure,
      });
      Object.defineProperty(event, "getCoalescedEvents", {
        value: () => samples,
      });
      e.top.dispatchEvent(event);
      await frame();
      paints.push(e.stats.paint);
      maxPreview = Math.max(maxPreview, e.transient[0]?.points?.length ?? 0);
    }
    const g = e.gesture!,
      raw = g.samples,
      final = g.stabilizer!.finish(raw),
      live = g.stabilizer!.points;
    const rms = (p: Sample[]) =>
      Math.sqrt(
        p.slice(20, -20).reduce((s, a) => s + (a[1] - 460) ** 2, 0) /
          (p.length - 40),
      );
    const maxLag = Math.max(
      ...raw.map((p, i) => Math.hypot(p[0] - live[i][0], p[1] - live[i][1])),
    );
    return {
      raw,
      final,
      rmsRaw: rms(raw),
      rmsFinal: rms(final),
      maxLag,
      maxPreview,
      paintTimings: paints,
    };
  });
  expect(proof.raw).toHaveLength(6001);
  expect(proof.final).toHaveLength(6001);
  expect(proof.maxPreview).toBeLessThanOrEqual(4096);
  expect(proof.rmsFinal).toBeLessThan(proof.rmsRaw * 0.4);
  expect(proof.maxLag).toBeLessThanOrEqual(14.000001);
  expect(proof.final[0]).toEqual(proof.raw[0]);
  expect(proof.final.at(-1)).toEqual(proof.raw.at(-1));
  expect(proof.final.map((p) => p[2])).toEqual(proof.raw.map((p) => p[2]));
  await page.mouse.up();
  await page.waitForFunction(() => window.paperboard.shapes.length === 4);
  expect(await page.evaluate(() => window.paperboard.shapes[3].points)).toEqual(
    norm(proof.final),
  );
  const committed = await page.evaluate(() =>
    structuredClone(window.paperboard.shapes),
  );
  await page.keyboard.press("Control+z");
  expect(await page.evaluate(() => window.paperboard.shapes.length)).toBe(3);
  await page.keyboard.press("Control+Shift+z");
  expect(await page.evaluate(() => window.paperboard.shapes)).toEqual(
    committed,
  );
  // Cancel an enabled stroke; object erase then undo does not change its data.
  await page.mouse.move(300, 500);
  await page.mouse.down();
  await page.mouse.move(480, 540, { steps: 15 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await page.evaluate(() => window.paperboard.shapes)).toEqual(
    committed,
  );
  await page.keyboard.press("e");
  await page.mouse.click(300, 180);
  expect(await page.evaluate(() => window.paperboard.shapes.length)).toBe(3);
  await page.keyboard.press("Control+z");
  expect(await page.evaluate(() => window.paperboard.shapes)).toEqual(
    committed,
  );
  await page.evaluate(() => window.paperboard.tool("draw"));
  const cdp = await context.newCDPSession(page);
  const touch = (x: number, id: number) => ({ x, y: 400, id });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [touch(620, 1)],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [touch(620, 1), touch(740, 2)],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [touch(580, 1), touch(780, 2)],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForFunction(
    () => window.paperboard.cam.zoom > 1 && !window.paperboard.pinch,
  );
  expect(await page.evaluate(() => window.paperboard.shapes)).toEqual(
    committed,
  );
  expect(await page.evaluate(() => window.paperboard.transient.length)).toBe(0);
  const png = await exportHash(page);
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  expect(await page.evaluate(() => window.paperboard.shapes)).toEqual(
    committed,
  );
  expect(await page.evaluate(() => window.paperboard.prefs.stabilization)).toBe(
    1,
  );
  expect(await exportHash(page)).toBe(png);
  console.log(
    JSON.stringify({
      syntheticSamples: proof.raw.length,
      rmsRaw: proof.rmsRaw,
      rmsStabilized: proof.rmsFinal,
      maxScreenLag: proof.maxLag,
      maxPreview: proof.maxPreview,
      localPaintMs: proof.paintTimings,
      exactPressureAndEndpoints: true,
      exactUndoReloadExport: true,
    }),
  );
  await page.screenshot({ path: "evidence/stabilization-real-strokes.png" });
});
