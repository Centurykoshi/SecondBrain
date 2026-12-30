import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Editor } from "../../src/editor/Editor";
declare global {
  interface Window {
    paperboard: Editor;
  }
}
const photo = "tests/fixtures/flower.jpg";
const button = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
async function ready(p: Page) {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
}
async function openTrail(p: Page) {
  const sidebar = p.getByLabel("Workspace sidebar");
  if (!(await sidebar.isVisible())) await button(p, "Toggle sidebar").click();
  await sidebar.getByRole("button", { name: /^Paper Trail/ }).click();
  await expect(p.getByLabel("Paper Trail", { exact: true })).toBeVisible();
}
async function capture(
  p: Page,
  kind: "note" | "link" | "image",
  title: string,
  note: string,
  source = "",
  file = photo,
) {
  const trail = p.getByLabel("Paper Trail", { exact: true });
  await button(p, "Add details").click();
  await trail.getByLabel("Reference type").selectOption(kind);
  await trail.getByLabel("Title", { exact: true }).fill(title);
  await trail.getByLabel("Your note", { exact: true }).fill(note);
  if (source) await trail.getByLabel(/^Source/).fill(source);
  if (kind === "image")
    await trail.getByLabel("Image", { exact: true }).setInputFiles(file);
  await button(p, "Save to trail").click();
  await expect(
    trail.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
}
test("capture, deduplicate, place, undo, drag, reload and restore with no external requests", async ({
  page: p,
  browser,
}) => {
  const requests: string[] = [];
  const errors: string[] = [];
  p.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:") &&
      !r.url().startsWith("blob:")
    )
      requests.push(r.url());
  });
  p.on("pageerror", (e) => errors.push(e.message));
  await ready(p);
  await p.mouse.move(170, 160);
  await p.keyboard.press("d");
  await p.mouse.down();
  await p.mouse.move(270, 210, { steps: 6 });
  await p.mouse.up();
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await openTrail(p);
  await capture(p, "note", "Quiet horizon", "Keep the negative space.");
  await capture(
    p,
    "link",
    "Tide reference",
    "Remember the rise and fall.",
    "https://example.com/ocean",
  );
  await capture(
    p,
    "image",
    "First reference",
    "Look at contrast.",
    "https://example.com/flower",
  );
  await capture(p, "image", "Same reference again", "Study the outline.");
  const assets = await p.evaluate(() =>
    window.paperboard.trail
      .filter((r) => r.kind === "image")
      .map((r) => r.asset),
  );
  expect(assets[0]).toBe(assets[1]);
  expect(
    await p.evaluate(async () =>
      (await window.paperboard.repo.db).getAll("assets").then((a) => a.length),
    ),
  ).toBe(1);
  await p.screenshot({ path: "evidence/paper-trail-inbox.png" });
  await button(p, "Place First reference on paper").click();
  await expect
    .poll(() =>
      p.evaluate(
        () => window.paperboard.shapes.filter((s) => s.reference).length,
      ),
    )
    .toBe(1);
  const ref = await p.evaluate(() =>
    window.paperboard.shapes.find((s) => s.reference)!,
  );
  expect(ref.asset).toBe(assets[0]);
  expect(ref.reference?.source).toBe("https://example.com/flower");
  await expect(p.getByLabel("Selected reference details")).toBeVisible();
  await p.screenshot({ path: "evidence/paper-trail-placed.png" });
  // Undo removes the placement, not the saved capture. Redo shares the same asset.
  await button(p, "Undo").click();
  await expect(button(p, "Place First reference on paper")).toBeVisible();
  await button(p, "Redo").click();
  await expect(button(p, "Place First reference on paper")).toBeHidden();
  // Move one link using the real HTML5 drag/drop event, not an import.
  const link = p.getByRole("article", { name: "Tide reference" });
  await link.dragTo(p.getByLabel("Infinite canvas"), {
    targetPosition: { x: 360, y: 430 },
  });
  await expect
    .poll(() =>
      p.evaluate(
        () => window.paperboard.shapes.filter((s) => s.reference).length,
      ),
    )
    .toBe(2);
  expect(
    await p.evaluate(() =>
      window.paperboard.shapes.some((s) =>
        s.text?.includes("https://example.com/ocean"),
      ),
    ),
  ).toBe(true);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await openTrail(p);
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(4);
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(3);
  await button(p, "Close Paper Trail").click();
  await button(p, "Share").click();
  const download = p.waitForEvent("download");
  await button(p, "Editable backup").click();
  const file = await (await download).path();
  const fresh = await browser.newPage();
  await ready(fresh);
  await fresh.locator("input[accept*=paperboard]").setInputFiles(file!);
  await fresh.waitForFunction(() =>
    window.paperboard.board.name.includes("restored"),
  );
  const restored = await fresh.evaluate(() => ({
    shape: window.paperboard.shapes.find(
      (s) => s.reference?.title === "First reference",
    )?.asset,
    items: window.paperboard.trail
      .filter((r) => r.kind === "image")
      .map((r) => r.asset),
    placed: window.paperboard.trail.filter((r) =>
      window.paperboard.trailPlaced(r.id),
    ).length,
    number: window.paperboard.shapes.length,
  }));
  expect(restored.shape).toBe(restored.items[0]);
  expect(restored.items[0]).toBe(restored.items[1]);
  expect(restored.items[0]).not.toBe(assets[0]);
  expect(restored.placed).toBe(2);
  expect(restored.number).toBe(3);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
  await fresh.close();
});
test("reject unsafe links/invalid file and maintain mobile/dark controls", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  await openTrail(p);
  await button(p, "Add details").click();
  const trail = p.getByLabel("Paper Trail", { exact: true });
  await trail.getByLabel("Reference type").selectOption("link");
  await trail.getByLabel("Title", { exact: true }).fill("Unsafe");
  await trail.getByLabel(/^Source/).fill("https://user:password@example.com");
  await button(p, "Save to trail").click();
  await expect(trail.getByRole("alert")).toContainText("without credentials");
  await button(p, "Cancel").click();
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(0);
  await button(p, "Add details").click();
  await trail.getByLabel("Reference type").selectOption("image");
  await trail.getByLabel("Title", { exact: true }).fill("Broken image");
  await trail.getByLabel("Image", { exact: true }).setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("bad"),
  });
  await button(p, "Save to trail").click();
  await expect(trail.getByRole("alert")).toContainText("valid JPEG");
  await button(p, "Cancel").click();
  await capture(p, "note", "Phone note", "Readable on a narrow screen.");
  const box = await trail.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  await p.screenshot({ path: "evidence/paper-trail-mobile.png" });
  await p.evaluate(() => window.paperboard.pref({ theme: "Dark" }));
  await p.screenshot({ path: "evidence/paper-trail-mobile-dark.png" });
  await button(p, "Place Phone note on paper").click();
  await expect(trail).toBeHidden();
  const placed = await p.evaluate(() => {
    const e = window.paperboard,
      note = e.shapes.find((s) => s.reference?.title === "Phone note");
    return (
      !!note &&
      Math.abs((note.x + note.w / 2) * e.cam.zoom + e.cam.x - e.w / 2) < 2 &&
      Math.abs((note.y + note.h / 2) * e.cam.zoom + e.cam.y - e.h / 2) < 2 &&
      e.ids.has(note.id)
    );
  });
  expect(placed).toBe(true);
  expect(
    await p
      .getByRole("navigation")
      .getByRole("button", { name: "draw", exact: true })
      .isVisible(),
  ).toBe(true);
});

