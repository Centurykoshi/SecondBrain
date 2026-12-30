import { test, expect } from "@playwright/test";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}
test("save a named world view, jump there across resize, rename and remove without editing board", async ({
  page,
  context,
}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const board = await page.evaluate(async () => {
    const e = window.paperboard;
    e.renameBoard("Landscape");
    e.finishText(e.newText({ x: 1200, y: 950 }, true), "Color study");
    // Existing anchored camera supports high zoom (up to 64).
    e.camera({ version: 1, x: -800, y: -650, zoom: 32 });
    await e.flush();
    return {
      id: e.board.id,
      page: e.pid,
      shapes: e.shapes.length,
      revision: e.repo.revisions.get(e.board.id),
      viewport: e.viewport,
      zoom: e.cam.zoom,
    };
  });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  async function open() {
    await btn("Zoom options").click();
    await btn("Saved views").click();
  }
  await open();
  const panel = page.getByRole("dialog", { name: "Map & saved views" });
  await expect(panel.getByLabel("Name this view")).toBeEnabled();
  await panel.getByLabel("Name this view").fill("Study focus");
  await panel.getByRole("button", { name: "Save view" }).click();
  await expect(
    panel.getByRole("button", { name: /Study focus/ }).first(),
  ).toBeVisible();
  await page.screenshot({ path: "evidence/saved-views-desktop.png" });
  await panel.getByRole("button", { name: "Close saved views" }).click();
  await page.evaluate(() =>
    window.paperboard.camera({ version: 1, x: 20, y: 30, zoom: 0.25 }),
  );
  await page.setViewportSize({ width: 390, height: 800 });
  await context.setOffline(true);
  await open();
  await panel
    .getByRole("button", { name: /Study focus/ })
    .first()
    .click();
  await expect(panel).toBeHidden();
  const current = await page.evaluate(() => ({
    viewport: window.paperboard.viewport,
    zoom: window.paperboard.cam.zoom,
    shapes: window.paperboard.shapes.length,
    board: window.paperboard.board.id,
    revision: window.paperboard.repo.revisions.get(window.paperboard.board.id),
  }));
  expect(current.board).toBe(board.id);
  expect(current.shapes).toBe(board.shapes);
  expect(current.revision).toBe(board.revision);
  expect(current.zoom).toBeCloseTo(board.zoom);
  expect(current.viewport.x + current.viewport.w / 2).toBeCloseTo(
    board.viewport.x + board.viewport.w / 2,
  );
  expect(current.viewport.y + current.viewport.h / 2).toBeCloseTo(
    board.viewport.y + board.viewport.h / 2,
  );
  await context.setOffline(false);
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  await open();
  await expect(
    panel.getByRole("button", { name: /Study focus/ }).first(),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Rename Study focus" }).click();
  await panel
    .getByRole("textbox", { name: "Rename saved view" })
    .fill("Lighting");
  await panel
    .getByRole("textbox", { name: "Rename saved view" })
    .press("Enter");
  await expect(
    panel.getByRole("button", { name: /Lighting/ }).first(),
  ).toBeVisible();
  await page.screenshot({ path: "evidence/saved-views-mobile.png" });
  await panel.getByRole("button", { name: "Remove Lighting" }).click();
  await expect(panel.getByText("Save a spot on your canvas")).toBeVisible();
  await panel.getByRole("button", { name: "Close saved views" }).click();
  await open();
  await expect(panel.getByText("Save a spot on your canvas")).toBeVisible();
  // Click overview center: same paper, no new objects.
  await panel
    .getByRole("button", { name: "Navigate the page overview" })
    .click();
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => window.paperboard.shapes.length)).toBe(
    board.shapes,
  );
});
test("views are scoped to each paper, and trashed pages cannot be visited", async ({
  page,
}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.evaluate(async () => {
    const e = window.paperboard;
    e.renameBoard("One");
    e.pageAction("new");
    await e.flush();
  });
  const open = async () => {
    await page.getByRole("button", { name: "Zoom options" }).click();
    await page
      .getByRole("button", { name: "Saved views", exact: true })
      .click();
  };
  await open();
  const panel = page.getByRole("dialog", { name: "Map & saved views" });
  await panel.getByRole("button", { name: "Save view" }).click();
  await expect(
    panel.getByRole("button", { name: /View 1/ }).first(),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Close saved views" }).click();
  await page.evaluate(() => window.paperboard.pageAction("trash"));
  await open();
  await expect(
    panel.getByRole("button", { name: /View 1 Page is in the trash/ }),
  ).toBeDisabled();
  await panel.getByRole("button", { name: "Close saved views" }).click();
  await page.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    await e.open();
    e.renameBoard("Two");
    await e.flush();
  });
  await open();
  await expect(panel.getByText("Save a spot on your canvas")).toBeVisible();
  await expect(panel.getByRole("button", { name: /View 1/ })).toHaveCount(0);
});
