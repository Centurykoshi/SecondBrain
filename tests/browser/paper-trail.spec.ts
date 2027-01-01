import { test, expect, type Page } from "@playwright/test";
import type { Editor } from "../../src/editor/Editor";

declare global {
  interface Window {
    paperboard: Editor;
  }
}
async function open(p: Page) {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const sidebar = p.getByLabel("Workspace sidebar");
  if (!(await sidebar.isVisible()))
    await p
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
  await expect(sidebar.getByText("Paper Trail", { exact: true })).toHaveCount(
    0,
  );
  await sidebar.getByRole("button", { name: /^Artist search/ }).click();
  return p.getByLabel("Artist search", { exact: true }).first();
}

test("artist search, source credit and canvas undo", async ({ page: p }) => {
  const image =
    "https://cdna.artstation.com/p/assets/images/images/123/large/work.jpg";
  const link = "https://www.artstation.com/artwork/abc";
  await p.route(image, (r) =>
    r.fulfill({ path: "tests/fixtures/flower.jpg", contentType: "image/jpeg" }),
  );
  await p.route("**/api/artist?*", (r) =>
    new URL(r.request().url()).searchParams.has("work")
      ? r.fulfill({
          path: "tests/fixtures/flower.jpg",
          contentType: "image/jpeg",
        })
      : r.fulfill({ json: [{ title: "Example", image, link }] }),
  );
  await open(p);
  await p.getByRole("button", { name: "WLOP", exact: true }).click();
  await expect(p.getByRole("link", { name: "Google Images" })).toHaveAttribute(
    "href",
    /google\.com\/search\?udm=2&q=wlop\+artwork/,
  );
  await expect(p.getByRole("link", { name: /Example/ })).toHaveAttribute(
    "href",
    link,
  );
  await p.getByRole("button", { name: "Add Example to canvas" }).click();
  await expect
    .poll(() =>
      p.evaluate(() => window.paperboard.shapes.at(-1)?.reference?.source),
    )
    .toBe(link);
  expect(await p.evaluate(()=>window.paperboard.shapes.at(-1)?.w)).toBeLessThanOrEqual(200);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+z");
  await expect
    .poll(() =>
      p.evaluate(() => window.paperboard.shapes.some((s) => !!s.reference)),
    )
    .toBe(false);
});
test("mobile handles feed failure and escapes artist names", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 760 });
  await p.route("**/api/artist?*", (r) => r.fulfill({ status: 502 }));
  await open(p);
  await p.getByRole("button", { name: "GUWEIZ", exact: true }).click();
  await expect(p.getByText(/Portfolio previews are unavailable/)).toBeVisible();
  const field = p.getByRole("textbox", { name: "Artist name or handle" });
  await field.fill("A & B");
  await field.press("Enter");
  await expect(p.getByRole("link", { name: "Google Images" })).toHaveAttribute(
    "href",
    /q=A\+%26\+B\+artwork/,
  );
  await field.press("Escape");
  await expect(field).toHaveCount(0);
});
