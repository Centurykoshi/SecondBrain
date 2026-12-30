import { test, expect, type Page } from "@playwright/test";

const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const area = (p: Page) => p.getByRole("textbox", { name: "Type in selected area", exact: true });
const drag = async (p: Page, a: [number, number], b: [number, number]) => {
  await p.mouse.move(...a);
  await p.mouse.down();
  await p.mouse.move(...b, { steps: 7 });
  await p.mouse.up();
};
const ready = async (p: Page) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
};
test("Select arrow blank marquee is native input with no empty object; paste, edit, undo and reload", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ready(p);
  const input = area(p);
  await expect(button(p, "select")).toHaveAttribute("aria-pressed", "true");
  const clip = { x: 410, y: 200, width: 350, height: 230 };
  const before = await p.screenshot({ clip });
  await p.mouse.move(420, 210); await p.mouse.down(); await p.mouse.move(750, 420, { steps: 6 });
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(0);
  expect(await p.screenshot({ clip })).not.toEqual(before);
  await p.mouse.up();
  await expect(input).toBeFocused();
  await expect(button(p, "select")).toHaveAttribute("aria-pressed", "true");
  await expect(input).toHaveCSS("outline-style", "none");
  await expect(input).toHaveCSS("opacity", "0");
  await expect(input).toHaveCSS("pointer-events", "none");
  expect(await p.screenshot({ clip })).toEqual(before);
  await expect(p.getByLabel("Styles panel")).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.ids.size)).toBe(0);
  expect((await input.boundingBox())?.width).toBeCloseTo(330, 0);
  expect((await input.boundingBox())?.height).toBeCloseTo(210, 0);
  const text = "System dictation.\n日本語 और दूसरी पंक्ति";
  await p.evaluate(text => navigator.clipboard.writeText(text), text);
  await p.keyboard.press("Control+v");
  await p.keyboard.insertText("!");
  await expect(input).toHaveValue(text + "!");
  await expect(input).toHaveCSS("opacity", "1");
  await expect(input).toHaveCSS("outline-style", "none");
  await expect(input).toHaveCSS("border-top-width", "0px");
  await expect(input).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(input).toBeFocused();
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(0);
  // Simulated temporary system overlay focus loss, preserving draft and caret.
  await p.evaluate(() => {
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
    (document.activeElement as HTMLElement).blur();
  });
  await expect(input).toHaveValue(text + "!");
  await p.evaluate(() => {
    Reflect.deleteProperty(document, "hasFocus");
    window.dispatchEvent(new Event("focus"));
  });
  await expect(input).toBeFocused();
  await p.keyboard.insertText(" Ready.");
  await p.keyboard.press("Control+Enter");
  await expect(input).toHaveCount(0);
  const item = await p.evaluate(() => window.paperboard.shapes[0]);
  expect(item).toMatchObject({ kind: "text", x:420, y:210, w:330, h:210, text:text+"! Ready." });
  await p.keyboard.press("Control+z");
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(0);
  await p.keyboard.press("Control+Shift+z");
  expect(await p.evaluate(() => window.paperboard.shapes[0].id)).toBe(item.id);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload(); await p.waitForFunction(() => window.paperboard?.ready);
  expect(await p.evaluate(() => window.paperboard.shapes[0])).toMatchObject(item);
  await p.mouse.click(450, 230);
  await p.keyboard.press("Enter");
  const edit = p.getByRole("textbox", { name: "Edit text", exact: true });
  await expect(edit).toBeFocused();
  await p.keyboard.insertText(" Again.");
  await p.mouse.click(200, 100);
  await expect(edit).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes[0])).toMatchObject({id:item.id,w:330,h:210,text:text+"! Ready. Again."});

  await drag(p, [1050, 510], [800, 360]); // Reverse direction.
  await expect(input).toBeFocused();
  await input.fill("Cancelled");
  await p.keyboard.press("Escape");
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await drag(p, [800, 360], [1050, 510]);
  await expect(input).toBeFocused();
  await p.mouse.click(210, 100);
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await drag(p, [800, 360], [1050, 510]);
  await input.fill("Click away saves");
  await p.mouse.click(210,100);
  expect(await p.evaluate(() => window.paperboard.shapes[1].text)).toBe("Click away saves");
  await p.keyboard.press("Control+z");
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
  await p.mouse.click(200,100); await expect(input).toHaveCount(0);
  await drag(p,[220,120],[225,125]); await expect(input).toHaveCount(0);
  await p.keyboard.press("Control+f");
  await expect(p.getByRole("dialog",{name:"Find anything"})).toBeVisible();
});

