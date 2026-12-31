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
  await expect(font).toHaveText("Centuries Handwriting");
  expect(
    await p.evaluate(
      async () => (await document.fonts.load('24px "Koshi Ink"')).length,
    ),
  ).toBeGreaterThan(0);
  await btn("Dots").click();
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
  await p.getByRole("option", { name: "Centuries Handwriting" }).click();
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

test("Centuries Handwriting renders actual new text and exports PNG, optional menu choice and fallback remain intact", async ({page:p}, info) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const fontMetrics = await p.evaluate(async () => {
    const loaded = await document.fonts.load('24px "Koshi Ink"');
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = '24px "Koshi Ink", Arial, sans-serif';
    const real = ctx.measureText("A place for ideas").width;
    const unsupported = ctx.measureText("₹नमस्ते").width;
    ctx.font = "24px Arial, sans-serif";
    return {loaded:loaded.length, real, system:ctx.measureText("A place for ideas").width,
      unsupported, fallback:ctx.measureText("₹नमस्ते").width};
  });
  expect(fontMetrics.loaded).toBeGreaterThan(0);
  expect(fontMetrics.real).not.toBe(fontMetrics.system);
  expect(fontMetrics.unsupported).toBeGreaterThan(0);
  // The recovered font has no rupee or Devanagari glyphs; ordinary browser
  // fallback remains available without changing the original text.
  expect(Math.abs(fontMetrics.unsupported-fontMetrics.fallback)).toBeLessThan(0.5);
  expect(await p.evaluate(() => window.paperboard.prefs.fontInMenus)).not.toBe(true);
  await p.mouse.move(310,220); await p.mouse.down(); await p.mouse.move(650,440,{steps:6}); await p.mouse.up();
  const area = p.getByLabel("Type in selected area");
  const text = "A place for ideas ₹ नमस्ते";
  await area.fill(text); await p.keyboard.press("Control+Enter");
  await expect.poll(() => p.evaluate(() => window.paperboard.shapes[0]?.text)).toBe(text);
  expect(await p.evaluate(() => window.paperboard.shapes[0]?.font)).toBe("Koshi Ink");
  await p.screenshot({path:info.outputPath("monoline-canvas.png")});
  const download = p.waitForEvent("download");
  await p.evaluate(() => window.paperboard.exportImage("download"));
  const exported = readFileSync(await (await download).path());
  expect(exported.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(exported.length).toBeGreaterThan(200);
  await p.keyboard.press("Escape");
  await p.getByRole("button",{name:"Menu",exact:true}).click();
  await p.getByRole("button",{name:"Settings",exact:true}).click();
  const useFont = p.getByLabel("Use this font in menus too");
  await expect(useFont).not.toBeChecked();
  const picker = p.getByRole("button",{name:"Default font",exact:true});
  await picker.click();
  await expect(p.getByRole("option",{name:"Centuries Handwriting",exact:true})).toBeVisible();
  expect(await p.getByRole("option",{name:"Centuries Handwriting",exact:true}).locator("span").evaluate(el=>getComputedStyle(el).fontSynthesis)).toBe("none");
  await p.keyboard.press("Escape");
  await useFont.check();
  expect(await p.getByRole("dialog",{name:"Settings"}).locator("header > div").evaluate(el=>getComputedStyle(el).fontSynthesis)).toBe("none");
  await expect(p.locator("main")).toHaveAttribute("data-monoline-menus","true");
  expect(await p.getByRole("button",{name:"Share",exact:true}).evaluate(el=>getComputedStyle(el).fontSynthesis)).toBe("none");
  await useFont.uncheck();
  await p.keyboard.press("Escape");
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  await expect(p.locator("main")).not.toHaveAttribute("data-monoline-menus","true");
  expect(await p.evaluate(() => window.paperboard.prefs.fontInMenus)).toBe(false);
  expect(await p.evaluate(() => window.paperboard.shapes[0]?.font)).toBe("Koshi Ink");
  expect(await p.evaluate(() => window.paperboard.shapes[0]?.text)).toBe(text);
});

test("handwriting keeps navigation legible and uses one scroll area", async ({page:p}) => {
  await p.setViewportSize({width:1100,height:490});
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  const button = (name:string) => p.getByRole("button",{name,exact:true});
  await button("Menu").click();
  await button("Settings").click();
  await p.getByLabel("Use this font in menus too").check();
  const nav=p.getByRole("navigation",{name:"Settings sections"});
  const labels=await nav.getByRole("button").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).fontSize));
  expect(new Set(labels)).toEqual(new Set(["17px"]));
  await nav.evaluate(n=>n.parentElement!.scrollTop=350);
  await nav.getByRole("button",{name:"Canvas"}).click();
  expect(await nav.evaluate(n=>n.parentElement!.scrollTop)).toBe(0);
  await button("Close settings").click();
  const zoom=await p.evaluate(()=>window.paperboard.cam.zoom);
  if (!(await p.getByLabel("Workspace sidebar").count())) await button("Toggle sidebar").click();
  const rail=p.getByLabel("Workspace sidebar");
  const paper=rail.getByRole("button",{name:"New paper",exact:true});
  await expect(paper).toHaveCSS("font-family", /Centuries Menu/);
  await expect(paper).toHaveCSS("font-size", "18px");
  await expect(rail.locator("kbd").first()).toHaveCSS("font-family", /system-ui/);
  expect(await p.evaluate(async () => (await document.fonts.load('18px "Centuries Menu"')).length)).toBeGreaterThan(0);
  await rail.getByRole("button",{name:"Manage"}).click();
  expect(await rail.evaluate(n=>[...n.querySelectorAll("*")].filter(el=>el.scrollHeight>el.clientHeight && ["scroll","auto"].includes(getComputedStyle(el).overflowY)).length)).toBe(0);
  expect(await p.evaluate(()=>window.paperboard.cam.zoom)).toBe(zoom);
});
