import { test, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}
test("navigation and storage benchmarks", async ({ page, context }) => {
  test.skip(!process.env.BENCH);
  test.setTimeout(600000);
  const log: unknown[] = [];
  const cdp = await context.newCDPSession(page);
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page
    .locator("input[multiple]")
    .setInputFiles(process.env.PHOTO || "tests/fixtures/flower.jpg");
  await page.waitForFunction(() => window.paperboard?.shapes.length === 1);
  await page.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    const base = e.shapes[0],
      db = await e.repo.db;
    await db.put("prefs", base, "benchBase");
    const source = await e.repo.get(base.asset!);
    const img = await createImageBitmap(source!.file);
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 64;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, 96, 64);
    for (let batch = 0; batch < 5000; batch += 100) {
      const blobs: Blob[] = [];
      for (let i = batch; i < batch + 100; i++) {
        ctx.fillStyle = "hsl(" + (i % 360) + " 60% 50%)";
        ctx.fillRect(0, 0, 32, 16);
        ctx.fillStyle = "white";
        ctx.fillText(String(i), 1, 12);
        blobs.push(
          await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png")),
        );
      }
      const tx = db.transaction("assets", "readwrite");
      blobs.forEach((b, i) => {
        const id = "u" + (batch + i);
        void tx.store.put(
          { id, version: 1, w: 96, h: 64, thumb: b, file: b },
          id,
        );
      });
      await tx.done;
    }
    img.close();
  });
  for (const [count, unique] of [
    [100, 0],
    [100, 100],
    [1000, 0],
    [1000, 1000],
    [5000, 0],
    [5000, 5000],
    [10000, -1],
  ]) {
    await page.evaluate(
      async ({ count, unique }) => {
        const e = window.paperboard,
          base = await (await e.repo.db).get("prefs", "benchBase");
        const cols = Math.ceil(Math.sqrt(count * 1.2));
        const shapes = Array.from({ length: count }, (_, i) => ({
          ...base,
          id: "b" + i,
          kind: unique === -1 ? "rectangle" : "image",
          photo: unique === -1 ? undefined : base.photo,
          asset: unique === -1 ? undefined : unique ? "u" + i : base.asset,
          x: (i % cols) * 108,
          y: Math.floor(i / cols) * 78,
          w: 96,
          h: 64,
          z: i,
        }));
        e.setShapes(shapes, []);
        e.fit();
        await e.flush();
      },
      { count, unique },
    );
    const opens: number[] = [];
    for (const cold of [true, false]) {
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: cold });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        (n) =>
          window.paperboard?.ready && window.paperboard?.stats.visible >= n,
        count,
      );
      opens.push(await page.evaluate(() => performance.now()));
    }
    for (const zoom of ["dense", "close"]) {
      const result = await page.evaluate(async (zoom) => {
        const e = window.paperboard,
          frame = () =>
            new Promise<number>((resolve) => requestAnimationFrame(resolve));
        if (zoom === "close") e.camera({ version: 1, x: 12, y: 32, zoom: 2 });
        await frame();
        await frame();
        const start = performance.now();
        while (
          (e.cache.running || e.cache.queue.size || e.frame) &&
          performance.now() - start < 55000
        )
          await frame();
        const settle = Math.round(performance.now() - start),
          times: number[] = [],
          paint: number[] = [],
          delay: number[] = [];
        const v = e.viewport;
        const visible = e.shapes.filter(
          (s) =>
            s.x + s.w >= v.x &&
            s.y + s.h >= v.y &&
            s.x < v.x + v.w &&
            s.y < v.y + v.h,
        ).length;
        let t = await frame();
        for (let i = 0; i < 60; i++) {
          const before = performance.now();
          e.camera({ ...e.cam, x: e.cam.x - 4 });
          const now = await frame();
          times.push(now - t);
          paint.push(e.stats.paint);
          delay.push(performance.now() - before);
          t = now;
        }
        const metric = (a: number[], p = 0.5) =>
          +a.sort((a, b) => a - b)[Math.floor(a.length * p)].toFixed(2);
        return {
          zoom,
          visible,
          overscanEnd: e.stats.visible,
          worstMs: Math.max(...times),
          frameMedian: metric(times),
          frameP95: metric(times, 0.95),
          paintMedian: metric(paint),
          paintP95: metric(paint, 0.95),
          updateToFrame: metric(delay),
          settle,
          queued: e.cache.queue.size,
          bitmapMiB: +(e.cache.bytes / 1048576).toFixed(2),
          evictions: e.cache.evictions,
        };
      }, zoom);
      const record = {
        count,
        unique,
        cold: Math.round(opens[0]),
        warm: Math.round(opens[1]),
        ...result,
      };
      log.push(record);
      console.log(JSON.stringify(record));
      writeFileSync("evidence/navigation.json", JSON.stringify(log, null, 2));
      expect(result.visible).toBeGreaterThan(0);
    }
  }
});
