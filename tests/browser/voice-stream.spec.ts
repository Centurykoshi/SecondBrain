import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";

type Harness = Window & { voiceTone?: (on: boolean) => void };
type Peer = { ws: WebSocketRoute; audio: number; ends: number };

async function setup(p: Page) {
  const peers: Peer[] = [];
  let batch = 0, tokens = 0;
  await p.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const c = new AudioContext(); await c.resume();
        const stream = c.createMediaStreamDestination(), osc = c.createOscillator(), gain = c.createGain();
        gain.gain.value = 0;
        osc.connect(gain); gain.connect(stream); osc.start();
        (window as Harness).voiceTone = (on) => gain.gain.setValueAtTime(on ? .6 : 0, c.currentTime);
        return stream.stream;
      },
    });
  });
  await p.route("**/api/dictate/live-token", async route => {
    expect(route.request().headers()["x-live-dictation"]).toBe("1");
    tokens++;
    await route.fulfill({ json: { token: "auth_tokens/synthetic-local-only", expiresAt: Date.now() + 600000 } });
  });
  await p.route("**/api/dictate", async route => {
    batch++; await route.fulfill({ json: { text: "Unexpected batch replay." } });
  });
  await p.routeWebSocket(/BidiGenerateContentConstrained\?access_token=/, ws => {
    expect(decodeURIComponent(ws.url())).toContain("access_token=auth_tokens/synthetic-local-only");
    const peer = { ws, audio: 0, ends: 0 }; peers.push(peer);
    ws.onMessage(raw => {
      const m = JSON.parse(typeof raw === "string" ? raw : raw.toString());
      if (m.setup) {
        expect(m.setup).toEqual({
          model: "models/gemini-transcribe-live-1",
          generationConfig: { responseModalities: ["TEXT"] },
          inputAudioTranscription: { languageCodes: [], mode: "SMART" },
        });
        ws.send(JSON.stringify({ setupComplete: {} }));
      }
      if (m.realtimeInput?.audio) {
        const a = m.realtimeInput.audio;
        expect(a.mimeType).toBe("audio/pcm;rate=16000");
        const size = Buffer.from(a.data, "base64").length;
        expect(size).toBeGreaterThan(0); expect(size).toBeLessThanOrEqual(3200);
        expect(size % 640).toBe(0); peer.audio++;
      }
      if (m.realtimeInput?.audioStreamEnd) peer.ends++;
    });
  });
  return { peers, count: () => ({ batch, tokens }) };
}
async function area(p: Page, x = 310, y = 220) {
  await p.mouse.move(x, y); await p.mouse.down();
  await p.mouse.move(x + 330, y + 220, { steps: 6 }); await p.mouse.up();
  await expect(p.getByLabel("Type in selected area")).toBeFocused();
}
async function begin(p: Page) {
  await p.goto("/?profile"); await p.waitForFunction(() => window.paperboard?.ready);
  await area(p); await p.getByRole("button", { name: "Enable mic" }).click();
  await expect(p.getByRole("button", { name: "Listening · Turn off voice typing" })).toBeVisible({ timeout: 8000 });
}
async function tone(p: Page, on: boolean) {
  await p.evaluate(value => (window as Harness).voiceTone?.(value), on);
}
const shapes = (p: Page) => p.evaluate(() => window.paperboard.shapes.map(({ text, id }) => ({ text, id })));
function interim(peer: Peer, text: string) {
  peer.ws.send(JSON.stringify({ serverContent: { interimInputTranscription: { text } } }));
}
function final(peer: Peer, text: string) {
  peer.ws.send(JSON.stringify({ serverContent: { inputTranscription: { text }, turnComplete: true } }));
}

