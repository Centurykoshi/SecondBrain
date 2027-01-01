import { expect, test, type Page } from "@playwright/test";

const photo = "tests/fixtures/flower.jpg";
const readPhoto = (p: Page) => p.evaluate(() => window.paperboard.selected[0]);
async function selectedPhoto(page: Page) {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.locator("input[multiple]").setInputFiles(photo);
  await page.waitForFunction(
    () =>
      window.paperboard.cache.bytes > 0 && window.paperboard.selected[0]?.photo,
  );
  await expect(
    page
      .getByLabel("Styles panel")
      .getByRole("heading", { name: "Photograph" }),
  ).toBeVisible();
}

test("photograph inspector keeps attachment, transform and adjustments accessible", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await selectedPhoto(page);
  const pane = page.getByLabel("Styles panel");
  await expect(
    pane.getByRole("group", { name: "Attachment & paper" }),
  ).toBeVisible();
  await expect(pane.getByRole("group", { name: "Transform" })).toBeVisible();
  const attachment = pane.getByRole("switch", { name: "Tape" });
  await expect(attachment).toBeChecked();
  await attachment.uncheck();
  await expect(pane.getByRole("slider", { name: "Tape size" })).toHaveCount(0);
  await attachment.check();
  await pane.getByRole("slider", { name: "Tape size" }).press("End");
  expect((await readPhoto(page)).photo?.size).toBe(2);
  await expect(pane.getByText("2×", { exact: true })).toBeVisible();
  const shadow = pane.getByRole("switch", { name: "Shadow" });
  await expect(shadow).toBeChecked();
  await shadow.press("Space");
  expect((await readPhoto(page)).photo?.shadow).toBe(false);
  await expect(pane.getByRole("switch", { name: "Extra corner lift" })).toHaveCount(0);
  await pane.getByRole("slider", { name: "Rotation" }).press("Home");
  expect((await readPhoto(page)).rotation).toBeCloseTo(-Math.PI);
  await expect(pane.getByText("-180°", { exact: true })).toBeVisible();
  await pane.getByRole("slider", { name: "Opacity" }).press("Home");
  expect((await readPhoto(page)).opacity).toBe(0);
  await pane.getByRole("slider", { name: "Opacity" }).press("End");
  // A valid legacy non-square crop retains independent X/Y limits.
  await page.evaluate(() =>
    window.paperboard.photoChange({ crop: { x: 0, y: 0.2, w: 1, h: 0.6 } }),
  );
  await expect(pane.getByRole("slider", { name: "Crop X" })).toHaveCount(0);
  const cropY = pane.getByRole("slider", { name: "Crop Y" });
  await expect(cropY).toBeVisible();
  await cropY.press("End");
  expect((await readPhoto(page)).photo?.crop.y).toBeCloseTo(0.4);
  await pane.getByRole("slider", { name: "Crop", exact: true }).press("Home");
  expect((await readPhoto(page)).photo?.crop.w).toBe(0.1);
  await expect(pane.getByRole("slider", { name: "Crop X" })).toBeVisible();
  await pane.getByRole("slider", { name: "Crop X" }).press("End");
  expect((await readPhoto(page)).photo?.crop.x).toBeCloseTo(0.9);
  await pane.getByRole("button", { name: "Flip horizontal" }).click();
  expect((await readPhoto(page)).flipX).toBe(true);
  await pane.getByRole("button", { name: "Flip vertical" }).click();
  expect((await readPhoto(page)).flipY).toBe(true);
  const adjustments = pane
    .locator("summary")
    .filter({ hasText: "Image adjustments" });
  await expect(pane.getByRole("slider", { name: "Brightness" })).toBeHidden();
  await adjustments.press("Enter");
  await pane.getByRole("slider", { name: "Brightness" }).press("End");
  await pane.getByRole("slider", { name: "Contrast" }).press("Home");
  await pane.getByRole("slider", { name: "Saturation" }).press("End");
  await pane.getByRole("slider", { name: "Grayscale" }).press("End");
  await pane.getByRole("slider", { name: "Blur" }).press("End");
  expect((await readPhoto(page)).photo).toMatchObject({
    brightness: 2,
    contrast: 0,
    saturation: 2,
    grayscale: 1,
    blur: 18,
  });
  await expect(adjustments).toContainText("5 edited");
  await pane.getByRole("button", { name: "Copy raw photo" }).click();
  await expect(
    page.getByText("Copied to clipboard", { exact: true }),
  ).toBeVisible();
  await pane.getByRole("button", { name: "Reset photo" }).click();
  expect(await readPhoto(page)).toMatchObject({
    rotation: 0,
    opacity: 1,
    flipX: false,
    flipY: false,
    photo: {
      clip: "Masking tape",
      size: 1,
      shadow: true,
      lift: false,
      brightness: 1,
      contrast: 1,
      saturation: 1,
      grayscale: 0,
      blur: 0,
      crop: { x: 0, y: 0, w: 1, h: 1 },
    },
  });
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(
    () => window.paperboard?.ready && window.paperboard.shapes.length === 1,
  );
  expect(
    await page.evaluate(() => window.paperboard.shapes[0].photo?.brightness),
  ).toBe(1);
});

