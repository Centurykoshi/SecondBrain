import { test, expect } from "@playwright/test";

test("organize papers without leaving the active one", async ({ page }) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const rail = page.getByLabel("Workspace sidebar");
  await button("Toggle sidebar").click();
  await button("New project").click();
  await page.getByLabel("Project name").fill("Film studies");
  await page.getByLabel("Project name").press("Enter");
  await button("New paper in Film studies").click();
  await page.getByLabel("New board name").fill("Storyboard");
  await page.getByLabel("New board name").press("Enter");
  await expect(button("Rename board")).toHaveText("Storyboard");
  await button("Untitled").dblclick();
  const name = page.getByLabel("Rename paper");
  await name.fill("Discard");
  await name.press("Escape");
  await button("Untitled").dblclick();
  await name.fill("References");
  await name.press("Enter");
  await button("Options for References").click();
  const blue = rail.getByRole("button", { name: "Blue", exact: true });
  await blue.click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await page
    .getByLabel("Move to project")
    .selectOption({ label: "Film studies" });
  await expect(
    rail.getByRole("button", { name: /Film studies 2/ }),
  ).toBeVisible();
  await expect(button("Rename board")).toHaveText("Storyboard");
  await page.reload();
  await expect(button("Rename board")).toHaveText("Storyboard");
  await button("Toggle sidebar").click();
  const project = rail.getByRole("button", { name: /Film studies 2/ });
  await project.click();
  await expect(button("References")).toBeHidden();
  await project.click();
  await button("Options for References").click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
});

test("customize paper on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Toggle sidebar").click();
  await button("Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  await expect(button("Workspace")).toBeInViewport();
  await button("Forest accent").click();
  await button("Dark").click();
  await button("Light").click();
  await button("Dots").click();
  await page.getByLabel("Pattern color hex").fill("#178462");
  await page.getByLabel("Pattern color hex").press("Enter");
  await page.getByLabel("Hex color").fill("#fedcba");
  await page.getByLabel("Hex color").press("Enter");
  await expect(page.getByLabel("Custom", { exact: true })).toHaveValue("#fedcba");
  await expect(button("Dots")).toHaveAttribute("aria-pressed", "true");
  await button("Canvas").click();
  await button("Images").click();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(page.locator("main")).toHaveCSS(
    "background-color",
    "rgb(254, 220, 186)",
  );
});
test("Enter creates a folder and papers, including custom folder tint", async ({
  page,
}) => {
  await page.goto("/");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const submit = async (name: string, value: string) => {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(value);
    await input.press("Enter");
  };
  await click("Toggle sidebar");
  await click("New project");
  await submit("Project name", "Illustration");
  await click("New paper in Illustration");
  await expect(page.getByLabel("New board name")).toBeFocused();
  await submit("New board name", "Portrait");
  await expect(page.getByRole("button", { name: "Rename board" })).toHaveText(
    "Portrait",
  );
  await click("New paper in Illustration");
  await submit("New board name", "Gesture");
  await expect(page.getByRole("button", { name: "Rename board" })).toHaveText(
    "Gesture",
  );
  await click("Folder options for Illustration");
  await click("Sage folder");
  await expect(page.getByLabel("Sage folder")).toBeHidden();
  await click("Folder options for Illustration");
  await click("Custom color");
  await page.locator('input[name="tint"]').fill("#cb641a");
  await click("Apply folder color");
  await expect(page.locator('input[name="tint"]')).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Rename board" })).toHaveText(
    "Gesture",
  );
  await click("Toggle sidebar");
  await expect(
    page.getByRole("button", { name: /Illustration 2/ }).locator("svg"),
  ).toHaveCSS("color", "rgb(203, 100, 26)");
  await click("New project");
  await submit("Project name", "Draft");
  await page.keyboard.press("Escape");
  await page.reload();
  await click("Toggle sidebar");
  await expect(page.getByRole("button", { name: /Draft 0/ })).toBeVisible();
});


test("new projects are named in the list, without a separate Create form", async ({ page }) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const input = page.getByLabel("Project name", { exact: true });
  await button("Toggle sidebar").click();
  await button("New project").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Untitled project");
  await expect(input).toHaveCSS("box-shadow", "none");
  await expect(button("Save project")).toHaveCount(0);
  await expect(button("Create")).toHaveCount(0);
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Untitled project 0/ })).toHaveCount(0);
  await button("New project").click();
  await button("Untitled").click();
  await expect(page.getByRole("button", { name: /Untitled project 0/ })).toBeVisible();
  await button("New project").click();
  await expect(input).toHaveValue("Untitled project 2");
  await input.fill("untitled PROJECT");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Choose a different project name." })).toBeVisible();
  await input.fill("Design notes");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: /Design notes 0/ })).toBeVisible();
  await page.reload();
  await button("Toggle sidebar").click();
  await expect(page.getByRole("button", { name: /Design notes 0/ })).toBeVisible();
  await button("Folder options for Design notes").click();
  await button("Move to Bin").click();
  await page.getByRole("dialog", { name: "Move to Bin" }).getByRole("button", { name: "Move to Bin" }).click();
  await expect(page.getByRole("button", { name: /Design notes 0/ })).toHaveCount(0);
  await button("Options for Untitled").click();
  await page.getByLabel("Move to project").selectOption({ label: "New project…" });
  await input.fill("References");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: /References 1/ })).toBeVisible();
  await expect(button("Rename board")).toHaveText("Untitled");
});

