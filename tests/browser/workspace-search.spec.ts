import { test, expect } from "@playwright/test";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}

test("find across cached papers and jump to the exact note without modifying documents", async ({
  page,
  context,
}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const seed = await page.evaluate(async () => {
    const e = window.paperboard;
    e.updateDetails({ name: "Reference shelf", project: "Film studies" });
    e.pageAction("rename", e.pid, "Opening cues");
    const p = e.pid,
      n = e.newText({ x: 2360, y: 1940 }, true);
    e.finishText(n, "Study the harbor lights before sunset");
    e.pageAction("new");
    e.finishText(e.newText({ x: 400, y: 300 }, true), "trashonly phrase");
    e.pageAction("trash");
    const old = e.board.id;
    await e.flush();
    await e.open();
    e.renameBoard("Current draft");
    e.finishText(e.newText({ x: 300, y: 250 }, true), "blue eclipse");
    await e.flush();
    return { old, p, n: n.id };
  });
  await page.keyboard.press("Control+k");
  const modal = page.getByRole("dialog", { name: "Find anything" });
  const input = modal.getByRole("combobox", { name: "Search workspace" });
  await expect(input).toBeFocused();
  const baseline = await page.evaluate(() => ({
    board: window.paperboard.board.id,
    pages: window.paperboard.board.pages,
    revisions: [...window.paperboard.repo.revisions],
  }));
  await input.fill("trashonly");
  await expect(
    modal.getByText("No matching projects, papers, or notes."),
  ).toBeVisible();
  await input.fill("blue eclipse");
  await expect(modal.getByRole("option")).toContainText("blue eclipse");
  await input.fill("harbor lights");
  const note = modal.getByRole("option");
  await expect(note).toContainText("Study the harbor lights before sunset");
  await expect(note).toContainText("Reference shelf");
  const after = await page.evaluate(() => ({
    board: window.paperboard.board.id,
    pages: window.paperboard.board.pages,
    revisions: [...window.paperboard.repo.revisions],
  }));
  expect(after).toEqual(baseline);
  await page.screenshot({ path: "evidence/workspace-search-note.png" });
  await input.press("Enter");
  await expect(modal).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.paperboard.board.id))
    .toBe(seed.old);
  expect(
    await page.evaluate(() => ({
      page: window.paperboard.pid,
      selection: [...window.paperboard.ids],
      count: window.paperboard.shapes.length,
      center: window.paperboard.viewport,
    })),
  ).toMatchObject({ page: seed.p, selection: [seed.n], count: 1 });
  const visible = await page.evaluate(() => {
    const e = window.paperboard,
      s = e.shapes[0],
      v = e.viewport;
    return (
      s.x + s.w / 2 >= v.x &&
      s.x + s.w / 2 <= v.x + v.w &&
      s.y + s.h / 2 >= v.y &&
      s.y + s.h / 2 <= v.y + v.h
    );
  });
  expect(visible).toBe(true);
  await page.screenshot({ path: "evidence/workspace-search-jump.png" });
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  expect(
    await page.evaluate(() => ({
      board: window.paperboard.board.id,
      page: window.paperboard.pid,
    })),
  ).toEqual({ board: seed.old, page: seed.p });

  // Search cached content while offline: no network or cloud downloads.
  await context.setOffline(true);
  await page.keyboard.press("Control+k");
  await input.fill("blue eclipse");
  await expect(modal.getByRole("option")).toContainText("blue eclipse");
  await input.press("Escape");
  await expect(modal).toBeHidden();
  await context.setOffline(false);
});

test("project filter, keyboard selection and narrow dark layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.evaluate(async () => {
    const e = window.paperboard;
    e.updateDetails({ name: "Storyboard", project: "Film studies" });
    e.pref({ theme: "Dark" });
    await e.flush();
  });
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("button", { name: /Search…|Find anything/ }).click();
  const modal = page.getByRole("dialog", { name: "Find anything" });
  const input = modal.getByRole("combobox", { name: "Search workspace" });
  await expect(input).toBeFocused();
  await input.fill("film studies");
  const project = modal.getByRole("option").filter({ hasText: "Project" });
  await expect(project).toHaveCount(1);
  await project.click();
  await expect(
    modal.getByRole("button", { name: "Search all projects" }),
  ).toBeVisible();
  await expect(modal.getByRole("option")).toContainText("Storyboard");
  const box = await modal.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  expect(box!.height).toBeLessThan(800);
  await page.screenshot({ path: "evidence/workspace-search-mobile-dark.png" });
  await input.press("Escape");
  await expect(modal).toBeHidden();
});