test("photo inspector fits a dark narrow screen and all controls remain reachable", async ({
  page,
}) => {
  await selectedPhoto(page);
  await page.evaluate(() => window.paperboard.pref({ theme: "Dark" }));
  await page.setViewportSize({ width: 390, height: 730 });
  const panel = page.getByLabel("Styles panel");
  if (!(await panel.isVisible()))
    await page.getByRole("button", { name: "Styles", exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("switch", { name: "Tape" })).toBeChecked();
  const box = await panel.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThan(660);
  await expect(panel.getByRole("slider", { name: "Tape size" })).toHaveCSS(
    "height",
    "32px",
  );
  await panel
    .locator("summary")
    .filter({ hasText: "Image adjustments" })
    .click();
  const blur = panel.getByRole("slider", { name: "Blur" });
  await blur.scrollIntoViewIfNeeded();
  await blur.press("End");
  expect((await readPhoto(page)).photo?.blur).toBe(18);
  await panel.getByRole("button", { name: "Reset photo" }).click();
  expect((await readPhoto(page)).photo?.blur).toBe(0);
  await expect(page.getByRole("navigation", { name: "Tools" })).toBeVisible();
  const overflow = await panel.evaluate((el) => ({
    width: el.scrollWidth,
    client: el.clientWidth,
  }));
  expect(overflow.width).toBeLessThanOrEqual(overflow.client + 1);
});

test("future image import settings retain readable photo controls and stored preferences", async ({
  page,
}) => {
  await selectedPhoto(page);
  await page
    .getByRole("button", { name: "Toggle sidebar", exact: true })
    .click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("button", { name: "Images", exact: true }).click();
  const group = dialog.getByRole("group", { name: "Attachment & paper" });
  await expect(group).toBeVisible();
  const tape = group.getByRole("slider", { name: "Tape size" });
  const coverage = await tape.evaluate(
    (el) =>
      el.getBoundingClientRect().width /
      el.parentElement!.getBoundingClientRect().width,
  );
  expect(coverage).toBeGreaterThan(0.9);
  await expect(
    dialog.getByRole("switch", { name: "Automatic tape" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: "Keep original" }),
  ).toBeVisible();
  const attachment = group.getByRole("switch", { name: "Automatic tape" });
  await attachment.uncheck();
  expect(await page.evaluate(() => window.paperboard.prefs.photo.clip)).toBe(
    "None",
  );
  expect(
    await page.evaluate(() => window.paperboard.shapes[0].photo?.clip),
  ).toBe("Masking tape");
  await attachment.check();
  await dialog.getByRole("button", { name: "Close settings" }).click();
});

test("new notes have independent tape that survives reload", async ({
  page,
}) => {
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const create = async (x: number, text: string) => {
    await page.getByRole("button", { name: "note", exact: true }).click();
    await page.mouse.click(x, 340);
    await page.getByLabel("Edit text", { exact: true }).fill(text);
    await page.mouse.click(240, 140);
    await page.mouse.click(x, 340);
  };
  await create(410, "Sketch ideas");
  const tape = page.getByRole("switch", { name: "Tape", exact: true });
  await expect(tape).toBeChecked();
  await page.getByRole("slider", { name: "Tape size" }).press("End");
  await tape.uncheck();
  await expect(page.getByRole("slider", { name: "Tape size" })).toHaveCount(0);
  await create(740, "Color studies");
  await expect(tape).toBeChecked();
  await page.evaluate(() => window.paperboard.flush());
  await page.reload();
  await page.waitForFunction(() => window.paperboard?.ready);
  expect(
    await page.evaluate(() => window.paperboard.shapes.map((s) => s.noteTape)),
  ).toEqual([
    { enabled: false, size: 2 },
    { enabled: true, size: 1.25 },
  ]);
});

test("copy puts real pixels on the clipboard and preserves local photo settings",async({page,context})=>{
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await selectedPhoto(page);
  await page.evaluate(()=>{window.paperboard.photoChange({brightness:1.15}); window.paperboard.top.focus()});
  const before=await readPhoto(page);
  await page.keyboard.press("Control+c");
  await expect.poll(()=>page.evaluate(async()=>{
    const [item]=await navigator.clipboard.read();
    if(!item?.types.includes("image/png"))return false;
    const bitmap=await createImageBitmap(await item.getType("image/png"));
    const c=document.createElement("canvas").getContext("2d")!;
    c.drawImage(bitmap,0,0,8,8);
    bitmap.close();
    const pixels=c.getImageData(0,0,8,8).data;
    return new Set(pixels).size>12;
  })).toBe(true);
  await page.keyboard.press("Control+v");
  await expect.poll(()=>page.evaluate(()=>window.paperboard.shapes.length)).toBe(2);
  const after=await readPhoto(page);
  expect(after.id).not.toBe(before.id);
  expect(after.asset).toBe(before.asset);
  expect(after.photo).toEqual(before.photo);
  await page.reload();
  await page.waitForFunction(()=>window.paperboard?.ready);
  const count=await page.evaluate(()=>window.paperboard.shapes.length);
  await page.keyboard.press("Control+v");
  await expect.poll(()=>page.evaluate(()=>window.paperboard.shapes.length)).toBe(count+1);
  await expect.poll(()=>page.evaluate(()=>window.paperboard.cache.bytes)).toBeGreaterThan(0);
  const pasted=await readPhoto(page);
  expect(pasted.kind).toBe("image");
  expect(pasted.asset).not.toBe(before.asset);
});
test("inspect full photo, zoom, escape and double click without changing the board",async({page})=>{
  await selectedPhoto(page);
  const before=await readPhoto(page);
  await page.getByRole("button",{name:"Full view",exact:true}).click();
  const viewer=page.getByRole("dialog",{name:"Full image"});
  const image=viewer.getByRole("img");
  await expect(viewer.getByText("100%")).toBeVisible();
  expect(await image.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(200);
  await image.click();
  await expect(viewer.getByText("Fit")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  const point=await page.evaluate(()=>{
    const e=window.paperboard,s=e.selected[0],r=e.top.getBoundingClientRect();
    return {x:r.left+(s.x+s.w/2)*e.cam.zoom+e.cam.x,y:r.top+(s.y+s.h/2)*e.cam.zoom+e.cam.y};
  });
  await page.mouse.dblclick(point.x,point.y);
  await expect(viewer.getByText("100%")).toBeVisible();
  await page.setViewportSize({width:360,height:680});
  expect(await image.evaluate(el=>el.getBoundingClientRect().width)).toBeLessThanOrEqual(360);
  await viewer.getByLabel("Close full view").click();
  await expect(viewer).toHaveCount(0);
  expect(await readPhoto(page)).toEqual(before);
});

test("right-click copies the underlying photo without selection or full view", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await selectedPhoto(page);
  const point = await page.evaluate(() => {
    const e = window.paperboard, photo = e.selected[0], r = e.top.getBoundingClientRect();
    e.select([]);
    return {
      x: r.left + (photo.x + photo.w / 2) * e.cam.zoom + e.cam.x,
      y: r.top + (photo.y + photo.h / 2) * e.cam.zoom + e.cam.y,
      id: photo.asset
    };
  });
  await page.evaluate(() => navigator.clipboard.writeText("reset"));
  await page.mouse.click(point.x, point.y, {button:"right"});
  await page.getByRole("button", {name:"Copy image", exact:true}).click();
  await expect(page.getByText("Image copied", {exact:true})).toBeVisible();
  const pixels = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bitmap = await createImageBitmap(await item.getType("image/png"));
    const c = document.createElement("canvas").getContext("2d")!;
    c.drawImage(bitmap,0,0,12,12);
    bitmap.close();
    return new Set(c.getImageData(0,0,12,12).data).size;
  });
  expect(pixels).toBeGreaterThan(12);
  await page.mouse.move(point.x+100, point.y+80);
  await page.keyboard.press("Control+v");
  await expect.poll(()=>page.evaluate(()=>window.paperboard.shapes.length)).toBe(2);
  expect((await readPhoto(page)).asset).toBe(point.id);
  await page.mouse.click(point.x,point.y,{button:"right"});
  await page.getByRole("group",{name:"Image actions"}).getByText("Full view").click();
  await expect(page.getByRole("dialog",{name:"Full image"})).toBeVisible();
});