test("Paper Trail is an editable unbound shortcut that survives reload", async ({
  page: p,
}) => {
  await ready(p);
  await button(p, "Menu").click();
  await button(p, "Keyboard shortcuts").click();
  const edit = button(p, "Change Paper Trail shortcut");
  await p.getByRole("searchbox").fill("Paper Trail");
  await expect(edit).toContainText("Set key");
  await edit.click();
  await p.keyboard.press("Alt+t");
  await expect(edit).toContainText("Alt + T");
  await button(p, "Close shortcuts").click();
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Alt+t");
  await expect(p.getByLabel("Paper Trail", { exact: true })).toBeVisible();
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Alt+t");
  await expect(p.getByLabel("Paper Trail", { exact: true })).toBeVisible();
});

test("placed reference behaves as a normal crop-editable photo, can be deleted and re-placed safely", async ({
  page: p,
}) => {
  await ready(p);
  await openTrail(p);
  await capture(
    p,
    "image",
    "Crop study",
    "Keep the center flower.",
    "https://example.com/study",
  );
  await button(p, "Place Crop study on paper").click();
  await expect(p.getByLabel("Selected reference details")).toBeVisible();
  const original = await p.evaluate(() =>
    window.paperboard.shapes.find((s) => s.reference?.title === "Crop study")!,
  );
  await button(p, "Close Paper Trail").click();
  const crop = p.getByRole("slider", { name: "Crop", exact: true });
  await expect(crop).toBeVisible();
  await crop.focus();
  await p.keyboard.press("Home");
  await expect
    .poll(() =>
      p.evaluate(
        () =>
          window.paperboard.shapes.find(
            (s) => s.reference?.title === "Crop study",
          )?.photo?.crop.w,
      ),
    )
    .toBeLessThan(1);
  const cropped = await p.evaluate(() =>
    window.paperboard.shapes.find((s) => s.reference?.title === "Crop study")!,
  );
  expect(cropped.asset).toBe(original.asset);
  expect(cropped.reference).toEqual(original.reference);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Delete");
  await expect
    .poll(() => p.evaluate(() => window.paperboard.shapes.length))
    .toBe(0);
  await openTrail(p);
  await expect(button(p, "Place Crop study on paper")).toBeVisible();
  await button(p, "Place Crop study on paper").click();
  await expect(p.getByLabel("Selected reference details")).toBeVisible();
  const again = await p.evaluate(() =>
    window.paperboard.shapes.find((s) => s.reference?.title === "Crop study")!,
  );
  expect(again.asset).toBe(original.asset);
  expect(again.id).not.toBe(original.id);
  await button(p, "Remove Crop study from trail").click();
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(0);
  expect(await p.evaluate(() => window.paperboard.shapes[0]?.asset)).toBe(
    original.asset,
  );
  await button(p, "Undo").click();
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(1);
  expect(
    await p.evaluate(() =>
      window.paperboard.trailPlaced(window.paperboard.trail[0].id),
    ),
  ).toBe(true);
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Escape");
  await expect(p.getByLabel("Paper Trail", { exact: true })).toBeHidden();
});

