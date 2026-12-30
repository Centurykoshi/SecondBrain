import { test, expect } from "@playwright/test";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}

test("create actual linked paper, open it, restore view and handle missing target", async ({
  page: p,
}) => {
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const setup = await p.evaluate(async () => {
    const e = window.paperboard;
    const origin = e.pid;
    e.pageAction("new");
    const second = e.pid;
    e.pageAction("rename", second, "Color study");
    e.pageAction("open", second);
    const sample = e.newText({ x: 80, y: 70 }, true);
    sample.text = "A quieter palette.";
    e.add([sample]);
    e.pageAction("open", origin);
    e.camera({ version: 1, x: 72, y: 41, zoom: 1.15 });
    await e.flush();
    return { origin, second, board: e.board.id, camera: { ...e.cam } };
  });
  await btn("Actions").click();
  await btn("Link a paper").click();
  await p.getByLabel("Linked page").selectOption(setup.second);
  await p.getByLabel("Link label").fill("Color study");
  await btn("Add linked paper").click();
  await expect
    .poll(() =>
      p.evaluate(() => window.paperboard.shapes.filter((s) => s.portal).length),
    )
    .toBe(1);
  // Both visual edit actions must describe actual default keyboard behavior.
  const edit = btn("Edit selected text");
  await expect(edit).toHaveAttribute("title", "Edit selected text");
  await expect(edit).not.toContainText("Enter");
  await btn("Actions").click();
  await expect(edit).toHaveAttribute("title", "Edit selected text");
  await expect(edit).not.toContainText("Enter");
  await edit.click();
  await expect(p.getByRole("textbox", { name: "Edit text", exact: true })).toBeVisible();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  await p.screenshot({ path: "evidence/paper-portal-card.png" });
  const target = await p.evaluate(() => {
    const e = window.paperboard,
      row = e.shapes.find((s) => s.portal)!;
    const c = e.cam;
    const r = e.top.getBoundingClientRect();
    return {
      x: r.left + (row.x + row.w / 2) * c.zoom + c.x,
      y: r.top + (row.y + row.h / 2) * c.zoom + c.y,
    };
  });
  await p.mouse.dblclick(target.x, target.y);
  await expect
    .poll(() => p.evaluate(() => window.paperboard.pid))
    .toBe(setup.second);
  await expect(btn("Back to previous paper view")).toBeVisible();
  await p.screenshot({ path: "evidence/paper-portal-destination.png" });
  await btn("Back to previous paper view").click();
  await expect
    .poll(() => p.evaluate(() => window.paperboard.pid))
    .toBe(setup.origin);
  expect(await p.evaluate(() => ({ ...window.paperboard.cam }))).toEqual(
    setup.camera,
  );
  await p.mouse.click(target.x, target.y);
  await p.keyboard.press("Enter");
  await expect
    .poll(() => p.evaluate(() => window.paperboard.pid))
    .toBe(setup.second);
  await btn("Back to previous paper view").click();
  await expect
    .poll(() => p.evaluate(() => window.paperboard.pid))
    .toBe(setup.origin);
  await p.evaluate((id) => {
    window.paperboard.pageAction("trash", id);
  }, setup.second);
  await p.mouse.dblclick(target.x, target.y);
  await expect(
    p.getByText("Linked paper is unavailable or was deleted.", { exact: true }),
  ).toBeVisible();
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(setup.origin);
  expect(await p.evaluate(() => ({ ...window.paperboard.cam }))).toEqual(
    setup.camera,
  );
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard.ready);
  expect(
    await p.evaluate(() => window.paperboard.shapes.some((s) => s.portal)),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("cross-paper link uses existing board IDs, no copies, restores exact origin and avoids unavailable target", async ({
  page: p,
}) => {
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const fixture = await p.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    const origin = e.board.id;
    await e.open();
    e.board = { ...e.board, name: "Cross-paper specimen" };
    e.schedule(true);
    const target = e.board.id,
      page = e.pid;
    const item = e.newText({ x: 100, y: 90 }, true);
    item.text = "A cross-paper note.";
    e.add([item]);
    await e.flush();
    const original = await e.repo.getBoard(origin);
    if (!original) throw Error("Synthetic original missing");
    await e.open(original);
    e.camera({ version: 1, x: 53, y: 67, zoom: 1.2 });
    await e.flush();
    return { origin, target, page, originPage: e.pid, camera: { ...e.cam } };
  });
  await btn("Actions").click();
  await btn("Link a paper").click();
  await p.getByLabel("Linked paper").selectOption(fixture.target);
  await expect(p.getByLabel("Linked page")).toHaveValue(fixture.page);
  await btn("Add linked paper").click();
  await expect
    .poll(() =>
      p.evaluate(() => window.paperboard.shapes.filter((s) => s.portal).length),
    )
    .toBe(1);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Enter");
  await expect
    .poll(() => p.evaluate(() => window.paperboard.board.id))
    .toBe(fixture.target);
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await btn("Back to previous paper view").click();
  await expect
    .poll(() => p.evaluate(() => window.paperboard.board.id))
    .toBe(fixture.origin);
  expect(await p.evaluate(() => ({ ...window.paperboard.cam }))).toEqual(
    fixture.camera,
  );
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(
    fixture.originPage,
  );
  expect(
    await p.evaluate(
      async () => (await window.paperboard.repo.listBoards()).length,
    ),
  ).toBe(2);
  await p.evaluate(
    async (id) => window.paperboard.repo.deleteBoard(id),
    fixture.target,
  );
  const target = await p.evaluate(() => {
    const e = window.paperboard,
      row = e.shapes.find((s) => s.portal)!;
    const r = e.top.getBoundingClientRect();
    return {
      x: r.left + (row.x + row.w / 2) * e.cam.zoom + e.cam.x,
      y: r.top + (row.y + row.h / 2) * e.cam.zoom + e.cam.y,
    };
  });
  await p.mouse.dblclick(target.x, target.y);
  await expect(
    p.getByText("Linked paper is unavailable or was deleted.", { exact: true }),
  ).toBeVisible();
  expect(await p.evaluate(() => window.paperboard.board.id)).toBe(
    fixture.origin,
  );
});