test("genuine native incoming words, no premature save, cumulative SMART final once", async ({ page: p }, info) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(2);
  const peer = h.peers[0];
  interim(peer, "A bright");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("A bright");
  interim(peer, "A bright afternoon");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("A bright afternoon");
  await expect(p.getByLabel("Type in selected area")).toBeFocused();
  expect(await shapes(p)).toEqual([]);
  await p.screenshot({ path: info.outputPath("live-native-interim.png") });
  await tone(p, false);
  await expect.poll(() => peer.ends).toBeGreaterThan(0);
  final(peer, "A bright afternoon.");
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "A bright afternoon." })]);
  const id = (await shapes(p))[0].id;
  await tone(p, true); interim(peer, "in the park");
  await p.waitForTimeout(180);
  expect(await shapes(p)).toEqual([{ id, text: "A bright afternoon." }]);
  await tone(p, false); final(peer, "A bright afternoon in the park.");
  await expect.poll(() => shapes(p)).toEqual([{ id, text: "A bright afternoon in the park." }]);
  final(peer, "A bright afternoon in the park."); // repeated full final is idempotent
  await p.waitForTimeout(100);
  expect(await shapes(p)).toEqual([{ id, text: "A bright afternoon in the park." }]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
  await p.screenshot({ path: info.outputPath("live-native-final.png") });
  await p.evaluate(() => window.paperboard.flush());
  await p.reload(); await p.waitForFunction(() => window.paperboard?.ready);
  expect(await shapes(p)).toEqual([{ id, text: "A bright afternoon in the park." }]);
});
test("Escape discards provisional text and closes its socket; new selection is independent", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "Abandoned words");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Abandoned words");
  await p.keyboard.press("Escape");
  await expect(p.getByLabel("Type in selected area")).toHaveCount(0);
  expect(await shapes(p)).toEqual([]);
  await area(p, 500, 330);
  await expect.poll(() => h.peers.length).toBe(2);
  await expect(p.getByRole("button", { name: "Listening · Turn off voice typing" })).toBeVisible();
  await tone(p, true); await expect.poll(() => h.peers[1].audio).toBeGreaterThan(0);
  final(h.peers[1], "New selection.");
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "New selection." })]);
  expect(h.count()).toEqual({ tokens: 2, batch: 0 });
});
test("normal stop finalizes one active Live turn and never replays audio", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "Stopping");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Stopping");
  await p.getByRole("button", { name: "Listening · Turn off voice typing" }).click();
  await expect.poll(() => peer.ends).toBeGreaterThan(0);
  final(peer, "Stopping safely.");
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "Stopping safely." })]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});
test("disconnect after audio keeps confirmed text and never falls back to batch", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0]; final(peer, "Already saved.");
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "Already saved." })]);
  await tone(p, false);
  await expect.poll(() => peer.ends).toBeGreaterThan(0);
  interim(peer, "unsaved noise");
  peer.ws.close({ code: 1011, reason: "Synthetic connection loss" });
  await expect.poll(() => h.peers.length).toBe(2);
  await expect(p.getByRole("button", { name: /Listening ·/ })).toBeVisible();
  await p.waitForTimeout(300);
  expect(h.peers[1].audio).toBe(0);
  expect((await shapes(p)).map(x => x.text)).toEqual(["Already saved."]);
  await tone(p, true);
  await expect.poll(() => h.peers[1].audio).toBeGreaterThan(0);
  final(h.peers[1], "New words.");
  await expect.poll(async () => (await shapes(p)).map(x => x.text)).toEqual(["Already saved. New words."]);
  h.peers[1].ws.close({ code: 1011 });
  await expect.poll(() => h.peers.length).toBe(3);
  h.peers[2].ws.close({ code: 1011 });
  await expect.poll(() => h.peers.length).toBe(4);
  h.peers[3].ws.close({ code: 1011 });
  await expect(p.getByRole("button", { name: "Resume voice typing" })).toBeVisible();
  expect(await p.evaluate(() => localStorage.getItem("second-brain:voice-v1"))).toBe("on");
  expect(h.count()).toEqual({ tokens: 4, batch: 0 });
  await p.getByRole("button", { name: "Resume voice typing" }).click();
  await expect.poll(() => h.peers.length).toBe(5);
});
test("manual mute cancels pending recovery", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  h.peers[0].ws.close({ code: 1011 });
  await p.getByRole("button", { name: /Reconnecting ·/ }).click();
  await p.waitForTimeout(1100);
  expect(await p.evaluate(() => localStorage.getItem("second-brain:voice-v1"))).toBe("off");
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});
test("denied reconnect pauses without batch and next selection listens", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  await p.route("**/api/dictate/live-token", route => route.fulfill({ status: 429 }), { times: 1 });
  h.peers[0].ws.close({ code: 1011 });
  await expect(p.getByRole("button", { name: "Resume voice typing" })).toBeVisible();
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
  await p.keyboard.press("Escape");
  await area(p, 500, 330);
  await expect.poll(() => h.peers.length).toBe(2);
  await expect(p.getByRole("button", { name: /Listening ·/ })).toBeVisible();
});
test("native manual insertion during provisional words does not save speculation", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  interim(h.peers[0], "Unconfirmed");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Unconfirmed");
  await p.keyboard.insertText("Manual:");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Manual:");
  final(h.peers[0], "spoken words.");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Manual: spoken words.");
  await p.keyboard.press("Control+Enter");
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "Manual: spoken words." })]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});


test("physical typing into a visible native interim stays in the editor and click-away saves only manual text", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  interim(h.peers[0], "Speculative phrase");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Speculative phrase");
  await p.keyboard.type("Manual only");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Manual only");
  await expect(p.getByLabel("Type in selected area")).toBeFocused();
  interim(h.peers[0], "still speculative");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Manual only still speculative");
  await p.mouse.click(185, 105);
  await expect.poll(() => shapes(p)).toEqual([expect.objectContaining({ text: "Manual only" })]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});

