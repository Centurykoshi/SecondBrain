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
  await p.route("https://cdna.artstation.com/**", (r) =>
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
  await expect(p.getByRole("link", { name: "Open ArtStation" })).toHaveAttribute(
    "href",
    /artstation\.com\/wlop/,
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
  const pixels = await p.evaluate(async () => {
    const editor = window.paperboard;
    const asset = await editor.repo.get(editor.shapes.at(-1)!.asset!);
    const bitmap = await createImageBitmap(asset!.file);
    const width = bitmap.width;
    bitmap.close();
    return width;
  });
  expect(pixels).toBeGreaterThan(200);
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
  await expect(p.getByRole("link", { name: "Open ArtStation" })).toHaveAttribute(
    "href",
    /q=A\+%26\+B&/,
  );
  await field.press("Escape");
  await expect(field).toHaveCount(0);
});

test("gallery scrolls beyond 48 and retains feed indexes after filtering",async ({page:p})=>{
  const rows = Array.from({length:80},(_,i)=>({
    image:"https://cdna.artstation.com/p/assets/images/images/"+i+"/large/art.jpg",
    title:"Piece "+i,
    link:"https://www.artstation.com/artwork/a"+i
  }));
  await p.route("https://cdna.artstation.com/**",r=>r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"}));
  await p.route("**/api/artist?*",r=>{
    const params=new URL(r.request().url()).searchParams;
    if(params.has("work"))return r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"});
    return r.fulfill({json:params.get("source")==="projects"?{images:rows,more:false}:rows.slice(0,20)});
  });
  await open(p);
  await p.getByRole("button",{name:"WLOP",exact:true}).click();
  const more=p.getByRole("button",{name:"Load more"});
  await more.scrollIntoViewIfNeeded();
  await expect(p.locator("aside figure")).toHaveCount(48);
  await more.scrollIntoViewIfNeeded();
  await expect(p.locator("aside figure")).toHaveCount(72);
  await p.getByLabel("Show filters").click();
  await p.getByLabel("Filter loaded titles").fill("Piece 73");
  const request=p.waitForRequest(r=>r.url().includes("work="));
  await p.getByLabel("Add Piece 73 to canvas").click();
  expect(new URL((await request).url()).searchParams.get("work")).toBe("73");
});

test("drag places detailed artwork at the drop point and keeps its source", async ({page:p})=>{
  const image="https://cdna.artstation.com/p/assets/images/images/123/large/work.jpg";
  const link="https://www.artstation.com/artwork/detail";
  await p.route("https://cdna.artstation.com/**",r=>r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"}));
  await p.route("**/api/artist?*",r=>{
    const params=new URL(r.request().url()).searchParams;
    if(!params.has("work")) return r.fulfill({json:[{image,link,title:"Study"}]});
    expect(params.get("expected")).toBe(image);
    expect(params.has("size")).toBe(false);
    return r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"});
  });
  await open(p);
  await p.getByRole("button",{name:"WLOP",exact:true}).click();
  await p.evaluate(()=>window.paperboard.top.setAttribute("data-drop-test",""));
  await p.getByAltText("Study").dragTo(p.locator("[data-drop-test]"),{targetPosition:{x:190,y:310}});
  await expect.poll(()=>p.evaluate(()=>window.paperboard.shapes.at(-1)?.reference?.source)).toBe(link);
  const pos=await p.evaluate(()=>{
    const e=window.paperboard, s=e.shapes.at(-1)!;
    return { x:(s.x+s.w/2)*e.cam.zoom+e.cam.x, y:(s.y+s.h/2)*e.cam.zoom+e.cam.y,
      count:e.shapes.filter(row=>row.reference).length };
  });
  expect(pos.count).toBe(1);
  expect(Math.abs(pos.x-190)).toBeLessThan(2);
  expect(Math.abs(pos.y-310)).toBeLessThan(2);
});

test("opens on artwork, loads another topic page and switches to a handle",async({page:p})=>{
  await p.setViewportSize({width:390,height:760});
  const calls:string[]=[];
  await p.route("https://cdna.artstation.com/**",r=>r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"}));
  await p.route("**/api/artist?*",r=>{
    const params=new URL(r.request().url()).searchParams;
    const page=Number(params.get("page"));
    calls.push([params.get("artist"),params.get("source"),page].join("/"));
    const images=Array.from({length:24},(_,i)=>({
      title:"Artwork "+page+"-"+i,author:"Creator "+i,
      link:"https://www.artstation.com/artwork/abc",
      image:"https://cdna.artstation.com/p/assets/images/images/"+page+"/"+i+"/large/art.jpg"
    }));
    return r.fulfill({json:{images,more:page===1 && params.get("source")==="topics"}});
  });
  const panel=await open(p);
  await expect(panel.getByRole("button",{name:"Artwork",exact:true})).toHaveAttribute("aria-pressed","true");
  const field=panel.getByLabel("Search artwork");
  await field.fill("Genshin Impact");
  await field.press("Enter");
  await expect(panel.locator("figure")).toHaveCount(24);
  expect(calls).toEqual(["Genshin Impact/topics/1"]);
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await panel.getByRole("button",{name:"Load more"}).scrollIntoViewIfNeeded();
  await expect(panel.locator("figure")).toHaveCount(48);
  expect(calls[1]).toBe("Genshin Impact/topics/2");
  await field.fill("@WLOP");
  await field.press("Enter");
  await expect(panel.getByRole("button",{name:"Artists",exact:true})).toHaveAttribute("aria-pressed","true");
  await expect.poll(()=>calls.includes("wlop/projects/1")).toBe(true);
});

test("landscape imports while more results load, with retry and attribution",async({page:p})=>{
  const link="https://www.artstation.com/artwork/EOBAN";
  const image="https://cdna.artstation.com/p/assets/images/images/004/129/344/20161201111646/large/rain.jpg";
  let tries=0;
  await p.route("https://cdna.artstation.com/**",r=>r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"}));
  await p.route("**/api/artist?*",async r=>{
    const params=new URL(r.request().url()).searchParams;
    if(params.has("work")){
      if(!tries++)return r.fulfill({status:502});
      return r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"});
    }
    if(params.get("page")==="2")return;
    return r.fulfill({json:{images:[{title:"Rain",image,link}],more:true}});
  });
  const panel=await open(p);
  const second=p.waitForRequest(r=>r.url().includes("page=2"));
  await panel.getByRole("button",{name:"Landscape",exact:true}).click();
  await second;
  await panel.getByLabel("Add Rain to canvas").click();
  await panel.getByText("Import failed · Retry").click();
  await expect.poll(()=>p.evaluate(()=>window.paperboard.shapes.at(-1)?.reference?.source)).toBe(link);
  await expect(panel.getByText("Added to canvas")).toBeVisible();
  await panel.getByLabel("Show large previews").click();
  await expect(panel.getByLabel("Show grid")).toBeVisible();
  await panel.getByLabel("Clear search").click();
  await expect(panel.getByText("Explore artwork")).toBeVisible();
});

test("gallery layout checks",async({page:p})=>{
  await p.route("https://cdna.artstation.com/**",r=>r.fulfill({path:"tests/fixtures/flower.jpg",contentType:"image/jpeg"}));
  await p.route("**/api/artist?*",r=>r.fulfill({json:{images:Array.from({length:8},(_,i)=>({image:"https://cdna.artstation.com/p/assets/images/images/"+i+"/large/art.jpg",title:["Tropical Rain","Valley of the hidden mountains"][i%2],author:"Landscape artist",link:"https://www.artstation.com/artwork/abc"})),more:false}}));
  const panel=await open(p);
  async function shot(label:string){
    await p.evaluate(()=>document.fonts.ready);
    const img=await panel.screenshot({type:"jpeg",quality:57});
    for(const row of img.toString("base64").match(/.{1,3000}/g)!)console.log("layout-"+label+" "+row);
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  await shot("empty");
  await panel.getByLabel("Search artwork").fill("landscape");
  await panel.getByLabel("Search artwork").press("Enter");
  await expect(panel.locator("figure")).toHaveCount(8);
  await shot("desktop");
  await p.setViewportSize({width:360,height:720});
  await expect(p.getByLabel("Workspace sidebar")).toBeHidden();
  await panel.getByLabel("Add Tropical Rain to canvas").first().click({trial:true});
  await shot("phone");
  await p.evaluate(()=>window.paperboard.pref({theme:"Dark"}));
  await shot("dark");
});
test("live ArtStation landscape import",async({page:p})=>{
  const panel=await open(p);
  await panel.getByRole("button",{name:"Landscape",exact:true}).click();
  const add=panel.getByRole("button",{name:/Add .*Tropical_Rain/}).first();
  await add.click({timeout:15000});
  await expect.poll(()=>p.evaluate(()=>window.paperboard.shapes.at(-1)?.reference?.source),{timeout:20000}).toBe("https://www.artstation.com/artwork/EOBAN");
});