test("pasting a right-clicked selection into a different site sends the photograph, not the handles", async ({page,context})=>{
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await selectedPhoto(page);
  const origin = await page.evaluate(async () => {
    const e=window.paperboard, s=e.selected[0], rect=e.top.getBoundingClientRect();
    const asset=await e.repo.get(s.asset!);
    const bitmap=await createImageBitmap(asset!.file);
    const c=document.createElement("canvas").getContext("2d")!;
    c.drawImage(bitmap,0,0,16,16);
    const pixels=Array.from(c.getImageData(0,0,16,16).data);
    bitmap.close();
    return {x:rect.left+(s.x+s.w/2)*e.cam.zoom+e.cam.x,
      y:rect.top+(s.y+s.h/2)*e.cam.zoom+e.cam.y, w:asset!.w,h:asset!.h,pixels};
  });
  await page.mouse.click(origin.x,origin.y,{button:"right"});
  await page.getByRole("button",{name:"Copy image",exact:true}).click();
  await expect(page.getByText("Image copied",{exact:true})).toBeVisible();
  const target=await context.newPage();
  await target.route("https://paste.example/**",r=>r.fulfill({
    contentType:"text/html",body:'<div contenteditable="true">Paste here</div><output></output>'
  }));
  await target.goto("https://paste.example/");
  await target.evaluate(()=>{
    document.addEventListener("paste",async event=>{
      event.preventDefault();
      const image=event.clipboardData?.files[0];
      if(!image)return;
      const bitmap=await createImageBitmap(image);
      const c=document.createElement("canvas").getContext("2d")!;
      c.drawImage(bitmap,0,0,16,16);
      document.querySelector("output")!.textContent=JSON.stringify({
        w:bitmap.width,h:bitmap.height,type:image.type,
        pixels:Array.from(c.getImageData(0,0,16,16).data)
      });
      bitmap.close();
    });
  });
  await target.getByText("Paste here").click();
  await target.keyboard.press("Control+v");
  const result=target.locator("output");
  await expect(result).not.toBeEmpty();
  const pasted=JSON.parse((await result.textContent())!);
  expect([pasted.w,pasted.h,pasted.type]).toEqual([origin.w,origin.h,"image/png"]);
  const difference=origin.pixels.reduce((sum,value,i)=>sum+Math.abs(value-pasted.pixels[i]),0);
  expect(difference/origin.pixels.length).toBeLessThan(2);
  await target.close();
});