test("Portal actions are configurable and preserve explicit Enter, native text and IME", async ({
  page: p,
}) => {
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const origin = await p.evaluate(() => {
    const e = window.paperboard;
    const page = e.pid;
    e.pageAction("new");
    e.pageAction("open", page);
    return page;
  });
  await btn("Menu").click();
  await btn("Keyboard shortcuts").click();
  await p.getByRole("searchbox").fill("Link a paper");
  const edit = btn("Change Link a paper shortcut");
  await expect(edit).toContainText("Set key");
  await edit.click();
  await p.keyboard.press("Alt+l");
  await expect(edit).toContainText("Alt + L");
  await p.getByRole("searchbox").fill("Open linked paper");
  const follow = btn("Change Open linked paper shortcut");
  await expect(follow).toContainText("Set key");
  await follow.click();
  await p.keyboard.press("Alt+j");
  await expect(follow).toContainText("Alt + J");
  await p.getByRole("searchbox").fill("Back to previous paper view");
  const back = btn("Change Back to previous paper view shortcut");
  await expect(back).toContainText("Set key");
  await back.click();
  await p.keyboard.press("Alt+b");
  await expect(back).toContainText("Alt + B");
  await btn("Close shortcuts").click();
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Alt+l");
  await expect(p.getByLabel("Link a paper", { exact: true })).toBeVisible();
  await btn("Add linked paper").click();
  await expect
    .poll(() =>
      p.evaluate(() => window.paperboard.shapes.some((s) => s.portal)),
    )
    .toBe(true);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Alt+j");
  await expect
    .poll(() => p.evaluate(() => window.paperboard.pid))
    .not.toBe(origin);
  await p.keyboard.press("Alt+b");
  await expect.poll(() => p.evaluate(() => window.paperboard.pid)).toBe(origin);
  const card = await p.evaluate(() => {
    const e = window.paperboard,
      s = e.shapes.find((s) => s.portal)!;
    const r = e.top.getBoundingClientRect();
    return {
      x: r.left + (s.x + s.w / 2) * e.cam.zoom + e.cam.x,
      y: r.top + (s.y + s.h / 2) * e.cam.zoom + e.cam.y,
    };
  });
  // A custom Open linked paper binding replaces the contextual default.
  // Enter retains the existing edit-text command on this selected note.
  await p.mouse.click(card.x, card.y);
  await expect(btn("Edit selected text")).toHaveAttribute("title", "Edit selected text (Enter)");
  await p.keyboard.press("Enter");
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(origin);
  await expect(p.getByRole("textbox", { name: "Edit text", exact: true })).toBeVisible();
  await p.keyboard.press("Escape");

  // An explicitly reassigned Enter wins, even with a portal selected. Native
  // button activation and IME events still have their ordinary behavior.
  if (await btn("Menu").getAttribute("aria-expanded") !== "true")
    await btn("Menu").click();
  await btn("Keyboard shortcuts").click();
  await p.getByRole("searchbox").fill("Draw");
  const draw = btn("Change Draw shortcut");
  await draw.click();
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog")).toContainText("already used by Edit selected text");
  await btn("Reassign").click();
  await btn("Close shortcuts").click();
  await p.mouse.click(card.x, card.y);
  const canvas = p.getByLabel("Infinite canvas");
  await canvas.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false });
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(origin);
  expect(await p.evaluate(() => window.paperboard.state.tool)).toBe("select");
  await p.keyboard.press("Enter");
  expect(await p.evaluate(() => window.paperboard.pid)).toBe(origin);
  expect(await p.evaluate(() => window.paperboard.state.tool)).toBe("draw");
  if (await btn("Menu").getAttribute("aria-expanded") !== "true")
    await btn("Menu").click();
  await btn("Keyboard shortcuts").click();
  await p.getByRole("searchbox").fill("Edit selected text");
  await btn("Change Edit selected text shortcut").click();
  await p.keyboard.press("F2");
  await expect(btn("Change Edit selected text shortcut")).toContainText("F2");
  await btn("Close shortcuts").click();
  await btn("select").click();
  await p.mouse.click(card.x, card.y);
  await expect(btn("Edit selected text")).toHaveAttribute("title", "Edit selected text (F2)");
  await p.keyboard.press("F2");
  await expect(p.getByRole("textbox", { name: "Edit text", exact: true })).toBeVisible();
  await p.keyboard.press("Escape");
});