test("papers use inline list naming with safe click-away, cancel and membership", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const input = page.getByLabel("New board name", { exact: true });
  const rail = page.getByLabel("Workspace sidebar");
  const project = page.getByLabel("Project name", { exact: true });

  await button("Toggle sidebar").click();
  await button("New paper").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Untitled 2");
  expect(await input.evaluate((el) => el.closest("form"))).toBeNull();
  await expect(input).toHaveCSS("box-shadow", "none");
  await expect(button("Create")).toHaveCount(0);
  await expect(rail.getByRole("heading", { name: "Today" })).toHaveCount(1);
  await input.fill("Storyboard");
  await input.press("Enter");
  await expect(button("Rename board")).toHaveText("Storyboard");

  // Click-away saves the paper but leaves the selected existing board active.
  await button("New paper").click();
  await input.fill("Draft notes");
  await button("Untitled").click();
  await expect(button("Rename board")).toHaveText("Untitled");
  await expect(button("Draft notes")).toBeVisible();
  await page.reload();
  await expect(button("Rename board")).toHaveText("Untitled");
  await button("Toggle sidebar").click();
  await expect(button("Draft notes")).toBeVisible();

  await button("New paper").click();
  await input.fill("Discarded paper");
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(button("Discarded paper")).toHaveCount(0);

  await button("New project").click();
  await project.fill("Illustration");
  await project.press("Enter");
  await button("New paper in Illustration").click();
  await expect(input).toHaveValue("Untitled");
  await input.fill("Portrait");
  await input.press("Enter");
  await expect(button("Rename board")).toHaveText("Portrait");
  await expect(button("Illustration 1")).toBeVisible();

  // Blank click-away saves the unique default in its project, not as a loose board.
  await button("New paper in Illustration").click();
  await input.fill("");
  await button("Untitled").click();
  await expect(button("Rename board")).toHaveText("Untitled");
  await expect(button("Illustration 2")).toBeVisible();
  await button("New paper in Illustration").click();
  await expect(input).toHaveValue("Untitled 2");
  await input.press("Escape");
  await expect(button("Illustration 2")).toBeVisible();

  // User-chosen duplicate names are still separate, ID-based papers.
  await button("New paper in Illustration").click();
  await input.fill("Portrait");
  await input.press("Enter");
  await expect(button("Illustration 3")).toBeVisible();
  await expect(button("Portrait")).toHaveCount(2);

  await page.setViewportSize({ width: 390, height: 800 });
  await button("New paper in Illustration").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS("box-shadow", "none");
  expect(await input.evaluate((el) => {
    const row = el.closest("[data-organize]")!;
    return row.scrollWidth <= row.clientWidth + 1;
  })).toBe(true);
  await input.press("Escape");
  await expect(input).toHaveCount(0);
});

