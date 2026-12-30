import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}
const photo = "tests/fixtures/flower.jpg",
  btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function ready(p: Page) {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.waitForTimeout(230);
}
async function drag(p: Page, x: number, y: number, X: number, Y: number) {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(X, Y, { steps: 7 });
  await p.mouse.up();
}
async function imported(p: Page) {
  await p.waitForFunction(
    () =>
      window.paperboard.shapes.some((s) => s.photo) &&
      window.paperboard.cache.bytes > 0,
  );
  await p.waitForTimeout(350);
}
const count = (p: Page) => p.evaluate(() => window.paperboard.shapes.length);
test("pinned layout and active controls", async ({ page }) => {
  await ready(page);
  for (const [width, height] of [
    [960, 542],
    [1366, 768],
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    await page.screenshot({ path: "evidence/blank-" + width + ".png" });
    const tools = page.getByRole("navigation").locator("button");
    expect(await tools.evaluateAll((a) => a.map((b) => b.ariaLabel))).toEqual([
      "select",
      "hand",
      "draw",
      "eraser",
      "arrow",
      "text",
      "note",
      "image",
      "highlighter",
      "more",
    ]);
    const box = await page.getByRole("navigation").boundingBox();
    expect(box!.width).toBeLessThanOrEqual(width);
    expect(box!.y + box!.height).toBeLessThan(height);
    if (width === 960) expect(box!.width).toBe(490);
    if (width === 390)
      await expect(page.getByLabel("Styles panel")).toBeHidden();
  }
  await btn(page, "draw").click();
  await expect(btn(page, "draw")).toHaveAttribute("aria-pressed", "true");
});
test("draw, partial erasing, undo, selection, cancel and keyboard isolation", async ({
  page: p,
}) => {
  await ready(p);
  await p.keyboard.press("d");
  await drag(p, 250, 150, 650, 150);
  expect(await count(p)).toBe(1);
  await p.keyboard.press("e");
  await btn(p, "Partial").click();
  await p.mouse.click(440, 150);
  expect(await count(p)).toBe(2);
  await p.keyboard.press("Control+z");
  expect(await count(p)).toBe(1);
  await p.keyboard.press("v");
  await p.mouse.move(320, 150);
  await p.mouse.down();
  await p.mouse.move(100, 400);
  await p.keyboard.press("Escape");
  await p.mouse.up();
  expect(await p.evaluate(() => window.paperboard.shapes[0].x)).toBe(250);
  await p.keyboard.press("n");
  await p.mouse.click(600, 350);
  const text = p.getByRole("textbox", { name: "Edit text" });
  await text.fill("line one\nline two");
  await text.press("Control+a");
  await text.press("Backspace");
  expect(await count(p)).toBe(1);
  await text.fill("edited");
  await text.press("Control+Enter");
  expect(await count(p)).toBe(2);
  await p.mouse.dblclick(600, 350);
  await expect(text).toHaveValue("edited");
  await text.press("Escape");
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Control+g");
  await p.keyboard.press("Control+d");
  expect(await count(p)).toBe(4);
  await p.keyboard.press("Delete");
  expect(await count(p)).toBe(2);
  await p.keyboard.press("Control+Shift+z");
  await p.mouse.move(400, 250);
  await p.mouse.wheel(0, -145);
  await p.waitForTimeout(160);
  const cam = await p.evaluate(() => window.paperboard.cam);
  expect((400 - cam.x) / cam.zoom).toBeCloseTo(400);
  expect(cam.zoom).toBeGreaterThan(1);
});
test("photo, persistence, archive in fresh profile and local requests", async ({
  page: p,
  browser,
}) => {
  const external: string[] = [];
  p.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:3100/") &&
      !r.url().startsWith("blob:")
    )
      external.push(r.url());
  });
  await ready(p);
  await p.locator("input[multiple]").setInputFiles(photo);
  await imported(p);
  await expect(
    p.getByRole("combobox", { name: "Attachment", exact: true }),
  ).toHaveValue("Masking tape");
  await p.mouse.click(250, 250);
  await p.evaluate(() => {
    const e = window.paperboard;
    e.zoom(3.8, { x: 683, y: 240 });
  });
  await p.waitForTimeout(450);
  await p.screenshot({
    path: "evidence/masking-tape.png",
    clip: { x: 320, y: 53, width: 730, height: 445 },
  });
  await p.mouse.click(650, 300);
  await p
    .getByRole("combobox", { name: "Attachment", exact: true })
    .selectOption("None");
  await p.mouse.click(650, 65);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  await p.screenshot({
    path: "evidence/no-tape.png",
    clip: { x: 320, y: 53, width: 730, height: 445 },
  });
  await btn(p, "Menu").click();
  await btn(p, "Settings").click();
  await btn(p, "Images").click();
  await p.getByLabel("Automatic tape").uncheck();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(420);
  await p.reload();
  await imported(p);
  expect(
    await p.evaluate(() => {
      const e = window.paperboard;
      return [e.prefs.auto, e.shapes[0].photo?.clip, e.cam.zoom];
    }),
  ).toEqual([false, "None", 3.8]);
  await btn(p, "Share").click();
  const wait = p.waitForEvent("download");
  await btn(p, "Editable backup").click();
  const file = await (await wait).path();
  const fresh = await browser.newPage();
  await ready(fresh);
  await fresh.locator("input[accept*=paperboard]").setInputFiles(file);
  await imported(fresh);
  expect(await fresh.evaluate(() => window.paperboard.board.name)).toContain(
    "restored",
  );
  expect(external).toEqual([]);
  await fresh.close();
});
test("cancel a batch, paste and reject invalid media", async ({ page: p }) => {
  await ready(p);
  await p
    .locator("input[multiple]")
    .setInputFiles([photo, photo, photo, photo]);
  await p.keyboard.press("Control+z");
  await p.waitForTimeout(550);
  expect(await count(p)).toBe(0);
  await p.locator("input[multiple]").setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("incorrect"),
  });
  await expect(p.locator("main [role=alert]")).toContainText("valid");
  await p.mouse.move(380, 330);
  await p.evaluate(
    (data) => {
      const t = new DataTransfer();
      t.items.add(
        new File([new Uint8Array(data)], "flower.jpg", { type: "image/jpeg" }),
      );
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t }));
    },
    Array.from(readFileSync(photo)),
  );
  await imported(p);
  expect(
    await p.evaluate(() => {
      const a = window.paperboard.shapes[0];
      return a.x + a.w / 2;
    }),
  ).toBe(380);
});
test("mixed board and camera independent Story export", async ({ page: p }) => {
  await ready(p);
  await p.mouse.move(596, 315);
  await p.locator("input[multiple]").setInputFiles(photo);
  await imported(p);
  await p.keyboard.press("t");
  await p.mouse.click(384, 70);
  await p.getByRole("textbox", { name: "Edit text" }).fill("Dahlia study");
  await p.keyboard.press("Control+Enter");
  await p.keyboard.press("n");
  await p.mouse.click(613, 565);
  await p
    .getByRole("textbox", { name: "Edit text" })
    .fill("Warm highlights\n\nKeep the outer\npetals soft.");
  await p.keyboard.press("Control+Enter");
  await p.keyboard.press("d");
  await btn(p, "Orange").click();
  await drag(p, 382, 110, 516, 105);
  await drag(p, 390, 550, 485, 535);
  await p.keyboard.press("a");
  await drag(p, 488, 536, 494, 456);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.screenshot({ path: "evidence/mixed-board.png" });
  await btn(p, "more").click();
  await btn(p, "Story Frame").click();
  await drag(p, 372, 48, 723, 680);
  await p.waitForTimeout(230);
  await p.screenshot({ path: "evidence/story-preview.png" });
  async function save() {
    const wait = p.waitForEvent("download");
    await btn(p, "Export PNG").click();
    return await wait;
  }
  const first = await save();
  await first.saveAs("evidence/Story.png");
  const data = readFileSync("evidence/Story.png");
  expect([data.readUInt32BE(16), data.readUInt32BE(20)]).toEqual([1080, 1920]);
  await p.mouse.move(420, 200);
  await p.mouse.wheel(0, -220);
  await p.waitForTimeout(150);
  expect(readFileSync(await (await save()).path()).equals(data)).toBe(true);
});
test("clipboard shortcuts, multi-page recovery, and layer actions", async ({
  page: p,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ready(p);
  await p.keyboard.press("r");
  await drag(p, 300, 210, 500, 370);
  await p.keyboard.press("Control+c");
  await p.mouse.move(650, 240);
  await p.keyboard.press("Control+v");
  await expect.poll(() => count(p)).toBe(2);
  await p.keyboard.press("Control+x");
  await expect.poll(() => count(p)).toBe(1);
  await p.keyboard.press("Control+z");
  await btn(p, "Actions").click();
  await btn(p, "Lock").click();
  expect(await p.evaluate(() => window.paperboard.selected[0].locked)).toBe(
    true,
  );
  await btn(p, "Pages").click();
  await btn(p, "copy page").click();
  await btn(p, "trash page").click();
  await p.getByText("Restore Page 1 copy", { exact: true }).click();
  expect(
    await p.evaluate(
      () => window.paperboard.board.pages.filter((p) => !p.deleted).length,
    ),
  ).toBe(2);
});
test("drop, no automatic tape and custom transparent WebP", async ({
  page: p,
}) => {
  await ready(p);
  await p.evaluate(
    (data) => {
      const e = window.paperboard;
      e.pref({ auto: false });
      const files = new DataTransfer();
      files.items.add(
        new File([new Uint8Array(data)], "flower.jpg", { type: "image/jpeg" }),
      );
      e.top.dispatchEvent(
        new DragEvent("drop", {
          clientX: 513,
          clientY: 290,
          dataTransfer: files,
        }),
      );
    },
    Array.from(readFileSync(photo)),
  );
  await imported(p);
  expect(await p.evaluate(() => window.paperboard.shapes[0].photo?.clip)).toBe(
    "None",
  );
  await p.keyboard.press("s");
  await drag(p, 300, 90, 600, 580);
  await p.getByLabel("Story size").selectOption("Custom");
  await p.getByLabel("width", { exact: true }).fill("520");
  await p.getByLabel("height", { exact: true }).fill("730");
  await p.getByRole("combobox", { name: "File" }).selectOption("WebP");
  await p.getByLabel("Transparent").check();
  const wait = p.waitForEvent("download");
  await btn(p, "Export WebP").click();
  const data = readFileSync(await (await wait).path());
  expect(data.subarray(8, 12).toString()).toBe("WEBP");
});
test("workspace changes files, keeps local drawings aligned, and hides extra controls", async ({
  page: p,
}) => {
  await ready(p);
  await expect(p.locator('canvas[aria-label="Minimap"]')).toHaveCount(0);
  await btn(p, "Rename board").click();
  await p.getByLabel("Board name", { exact: true }).fill("Dahlia study");
  await p.keyboard.press("Enter");
  await btn(p, "Menu").click();
  const sidebar = p.getByLabel("Workspace sidebar", { exact: true });
  await expect(sidebar).toBeVisible();
  await btn(p, "New paper").click();
  await p.getByLabel("New board name").fill("Character Design");
  await p.getByLabel("New board name").press("Enter");
  await expect(btn(p, "Rename board")).toHaveText("Character Design");
  await btn(p, "Search…").click();
  const find = p.getByRole("dialog", { name: "Find anything" });
  await find.getByRole("combobox", { name: "Search workspace" }).fill("dahl");
  await find.getByRole("option").filter({ hasText: "Dahlia study" }).click();
  await expect(btn(p, "Rename board")).toHaveText("Dahlia study");
  await btn(p, "draw").click();
  await expect(p.getByText("Thickness", { exact: true })).toHaveCount(0);
  await expect(p.getByText("Taper", { exact: true })).toHaveCount(0);
  await drag(p, 570, 140, 720, 240);
  expect(await p.evaluate(() => window.paperboard.shapes[0].x)).toBe(310);
  await p.keyboard.press("Control+z");
  await p.mouse.move(799, 363);
  await p.locator("input[multiple]").setInputFiles(photo);
  await imported(p);
  await p.mouse.click(530, 112);
  await p.waitForTimeout(230);
  await p.screenshot({ path: "evidence/workspace.png" });
  await btn(p, "Toggle sidebar").click();
  await expect(sidebar).toHaveCount(0);
  await p.waitForTimeout(150);
  await p.mouse.click(530, 350);
  const tape = p.getByRole("combobox", { name: "Attachment", exact: true });
  await tape.selectOption("None");
  await tape.selectOption("Masking tape");
  await p.mouse.click(201, 147);
  await p.waitForTimeout(180);
  await p.screenshot({ path: "evidence/closed.png" });
  await p.reload();
  await imported(p);
  expect(await p.evaluate(() => window.paperboard.shapes[0].photo?.clip)).toBe(
    "Masking tape",
  );
  await btn(p, "Zoom options").click();
  await p.getByRole("button", { name: /Zoom in/ }).click();
  expect(await p.evaluate(() => window.paperboard.cam.zoom)).toBeCloseTo(1.25);
});
test("narrow sidebar closes without covering the tools", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  await btn(p, "Menu").click();
  await btn(p, "Manage").click();
  await p.waitForTimeout(250);
  await p.screenshot({ path: "evidence/sidebar-mobile.png" });
  await btn(p, "Close sidebar").click();
  await btn(p, "draw").click();
  await drag(p, 130, 150, 270, 280);
  expect(await count(p)).toBe(1);
});