test("a delayed target session cannot overwrite a newer sidebar paper navigation", async ({ page: p }) => {
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const fixture = await p.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    const origin = e.board.id;
    await e.open();
    e.renameBoard("Portal delayed target");
    const target = e.board.id, targetPage = e.pid;
    await e.flush();
    await e.open();
    e.renameBoard("Chosen newer paper");
    const chosen = e.board.id;
    await e.flush();
    const board = await e.repo.getBoard(origin);
    if (!board) throw Error("Missing synthetic origin");
    await e.open(board);
    await e.flush();
    await e.createPortal(target, targetPage);
    await e.flush();
    const repo = e.repo, session = repo.session.bind(repo);
    const gate: { release?: () => void; finished: boolean } = { finished: false };
    Object.assign(window, { portalTestGate: gate });
    repo.session = async (id) => {
      if (id === target) await new Promise<void>((resolve) => { gate.release = resolve; });
      const result = await session(id);
      if (id === target) gate.finished = true;
      return result;
    };
    return { origin, target, chosen };
  });
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => !!(window as unknown as {portalTestGate: {release?: () => void}}).portalTestGate.release);
  const sidebar = btn("Toggle sidebar");
  if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
  await btn("Chosen newer paper").click();
  await expect.poll(() => p.evaluate(() => window.paperboard.board.id)).toBe(fixture.chosen);
  await p.evaluate(() => (window as unknown as {portalTestGate: {release: () => void}}).portalTestGate.release());
  await p.waitForFunction(() => (window as unknown as {portalTestGate: {finished: boolean}}).portalTestGate.finished);
  await expect.poll(() => p.evaluate(() => window.paperboard.portalNavigationReady)).toBe(true);
  expect(await p.evaluate(() => window.paperboard.board.id)).toBe(fixture.chosen);
  await expect(btn("Back to previous paper view")).toHaveCount(0);
});


test("a same-paper edit during a delayed portal session stays saved and prevents stale navigation", async ({ page: p }) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const fixture = await p.evaluate(async () => {
    const e = window.paperboard;
    await e.flush();
    const origin = e.board.id;
    await e.open();
    const target = e.board.id, targetPage = e.pid;
    await e.flush();
    const board = await e.repo.getBoard(origin);
    if (!board) throw Error("Missing synthetic origin");
    await e.open(board);
    await e.createPortal(target, targetPage);
    await e.flush();
    const repo = e.repo, session = repo.session.bind(repo);
    const gate: { release?: () => void; finished: boolean } = { finished: false };
    Object.assign(window, { portalEditGate: gate });
    repo.session = async (id) => {
      if (id === target) await new Promise<void>((resolve) => { gate.release = resolve; });
      const result = await session(id);
      if (id === target) gate.finished = true;
      return result;
    };
    return { origin };
  });
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => !!(window as unknown as {portalEditGate: {release?: () => void}}).portalEditGate.release);
  // Commit an ordinary new note while the target session is still pending.
  await p.evaluate(() => {
    const e = window.paperboard, note = e.newText({ x: 40, y: 40 }, true);
    note.text = "Edit during pending portal";
    e.add([note]);
  });
  await p.evaluate(() => (window as unknown as {portalEditGate: {release: () => void}}).portalEditGate.release());
  await p.waitForFunction(() => (window as unknown as {portalEditGate: {finished: boolean}}).portalEditGate.finished);
  await expect.poll(() => p.evaluate(() => window.paperboard.portalNavigationReady)).toBe(true);
  expect(await p.evaluate(() => window.paperboard.board.id)).toBe(fixture.origin);
  expect(await p.evaluate(() => window.paperboard.shapes.some((shape) => shape.text === "Edit during pending portal"))).toBe(true);
  await expect(p.getByRole("button", { name: "Back to previous paper view" })).toHaveCount(0);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard.ready);
  expect(await p.evaluate(() => window.paperboard.board.id)).toBe(fixture.origin);
  expect(await p.evaluate(() => window.paperboard.shapes.some((shape) => shape.text === "Edit during pending portal"))).toBe(true);
});