test("paper creation and navigation do not close a resized sidebar mid-save", async ({ page }) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const input = page.getByLabel("New board name", { exact: true });
  const rail = page.getByLabel("Workspace sidebar");
  const holdOpenAfterBoardIsVisible = () => page.evaluate(() => {
    const e = window.paperboard;
    const open = e.open.bind(e);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    window.addEventListener("fixture-release-workspace-open", () => {
      e.open = open;
      release();
    }, { once: true });
    e.open = async (...args) => {
      await open(...args);
      await gate;
    };
  });
  const finishOpen = () => page.evaluate(async () => {
    window.dispatchEvent(new Event("fixture-release-workspace-open"));
    await Promise.resolve();
    await window.paperboard.flush();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await button("Toggle sidebar").click();

  // The new paper is visible before the asynchronous open/save continuation.
  // Resizing at that exact point must not close a desktop-origin sidebar.
  await holdOpenAfterBoardIsVisible();
  await button("New paper").click();
  await input.fill("Resize paper");
  await input.press("Enter");
  await expect(button("Rename board")).toHaveText("Resize paper");
  await page.setViewportSize({ width: 390, height: 800 });
  await finishOpen();
  await expect(rail).toBeVisible();
  await button("New paper").click();
  await expect(input).toBeFocused();
  await input.press("Escape");

  // The reverse resize also leaves the newly desktop sidebar accessible.
  await holdOpenAfterBoardIsVisible();
  await button("Untitled").click();
  await expect(button("Rename board")).toHaveText("Untitled");
  await page.setViewportSize({ width: 1366, height: 768 });
  await finishOpen();
  await expect(rail).toBeVisible();

  // A desktop click schedules opening after the double-click interval.
  // Keep the initiation viewport even if resizing precedes that callback.
  await holdOpenAfterBoardIsVisible();
  await button("Resize paper").click();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(button("Rename board")).toHaveText("Resize paper");
  await finishOpen();
  await expect(rail).toBeVisible();

  // A genuine mobile-to-mobile Enter still closes the sidebar on success.
  await button("New paper").click();
  await input.fill("Mobile paper");
  await input.press("Enter");
  await expect(button("Rename board")).toHaveText("Mobile paper");
  await expect(rail).toBeHidden();
});

test("rename stays in the paper row and options float without shifting the list", async ({ page }) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const rail = page.getByLabel("Workspace sidebar");
  const draft = page.getByLabel("New board name", { exact: true });
  const rename = page.getByLabel("Rename paper", { exact: true });
  await button("Toggle sidebar").click();
  await button("New project").click();
  await page.getByLabel("Project name", { exact: true }).fill("Design studio");
  await page.getByLabel("Project name", { exact: true }).press("Enter");
  await button("New paper in Design studio").click();
  await draft.fill("Color study");
  await draft.press("Enter");
  await expect(button("Rename board")).toHaveText("Color study");
  const member = await page.evaluate(() => window.paperboard.board.id);
  await button("New paper").click();
  await draft.fill("Study notes");
  await draft.press("Enter");
  await expect(button("Rename board")).toHaveText("Study notes");
  const active = await page.evaluate(() => window.paperboard.board.id);
  const before = await button("Study notes").boundingBox();
  await button("Options for Color study").press("Enter");
  const menu = page.getByRole("group", { name: "Options for Color study", exact: true });
  await expect(menu.getByRole("button", { name: "Rename", exact: true })).toBeFocused();
  expect((await button("Study notes").boundingBox())?.y).toBe(before?.y);
  await page.keyboard.press("Escape");
  await expect(button("Options for Color study")).toBeFocused();
  await button("Options for Color study").click();
  await menu.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(rename).toBeFocused();
  await expect(rename).toHaveCSS("border-top-width", "0px");
  await expect(rename).toHaveCSS("box-shadow", "none");
  await rename.fill("Do not save");
  await rename.press("Escape");
  await expect(button("Color study")).toBeVisible();
  await button("Color study").press("F2");
  await rename.fill("Palette study");
  await rename.press("Enter");
  await expect(button("Palette study")).toBeVisible();
  expect(await page.evaluate(() => window.paperboard.board.id)).toBe(active);
  await button("Palette study").press("F2");
  await rename.fill("Paint study");
  await button("Untitled").click();
  await expect(button("Rename board")).toHaveText("Untitled");
  await button("Paint study").click();
  await expect(button("Rename board")).toHaveText("Paint study");
  expect(await page.evaluate(() => window.paperboard.board.id)).toBe(member);
  await button("Paint study").press("F2");
  await rename.fill("Study notes");
  await rename.press("Enter");
  await expect(button("Rename board")).toHaveText("Study notes");
  await expect(button("Study notes")).toHaveCount(2);
  await page.reload();
  await page.waitForFunction(id => window.paperboard?.ready && window.paperboard.board.id === id, member);
  await button("Toggle sidebar").click();
  await expect(button("Study notes")).toHaveCount(2);
  await expect(button("Design studio 1")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 560 });
  await button("Options for Untitled").click();
  const shortMenu = page.getByRole("group", { name: "Options for Untitled", exact: true });
  await expect(shortMenu.getByLabel("Move to project")).toBeInViewport();
  const bounds = await rail.boundingBox();
  const overlay = await shortMenu.boundingBox();
  expect(overlay!.y).toBeGreaterThanOrEqual(bounds!.y - 1);
  expect(overlay!.y + overlay!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height + 1);
  await shortMenu.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(rename).toBeFocused();
  await rename.press("Escape");
});