test("disconnect after setup but before audio falls back exactly once", async ({ page: p }) => {
  const h = await setup(p);
  await begin(p);
  const peer = h.peers[0];
  expect(peer.audio).toBe(0);
  peer.ws.close({ code: 1011, reason: "Lost connection before speech" });
  await expect(p.getByText(/Using the original voice transcription/)).toBeVisible();
  await tone(p, true);
  await p.waitForTimeout(700);
  await tone(p, false);
  await expect.poll(() => h.count().batch, { timeout: 10000 }).toBe(1);
  expect(peer.audio).toBe(0);
  expect(h.count()).toEqual({ tokens: 1, batch: 1 });
});

test("unavailable token uses a single original transcription without a socket", async ({ page: p }) => {
  const h = await setup(p);
  let denied = 0;
  await p.route("**/api/dictate/live-token", async route => {
    denied++;
    await route.fulfill({ status: 429, json: { error: "Limit reached." } });
  });
  await begin(p);
  await tone(p, true);
  await p.waitForTimeout(700);
  await tone(p, false);
  await expect.poll(() => h.count().batch, { timeout: 10000 }).toBe(1);
  expect(denied).toBe(1);
  expect(h.peers).toHaveLength(0);
});

test("Stop keeps the latest words when a prior utterance acknowledges first", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "The first appointment is set");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("The first appointment is set");
  await tone(p, false);
  await expect.poll(() => peer.ends).toBe(1);
  const before = peer.audio;
  await tone(p, true);
  await expect.poll(() => peer.audio).toBeGreaterThan(before);
  interim(peer, "Bring the blue notebook");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("The first appointment is set Bring the blue notebook");
  await p.getByRole("button", { name: /Listening · Turn off voice typing/ }).click();
  await expect.poll(() => peer.ends).toBe(2);

  peer.ws.send(JSON.stringify({ serverContent: { generationComplete: true } }));
  final(peer, "The first appointment is set.");
  await expect.poll(async () => (await shapes(p)).map(({ text }) => text)).toEqual(["The first appointment is set."]);
  final(peer, "The first appointment is set."); // replay cannot finish or clear the current phrase
  final(peer, "The first appointment is set. Bring the blue notebook.");
  const expected = "The first appointment is set. Bring the blue notebook.";
  await expect.poll(async () => (await shapes(p)).map(({ text }) => text)).toEqual([expected]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
  await p.evaluate(() => window.paperboard.flush());
  await p.reload(); await p.waitForFunction(() => window.paperboard?.ready);
  expect((await shapes(p)).map(({ text }) => text)).toEqual([expected]);
});

test("Stop keeps the last live draft once when only an older final arrives", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "The first appointment is set");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("The first appointment is set");
  await tone(p, false);
  await expect.poll(() => peer.ends).toBe(1);
  const before = peer.audio;
  await tone(p, true);
  await expect.poll(() => peer.audio).toBeGreaterThan(before);
  interim(peer, "Bring the notebook");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("The first appointment is set Bring the notebook");
  await p.getByRole("button", { name: /Listening · Turn off voice typing/ }).click();
  await expect.poll(() => peer.ends).toBe(2);

  // A last interim can be arriving from Gemini while Stop is draining.
  interim(peer, "Bring the blue notebook");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("The first appointment is set Bring the blue notebook");
  final(peer, "The first appointment is set.");
  await expect.poll(async () => (await shapes(p)).map(({ text }) => text)).toEqual(["The first appointment is set."]);
  peer.ws.close({ code: 1000 });
  await expect.poll(async () => (await shapes(p)).map(({ text }) => text)).toEqual([
    "The first appointment is set. Bring the blue notebook",
  ]);
  await expect(p.getByText("Kept the last live words. Check them for accuracy.")).toBeVisible();
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});

test("Escape cancels a stopped connection before changing the target", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "Leave these words out");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Leave these words out");
  await p.getByRole("button", { name: /Listening · Turn off voice typing/ }).click();
  await expect.poll(() => peer.ends).toBe(1);
  await p.keyboard.press("Escape");
  await expect(p.getByLabel("Type in selected area")).toHaveCount(0);
  await area(p, 500, 330);
  await expect(p.getByLabel("Type in selected area")).toHaveValue("");
  expect(await shapes(p)).toEqual([]);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});

