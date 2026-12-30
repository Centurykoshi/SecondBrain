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

test("new centered tape can be dragged from its edge, exported and reopened", async ({
  page: p, browser,
}) => {
  await ready(p);
  await p.locator("input[multiple]").setInputFiles("tests/fixtures/flower.jpg");
  await p.waitForFunction(() => window.paperboard.cache.bytes > 0);
  await p.waitForTimeout(340);
  const s = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(s.photo).toMatchObject({
    clip: "Masking tape",
    place: "Center",
    size: 1,
  });
  const width = Math.min(s.w * 0.27, Math.min(s.w, s.h) * 0.9, s.w * 0.8),
    height = Math.min(width * 0.24, Math.min(s.w, s.h) * 0.1),
    mid = s.x + s.w / 2;
  const grip = s.y - height * 0.37;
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
    async ({ data, h, tapeHeight, tapeWidth }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const c = canvas.getContext("2d")!;
      c.drawImage(img, 0, 0);
      const x = Math.round(img.width / 2), edge = Math.round(img.height / 2 - h);
      const pixel = (x: number, y: number) => Array.from(c.getImageData(x, y, 1, 1).data);
      return {
        tape: pixel(x, edge - Math.round(tapeHeight * 0.42)),
        bg: pixel(x + Math.round(tapeWidth * 1.2), edge - Math.round(tapeHeight * 0.42)),
      };
    },
    { data: readFileSync(path).toString("base64"), h: s.h, tapeHeight: height, tapeWidth: width },
  );
  expect(pixels.tape[0] - pixels.tape[2]).toBeGreaterThan(15);
  expect(pixels.tape[2]).toBeLessThan(pixels.bg[2] - 15);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  expect(await p.evaluate(() => window.paperboard.shapes[0].photo?.clip)).toBe(
    "Masking tape",
  );
  // Import compatibility: a saved legacy decoration renders the tape but the
  // exact old clip, placement and crop remain in the stored/archive payload.
  const old = await p.evaluate(async () => {
    const e = window.paperboard;
    e.select([e.shapes[0].id]);
    e.photoChange({ clip: "Wood binder", place: "Left", crop: { x: .1, y: .1, w: .8, h: .8 } });
    e.change({ rotation: .22, flipX: true });
    await e.flush();
    return e.shapes[0].photo;
  });
  await expect(p.getByRole("combobox", { name: "Attachment", exact: true })).toHaveValue("Masking tape");
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready && window.paperboard.shapes.length === 1);
  expect(await p.evaluate(() => window.paperboard.shapes[0].photo)).toEqual(old);
  const backup = p.waitForEvent("download");
  await button(p, "Share").click();
  await button(p, "Editable backup").click();
  const restored = await browser.newPage();
  try {
    await ready(restored);
    await restored.locator("input[accept*=paperboard]").setInputFiles(await (await backup).path());
    await restored.waitForFunction(() => window.paperboard.shapes.some(s=>s.photo) && window.paperboard.cache.bytes > 0);
    expect(await restored.evaluate(() => window.paperboard.shapes[0].photo)).toEqual(old);
    expect(await restored.evaluate(() => [window.paperboard.shapes[0].rotation, window.paperboard.shapes[0].flipX])).toEqual([.22, true]);
  } finally {
    await restored.close();
  }
});