test("nonempty, partial and additive marquee, moves and nontext tools stay canvas actions; file/shape clipboard routes to canvas", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ready(p);
  const input = area(p);
  await p.keyboard.press("r");
  await drag(p,[450,250],[590,350]);
  expect(await p.evaluate(() => window.paperboard.shapes[0].kind)).toBe("rectangle");
  await expect(input).toHaveCount(0);
  await p.mouse.click(200,100);
  await drag(p,[420,220],[640,380]);
  expect(await p.evaluate(() => window.paperboard.selected.map(s=>s.kind))).toEqual(["rectangle"]);
  await expect(input).toHaveCount(0);
  await p.keyboard.press("Control+c");
  await p.mouse.click(200,100);
  await drag(p,[415,225],[510,290]); // Partial overlap, no text.
  await expect(input).toHaveCount(0);
  await p.keyboard.down("Shift"); await drag(p,[700,200],[840,360]); await p.keyboard.up("Shift");
  await expect(input).toHaveCount(0);
  await drag(p,[700,200],[840,360]);
  await expect(input).toBeFocused();
  // Dispatch app's custom MIME exactly, not a text coercion. This covers
  // browsers/OSes that preserve the clipboard's app-specific type.
  await input.evaluate(el=>{
    const dt=new DataTransfer();dt.setData("application/x-paperboard","local");dt.setData("text/plain","");
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}));
  });
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(() => window.paperboard.shapes.map(s=>s.kind))).toEqual(["rectangle","rectangle"]);
  await p.mouse.click(200,100);
  await drag(p,[850,425],[1050,570]);
  await expect(input).toBeFocused();
  await p.keyboard.insertText("Preserve this text");
  // Native image clipboard: synthetic PNG produced locally, not a user file.
  await p.evaluate(async()=>{
    const c=document.createElement("canvas");c.width=48;c.height=48;const ctx=c.getContext("2d")!;
    ctx.fillStyle="#d69a74";ctx.fillRect(0,0,48,48);
    const blob=await new Promise<Blob>(resolve=>c.toBlob(b=>resolve(b!),"image/png"));
    await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
  });
  await p.keyboard.press("Control+v");
  await expect(input).toHaveCount(0);
  await p.waitForFunction(()=>window.paperboard.shapes.some(s=>s.kind==="image"));
  expect(await p.evaluate(()=>window.paperboard.shapes.filter(s=>s.kind==="text").map(s=>s.text))).toEqual(["Preserve this text"]);
  await p.keyboard.press("Control+z");
  expect(await p.evaluate(()=>window.paperboard.shapes.map(s=>s.kind))).toEqual(["rectangle","rectangle","text"]);
  await p.keyboard.press("Control+z");
  expect(await p.evaluate(()=>window.paperboard.shapes.map(s=>s.kind))).toEqual(["rectangle","rectangle"]);
  await p.mouse.click(200,100);
  await p.keyboard.press("h"); await drag(p,[300,500],[360,550]);
  await expect(input).toHaveCount(0);
  await p.keyboard.press("v");
  await p.keyboard.press("t"); await p.mouse.click(300,410);
  await expect(p.getByRole("textbox",{name:"Edit text",exact:true})).toBeFocused();
  await p.keyboard.press("Escape");
});

test("zoomed touch blank marquee uses world dimensions and still supports cancellation",async({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  await ready(p);
  await p.evaluate(()=>window.paperboard.zoom(2));
  const cdp=await p.context().newCDPSession(p);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:60,y:240}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:310,y:420}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect(area(p)).toBeFocused();
  await expect(area(p)).toHaveCSS("opacity", "0");
  expect((await area(p).boundingBox())?.width).toBeCloseTo(250,0);
  await p.keyboard.insertText("Touch area");
  await p.keyboard.press("Control+Enter");
  expect(await p.evaluate(()=>window.paperboard.shapes[0])).toMatchObject({kind:"text",text:"Touch area",w:125,h:90});
  await p.keyboard.press("n");await p.mouse.click(190,540);
  await expect(p.getByRole("textbox",{name:"Edit text",exact:true})).toBeFocused();
  await p.keyboard.press("Escape");
  expect(await p.evaluate(()=>window.paperboard.shapes.length)).toBe(1);
});


