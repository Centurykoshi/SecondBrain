import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const ready = async (p: Page) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
};
const tool = (p: Page) => p.evaluate(() => window.paperboard.state.tool);

test("record, cancel, reassign, save and restore bindings without firing board commands", async ({
  page: p,
}) => {
  await ready(p);
  await button(p, "Menu").click();
  await button(p, "Keyboard shortcuts").click();
  const edit = button(p, "Change Draw shortcut");
  await edit.click();
  await p.keyboard.press("Control+v");
  await expect(p.getByRole("dialog")).toContainText(
    "reserved for the clipboard",
  );
  await p.keyboard.press("e");
  await expect(p.getByRole("dialog")).toContainText("already used by Eraser");
  expect(await tool(p)).toBe("select");
  await button(p, "Cancel").click();
  await expect(edit).toHaveText("DrawD");
  await edit.click();
  await p.keyboard.press("e");
  await button(p, "Reassign").click();
  await expect(button(p, "Change Eraser shortcut")).toContainText("Set key");
  await button(p, "Close shortcuts").click();
  await p.keyboard.press("d");
  expect(await tool(p)).toBe("select");
  await p.keyboard.press("e");
  expect(await tool(p)).toBe("draw");
  await expect(button(p, "draw")).toHaveAttribute("title", "Draw (E)");
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.keyboard.press("e");
  expect(await tool(p)).toBe("draw");
  await p.keyboard.press("Shift+/");
  await edit.click();
  await button(p, "Clear").click();
  await expect(edit).toContainText("Set key");
  await button(p, "Reset Draw shortcut").click();
  await expect(edit).toHaveText("DrawD");
  await button(p, "Reset all").click();
  await button(p, "Reset").click();
  await p.keyboard.press("Escape");
  await p.keyboard.press("e");
  expect(await tool(p)).toBe("eraser");
});
test("mobile keyboard picker, search, modifier keys and text isolation", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 360, height: 720 });
  await ready(p);
  await button(p, "Menu").click();
  await button(p, "Keyboard shortcuts").click();
  await p.getByRole("searchbox").fill("Star");
  await button(p, "Change Star shortcut").click();
  await button(p, "Shift").click();
  await p.getByLabel("Choose key").selectOption("B");
  await expect(button(p, "Change Star shortcut")).toContainText("Shift + B");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Shift+b");
  expect(await tool(p)).toBe("star");
  await p.keyboard.press("t");
  await p.mouse.click(100, 240);
  await p.keyboard.press("Shift+b");
  expect(await p.getByLabel("Edit text").inputValue()).toMatch(/b/i);
  expect(await tool(p)).not.toBe("star");
});

test("new centered wood binder can be dragged by its wire, exported and reopened", async ({
  page: p,
}) => {
  await ready(p);
  await p.locator("input[multiple]").setInputFiles("tests/fixtures/flower.jpg");
  await p.waitForFunction(() => window.paperboard.cache.bytes > 0);
  await p.waitForTimeout(340);
  const s = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(s.photo).toMatchObject({
    clip: "Wood binder",
    place: "Center",
    size: 1,
  });
  const width = Math.min(s.w * 0.216, s.h * 0.29),
    mid = s.x + s.w / 2;
  const grip = s.y - width * 0.6;
  await p.mouse.move(mid, grip);
  await p.mouse.down();
  await p.mouse.move(mid + 61, grip + 32, { steps: 4 });
  await p.mouse.up();
  const moved = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(moved.x).toBeCloseTo(s.x + 61);
  expect(moved.y).toBeCloseTo(s.y + 32);
  expect(moved.rotation).toBe(0);
  const file = p.waitForEvent("download");
  await button(p, "Share").click();
  await button(p, "Export PNG").click();
  const path = await (await file).path();
  const pixels = await p.evaluate(
    async ({ data, h, w }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const c = canvas.getContext("2d")!;
      c.drawImage(img, 0, 0);
      const x = Math.round(img.width / 2),
        edge = Math.round(img.height / 2 - h);
      const pixel = (x: number, y: number) =>
        Array.from(c.getImageData(x, y, 1, 1).data);
      // Board PNG is rendered at 2x. Sample the jaw and the loop above the image.
      const top = edge - Math.round(w * 1.2);
      const wire = Array.from(
        { length: 12 },
        (_, i) => pixel(x, top + i - 6)[0],
      );
      return {
        jaw: pixel(x, edge + Math.round(w * 0.38)),
        wire: Math.min(...wire),
        bg: pixel(x, 0),
      };
    },
    { data: readFileSync(path).toString("base64"), h: s.h, w: width },
  );
  expect(pixels.jaw[0] - pixels.jaw[2]).toBeGreaterThan(45);
  expect(pixels.wire).toBeLessThan(pixels.bg[0] - 40);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  expect(await p.evaluate(() => window.paperboard.shapes[0].photo?.clip)).toBe(
    "Wood binder",
  );
});
