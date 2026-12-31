import { expect, test } from "@playwright/test";
import { unpack } from "../../src/storage/archive";
import { readFileSync } from "node:fs";

test("writing font and paper pattern survive reopening and portable backup", async ({
  page: p,
}, info) => {
  await p.goto("/?profile");
  const ready = () => p.waitForFunction(() => window.paperboard?.ready);
  await ready();
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  const settings = async () => {
    await btn("Menu").click();
    await btn("Settings").click();
  };
  await settings();
  const font = btn("Default font");
  await expect(font).toHaveText("Koshi Ink");
  expect(
    await p.evaluate(
      async () => (await document.fonts.load('24px "Koshi Ink"')).length,
    ),
  ).toBeGreaterThan(0);
  await btn("Dots").click();
  await btn("Zoom preview in").click();
  await expect(btn("Reset preview zoom")).toHaveText("200%");
  await btn("Reset preview zoom").click();
  await p.screenshot({ path: info.outputPath("appearance.png") });
  await font.click();
  await p.getByRole("option", { name: "Georgia" }).click();
  await p.getByLabel("Use this font in menus too").check();
  await p.getByLabel("Spacing", { exact: true }).press("ArrowRight");
  await p.keyboard.press("Escape");
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await ready();
  expect(
    await p.evaluate(() => [
      window.paperboard.prefs.style.font,
      window.paperboard.prefs.fontInMenus,
      window.paperboard.board.surface?.pattern,
      window.paperboard.prefs.patternSpacing,
    ]),
  ).toEqual(["Georgia", true, "Dots", 21]);
  await settings();
  await btn("Squares").click();
  await font.click();
  await p.getByRole("option", { name: "Koshi Ink" }).click();
  await p.keyboard.press("Escape");
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await ready();
  expect(await p.evaluate(() => window.paperboard.prefs.pattern)).toBe(
    "Squares",
  );
  const downloading = p.waitForEvent("download");
  await p.evaluate(() => window.paperboard.backup());
  const file = await (await downloading).path();
  const restored = unpack(new Uint8Array(readFileSync(file)));
  expect(restored.board.surface?.pattern).toBe("Squares");
});