test("hidden empty region yields to canvas commands, pointer/wheel actions and IME", async ({ page: p }) => {
  await ready(p);
  const input = area(p);
  const arm = async () => {
    await p.keyboard.press("v");
    await drag(p,[800,200],[1030,400]);
    await expect(input).toBeFocused();
    await expect(input).toHaveCSS("opacity","0");
    expect(await p.evaluate(()=>window.paperboard.ids.size)).toBe(0);
  };
  await arm();
  await p.keyboard.press("d");
  await expect(input).toHaveCount(0);
  await expect(button(p,"draw")).toHaveAttribute("aria-pressed","true");
  await arm();
  await p.keyboard.press("Control+f");
  await expect(input).toHaveCount(0);
  await expect(p.getByRole("dialog",{name:"Find anything"})).toBeVisible();
  await p.keyboard.press("Escape");

  // Custom physical shortcuts retain the same priority, without assuming
  // which characters happen to be assigned on the user's keyboard.
  await p.evaluate(()=>window.paperboard.updateBindings({draw:"Q"}));
  await arm();
  await p.keyboard.press("q");
  await expect(input).toHaveCount(0);
  await expect(button(p,"draw")).toHaveAttribute("aria-pressed","true");
  await p.evaluate(()=>window.paperboard.updateBindings({}));

  await p.keyboard.press("r");
  await drag(p,[300,450],[430,530]);
  expect(await p.evaluate(()=>window.paperboard.shapes.length)).toBe(1);
  await arm();
  await p.keyboard.press("Control+z");
  await expect(input).toHaveCount(0);
  expect(await p.evaluate(()=>window.paperboard.shapes.length)).toBe(0);

  await arm();
  await p.mouse.click(900,250); // Inside invisible destination hits normal canvas.
  await expect(input).toHaveCount(0);
  await arm();
  await button(p,"Toggle sidebar").click();
  await expect(input).toHaveCount(0);
  await expect(button(p,"Toggle sidebar")).toHaveAttribute("aria-expanded","true");
  await button(p,"Toggle sidebar").click();
  await arm();
  const zoom = await p.evaluate(()=>window.paperboard.cam.zoom);
  await p.mouse.move(900,250);
  await p.mouse.wheel(0,-200);
  await expect(input).toHaveCount(0);
  await p.waitForFunction(z=>window.paperboard.cam.zoom!==z,zoom);
  await p.keyboard.press("0");
  await arm();
  await p.keyboard.down("Space");
  await expect(input).toHaveCount(0);
  const camera = await p.evaluate(()=>({...window.paperboard.cam}));
  await drag(p,[500,450],[560,490]);
  await p.keyboard.up("Space");
  expect(await p.evaluate(()=>window.paperboard.cam.x)).not.toBe(camera.x);
  await p.keyboard.press("0");

  // A real unbound key starts plain text; later assigned letters remain
  // ordinary text while populated. A vacant region receives IME directly.
  await arm();
  await p.keyboard.press("j");
  await expect(input).toHaveValue("j");
  await expect(input).toHaveCSS("opacity","1");
  await p.keyboard.press("d");
  await expect(input).toHaveValue("jd");
  await p.keyboard.press("Escape");
  expect(await p.evaluate(()=>window.paperboard.shapes.length)).toBe(0);

  await arm();
  await input.dispatchEvent("compositionstart");
  await input.dispatchEvent("keydown",{key:"d",code:"KeyD",isComposing:false});
  await expect(input).toBeFocused();
  await input.dispatchEvent("compositionend");
  await p.keyboard.insertText("日本語");
  await expect(input).toHaveValue("日本語");
  await expect(input).toHaveCSS("opacity","1");
  await p.keyboard.press("Control+Enter");
  expect(await p.evaluate(()=>window.paperboard.shapes.map(s=>s.text))).toEqual(["日本語"]);
});