test("frameless photo keeps legacy placement, tape, shadow and export while curling only the corner", async ({ page: p }) => {
  await ready(p);
  // The test image is generated locally; no user or external photography.
  await p.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 420;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "#546c72"; c.fillRect(0, 0, 640, 420);
    c.fillStyle = "#ebbd79"; c.fillRect(160, 90, 320, 240);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)));
    const files = new DataTransfer();
    files.items.add(new File([blob], "synthetic-photo.png", { type: "image/png" }));
    window.paperboard.top.dispatchEvent(new DragEvent("drop", { clientX: 660, clientY: 380, dataTransfer: files }));
  });
  await p.waitForFunction(() => window.paperboard.shapes.length === 1 && window.paperboard.cache.bytes > 0);
  await p.waitForTimeout(340);
  const s = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(s.photo).toMatchObject({ border: 0, clip: "Masking tape", shadow: true });
  await expect(p.getByLabel("Border", { exact: true })).toHaveCount(0);
  await expect(p.getByLabel("Extra corner lift", { exact: true })).toBeVisible();
  // Simulate the exact stored old inset, not a conversion or rewrite.
  await p.evaluate(() => {
    const e = window.paperboard;
    e.photoChange({ border: .024 });
  });
  const edge = Math.min(s.w, s.h) * .024;
  const iw = s.w - 2 * edge, ih = s.h - 2 * edge;
  const tw = Math.min(iw * .27, Math.min(iw, ih) * .9, iw * .8);
  const th = Math.min(tw * .24, Math.min(iw, ih) * .1);
  await p.keyboard.press("Escape");
  await p.mouse.move(s.x + s.w / 2, s.y + edge - th * .37);
  await p.mouse.down();
  await p.mouse.move(s.x + s.w / 2 + 42, s.y + edge - th * .37 + 22, { steps: 4 });
  await p.mouse.up();
  expect(await p.evaluate(() => window.paperboard.shapes[0].x)).toBeCloseTo(s.x + 42);
  await button(p, "Undo").click();
  expect(await p.evaluate(() => window.paperboard.shapes[0].x)).toBeCloseTo(s.x);
  const download = p.waitForEvent("download");
  await button(p, "Share").click();
  await button(p, "Export PNG").click();
  const png = readFileSync(await (await download).path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  const samples = await p.evaluate(async ({ data, h, w, inset }) => {
    const img = new Image(); img.src = "data:image/png;base64," + data; await img.decode();
    const canvas = document.createElement("canvas"); canvas.width = img.width; canvas.height = img.height;
    const c = canvas.getContext("2d")!; c.drawImage(img, 0, 0);
    const x = Math.round(img.width / 2 - w), y = Math.round(img.height / 2);
    const pix = (a: number, b: number) => Array.from(c.getImageData(a, b, 1, 1).data);
    return { oldFrame: pix(x + Math.round(inset), y), image: pix(x + Math.round(inset * 2 + 10), y), center: pix(Math.round(img.width / 2), y), h };
  }, { data: png.toString("base64"), h: s.h, w: s.w, inset: edge });
  // The frame is the canvas/shadow, never the old opaque white border;
  // the synthetic image's teal and gold interior colors remain intact.
  expect(samples.oldFrame.slice(0,3)).not.toEqual([255,255,255]);
  expect(samples.image.slice(0,3)).toEqual([84,108,114]);
  expect(samples.center.slice(0,3)).toEqual([235,189,121]);
  await p.evaluate(async () => {
    const e = window.paperboard;
    e.select([e.shapes[0].id]); e.photoChange({ crop: { x: .1, y: .1, w: .8, h: .8 } });
    e.change({ rotation: .23, flipX: true }); await e.flush();
  });
  const saved = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(saved.photo?.border).toBe(.024);
  expect(saved.w).toBe(s.w); expect(saved.h).toBe(s.h);
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready && window.paperboard.shapes.length === 1);
  expect(await p.evaluate(() => window.paperboard.shapes[0])).toEqual(saved);
});

test("Find and Saved Views shortcuts are editable, collision-safe and never steal text or IME input", async ({
  page: p,
}) => {
  await ready(p);
  const find = p.getByRole("dialog", { name: "Find anything" });
  const views = p.getByRole("dialog", { name: "Map & saved views" });
  await p.keyboard.press("Control+f");
  await expect(find).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(find).toBeHidden();

  await p.keyboard.press("t");
  await p.mouse.click(440, 240);
  const input = p.getByLabel("Edit text");
  await expect(input).toBeVisible();
  await input.fill("Leave the editing text alone");
  await input.press("Control+f");
  await expect(find).toBeHidden();
  await expect(input).toHaveValue("Leave the editing text alone");
  expect(
    await input.evaluate((el) =>
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "f",
          code: "KeyF",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    ),
  ).toBe(true);
  await input.press("Control+Enter");
  expect(
    await p.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "f",
          code: "KeyF",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      ),
    ),
  ).toBe(true);
  await expect(find).toBeHidden();

  await p.keyboard.press("Shift+/");
  const settings = p.getByRole("dialog", { name: "Keyboard shortcuts" });
  const search = button(p, "Change Find anything shortcut");
  const saved = button(p, "Change Saved views shortcut");
  await expect(search).toContainText("Ctrl + F");
  await expect(saved).toContainText("Set key");
  await search.click();
  await p.keyboard.press("e");
  await expect(settings).toContainText("already used by Eraser");
  await button(p, "Cancel").click();
  await expect(search).toContainText("Ctrl + F");

  await search.click();
  await p.keyboard.press("Control+k");
  await expect(search).toContainText("Ctrl + K");
  await saved.click();
  await p.keyboard.press("Control+k");
  await expect(settings).toContainText("already used by Find anything");
  await button(p, "Cancel").click();
  await expect(saved).toContainText("Set key");
  await saved.click();
  await p.keyboard.press("Alt+b");
  await expect(saved).toContainText("Alt + B");
  await button(p, "Close shortcuts").click();
  await p.keyboard.press("Control+f");
  await expect(find).toBeHidden();
  await p.keyboard.press("Control+k");
  await expect(find).toBeVisible();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Alt+b");
  await expect(views).toBeVisible();
  await p.keyboard.press("Escape");

  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.keyboard.press("Control+k");
  await expect(find).toBeVisible();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Alt+b");
  await expect(views).toBeVisible();
});

