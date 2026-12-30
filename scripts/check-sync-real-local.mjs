// Local-only authenticated sync acceptance. Copy into <exact checkout>/scripts/
// as check-sync-real-local.mjs, build that checkout, then run from its root.
// Usage: CHROMIUM_PATH=... node scripts/check-sync-real-local.mjs baseline|candidate
// Never supply a remote URL or use production credentials. All network is
// loopback; transport gates delay genuine API traffic, not mock responses.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";
import { gunzipSync, gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const mode = process.argv[2];
assert(["baseline", "candidate"].includes(mode), "Choose baseline or candidate explicitly.");
const host = "127.0.0.1", dbPort = 3196, port = 3197;
const base = "http://" + host + ":" + port;
const db = await PGlite.create();
const socket = new PGLiteSocketServer({ db, host, port: dbPort, maxConnections: 5 });
const slow = { timeout: 45000 };
const uid = () => randomUUID();
const fake = label => ({ email: "sync-qa-" + label + "-" + uid() + "@example.invalid", password: uid() + "Qa!" });
const a = fake("a"), b = fake("b");
const sha = data => createHash("sha256").update(data).digest("hex");
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const log = (stage, details = {}) => console.log(JSON.stringify({ mode, stage, ...details }));
let browser, child;
const cleanup = [];
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function gate(match, { after = false, fail = false } = {}) {
  return { match, after, fail, hit: deferred(), release: deferred(), used: false };
}
async function hit(g, label) {
  return Promise.race([g.hit.promise,wait(30000,undefined,{ref:false}).then(()=>{throw Error("Timed out awaiting real "+label)})]);
}

async function launch() {
  await db.exec(await readFile("db/schema.sql", "utf8"));
  await socket.start();
  child = spawn(process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", host], {
    env: {
      ...process.env,
      DATABASE_URL: "postgresql://postgres:postgres@" + host + ":" + dbPort + "/postgres",
      BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: uid() + uid(),
      GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
      R2_ACCOUNT_ID: "", R2_BUCKET: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr.resume(); // never print auth/cookie/debug bodies
  for (let tries = 0; tries < 120; tries++) {
    const reply = await fetch(base).catch(() => null);
    if (reply?.ok) return;
    if (child.exitCode !== null) throw Error("Local Next exited: " + child.exitCode);
    await wait(250);
  }
  throw Error("Local Next did not start.");
}
async function newBrowser() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 850 }, serviceWorkers: "block" });
  const ctl = { gate: null, count: { index: 0, missing: 0, put: 0, getPart: 0, post: 0, getBoard: 0 }, requests: [], external: [] };
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== base) { ctl.external.push(url.origin); return route.abort(); }
    if (url.pathname !== "/api/sync") return route.continue();
    const method = req.method(), p = url.searchParams;
    const type = p.has("part") ? (method === "PUT" ? "put" : "getPart") : p.has("missing") ? "missing" : p.has("id") ? "getBoard" : method === "POST" ? "post" : "index";
    ctl.count[type]++;
    ctl.requests.push({ type, value: p.get("part") ?? p.get("id") ?? p.get("rev") });
    const pending = ctl.gate;
    if (!pending || pending.used || !pending.match({ type, method, url })) return route.continue();
    pending.used = true;
    if (!pending.after) {
      pending.hit.resolve({ type });
      await pending.release.promise;
      return (pending.fail ? route.abort("failed") : route.continue()).catch(() => {});
    }
    // Actual server completes before releasing its genuine response. There is
    // no synthetic payload/status, no route/DB write-lock bypass.
    try {
      const response = await route.fetch({ timeout: 30000 });
      pending.hit.resolve({ type, status: response.status() });
      await pending.release.promise;
      await route.fulfill({ response }).catch(() => {});
    } catch (err) {
      pending.hit.reject(err);
      throw err;
    }
  });
  const page = await context.newPage();
  cleanup.push(async () => { ctl.gate?.release.resolve(); await context.close(); });
  return { context, page, ctl };
}
async function ready(page, url = true) {
  if (url) await page.goto(base + "/?profile");
  await page.waitForFunction(() => window.paperboard?.ready, null, slow);
}
async function sidebar(page) {
  if (!(await button(page, "Settings").isVisible())) await button(page, "Toggle sidebar").click();
  await expect(button(page, "Settings")).toBeVisible(slow);
}
async function login(page, who, create = false, copy = false) {
  await sidebar(page);
  await button(page, "Sign in").click();
  const dialog = page.getByRole("dialog");
  if (create) await button(dialog, "Create account").click();
  await dialog.locator('[name="email"]').fill(who.email);
  await dialog.locator('[name="password"]').fill(who.password);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  if (copy) await dialog.getByRole("checkbox").check();
  const navigation = page.waitForEvent("domcontentloaded", slow);
  await button(dialog, create ? "Create account" : "Sign in").click();
  await navigation;
  await ready(page, false);
  await sidebar(page);
  await expect(button(page, "Account and sync")).toContainText(who.email, slow);
}
async function logout(page) {
  await sidebar(page);
  await button(page, "Account and sync").click();
  const dialog = page.getByRole("dialog");
  const navigation = page.waitForEvent("domcontentloaded", slow);
  await button(dialog, "Sign out").click();
  await navigation;
  await ready(page, false);
  await sidebar(page);
  await expect(button(page, "Sign in")).toBeVisible(slow);
}
async function rename(page, title) {
  await button(page, "Rename board").click();
  const field = page.getByRole("textbox", { name: "Board name" });
  await field.fill(title);
  await field.press("Enter");
  await expect(button(page, "Rename board")).toContainText(title, slow);
  await page.evaluate(() => window.paperboard.flush());
}
async function cloudSync(page) {
  return page.evaluate(async () => { const e = window.paperboard; await e.flush(); return e.cloud.sync(); });
}
async function board(page) { return page.evaluate(() => window.paperboard.board); }
async function meta(page, id) {
  return page.evaluate(async id => {
    const e = window.paperboard;
    const m = (await e.repo.journal()).find(x => x.board.id === id);
    return m && { revision: m.revision, cloud: m.cloud, pending: m.pending, name:m.board.name };
  }, id);
}
// Read exact owner-scoped persisted metadata even after the editor's original
// Cloud connection is closed. No fixture mutation; refuse any DB creation.
async function closedMeta(page, ownerId, id) {
  return page.evaluate(({ownerId,id})=>new Promise((resolve,reject)=>{
    const req=indexedDB.open("paperboard-account-"+ownerId);
    req.onupgradeneeded=()=>{req.transaction.abort();reject(Error("Owner database absent"));};
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction("boards","readonly"), get=tx.objectStore("boards").get(id);
        get.onerror=()=>reject(get.error);
        get.onsuccess=()=>{
          const m=get.result;
          resolve(m&&{revision:m.revision,cloud:m.cloud,pending:m.pending,name:m.board.name});
        };
        tx.oncomplete=()=>db.close();
        tx.onabort=()=>{db.close();reject(tx.error);};
      }catch(err){db.close();reject(err);}
    };
  }),{ownerId,id});
}
async function owner(who) {
  const r = await db.query('select id from "user" where email=$1', [who.email]);
  assert.equal(r.rows.length, 1);
  return r.rows[0].id;
}
async function rows(ownerId) {
  return (await db.query("select id, name, revision, payload from sb_board where owner_id=$1 order by id", [ownerId])).rows.map(r => ({
    id:r.id, name:r.name, revision:r.revision, doc:JSON.parse(gunzipSync(r.payload).toString("utf8")),
  }));
}
async function row(ownerId, boardId) {
  return (await rows(ownerId)).find(r => r.id === boardId);
}
async function waitRow(ownerId, id, title) {
  await expect.poll(async () => (await row(ownerId,id))?.name, slow).toBe(title);
  return row(ownerId,id);
}
async function openById(page, id) {
  // Existing explicit editor/repository navigation, not IDB editing.
  await page.evaluate(async id => {
    const e = window.paperboard;
    await e.flush();
    const b = await e.repo.getBoard(id);
    if (!b) throw Error("Board unavailable");
    await e.open(b);
  }, id);
  await expect.poll(async () => (await board(page)).id, slow).toBe(id);
}
async function seedMedia(page, title, { count = 12, big = true } = {}) {
  // Real synthetic small PNG blobs, no external/photo uploads, exercise the
  // exact app's save/flush, strict schema and IDB asset stores.
  return page.evaluate(async ({title,count,big}) => {
    const e = window.paperboard, id = () => crypto.randomUUID(), p = e.page.id;
    const c = document.createElement("canvas"); c.width = c.height = 24;
    const ctx = c.getContext("2d");
    const png = async i => {
      ctx.fillStyle = "rgb(" + (i * 17 % 255) + ", " + (i * 31 % 255) + ", " + (i * 53 % 255) + ")";
      ctx.fillRect(0,0,24,24);
      return new Promise(resolve => c.toBlob(resolve, "image/png"));
    };
    const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await b.arrayBuffer())), x => x.toString(16).padStart(2,"0")).join("");
    const assets = [], manifests = [], shapes = [], deletedShapes = [];
    const chunkHashes = async b => {
      const chunks = [];
      for(let i=0;i<b.size;i+=3145728) chunks.push(await hash(b.slice(i,i+3145728)));
      return chunks;
    };
    const largeOriginal = async () => {
      const canvas = document.createElement("canvas"); canvas.width=canvas.height=1152;
      const context = canvas.getContext("2d"), im = context.createImageData(1152,1152);
      let state=0x13579bdf;
      for(let i=0;i<im.data.length;i+=4){
        for(let k=0;k<3;k++){state ^= state<<13; state ^= state>>>17; state ^= state<<5; im.data[i+k]=state&255;}
        im.data[i+3]=255;
      }
      context.putImageData(im,0,0);
      return new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    };
    const uniqueOriginal = big ? await largeOriginal() : await png(75);
    if(big && uniqueOriginal.size<=3145728) throw Error("Large fixture did not span chunks");
    const deletedId=id(), crossBoard=id();
    for(let i=1;i<=count;i++) {
      const file = await png(i), assetId = id();
      const asset = {version:1,id:assetId,w:24,h:24,file,thumb:file,...(i===1 ? {original:uniqueOriginal}: {})};
      await e.repo.save(asset);
      assets.push({id:assetId,file:await hash(file),thumb:await hash(file),...(i===1 ? {original:await hash(uniqueOriginal)} : {})});
      manifests.push({id:assetId,w:24,h:24,file:await chunkHashes(file),thumb:await chunkHashes(file),...(i===1 ? {original:await chunkHashes(uniqueOriginal)} : {})});
      if(i<count){
        const dest=count>2&&i===count-1?deletedShapes:shapes;
        dest.push({...e.prefs.style,id:id(),version:1,kind:"image",x:40*i,y:50+i*20,w:32,h:32,
          z:dest.length,rotation:0,flipX:false,flipY:false,locked:false,asset:assetId,photo:{...e.prefs.photo}});
      }
    }
    shapes.push({...e.prefs.style,id:id(),version:1,kind:"note",x:100,y:400,w:130,h:80,z:shapes.length,rotation:0,flipX:false,flipY:false,locked:false,text:"Self portal",portal:{board:e.board.id,page:p,preview:[]}});
    shapes.push({...e.prefs.style,id:id(),version:1,kind:"note",x:350,y:400,w:130,h:80,z:shapes.length,rotation:0,flipX:false,flipY:false,locked:false,text:"Cross portal",portal:{board:crossBoard,page:p,preview:[]}});
    const trail = [{id:id(),title:"Only in Paper Trail",note:"Synthetic capture",created:1,kind:"image",asset:assets[count-1].id,source:"https://example.invalid/reference"}];
    const story = [{id:id(),page:p,label:"Synthetic story frame",rect:{x:0,y:0,w:250,h:250}},{id:id(),page:deletedId,label:"Deleted page frame",rect:{x:0,y:0,w:145,h:145}}];
    e.board = {...e.board,name:title,paperTrail:trail,storyFrames:story,pages:[...e.board.pages.map(page=>page.id===p?{...page,shapes}:page),{version:1,id:deletedId,name:"Recoverable page",shapes:deletedShapes,deleted:true}]};
    e.rebuild(); e.schedule(true); await e.flush();
    return {id:e.board.id,assets,manifests,trail,story,portal:shapes.at(-2).portal,crossBoard,p,deletedId};
  }, {title,count,big});
}
async function mediaHashes(page, ids) {
  return page.evaluate(async ids => {
    const e = window.paperboard;
    const sha = async b => b && Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await b.arrayBuffer())),x=>x.toString(16).padStart(2,"0")).join("");
    return Promise.all(ids.map(async id=>{
      const a = await e.repo.get(id);
      return a && {id,file:await sha(a.file),thumb:await sha(a.thumb),...(a.original?{original:await sha(a.original)}:{})};
    }));
  }, ids);
}
const opts = (ownerId, extra = {}) => ({ headers: {"x-workspace": ownerId, origin:base,...extra} });
const reqPath = path => {
  assert(typeof path==="string" && path.startsWith("?"),"Only local sync resource queries permitted");
  const url=new URL("/api/sync"+path,base);
  assert.equal(url.origin,base,"Never contact a non-loopback API origin");
  assert.equal(url.pathname,"/api/sync");
  return url.href;
};
async function checkCode(p, method, path, ownerId, status, data, headers={}) {
  const res = await p.request[method](reqPath(path), {...opts(ownerId,headers), ...(data === undefined ? {} : {data})});
  assert.equal(res.status(),status,method+" "+path.split("=")[0]+" unexpected code");
  return res;
}

