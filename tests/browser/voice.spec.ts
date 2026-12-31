import { test, expect } from "@playwright/test";

test("voice adds text in a blank selection, notes, and independent image captions", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const ctx = new AudioContext();
        await ctx.resume();
        const stream = ctx.createMediaStreamDestination();
        const osc = ctx.createOscillator();
        osc.connect(stream);
        osc.start(ctx.currentTime + 0.45);
        osc.stop(ctx.currentTime + 0.93);
        return stream.stream;
      },
    });
  });
  const phrases = [
    "A bright afternoon.",
    "Draw the petals.",
    "Warm petals, cool shadows.",
  ];
  const samples: number[] = [];
  await p.route("**/api/dictate", async (route) => {
    const bytes = route.request().postDataBuffer()!;
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    samples.push(bytes.length);
    await route.fulfill({ json: { text: phrases.shift() } });
  });
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.mouse.move(310, 220);
  await p.mouse.down();
  await p.mouse.move(640, 440, { steps: 5 });
  await p.mouse.up();
  await p.getByRole("button", { name: "Enable mic" }).click();
  const area = p.getByLabel("Type in selected area");
  await expect(area).toHaveCSS("opacity", "1");
  await expect
    .poll(() => p.evaluate(() => window.paperboard.shapes[0]?.text), {
      timeout: 7000,
    })
    .toBe("A bright afternoon.");
  await expect(area).toHaveCount(0);
  await p.mouse.click(215, 160);
  await p.getByRole("button", { name: "note", exact: true }).click();
  await p.mouse.click(800, 460);
  await expect(p.getByLabel("Edit text", { exact: true })).toHaveValue(
    "Draw the petals.",
    { timeout: 7000 },
  );
  await p.mouse.click(185, 110);
  await p.locator("input[multiple]").setInputFiles("tests/fixtures/flower.jpg");
  await p.getByRole("button", {name:"Start dictation here"}).click();
  await expect
    .poll(
      () =>
        p.evaluate(() => window.paperboard.shapes.find((s) => s.caption)?.text),
      { timeout: 8000 },
    )
    .toBe("Warm petals, cool shadows.");
  await p.getByRole("button", { name: /Listening · Turn off/ }).click();
  await expect(
    p.getByRole("button", { name: "Enable voice typing" }),
  ).toBeVisible();
  expect(samples).toHaveLength(3);
  await p.evaluate(() => window.paperboard.flush());
  await p.reload();
  await p.waitForFunction(() => window.paperboard?.ready);
  expect(
    await p.evaluate(() => window.paperboard.shapes.map((s) => s.kind)),
  ).toEqual(["text", "note", "image", "text"]);
  await expect(
    p.getByRole("button", { name: "Enable voice typing" }),
  ).toBeVisible();
});

test("dragging just outside the painted note keeps a blank dictation target", async ({
  page: p,
}) => {
  await p.goto("/?profile");
  await p.waitForFunction(() => window.paperboard?.ready);
  await p.getByRole("button", { name: "note", exact: true }).click();
  await p.mouse.click(400, 350);
  await p.getByLabel("Edit text", { exact: true }).fill("Reference");
  await p.mouse.click(180, 100);
  await p.mouse.move(525, 300);
  await p.mouse.down();
  await p.mouse.move(800, 460, { steps: 6 });
  await p.mouse.up();
  await expect(p.getByLabel("Type in selected area")).toBeFocused({
    timeout: 1200,
  });
  await p.keyboard.press("Escape");
  expect(await p.evaluate(() => window.paperboard.shapes.length)).toBe(1);
});