test("large cached-paper search cancels stale queries and does not fetch remote content", async ({
  page,
}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.evaluate(async () => {
    const e = window.paperboard;
    const sample = e.newText({ x: 0, y: 0 }, true);
    const board = {
      ...e.board,
      id: "dan-bench-board",
      name: "Large cached paper",
      pages: [
        {
          ...e.page,
          id: "dan-bench-page",
          shapes: Array.from({ length: 10000 }, (_, i) => ({
            ...sample,
            id: "b" + i,
            kind: i === 9999 ? ("note" as const) : ("rectangle" as const),
            x: i * 10,
            text: i === 9999 ? "needle landmark" : undefined,
          })),
        },
      ],
    };
    await e.repo.saveBoard(board);
  });
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) requests.push(r.url());
  });
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Search workspace" });
  await expect(input).toBeFocused();
  await input.fill("stalequery");
  await page.waitForTimeout(220);
  const start = Date.now();
  await input.fill("needle landmark");
  await expect(page.getByRole("option")).toContainText("needle landmark", {
    timeout: 20000,
  });
  console.log(
    "10k synthetic cached shape scan (including 160ms debounce):",
    Date.now() - start,
    "ms",
  );
  expect(requests).toEqual([]);
  await input.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Find anything" }),
  ).toBeHidden();
});

test("cold and repeated workspace query timings, plus cache invalidation", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  for (const count of [100, 1000, 10000]) {
    const id = "dan-index-" + count;
    await page.evaluate(
      async ({ id, count }) => {
        const e = window.paperboard;
        const sample = e.newText({ x: 0, y: 0 }, true);
        const board = {
          ...e.board,
          id,
          name: "Performance sample",
          pages: [
            {
              ...e.page,
              id: "index-page",
              shapes: Array.from({ length: count }, (_, i) => ({
                ...sample,
                id: "indexed-" + i,
                kind:
                  i % 5 === 0 || i >= count - 2
                    ? ("note" as const)
                    : ("rectangle" as const),
                y: i * 12,
                text:
                  i === count - 1
                    ? "cold sentinel " + count
                    : i === count - 2
                      ? "warm anchor " + count
                      : i % 5 === 0
                        ? "sample text for draft note " + i
                        : undefined,
              })),
            },
          ],
        };
        await e.repo.saveBoard(board);
      },
      { id, count },
    );
    await page.keyboard.press("Control+k");
    const input = page.getByRole("combobox", { name: "Search workspace" });
    await expect(input).toBeFocused();
    const cold = Date.now();
    await input.fill("cold sentinel " + count);
    await expect(page.getByRole("option")).toContainText(
      "cold sentinel " + count,
      { timeout: 20000 },
    );
    const coldMs = Date.now() - cold;
    const warm = Date.now();
    await input.fill("warm anchor " + count);
    await expect(page.getByRole("option")).toContainText(
      "warm anchor " + count,
      { timeout: 20000 },
    );
    const warmMs = Date.now() - warm;
    console.log(
      count +
        " cached shapes / 20% text, cold=" +
        coldMs +
        "ms repeated=" +
        warmMs +
        "ms including 160ms debounce",
    );
    if (count === 100) {
      await page.evaluate(async (id) => {
        const e = window.paperboard;
        const b = await e.repo.getBoard(id);
        if (!b) throw Error("Missing synthetic paper");
        const last = b.pages[0].shapes.at(-1)!;
        b.pages[0].shapes[b.pages[0].shapes.length - 1] = {
          ...last,
          text: "changed sentinel",
        };
        await e.repo.saveBoard(b);
      }, id);
      await input.fill("changed sentinel");
      await expect(page.getByRole("option")).toContainText("changed sentinel");
      await input.fill("cold sentinel 100");
      await expect(page.getByRole("option")).toHaveCount(0);
      await expect(
        page.getByText("No matching projects, papers, or notes.", {
          exact: true,
        }),
      ).toBeVisible();
    }
    await input.press("Escape");
    await page.evaluate((id) => window.paperboard.repo.deleteBoard(id), id);
  }
});