try {
  await launch();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args:["--no-sandbox"] });
  const first=await newBrowser(), A=first.page;
  await ready(A);
  const guestTitle="Guest local only " + uid().slice(0,8);
  const guest=await seedMedia(A,guestTitle,{count:2,big:false});
  const guestId=guest.id;
  await login(A,a,true);
  const ownerA=await owner(a);
  assert.notEqual((await board(A)).id,guestId);
  await cloudSync(A);
  const cloudId=(await board(A)).id;
  const title="Synthetic cloud media " + uid().slice(0,8);
  first.ctl.count.missing=first.ctl.count.put=0;
  const partial=gate(r=>r.type==="put"&&first.ctl.count.put===2,{fail:true});
  first.ctl.gate=partial;
  const expected=await seedMedia(A,title);
  assert.equal(expected.id,cloudId);
  const uploadAttempt=cloudSync(A);
  await hit(partial,"second part PUT");
  const firstPart=first.ctl.requests.filter(r=>r.type==="put").at(-2).value;
  assert.equal((await db.query("select count(*)::int as n from sb_part where owner_id=$1 and digest=$2",[ownerA,firstPart])).rows[0].n,1);
  partial.release.resolve(); first.ctl.gate=null;
  await uploadAttempt;
  assert.equal((await meta(A,cloudId)).pending,true);
  assert.notEqual((await row(ownerA,cloudId))?.name,title);
  assert.equal(await A.evaluate(async id=>!!(await (await window.paperboard.repo.db).get("prefs","media:"+id)),expected.assets[0].id),false);
  log("partial_upload_kept_pending");
  await cloudSync(A);
  assert.equal(first.ctl.requests.filter(r=>r.type==="put"&&r.value===firstPart).length,1,"Already accepted part should not be retransmitted");
  const initial=await waitRow(ownerA,cloudId,title);
  assert.equal(initial.doc.assets.length,12);
  assert.deepEqual(initial.doc.board.paperTrail,expected.trail);
  assert.deepEqual(initial.doc.board.storyFrames,expected.story);
  assert.equal(initial.doc.board.pages[0].shapes.at(-2).portal.board,cloudId);
  assert.equal(initial.doc.board.pages[0].shapes.at(-1).portal.board,expected.crossBoard);
  // Validate strict manifest equality while ignoring array ordering: source
  // page traversal includes deleted pages before the Trail-only references,
  // and parallel media preparation need not serialize in that exact order.
  const assetIds=new Set([
    ...initial.doc.board.pages.flatMap(p=>p.shapes.flatMap(shape=>shape.asset?[shape.asset]:[])),
    ...(initial.doc.board.paperTrail??[]).flatMap(ref=>ref.asset?[ref.asset]:[]),
  ]);
  assert.equal(new Set(initial.doc.assets.map(m=>m.id)).size,initial.doc.assets.length);
  assert.deepEqual(new Set(initial.doc.assets.map(m=>m.id)),assetIds);
  const ordered=items=>[...items].sort((a,b)=>a.id.localeCompare(b.id));
  assert.deepEqual(ordered(initial.doc.assets),ordered(expected.manifests));
  assert.equal(initial.doc.board.pages.find(p=>p.id===expected.deletedId).shapes.length,1);
  const digestSet = new Set(expected.manifests.flatMap(x=>[...x.file,...x.thumb,...(x.original??[])]));
  assert(digestSet.size>13);
  assert(expected.manifests[0].original.length>=2);
  const dbParts = (await db.query("select digest, payload, bytes from sb_part where owner_id=$1",[ownerA])).rows;
  assert.equal(dbParts.length,digestSet.size);
  for(const part of dbParts) { assert(digestSet.has(part.digest)); assert.equal(sha(part.payload),part.digest); assert.equal(part.bytes,part.payload.length); }
  assert.equal(first.ctl.count.put,digestSet.size+1); // includes one aborted attempt
  if(mode==="candidate") assert(first.ctl.count.missing <= 3,"Expected two batch probes plus one retry");
  log("real_upload",{missing:first.ctl.count.missing,put:first.ctl.count.put,parts:dbParts.length});

  // Concurrent same digest through real server's user-row transaction/lock.
  const dup=Buffer.from("synthetic idempotency data"), key=sha(dup);
  const duplicates=await Promise.all([A.request.put(reqPath("?part="+key),{...opts(ownerA),data:dup}),A.request.put(reqPath("?part="+key),{...opts(ownerA),data:dup})]);
  assert.deepEqual(duplicates.map(x=>x.status()),[204,204]);
  assert.equal((await db.query("select count(*)::int as n from sb_part where owner_id=$1 and digest=$2",[ownerA,key])).rows[0].n,1);
  await checkCode(A,"put","?part="+key,ownerA,400,Buffer.from("wrong digest"));
  await checkCode(A,"post","?rev=0",ownerA,409,gzipSync(JSON.stringify(initial.doc)));
  const badDoc=structuredClone(initial.doc);
  badDoc.assets[0].file=[sha(Buffer.from("nonexistent synthetic part"))];
  await checkCode(A,"post","?rev="+initial.revision,ownerA,422,gzipSync(JSON.stringify(badDoc)));
  assert.equal((await row(ownerA,cloudId)).revision,initial.revision);

  // If one already-confirmed manifest part becomes absent, a 422 from the
  // actual owner-scoped board endpoint cannot falsely acknowledge the edit.
  // Only the isolated fixture is changed, never production storage.
  const repairKey=expected.manifests[0].file[0];
  const repairPart=dbParts.find(p=>p.digest===repairKey);
  const confirmedBefore=await row(ownerA,cloudId);
  const missingBefore=first.ctl.count.missing;
  const repair=gate(r=>r.type==="post",{after:true});
  first.ctl.gate=repair;
  await db.query("delete from sb_part where owner_id=$1 and digest=$2",[ownerA,repairKey]);
  await A.evaluate(async()=>{const e=window.paperboard;e.schedule(true);await e.flush();});
  const repairing=cloudSync(A);
  const rejected=await hit(repair,"missing confirmed part POST");
  assert.equal(rejected.status,422);
  const notAcked=await meta(A,cloudId);
  assert.equal(notAcked.pending,true);
  assert.equal(notAcked.cloud,confirmedBefore.revision);
  assert.equal((await row(ownerA,cloudId)).revision,confirmedBefore.revision);
  repair.release.resolve();first.ctl.gate=null;
  await repairing;
  if(mode==="candidate"){
    assert.equal((await meta(A,cloudId)).pending,false,"422 repair must finish before acknowledgement");
    assert((first.ctl.count.missing-missingBefore)<=2,"Known manifests should only revalidate in the bounded repair");
  }else{
    assert.equal((await meta(A,cloudId)).pending,true,"Unmodified baseline leaves missing media pending");
    await checkCode(A,"put","?part="+repairKey,ownerA,204,Buffer.from(repairPart.payload));
    await cloudSync(A);
  }
  const recoveredPart=(await db.query("select payload from sb_part where owner_id=$1 and digest=$2",[ownerA,repairKey])).rows[0];
  assert.equal(sha(recoveredPart.payload),repairKey);
  assert.equal((await meta(A,cloudId)).pending,false);
  assert.equal((await row(ownerA,cloudId)).revision,confirmedBefore.revision+1);
  log("confirmed_manifest_missing_part",{candidateAutoRepair:mode==="candidate",revalidationProbes:first.ctl.count.missing-missingBefore});

  // Fresh browser profile, genuine same-account session, remote-only board + media.
  const replica=await newBrowser(), A2=replica.page;
  const corrupt=expected.manifests.at(-1).file[0];
  const originalPart=dbParts.find(p=>p.digest===corrupt);
  // Deliberate only-in-memory fixture corruption simulates invalid stored
  // response, still reaches real sync/part server. Restore before retry.
  await db.query("update sb_part set payload=$3 where owner_id=$1 and digest=$2",[ownerA,corrupt,Buffer.from("corrupt local test bytes")]);
  try {
    await ready(A2); await login(A2,a,false);
    assert.equal(await A2.evaluate(async id=>(await window.paperboard.repo.journal()).some(m=>m.board.id===id),cloudId),false,"Corrupt media must not install board");
  } finally {
    await db.query("update sb_part set payload=$3 where owner_id=$1 and digest=$2",[ownerA,corrupt,originalPart.payload]);
  }
  await A2.reload(); await ready(A2,false); await cloudSync(A2);
  assert.equal((await board(A2)).id,cloudId);
  log("digest_rejected_then_retry");
  assert.deepEqual(await mediaHashes(A2,expected.assets.map(x=>x.id)),expected.assets);
  assert.deepEqual((await board(A2)).paperTrail,expected.trail);
  assert.deepEqual((await board(A2)).storyFrames,expected.story);
  assert.equal((await board(A2)).pages[0].shapes.at(-2).portal.board,cloudId);
  log("remote_only_download",{parts:replica.ctl.count.getPart,assets:12});

  // Auth/owner isolation under actual second account and anonymous guest.
  const other=await newBrowser(), B=other.page;
  await ready(B); await login(B,b,true);
  const ownerB=await owner(b);
  assert.notEqual(ownerA,ownerB);
  const part=expected.manifests[0].file[0];
  await checkCode(B,"get","?id="+cloudId,ownerB,404);
  await checkCode(B,"get","?part="+part,ownerB,404);
  await checkCode(B,"get","?id="+cloudId,ownerA,401);
  await checkCode(B,"put","?part="+key,ownerA,401,dup);
  await checkCode(B,"post","?missing",ownerB,403,[part],{origin:"https://foreign.invalid"});
  assert.deepEqual(await (await checkCode(B,"post","?missing",ownerB,200,[part])).json(),[part]);
  const anon=await newBrowser();
  await ready(anon.page);
  await checkCode(anon.page,"get","?id="+cloudId,ownerA,401);
  log("auth_and_owner_boundaries");

  // Cold online cached editor startup, network index before-send held. The
  // expected ordering differs baseline/candidate, not synthetic speed claims.
  const blocking=gate(r=>r.type==="index");
  first.ctl.gate=blocking;
  const nav=A.reload({waitUntil:"domcontentloaded"});
  await hit(blocking,"cached index");
  await nav;
  await A.waitForFunction(()=>!!window.paperboard,null,slow);
  const started=Date.now();
  let paintedWhileBlocked=false;
  try {
    await A.waitForFunction(()=>window.paperboard?.ready,null,{timeout:1500});
    paintedWhileBlocked=true;
  } catch {}
  if(mode==="baseline") assert.equal(paintedWhileBlocked,false,"Baseline should wait for index");
  if(mode==="candidate") {
    assert.equal(paintedWhileBlocked,true,"Cached board must become ready before index returns");
    assert.equal((await board(A)).id,cloudId);
    assert.equal((await board(A)).name,title);
  }
  log("cached_start_order",{paintedWhileBlocked,observedMs:Date.now()-started});
  blocking.release.resolve(); first.ctl.gate=null;
  await ready(A,false); await cloudSync(A);

  // Offline pending local edit, then another genuine device wins cloud CAS.
  const localTitle="Offline local conflict " + uid().slice(0,8);
  const remoteTitle="Remote winner "+uid().slice(0,8);
  await first.context.setOffline(true);
  await rename(A,localTitle);
  await cloudSync(A);
  assert.equal((await meta(A,cloudId)).pending,true);
  await rename(A2,remoteTitle);
  await cloudSync(A2);
  const winning=await waitRow(ownerA,cloudId,remoteTitle);
  await first.context.setOffline(false);
  await cloudSync(A);
  await expect.poll(async()=> (await rows(ownerA)).some(r=>r.name.startsWith(localTitle)&&r.name.includes("conflict copy")),slow).toBe(true);
  const all=await rows(ownerA), conflict=all.find(r=>r.name.startsWith(localTitle)&&r.name.includes("conflict copy"));
  assert.equal(conflict.doc.board.pages[0].shapes.at(-2).portal.board,conflict.id);
  assert.equal(conflict.doc.board.pages[0].shapes.at(-1).portal.board,expected.crossBoard);
  assert.deepEqual(conflict.doc.board.paperTrail,expected.trail);
  assert.deepEqual(conflict.doc.board.storyFrames,expected.story);
  assert.equal((await row(ownerA,cloudId)).revision,winning.revision);
  assert.equal((await row(ownerA,cloudId)).name,remoteTitle);
  assert.equal(conflict.doc.assets.length,12);
  assert.equal((await meta(A,cloudId)).pending,false);
  log("offline_conflict",{copies:all.filter(r=>r.name.includes("conflict copy")).length,winningRevision:winning.revision});
  // Explicit refresh/reopen, no impromptu overwrite of the live local edit.
  // The user-visible "New version · Reload" action performs an explicit
  // sync+reload and must not loop on the same cached revision.
  await sidebar(A); await button(A,"Account and sync").click();
  const refresh=A.getByRole("dialog");
  const loadLatest=button(refresh,"Load latest boards");
  await expect(loadLatest).toBeVisible(slow);
  const refreshNav=A.waitForEvent("domcontentloaded",slow);
  refreshNav.catch(()=>{}); // still awaited below; avoid masking click failure on cleanup
  await loadLatest.click();
  await refreshNav; await ready(A,false); await cloudSync(A);
  assert.equal((await board(A)).name,remoteTitle);
  assert.equal((await meta(A,cloudId)).cloud,winning.revision);
  await A.reload(); await ready(A,false); await cloudSync(A);
  assert.equal((await board(A)).name,remoteTitle);
  log("explicit_refresh_no_loop");

  // Genuine accepted server write, delayed response; a newer local mutation
  // while repository closes must not be cleared by the late acknowledgement.
  const acceptedTitle="Accepted before close "+uid().slice(0,8);
  const pendingTitle="Newer pending after accepted "+uid().slice(0,8);
  const late=gate(r=>r.type==="post",{after:true}); first.ctl.gate=late;
  await rename(A,acceptedTitle);
  const acceptedSync=cloudSync(A);
  const accepted=await hit(late,"accepted board POST");
  assert.equal(accepted.status,200);
  const acceptedRow=await waitRow(ownerA,cloudId,acceptedTitle);
  await rename(A,pendingTitle);
  // Editor cleanup also closes the original Cloud IDB connection on
  // unmount. Simulate that exact repo lifecycle while keeping the browser JS
  // alive long enough to receive the genuine already-accepted HTTP response.
  await A.evaluate(async()=>{const cloud=window.paperboard.cloud;cloud.stop();(await cloud.db).close();});
  late.release.resolve(); first.ctl.gate=null;
  await acceptedSync;
  const pending=await closedMeta(A,ownerA,cloudId);
  assert.equal(pending.name,pendingTitle);
  assert.equal(pending.pending,true);
  const acked=pending.cloud===acceptedRow.revision;
  if(mode==="candidate") assert(acked,"Separate same-owner reader must acknowledge a genuine accepted write after Cloud DB close");
  assert.equal((await row(ownerA,cloudId)).name,acceptedTitle);
  await A.reload(); await ready(A,false); await cloudSync(A);
  if(acked){
    await waitRow(ownerA,cloudId,pendingTitle);
  }else{
    // Baseline may need to preserve the newer edit as a conflict copy, not
    // discard it. Record the actual late-ack gap, then reopen original for
    // the independent next stale-receive race.
    await expect.poll(async()=> (await rows(ownerA)).some(r=>r.name.startsWith(pendingTitle)&&r.name.includes("conflict copy")),slow).toBe(true);
    await openById(A,cloudId);
    assert.equal((await board(A)).name,acceptedTitle);
  }
  assert.equal((await meta(A,cloudId)).pending,false);
  log("late_accepted_write",{closedOriginalDb:true,acked,serverRevision:acceptedRow.revision,nextRevision:(await row(ownerA,cloudId)).revision});

  // Distinct transport race: remote newer document + one new image. Pause
  // actual media GET while saving through the SAME Cloud repository locally.
  // A stale observed revision must not be installed over this newer edit.
  await cloudSync(A2);
  await openById(A2,cloudId);
  const raceRemote="Remote media race "+uid().slice(0,8);
  const newAsset=await A2.evaluate(async title=>{
    const e=window.paperboard, canvas=document.createElement("canvas");
    canvas.width=canvas.height=19;
    const ctx=canvas.getContext("2d");ctx.fillStyle="#b13db9";ctx.fillRect(0,0,19,19);
    const file=await new Promise(res=>canvas.toBlob(res,"image/png"));
    const id=crypto.randomUUID(), hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),v=>v.toString(16).padStart(2,"0")).join("");
    await e.repo.save({version:1,id,w:19,h:19,file,thumb:file});
    e.board={...e.board,name:title,paperTrail:[...(e.board.paperTrail??[]),{id:crypto.randomUUID(),title:"New remote race image",note:"",kind:"image",created:2,asset:id}]};
    e.rebuild();e.schedule(true);await e.flush();
    return {id,hash};
  },raceRemote);
  await cloudSync(A2);
  const newerRace=await waitRow(ownerA,cloudId,raceRemote);
  await cloudSync(A);
  const slowGet=gate(r=>r.type==="getPart"&&r.url.searchParams.get("part")===newAsset.hash);
  first.ctl.gate=slowGet;
  // Use repository directly to isolate its atomic receive condition. No DB
  // fixture mutates the local save or revisions map; actual editor save does.
  const reading=A.evaluate(async id=>{
    try {const b=await window.paperboard.repo.getBoard(id);return {name:b?.name};}
    catch {return {rejected:true};}
  },cloudId);
  await hit(slowGet,"remote image GET");
  const raceLocal="Concurrent local edit "+uid().slice(0,8);
  await rename(A,raceLocal);
  const beforeRace=await meta(A,cloudId);
  assert.equal(beforeRace.pending,true);
  slowGet.release.resolve(); first.ctl.gate=null;
  const outcome=await reading;
  const afterRace=await meta(A,cloudId);
  const preserved=afterRace?.name===raceLocal && afterRace.pending===true && afterRace.revision===beforeRace.revision;
  log("same_repository_remote_install_race",{preserved,outcome,remoteRevision:newerRace.revision});
  if(mode==="candidate") assert(preserved,"Stale receive overwrote a newer local save");
  // Baseline's known bug is an expected comparator finding, not an accepted
  // release result. Finish other owner/guest checks after this synthetic race.
  if(preserved) { await cloudSync(A); await expect.poll(async()=> (await rows(ownerA)).some(r=>r.name.startsWith(raceLocal)&&r.name.includes("conflict copy")),slow).toBe(true); }
  assert.equal((await row(ownerA,cloudId)).name,raceRemote);

  // In the original profile logout returns the original guest board; signing
  // in as B from that same browser cannot expose A's cached board/assets.
  await logout(A);
  assert.equal((await board(A)).id,guestId);
  assert.equal((await board(A)).name,guestTitle);
  await login(A,b);
  assert.notEqual((await board(A)).id,cloudId);
  assert.equal(await A.evaluate(async id=>!!(await window.paperboard.repo.getBoard(id)),cloudId),false);
  assert.equal(await A.evaluate(async id=>!!(await window.paperboard.repo.get(id)),expected.assets[0].id),false);
  await checkCode(A,"get","?id="+cloudId,ownerA,401);
  await logout(A); assert.equal((await board(A)).id,guestId);
  assert.deepEqual(await mediaHashes(A,guest.assets.map(x=>x.id)),guest.assets);

  // Guest copy is an explicit checkbox only. Self portal changes to copied
  // board ID, cross target and story page order/metadata stay unchanged.
  await login(A,a,false,true);
  await cloudSync(A);
  const copiedGuest=await board(A);
  assert.notEqual(copiedGuest.id,guestId);
  assert.notEqual(copiedGuest.id,cloudId);
  assert.equal(copiedGuest.pages[0].shapes.at(-2).portal.board,copiedGuest.id);
  assert.equal(copiedGuest.pages[0].shapes.at(-1).portal.board,guest.crossBoard);
  assert.deepEqual(copiedGuest.storyFrames,guest.story);
  assert.deepEqual(copiedGuest.paperTrail,guest.trail);
  assert.deepEqual(await mediaHashes(A,guest.assets.map(x=>x.id)),guest.assets);
  await waitRow(ownerA,copiedGuest.id,guestTitle);
  await logout(A);
  assert.equal((await board(A)).id,guestId);
  assert.equal((await board(A)).pages[0].shapes.at(-2).portal.board,guestId);
  assert.equal((await db.query('select count(*)::int as n from "user"')).rows[0].n,2);
  for(const sample of [first,replica,other,anon]) assert.deepEqual(sample.ctl.external,[],"No external reference fetch");
  log("same_profile_account_switch");
  log(mode==="baseline"?"BASELINE_COMPARATOR_COMPLETE":"PASS",{scope:"actual loopback Better Auth/Next/Chromium/IndexedDB/PGlite bytea media, no R2"});
} finally {
  for (const close of cleanup.reverse()) await close().catch(()=>{});
  await browser?.close();
  if (child && child.exitCode===null) { const exited=once(child,"exit"); child.kill("SIGTERM"); await exited; }
  await socket.stop().catch(()=>{}); await db.close();
}