test("updating the default keeps an existing custom Ctrl+F action and previous available Ctrl+K search", async ({
  page: p,
}) => {
  await ready(p);
  await p.evaluate(() =>
    localStorage.setItem(
      "secondbrain.shortcuts.v1",
      JSON.stringify({ draw: "Mod+F" }),
    ),
  );
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.keyboard.press("Control+f");
  expect(await tool(p)).toBe("draw");
  await expect(p.getByRole("dialog", { name: "Find anything" })).toBeHidden();
  await p.keyboard.press("Control+k");
  await expect(p.getByRole("dialog", { name: "Find anything" })).toBeVisible();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Shift+/");
  await expect(button(p, "Change Draw shortcut")).toContainText("Ctrl + F");
  await expect(button(p, "Change Find anything shortcut")).toContainText(
    "Ctrl + K",
  );
});

test("Apple modifier emulation opens Find with Command not the secondary Ctrl", async ({
  page: p,
}) => {
  await p.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      get: () => "MacIntel",
      configurable: true,
    }),
  );
  await ready(p);
  const find = p.getByRole("dialog", { name: "Find anything" });
  await p.keyboard.press("Meta+f");
  await expect(find).toBeVisible();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+f");
  await expect(find).toBeHidden();
  await p.keyboard.press("Shift+/");
  await expect(button(p, "Change Find anything shortcut")).toContainText(
    "⌘ + F",
  );
});

test("selected text edit uses a native textarea for system typing, pasting, composition and focus", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ready(p);
  const input = p.getByRole("textbox", { name: "Edit text", exact: true });
  const edit = button(p, "Edit selected text");
  const paste = async (text: string) => {
    await p.evaluate(text => navigator.clipboard.writeText(text), text);
    await p.keyboard.press("Control+v");
  };
  await button(p, "note").click();
  await p.mouse.click(680, 300);
  await input.fill("Plan");
  await p.mouse.click(230, 110);
  await p.waitForFunction(() => window.paperboard.shapes.length === 1);
  await p.mouse.click(680, 300);
  await p.evaluate(() => window.paperboard.styleChange({ bold: true, italic: true, underline: true }));
  const prior = await p.evaluate(() => window.paperboard.shapes[0]);
  await expect(edit).toBeVisible();
  await p.keyboard.press("Enter");
  await expect(input).toBeFocused();
  expect(await input.evaluate(el => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([4, 4]);
  await paste(" — dictated line\nsecond line");
  await p.keyboard.insertText(" 日本語");
  await expect(input).toHaveValue("Plan — dictated line\nsecond line 日本語");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(input).toBeFocused();
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await p.keyboard.press("Control+Enter");
  await expect(input).toHaveCount(0);
  const committed = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(committed.id).toBe(prior.id);
  expect(committed.text).toBe("Plan — dictated line\nsecond line 日本語");
  expect([committed.bold, committed.italic, committed.underline, committed.align]).toEqual([prior.bold, prior.italic, prior.underline, prior.align]);

  // A temporary OS overlay's null-relatedTarget blur is simulated in this
  // test document. It must retain the live textarea and its caret/draft.
  await p.mouse.click(680, 300);
  await edit.click();
  await expect(input).toBeFocused();
  await p.evaluate(() => {
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
    (document.activeElement as HTMLElement).blur();
  });
  await expect(input).toHaveValue(committed.text!);
  await p.evaluate(() => {
    Reflect.deleteProperty(document, "hasFocus");
    window.dispatchEvent(new Event("focus"));
  });
  await expect(input).toBeFocused();
  await paste("\nRecovered focus");
  await expect(input).toHaveValue(committed.text + "\nRecovered focus");
  await p.mouse.click(225, 110);
  await expect(input).toHaveCount(0);
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(input).toHaveCount(0);
  const full = await p.evaluate(() => window.paperboard.shapes[0].text!);
  expect(full).toBe(committed.text + "\nRecovered focus");

  // Double-click retains select-all and Undo is the textarea's native undo.
  await p.mouse.dblclick(680, 300);
  await expect(input).toBeFocused();
  expect(await input.evaluate(el => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, full.length]);
  await paste("Replacement");
  await expect(input).toHaveValue("Replacement");
  await p.keyboard.press("Control+z");
  await expect(input).toHaveValue(full);
  await p.keyboard.press("Escape");
  expect(await p.evaluate(() => window.paperboard.shapes[0].text)).toBe(full);

  // A non-text rectangle is not silently converted or edited by Enter.
  await p.keyboard.press("r");
  await p.mouse.move(300, 450); await p.mouse.down(); await p.mouse.move(430, 550, { steps: 4 }); await p.mouse.up();
  await p.keyboard.press("Enter");
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes[1].kind)).toBe("rectangle");

  // The shortcut is editable, including recording Enter back as its binding.
  await button(p, "Menu").click();
  await button(p, "Keyboard shortcuts").click();
  await p.getByRole("searchbox", { name: "Search shortcuts" }).fill("Edit selected text");
  const change = button(p, "Change Edit selected text shortcut");
  await change.click(); await p.keyboard.press("F2"); await expect(change).toContainText("F2");
  await change.click(); await p.keyboard.press("Enter"); await expect(change).toContainText("Enter");
  await button(p, "Close shortcuts").click();
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready && window.paperboard.shapes.length === 2);
  expect(await p.evaluate(() => window.paperboard.shapes[0].text)).toBe(full);
});

