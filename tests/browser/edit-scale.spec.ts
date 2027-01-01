import { test, expect } from "@playwright/test";

for (const zoom of [0.38, 1, 1.6]) {
  test("double-click preserves box geometry and places one caret at zoom "+zoom, async ({page})=>{
    await page.addInitScript(()=>localStorage.setItem("second-brain:voice-v1","off"));
    await page.goto("/?profile");
    await page.waitForFunction(()=>window.paperboard?.ready);
    await page.mouse.move(320,200);
    await page.mouse.down();
    await page.mouse.move(855,490,{steps:6});
    await page.mouse.up();
    const text="Example of a paragraph with several words. ".repeat(6);
    await page.getByLabel("Type in selected area").fill(text);
    await page.keyboard.press("Control+Enter");
    await page.mouse.click(170,160);
    const box=await page.evaluate(zoom=>{
      const e=window.paperboard;
      const row={...e.shapes[0],font:"Georgia" as const,fontSize:zoom===1?9:24,w:500/zoom,h:330/zoom};
      e.replace([row]);
      Object.assign(e.cam,{zoom,x:310-row.x*zoom,y:200-row.y*zoom});
      e.invalidate();
      const r=e.top.getBoundingClientRect();
      return {x:r.x+310,y:r.y+200,size:row.fontSize*zoom};
    },zoom);
    await page.mouse.dblclick(box.x+48,box.y+box.size*.65);
    const input=page.getByLabel("Edit text",{exact:true});
    await expect(input).toBeFocused();
    const a=await input.evaluate((el: HTMLTextAreaElement)=>{
      const r=el.getBoundingClientRect(), style=getComputedStyle(el);
      return {width:r.width,height:r.height,left:r.x,top:r.y,
        px:parseFloat(style.fontSize)*new DOMMatrix(style.transform).a,
        start:el.selectionStart,end:el.selectionEnd, family:style.fontFamily};
    });
    expect(a.family).toContain("Georgia");
    expect(a.px).toBeCloseTo(box.size,2);
    expect(a.width).toBeCloseTo(500,1);
    expect(a.height).toBeCloseTo(330,1);
    expect(a.left).toBeCloseTo(box.x,1);
    expect(a.top).toBeCloseTo(box.y,1);
    expect(a.start).toBe(a.end);
    expect(a.start).toBeGreaterThan(0);
    expect(a.end).toBeLessThan(25);
    await page.keyboard.insertText("x");
    await expect(input).toHaveValue(text.slice(0,a.start)+"x"+text.slice(a.start));
  });
}

test("zoom changes the view without changing new text, areas or sticky note sizes", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("second-brain:voice-v1", "off"));
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  const results = await page.evaluate(() => {
    const e = window.paperboard;
    e.styleChange({fontSize: 31});
    const p = {x: 310, y: 250};
    return [0.38, 0.5, 1, 1.6, 2].map(zoom => {
      e.camera({...e.cam, zoom});
      const t = e.newText(p, false);
      const note = e.newText(p, true);
      const area = e.newText(p, false, {...p, w: 320, h: 90});
      return [t.fontSize, t.w, note.fontSize, note.w, area.fontSize, area.w];
    });
  });
  for (const row of results) expect(row).toEqual([31, 275, 31, 200, 31, 320]);
});

test("a fitted note keeps its visible size when saved and reopened", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("second-brain:voice-v1", "off"));
  await page.goto("/?profile");
  await page.waitForFunction(() => window.paperboard?.ready);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const e = window.paperboard;
    e.edit(e.newText({x: 500, y: 300}, true));
  });
  const input = page.getByLabel("Edit text", {exact:true});
  const size = () => input.evaluate(el => {
    const style = getComputedStyle(el);
    return parseFloat(style.fontSize) * new DOMMatrix(style.transform).a;
  });
  const original = await size();
  await input.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight\nNine\nTen");
  await expect.poll(size).toBeLessThan(original);
  const fitted = await size();
  await page.keyboard.press("Control+Enter");
  expect(await page.evaluate(() => window.paperboard.shapes[0].fontSize)).toBe(original);
  await page.evaluate(() => window.paperboard.editSelectedText());
  await expect(input).toBeFocused();
  expect(await size()).toBeCloseTo(fitted, 3);
  await input.fill("Short");
  await expect.poll(size).toBeCloseTo(original, 3);
});
