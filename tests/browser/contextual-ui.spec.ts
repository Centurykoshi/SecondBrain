import { test, expect, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const ready = async (p: Page) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
};

test("idle canvas is quiet and drawing exposes only applicable styles", async ({
  page: p,
}) => {
  await ready(p);
  const styles = p.getByLabel("Styles panel");
  await expect(styles).toBeHidden();
  await expect(button(p, "Styles")).toBeVisible();
  await button(p, "Styles").click();
  await expect(styles).toBeVisible();
  await expect(
    styles.getByRole("heading", { name: "Default styles" }),
  ).toBeVisible();
  await expect(
    styles.getByRole("button", { name: "Solid fill" }),
  ).toBeVisible();
  await button(p, "Styles").click();
  await expect(styles).toBeHidden();
  await button(p, "draw").click();
  await expect(
    styles.getByRole("heading", { name: "Stroke style" }),
  ).toBeVisible();
  await expect(styles.getByRole("button", { name: "Solid fill" })).toHaveCount(
    0,
  );
  await expect(
    styles.getByRole("button", { name: "Solid stroke" }),
  ).toBeVisible();
  await expect(
    styles.getByRole("group", { name: "Stroke weight" }),
  ).toBeVisible();
  await button(p, "more").click();
  await expect(styles).toBeHidden();
  await button(p, "Rectangle").click();
  await expect(
    styles.getByRole("heading", { name: "Shape style" }),
  ).toBeVisible();
  await expect(
    styles.getByRole("button", { name: "Solid fill" }),
  ).toBeVisible();
  await button(p, "text").click();
  await expect(styles.getByRole("heading", { name: "Text" })).toBeVisible();
  const font = styles.getByRole("button", { name: "Font", exact: true });
  await font.click();
  await p.keyboard.press("ArrowDown");
  await expect(p.getByRole("option", { name: "Arial" })).toBeFocused();
  await p.keyboard.press("Enter");
  await expect(font).toHaveText("Arial");
  await expect(styles.getByRole("group", { name: "Stroke" })).toHaveCount(0);
  await button(p, "eraser").click();
  await expect(styles.getByRole("button", { name: "Partial" })).toBeVisible();
});

test("object actions collapse when idle and retain selection commands", async ({
  page: p,
}) => {
  await ready(p);
  await button(p, "Actions").click();
  await expect(
    p.getByText("Select an object to arrange or edit it."),
  ).toBeVisible();
  await expect(button(p, "Duplicate")).toHaveCount(0);
  await expect(p.getByRole("button", { name: /^Select all/ })).toBeDisabled();
  const hint = p.getByText("Select an object to arrange or edit it.");
  const height = await hint.evaluate(
    (element) => element.parentElement!.getBoundingClientRect().height,
  );
  expect(height).toBeLessThan(180);
  await button(p, "Actions").click();
  await p.keyboard.press("r");
  await p.mouse.move(300, 210);
  await p.mouse.down();
  await p.mouse.move(500, 370, { steps: 7 });
  await p.mouse.up();
  await p.keyboard.press("v");
  await p.mouse.click(301, 211);
  await button(p, "Actions").click();
  await expect(p.getByRole("group", { name: "Selection" })).toBeVisible();
  await expect(button(p, "Lock")).toBeEnabled();
  await button(p, "Lock").click();
  expect(await p.evaluate(() => window.paperboard.selected[0]?.locked)).toBe(
    true,
  );
  await button(p, "Actions").click();
  await expect(button(p, "Unlock")).toBeEnabled();
  await button(p, "Unlock").click();
  expect(await p.evaluate(() => window.paperboard.selected[0]?.locked)).toBe(
    false,
  );
});

test("chosen accent is retained across settings, toolbar and dark theme", async ({
  page: p,
}) => {
  await ready(p);
  await button(p, "Toggle sidebar").click();
  await button(p, "Settings").click();
  const dialog = p.getByRole("dialog", { name: "Settings" });
  const accent = () =>
    dialog.evaluate((element) =>
      getComputedStyle(element).getPropertyValue("--accent").trim(),
    );
  await expect.poll(accent).toBe("#2d75e5");
  await button(p, "Plum accent").click();
  await expect.poll(accent).toBe("#8755b9");
  await button(p, "Dark").click();
  await expect.poll(accent).toBe("#8755b9");
  await button(p, "Canvas").click();
  await expect(dialog.getByLabel("Zoom sensitivity")).toHaveCSS(
    "accent-color",
    "rgb(135, 85, 185)",
  );
  await button(p, "Close settings").click();
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  const main = p.locator("main");
  await expect
    .poll(() =>
      main.evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--accent").trim(),
      ),
    )
    .toBe("#8755b9");
  expect(await p.evaluate(() => window.paperboard.prefs.theme)).toBe("Dark");
});

test("mobile opens and closes one styles or action sheet at a time", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  const styles = p.getByLabel("Styles panel");
  await expect(styles).toBeHidden();
  await button(p, "Styles").click();
  await expect(styles).toBeVisible();
  await button(p, "Actions").click();
  await expect(styles).toBeHidden();
  await expect(
    p.getByText("Select an object to arrange or edit it."),
  ).toBeVisible();
  await button(p, "Styles").click();
  await expect(styles).toBeVisible();
  await expect(
    p.getByText("Select an object to arrange or edit it."),
  ).toHaveCount(0);
  const bounds = await styles.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
  expect(bounds!.height).toBeLessThan(560);
});
