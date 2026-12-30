import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}

async function decodePixels(p: Page, file: string) {
  return p.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(
      new Blob([bytes], { type: "image/png" }),
    );
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    return {
      width: c.width,
      height: c.height,
      hash: Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      )
        .map((x) => x.toString(16).padStart(2, "0"))
        .join(""),
    };
  }, readFileSync(file).toString("base64"));
}

test("actual Story Frame capture and ordered walk preserves every page view, reloads safely and exports", async ({
  page: p,
}) => {
  const btn = (name: string | RegExp) =>
    p.getByRole("button", { name, exact: typeof name === "string" });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const first = await p.evaluate(() => {
    const e = window.paperboard;
    const note = e.newText({ x: 180, y: 150 }, true);
    note.text = "Opening scene";
    e.add([note]);
    e.camera({ version: 1, x: 25, y: 31, zoom: 1.12 });
    return e.pid;
  });
  await btn("more").click();
  await btn("Story Frame").click();
  const canvas = p.getByLabel("Infinite canvas");
  const r = await canvas.boundingBox();
  if (!r) throw Error("Canvas unavailable");
  await p.mouse.move(r.x + 160, r.y + 110);
  await p.mouse.down();
  await p.mouse.move(r.x + 430, r.y + 630, { steps: 12 });
  await p.mouse.up();
  await expect(btn("Add to storyboard")).toBeEnabled();
  await btn("Add to storyboard").click();
  await expect
    .poll(() => p.evaluate(() => window.paperboard.storyFrames.length))
    .toBe(1);
  // Add another page using explicit synthetic guest fixture to isolate storyboard behavior.
  const second = await p.evaluate(() => {
    const e = window.paperboard;
    e.tool("select");
    e.pageAction("new");
    const note = e.newText({ x: 110, y: 120 }, true);
    note.text = "Closing scene";
    const edge = e.newText({ x: 320, y: 110 }, true);
    edge.text = "Straddles frame edge.";
    e.add([note, edge]);
    e.camera({ version: 1, x: -55, y: 85, zoom: 0.84 });
    e.story = { x: 30, y: 20, w: 320, h: 570 };
    e.addStoryFrame("Closing");
    return e.pid;
  });
  // Actual original single-frame export from the same source crop and current options.
  await p.evaluate(() => {
    const e = window.paperboard;
    e.tool("story");
    e.refresh();
  });
  const originalDownload = p.waitForEvent("download");
  await btn("Export PNG").click();
  const referenceFile = await (await originalDownload).path();
  if (!referenceFile) throw Error("Original story export missing");
  const original = await decodePixels(p, referenceFile);
  expect([original.width, original.height]).toEqual([1080, 1920]);
  const saved = await p.evaluate(async (origin) => {
    const e = window.paperboard;
    e.pageAction("open", origin);
    e.tool("select");
    await e.flush();
    return {
      session: structuredClone(e.session),
      board: JSON.stringify(e.board),
      revision: e.repo.revisions.get(e.board.id),
    };
  }, first);
  await btn("Menu").click();
  await btn("Keyboard shortcuts").click();
  await p.getByRole("searchbox").fill("Storyboard Walk");
  const openShortcut = btn("Change Storyboard Walk shortcut");
  await expect(openShortcut).toContainText("Set key");
  await openShortcut.click();
  await p.keyboard.press("Alt+w");
  await expect(openShortcut).toContainText("Alt + W");
  await p.getByRole("searchbox").fill("Next storyboard frame");
  const nextShortcut = btn("Change Next storyboard frame shortcut");
  await expect(nextShortcut).toContainText("Set key");
  await nextShortcut.click();
  await p.keyboard.press("Alt+n");
  await expect(nextShortcut).toContainText("Alt + N");
  await p.getByRole("searchbox").fill("Export storyboard frame");
  const exportShortcut = btn("Change Export storyboard frame shortcut");
  await exportShortcut.click();
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog")).toContainText("already used by Edit selected text");
  await btn("Reassign").click();
  await btn("Close shortcuts").click();
  // A playback-only alias is inert outside playback, even when the new
  // invisible Select-area native input is waiting for its first text.
  const area = await canvas.boundingBox();
  if (!area) throw Error("Canvas unavailable");
  const ax = area.x + area.width * 0.72, ay = area.y + 150;
  await p.mouse.move(ax, ay);
  await p.mouse.down();
  await p.mouse.move(ax + 100, ay + 70, { steps: 8 });
  await p.mouse.up();
  const pendingArea = p.locator("textarea[data-area-input][data-area-pending]");
  await expect(pendingArea).toBeFocused();
  await p.keyboard.press("Alt+n");
  await expect(pendingArea).toBeFocused();
  expect(await p.evaluate(() => !!window.paperboard.walking)).toBe(false);
  await p.keyboard.press("Escape");
  await expect(pendingArea).toHaveCount(0);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Alt+w");
  await expect(p.getByLabel("Storyboard Walk", { exact: true })).toBeVisible();
  const rename = p.getByLabel("Frame 1 name");
  await rename.fill("Opening");
  await rename.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false });
  await expect(rename).toBeFocused();
  await rename.press("Enter");
  // Renaming is intentional board editing; establish exact comparison after it.
  const before = await p.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    return {
      session: structuredClone(e.session),
      board: JSON.stringify(e.board),
      revision: e.repo.revisions.get(e.board.id),
    };
  });
  expect(before.session).toEqual(saved.session);
  await p.screenshot({ path: "evidence/storyboard-ordered.png" });
  await btn("Start walk").click();
  const controls = p.getByLabel("Storyboard playback");
  await expect(controls).toBeVisible();
  await expect(controls).toContainText("Opening");
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(first);
  // Enter was explicitly assigned to export, but focused Next must still
  // activate that native button, then custom Alt+N works from playback.
  await btn("Next frame").focus();
  await p.keyboard.press("Enter");
  await expect(controls).toContainText("Closing");
  await btn("Previous frame").click();
  await expect(controls).toContainText("Opening");
  await p.keyboard.press("Alt+n");
  await expect(controls).toContainText("Closing");
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(second);
  const fit = await p.evaluate(() => ({ ...window.paperboard.cam }));
  await p.mouse.move(r.x + 300, r.y + 300);
  await p.mouse.wheel(0, -300);
  expect(await p.evaluate(() => ({ ...window.paperboard.cam }))).toEqual(fit);
  // No painting/editing by clicking or arrows during playback.
  await p.mouse.dblclick(r.x + 330, r.y + 360);
  expect(await p.evaluate(() => JSON.stringify(window.paperboard.board))).toBe(
    before.board,
  );
  await p.setViewportSize({ width: 1040, height: 700 });
  await p.waitForTimeout(160);
  await expect(controls).toContainText("Closing");
  expect(await p.evaluate(() => window.paperboard.session)).toEqual(
    before.session,
  );
  await p.screenshot({ path: "evidence/storyboard-walk.png" });
  const download = p.waitForEvent("download");
  await btn("Export current frame").click();
  const walkDownload = await download;
  expect(walkDownload.suggestedFilename()).toBe("Story-frame-2.png");
  const walkFile = await walkDownload.path();
  if (!walkFile) throw Error("Storyboard frame export missing");
  expect(await decodePixels(p, walkFile)).toEqual(original);
  await btn("Exit storyboard walk").click();
  await expect(controls).toBeHidden();
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(first);
  expect(await p.evaluate(() => window.paperboard.session)).toEqual(
    before.session,
  );
  expect(await p.evaluate(() => JSON.stringify(window.paperboard.board))).toBe(
    before.board,
  );
  await p.evaluate(() => window.paperboard.flush());
  expect(
    await p.evaluate(() =>
      window.paperboard.repo.revisions.get(window.paperboard.board.id),
    ),
  ).toBe(before.revision);
  // Reload during a different frame; the editor should reopen the original page/cameras.
  await btn("Actions").click();
  await btn("Storyboard Walk").click();
  await btn("Start walk").click();
  await p.keyboard.press("ArrowRight");
  await expect(controls).toContainText("Closing");
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(first);
  expect(await p.evaluate(() => window.paperboard.session)).toEqual(
    before.session,
  );
  expect(await p.evaluate(() => window.paperboard.storyFrames.length)).toBe(2);
  expect(errors).toEqual([]);
});