test("a delayed inactive rename settles before navigation and cannot act across a changed repository", async ({ page }) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const draft = page.getByLabel("New board name", { exact: true });
  const rename = page.getByLabel("Rename paper", { exact: true });
  await button("Toggle sidebar").click();
  const create = async (name: string) => {
    await button("New paper").click();
    await draft.fill(name);
    await draft.press("Enter");
    await expect(button("Rename board")).toHaveText(name);
    await page.evaluate(() => window.paperboard.flush());
    return page.evaluate(() => window.paperboard.board.id);
  };
  const first = await create("Rename target");
  await create("Active paper");
  const hold = () => page.evaluate(id => {
    const e = window.paperboard;
    const repo = e.repo;
    const before = repo.getBoard.bind(repo);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    repo.getBoard = async key => {
      const board = await before(key);
      if (key === id) {
        document.documentElement.dataset.fixtureRenameHeld = "true";
        await gate;
      }
      return board;
    };
    window.addEventListener("fixture-release-rename-fetch", () => {
      repo.getBoard = before;
      release();
    }, { once: true });
  }, first);
  await hold();
  await button("Rename target").press("F2");
  await rename.fill("Rename committed");
  await button("Untitled").press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.fixtureRenameHeld === "true");
  await expect(button("Rename board")).toHaveText("Active paper");
  await page.evaluate(() => {
    delete document.documentElement.dataset.fixtureRenameHeld;
    window.dispatchEvent(new Event("fixture-release-rename-fetch"));
  });
  await expect(button("Rename board")).toHaveText("Untitled");
  await expect(button("Rename committed")).toBeVisible();

  await hold();
  await button("Rename committed").press("F2");
  await rename.fill("Do not write across owners");
  await rename.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false });
  await expect(rename).toBeFocused();
  await button("Active paper").press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.fixtureRenameHeld === "true");
  // Simulate changing only repository identity while the previous record
  // is already fetched, without signing in or changing any real owner.
  const stale = await page.evaluate(async () => {
    const e = window.paperboard, repo = e.repo;
    const replacement = Object.create(repo) as typeof repo;
    let accesses = 0;
    replacement.getBoard = async () => { accesses++; return undefined; };
    replacement.saveBoard = async () => { accesses++; };
    e.repo = replacement;
    try {
      delete document.documentElement.dataset.fixtureRenameHeld;
      window.dispatchEvent(new Event("fixture-release-rename-fetch"));
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return { accesses, current: e.board.name };
    } finally { e.repo = repo; }
  });
  expect(stale).toEqual({ accesses: 0, current: "Untitled" });
  expect(await page.evaluate(async id => (await window.paperboard.repo.getBoard(id))?.name, first)).toBe("Rename committed");
  await expect(button("Rename committed")).toBeVisible();
  await expect(button("Rename board")).toHaveText("Untitled");
  await button("Active paper").press("Enter");
  await expect(button("Rename board")).toHaveText("Active paper");
});

test("a delayed sidebar open cannot overwrite a newer edit to the origin paper", async ({page}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await button("Toggle sidebar").click();
  await button("New paper").click();
  const draft=page.getByLabel("New board name",{exact:true});
  await draft.fill("Origin paper");
  await draft.press("Enter");
  await expect(button("Rename board")).toHaveText("Origin paper");
  await page.evaluate(()=>window.paperboard.flush());
  await page.evaluate(()=>{
    const e=window.paperboard,repo=e.repo;
    const session=repo.session.bind(repo);
    let release!:()=>void;
    const gate=new Promise<void>(r=>{release=r;});
    repo.session=async id=>{
      const value=await session(id);
      document.documentElement.dataset.fixtureSidebarOpen="true";
      await gate;
      return value;
    };
    window.addEventListener("fixture-release-sidebar-open",()=>{
      repo.session=session;
      release();
    },{once:true});
  });
  await button("Untitled").press("Enter");
  await page.waitForFunction(()=>document.documentElement.dataset.fixtureSidebarOpen==="true");
  await page.evaluate(()=>{
    window.paperboard.updateDetails({name:"Newer edit"});
    window.dispatchEvent(new Event("fixture-release-sidebar-open"));
  });
  await expect(button("Rename board")).toHaveText("Newer edit");
  await page.evaluate(()=>window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(()=>window.paperboard?.ready);
  await expect(button("Rename board")).toHaveText("Newer edit");
});

test("restore a paper from the full-screen Bin", async ({ page }) => {
  await page.goto("/");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Toggle sidebar");
  await click("New paper");
  const input = page.getByLabel("New board name");
  await input.fill("Sketch");
  await input.press("Enter");
  await click("Options for Untitled");
  await click("Move to Bin");
  await page
    .getByRole("dialog", { name: "Move to Bin" })
    .getByRole("button", { name: "Move to Bin" })
    .click();
  await click("Bin");
  const bin = page.getByRole("dialog", { name: "Bin", exact: true });
  await expect(bin).toBeVisible();
  await expect(bin).toHaveCSS("width", "1366px");
  await expect(bin).toHaveCSS("height", "768px");
  await click("Papers");
  await page.getByLabel("Search bin").fill("Untit");
  await click("Restore Untitled");
  await expect(
    page.getByText("Restored Untitled", { exact: true }),
  ).toBeVisible();
  await click("Close bin");
  await expect(
    page.getByRole("button", { name: "Untitled", exact: true }),
  ).toBeVisible();
});