test("mobile Actions opens a real text input and appends a native clipboard paste", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  const input = p.getByRole("textbox", { name: "Edit text", exact: true });
  await button(p, "note").click();
  await p.mouse.click(190, 330);
  await input.fill("Mobile note");
  await p.mouse.click(55, 100);
  await p.mouse.click(190, 330);
  await button(p, "Actions").click();
  await button(p, "Edit selected text").click();
  await expect(input).toBeFocused();
  await p.evaluate(() => navigator.clipboard.writeText(" dictated"));
  await p.keyboard.press("Control+v");
  await expect(input).toHaveValue("Mobile note dictated");
  await p.mouse.click(55, 100);
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes.map(s => s.text))).toEqual(["Mobile note dictated"]);
});


test("custom Enter shortcut preserves focused native controls and IME events", async ({ page: p }) => {
  await ready(p);
  await button(p, "Menu").click();
  await button(p, "Keyboard shortcuts").click();
  const change = button(p, "Change Draw shortcut");
  await change.click();
  // Some IMEs report 229 without setting isComposing.
  await change.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false });
  await expect(p.getByRole("dialog")).not.toContainText("already used by Edit selected text");
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog")).toContainText("already used by Edit selected text");
  await button(p, "Reassign").click();
  await expect(change).toContainText("Enter");
  await button(p, "Close shortcuts").click();

  const sidebar = button(p, "Toggle sidebar");
  const before = await sidebar.getAttribute("aria-expanded");
  await sidebar.focus();
  await p.keyboard.press("Enter");
  await expect(sidebar).toHaveAttribute("aria-expanded", before === "true" ? "false" : "true");
  expect(await tool(p)).toBe("select");

  const canvas = p.locator("canvas[aria-label='Infinite canvas']");
  await canvas.focus();
  await canvas.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false });
  expect(await tool(p)).toBe("select");
  await p.keyboard.press("Enter");
  expect(await tool(p)).toBe("draw");

  // A native input retains normal typing even when Enter belongs to Draw.
  await button(p, "text").click();
  await p.mouse.click(680, 300);
  const input = p.getByRole("textbox", { name: "Edit text", exact: true });
  await input.fill("First");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("Second");
  await expect(input).toHaveValue("First\nSecond");
  expect(await tool(p)).not.toBe("draw");
  await p.keyboard.press("Control+Enter");
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes[0].text)).toBe("First\nSecond");
});