test("Stop keeps both pause-separated drafts without any Gemini final", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  const peer = h.peers[0];
  interim(peer, "First thought");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("First thought");
  await tone(p, false);
  await expect.poll(() => peer.ends).toBe(1);
  const before = peer.audio;
  await tone(p, true);
  await expect.poll(() => peer.audio).toBeGreaterThan(before);
  interim(peer, "Second thought");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("First thought Second thought");
  expect(await shapes(p)).toEqual([]);
  await p.getByRole("button", { name: /Listening · Turn off voice typing/ }).click();
  await expect.poll(() => peer.ends).toBe(2);
  peer.ws.close({ code: 1000 });
  await expect.poll(async () => (await shapes(p)).map(({ text }) => text)).toEqual(["First thought Second thought"]);
  await expect(p.getByText("Kept the last live words. Check them for accuracy.")).toBeVisible();
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});

test("speech during reconnect is forwarded once to the new stream", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  await tone(p, false);
  await expect.poll(() => h.peers[0].ends).toBe(1);
  h.peers[0].ws.close({ code: 1011 });
  await expect(p.getByRole("button", { name: /Reconnecting ·/ })).toBeVisible();
  await tone(p, true); await p.waitForTimeout(240); await tone(p, false);
  await expect.poll(() => h.peers[1]?.audio ?? 0).toBeGreaterThan(1);
  await expect.poll(() => h.peers[1]?.ends).toBe(1);
  expect(h.count()).toEqual({ tokens: 2, batch: 0 });
});

test("renewal drains older finals and accepts speech during handoff", async ({ page: p }) => {
  const h = await setup(p); await begin(p); await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  await tone(p, false);
  h.peers[0].ws.send(JSON.stringify({ goAway: {} }));
  await expect(p.getByRole("button", { name: /Reconnecting ·/ })).toBeVisible();
  final(h.peers[0], "First.");
  await tone(p, true); await p.waitForTimeout(300); await tone(p, false);
  await expect.poll(() => h.peers[1]?.audio ?? 0, { timeout: 8000 }).toBeGreaterThan(0);
  final(h.peers[1], "Second.");
  await expect.poll(async () => (await shapes(p)).map(x => x.text)).toEqual(["First. Second."]);
  expect(h.count()).toEqual({ tokens: 2, batch: 0 });
});
 
test("speech during a slow token request reaches the first connection", async ({ page: p }) => {
  const h = await setup(p);
  let ready!: () => void;
  const gate = new Promise<void>(resolve => { ready = resolve; });
  await p.route("**/api/dictate/live-token", async route => {
    await gate;
    await route.fallback();
  });
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  await area(p);
  await p.getByRole("button", { name: "Enable mic" }).click();
  await p.waitForFunction(() => !!(window as Harness).voiceTone);
  await tone(p, true);
  await p.waitForTimeout(420);
  await tone(p, false);
  expect(h.peers.length).toBe(0);
  ready();
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(2);
  await expect.poll(() => h.peers[0]?.ends).toBe(1);
  expect(h.count()).toEqual({ tokens: 1, batch: 0 });
});

test("format only confirmed speech and do not send pre-existing note text", async ({ page: p }) => {
  const h = await setup(p);
  const requests: string[] = [];
  await p.route("**/api/dictate/format", async route => {
    requests.push(route.request().postData() ?? "");
    await route.fulfill({ json: { text: "Hello, world!" } });
  });
  await begin(p);
  await p.keyboard.insertText("Private:");
  await tone(p, true);
  await expect.poll(() => h.peers[0]?.audio ?? 0).toBeGreaterThan(0);
  interim(h.peers[0], "hello world");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Private: hello world");
  expect(requests).toEqual([]);
  await tone(p, false);
  final(h.peers[0], "hello world");
  await expect(p.getByLabel("Type in selected area")).toHaveValue("Private: Hello, world!");
  expect(requests).toEqual(["hello world"]);
});

test("voice activity restarts the 30 second silence timer and preserves final text",async({page:p})=>{
  await p.clock.install();
  const h=await setup(p);await begin(p);
  await p.clock.fastForward(16000);
  await tone(p,true);
  await expect.poll(()=>h.peers[0]?.audio??0).toBeGreaterThan(3);
  await tone(p,false);
  await p.waitForTimeout(400);
  final(h.peers[0],"Keep this sentence.");
  await expect.poll(()=>shapes(p)).toEqual([expect.objectContaining({text:"Keep this sentence."})]);
  await p.clock.fastForward(16000);
  await expect(p.getByLabel("Listening · Turn off voice typing")).toBeVisible();
  await p.clock.fastForward(15000);
  await expect(p.getByLabel("Resume voice typing")).toBeVisible();
  expect((await shapes(p))[0].text).toBe("Keep this sentence.");
  expect(h.count()).toEqual({tokens:1,batch:0});
});