async function trayDrop(
  p: Page,
  payload: {
    text?: string;
    html?: string;
    uri?: string;
    files?: { name: string; type: string; bytes: string }[];
  },
) {
  await p.evaluate((payload) => {
    const node = document.querySelector(
      '[aria-label="Paste or drop a reference"]',
    )!;
    const dt = new DataTransfer();
    if (payload.text) dt.setData("text/plain", payload.text);
    if (payload.html) dt.setData("text/html", payload.html);
    if (payload.uri) dt.setData("text/uri-list", payload.uri);
    for (const f of payload.files || [])
      dt.items.add(
        new File(
          [Uint8Array.from(atob(f.bytes), (c) => c.charCodeAt(0))],
          f.name,
          { type: f.type },
        ),
      );
    node.dispatchEvent(
      new DragEvent("dragover", {
        dataTransfer: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
    node.dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, payload);
}

test("direct clipboard and external drop capture without mandatory form, optional metadata and native canvas paste", async ({
  page: p,
  context,
  browser,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const requests: string[] = [];
  p.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:") &&
      !r.url().startsWith("blob:")
    )
      requests.push(r.url());
  });
  await ready(p);
  await openTrail(p);
  const tray = p.getByLabel("Paper Trail", { exact: true });
  const target = tray.getByLabel("Paste or drop a reference", { exact: true });
  await expect(target).toBeVisible();
  await expect(tray.getByLabel("Title", { exact: true })).toBeHidden();
  await p.evaluate(() =>
    navigator.clipboard.writeText(
      "Sketch thought\nKeep the silhouette simple.",
    ),
  );
  await target.focus();
  await p.keyboard.press("Control+V");
  await expect(
    tray.getByRole("heading", { name: "Sketch thought", exact: true }),
  ).toBeVisible();
  await p.evaluate(() =>
    navigator.clipboard.writeText("https://example.com/source"),
  );
  await target.focus();
  await p.keyboard.press("Control+V");
  await expect(
    tray.getByRole("heading", { name: "example.com · source", exact: true }),
  ).toBeVisible();
  await p.evaluate(() =>
    navigator.clipboard.writeText("Explicit Paste button capture"),
  );
  await button(p, "Paste").click();
  await expect(
    tray.getByRole("heading", {
      name: "Explicit Paste button capture",
      exact: true,
    }),
  ).toBeVisible();
  // Real Chromium clipboard stores a locally synthesized PNG; no external URL or user image.
  await p.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 48;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "#ddaa55";
    c.fillRect(0, 0, 64, 48);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error("PNG unavailable"))),
        "image/png",
      ),
    );
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  });
  await target.focus();
  await p.keyboard.press("Control+V");
  await expect
    .poll(() =>
      p.evaluate(
        () => window.paperboard.trail.filter((r) => r.kind === "image").length,
      ),
    )
    .toBe(1);
  // Browser-native drop with local fixture bytes. A URL accompanying the image is provenance, not a duplicate item.
  const bytes = readFileSync(photo).toString("base64");
  await trayDrop(p, {
    files: [{ name: "Warm flower.jpg", type: "image/jpeg", bytes }],
    uri: "https://example.com/flower",
  });
  await expect(
    tray.getByRole("heading", { name: "Warm flower", exact: true }),
  ).toBeVisible();
  await trayDrop(p, {
    files: [
      {
        name: "Warm flower second.jpg",
        type: "application/octet-stream",
        bytes,
      },
    ],
  });
  await expect(
    tray.getByRole("heading", { name: "Warm flower second", exact: true }),
  ).toBeVisible();
  const media = await p.evaluate(() =>
    window.paperboard.trail
      .filter((r) => r.title.startsWith("Warm flower"))
      .map((r) => r.asset),
  );
  expect(media[0]).toBe(media[1]);
  // A browser can supply an inline data-image rather than a File. Decode the local bytes, not the URL.
  const beforeDataImage = await p.evaluate(
    () => window.paperboard.trail.length,
  );
  await trayDrop(p, {
    html: '<img src="data:image/jpeg;base64,' + bytes + '">',
  });
  await expect
    .poll(() => p.evaluate(() => window.paperboard.trail.length))
    .toBe(beforeDataImage + 1);
  expect(await p.evaluate(() => window.paperboard.trail[0].asset)).toBe(
    media[0],
  );
  await trayDrop(p, {
    html: '<img src="https://example.com/remote.png">',
    uri: "https://example.com/remote.png",
  });
  await expect(
    tray.getByText("Image address saved as a link.", { exact: false }),
  ).toBeVisible();
  expect(
    await p.evaluate(
      () =>
        window.paperboard.trail.find(
          (r) => r.source === "https://example.com/remote.png",
        )?.kind,
    ),
  ).toBe("link");
  await trayDrop(p, {
    files: [
      { name: "unsafe.svg", type: "image/svg+xml", bytes: "PHN2Zz48L3N2Zz4=" },
    ],
  });
  await expect(tray.getByRole("alert")).toContainText("JPEG");
  await p.evaluate(() => navigator.clipboard.writeText("x".repeat(4001)));
  await target.focus();
  await p.keyboard.press("Control+V");
  await expect(tray.getByRole("alert")).toContainText("4,000");
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(0);
  const count = await p.evaluate(() => window.paperboard.trail.length);
  await button(p, "Edit Warm flower details").click();
  await p.evaluate(() =>
    navigator.clipboard.writeText("Optional note, pasted in its own field."),
  );
  await tray.getByLabel("Your note", { exact: true }).focus();
  await p.keyboard.press("Control+V");
  await expect(tray.getByLabel("Your note", { exact: true })).toHaveValue(
    "Optional note, pasted in its own field.",
  );
  await button(p, "Save details").click();
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(count);
  expect(
    await p.evaluate(
      () =>
        window.paperboard.trail.find((r) => r.title === "Warm flower")?.note,
    ),
  ).toBe("Optional note, pasted in its own field.");
  await p.screenshot({ path: "evidence/paper-trail-quick-capture.png" });
  await button(p, "Close Paper Trail").click();
  await p.evaluate(() => navigator.clipboard.writeText("Native canvas paste"));
  await p.getByLabel("Infinite canvas").focus();
  await p.keyboard.press("Control+V");
  await expect
    .poll(() =>
      p.evaluate(() =>
        window.paperboard.shapes.some((s) => s.text === "Native canvas paste"),
      ),
    )
    .toBe(true);
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(count);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await openTrail(p);
  expect(await p.evaluate(() => window.paperboard.trail.length)).toBe(count);
  await button(p, "Close Paper Trail").click();
  await button(p, "Share").click();
  const download = p.waitForEvent("download");
  await button(p, "Editable backup").click();
  const file = await (await download).path();
  const fresh = await browser.newPage();
  await ready(fresh);
  await fresh.locator("input[accept*=paperboard]").setInputFiles(file!);
  await fresh.waitForFunction(() =>
    window.paperboard.board.name.includes("restored"),
  );
  const restored = await fresh.evaluate(() => ({
    count: window.paperboard.trail.length,
    refs: window.paperboard.trail
      .filter((r) => r.title.startsWith("Warm flower"))
      .map((r) => r.asset),
    note: window.paperboard.trail.find((r) => r.title === "Warm flower")?.note,
    canvas: window.paperboard.shapes.some(
      (s) => s.text === "Native canvas paste",
    ),
  }));
  expect(restored.count).toBe(count);
  expect(restored.refs[0]).toBe(restored.refs[1]);
  expect(restored.note).toBe("Optional note, pasted in its own field.");
  expect(restored.canvas).toBe(true);
  expect(requests).toEqual([]);
  await fresh.close();
});

test("narrow dark tray accepts direct synthetic clipboard text without metadata form", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  await openTrail(p);
  const tray = p.getByLabel("Paper Trail", { exact: true });
  const target = tray.getByLabel("Paste or drop a reference", { exact: true });
  await p.evaluate(() => window.paperboard.pref({ theme: "Dark" }));
  await target.focus();
  await p.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Mobile direct capture");
    document
      .querySelector('[aria-label="Paste or drop a reference"]')!
      .dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(
    tray.getByRole("heading", { name: "Mobile direct capture", exact: true }),
  ).toBeVisible();
  await expect(tray.getByLabel("Title", { exact: true })).toBeHidden();
  await p.screenshot({ path: "evidence/paper-trail-quick-mobile-dark.png" });
  await button(p, "Place Mobile direct capture on paper").click();
  await expect(tray).toBeHidden();
});
