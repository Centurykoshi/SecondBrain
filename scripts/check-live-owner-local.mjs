// Local-only production-rollout acceptance. Start after npm run build.
// Disposable PGlite and actual Better Auth registration/session; no real auth,
// database, Gemini credentials or network. All ASR/audio routes are synthetic.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const host = "127.0.0.1", dbPort = 3316, port = 3317, base = `http://${host}:${port}`;
const db = await PGlite.create();
const socket = new PGLiteSocketServer({ db, host, port: dbPort, maxConnections: 5 });
const secret = randomUUID() + randomUUID();
let child, browser;
async function start(owner = "") {
  child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", host], {
    env: { ...process.env, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main",
      LIVE_DICTATION_OWNER_ID: owner, DATABASE_URL: `postgresql://postgres:postgres@${host}:${dbPort}/postgres`,
      BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: secret, GEMINI_API_KEY: "",
      GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", R2_ACCOUNT_ID: "", R2_BUCKET: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr.resume();
  for (let i = 0; i < 100; i++) {
    if ((await fetch(base).catch(() => null))?.ok) return;
    await wait(250);
  }
  throw Error("Local Next startup unavailable");
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, "exit"); child.kill("SIGTERM"); await exited; child = undefined;
}
async function context() {
  const c = await browser.newContext({viewport:{width: 1366,height: 768},serviceWorkers:"block"});
  await c.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  return c;
}
async function signUp(c, name) {
  const res = await c.request.post(base + "/api/auth/sign-up/email", {
    headers: {origin: base}, data: { name, email: name + randomUUID() + "@example.invalid", password: randomUUID() + "Synthetic!" }
  });
  assert.ok(res.ok(), "Synthetic registration status " + res.status());
  const body = await res.json();
  assert.equal(typeof body.user?.id, "string");
  return body.user.id;
}
async function exercise(c, which, expectedLive, expectedAccount, path="/?profile") {
  const page = await c.newPage();
  let tokens=0,batch=0,audio=0,peer;
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {value: async () => {
      const a=new AudioContext(); await a.resume();
      const osc=a.createOscillator(),gain=a.createGain(),dest=a.createMediaStreamDestination();
      gain.gain.value=0;osc.connect(gain);gain.connect(dest);osc.start();
      window.fakeVoice=on=>gain.gain.setValueAtTime(on?.6:0,a.currentTime);
      return dest.stream;
    }});
  });
  await page.route("**/api/dictate/live-token",async route => {
    tokens++;
    await route.fulfill({json:{token:"auth_tokens/synthetic-local-only",expiresAt:Date.now()+150000}});
  });
  await page.route("**/api/dictate",async route => {
    batch++; await route.fulfill({json:{text:"Original phrase."}});
  });
  await page.routeWebSocket(/BidiGenerateContentConstrained\?access_token=/, ws => {
    peer=ws; ws.onMessage(raw => {const m=JSON.parse(typeof raw==="string"?raw:raw.toString());
      if(m.setup) ws.send(JSON.stringify({setupComplete:{}}));
      if(m.realtimeInput?.audio) audio++;
    });
  });
  await page.goto(base+path);
  await page.waitForFunction(()=>window.paperboard?.ready, null,{timeout:45000});
  const account = await page.evaluate(()=>window.paperboard.account?.id ?? null);
  assert.equal(account,expectedAccount);
  await page.mouse.move(310,220); await page.mouse.down(); await page.mouse.move(640,440,{steps:6}); await page.mouse.up();
  await expect(page.getByLabel("Type in selected area")).toBeFocused();
  await page.getByRole("button",{name:"Enable mic"}).click();
  await expect(page.getByRole("button",{name:"Listening · Turn off voice typing"})).toBeVisible({timeout:10000});
  await page.evaluate(()=>window.fakeVoice(true));
  if(expectedLive) {
    await expect.poll(()=>audio).toBeGreaterThan(0);
    peer.send(JSON.stringify({serverContent:{interimInputTranscription:{text:"Live words"}}}));
    await expect(page.getByLabel("Type in selected area")).toHaveValue("Live words");
    assert.equal(await page.evaluate(()=>window.paperboard.shapes.length),0);
    peer.send(JSON.stringify({serverContent:{inputTranscription:{text:"Live words."},turnComplete:true}}));
    await expect.poll(()=>page.evaluate(()=>window.paperboard.shapes[0]?.text)).toBe("Live words.");
    assert.equal(tokens,1);assert.equal(batch,0);
  } else {
    await wait(600);
    await page.evaluate(()=>window.fakeVoice(false));
    await expect.poll(()=>page.evaluate(()=>window.paperboard.shapes[0]?.text),{timeout:10000}).toBe("Original phrase.");
    assert.equal(tokens,0);assert.equal(batch,1);
  }
  await page.evaluate(()=>window.fakeVoice(false));
  await page.getByRole("button",{name:"Listening · Turn off voice typing"}).click();
  console.log(which+": PASS ("+(expectedLive?"native live interim and final":"original batch, zero live tokens")+")");
  await page.close();
}
try {
  await db.exec(await readFile("db/schema.sql","utf8")); await socket.start();
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || "/tmp/chromium", args:["--no-sandbox"]});
  await start();
  const owner = await context(), nonOwner = await context(), guest = await context();
  const ownerId = await signUp(owner,"synthetic-owner"), otherId = await signUp(nonOwner,"synthetic-nonowner");
  await stop(); await start(ownerId);
  await exercise(guest,"Guest",false,null);
  await exercise(nonOwner,"Signed-in non-owner",false,otherId);
  await exercise(owner,"Signed-in configured owner",true,ownerId);
  console.log("3/3 actual Chromium+disposable Better Auth account gate checks passed");
} finally {
  await browser?.close(); await stop(); await socket.stop(); await db.close();
}
