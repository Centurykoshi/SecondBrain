// Run with node scripts/check-sync.mjs https://secondbraindump.vercel.app
// Requires Playwright Chromium. Creates one disposable account on the target.
// No credentials, screenshots or traces are written to disk.
import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const target = new URL(process.argv[2]);
assert(target.protocol === "https:" || target.hostname === "localhost");
const email = "sbqa-" + randomUUID() + "@example.com";
const password = randomUUID() + "Qa!";
const title = "Offline " + randomUUID().slice(0, 8);
const browser = await chromium.launch();
const button = (p, name) => p.getByRole("button", { name, exact: true });
const wait = { timeout: 45000 };

async function sidebar(p) {
  if (!(await button(p, "Settings").isVisible()))
    await button(p, "Toggle sidebar").click();
}
async function login(p, create) {
  await p.goto(target.origin);
  await sidebar(p);
  await button(p, "Sign in").click();
  const dialog = p.getByRole("dialog");
  if (create) await button(dialog, "Create account").click();
  await dialog.locator('[name="email"]').fill(email);
  await dialog.locator('[name="password"]').fill(password);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  const navigation = p.waitForEvent("domcontentloaded", wait);
  await button(dialog, create ? "Create account" : "Sign in").click();
  await navigation;
  await expect(p.getByText(create ? "Untitled" : title, { exact: true }).first()).toBeVisible(wait);
  await sidebar(p);
  await expect(button(p, "Account and sync")).toContainText(email, wait);
}
async function logout(p) {
  await button(p, "Account and sync").click();
  const navigation = p.waitForEvent("domcontentloaded", wait);
  await button(p, "Sign out").click();
  await navigation;
  await expect(p.getByText(title, { exact: true })).toHaveCount(0, wait);
  await sidebar(p);
  await expect(button(p, "Sign in")).toBeVisible(wait);
}
const part = method => r => r.request().method() === method &&
  new URL(r.url()).pathname === "/api/sync" && new URL(r.url()).searchParams.has("part") && r.ok();

try {
  const a = await browser.newPage();
  await login(a, true);
  await expect(button(a, "Account and sync")).toContainText("Synced", wait);
  await a.context().setOffline(true);
  await button(a, "Rename board").click();
  const input = a.getByRole("textbox", { name: "Board name" });
  await input.fill(title);
  await input.press("Enter");
  const chooser = a.waitForEvent("filechooser");
  await button(a, "image").click();
  await (await chooser).setFiles({
    name: "pixel.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  });
  await expect(button(a, "Account and sync")).toContainText("Sync paused", wait);
  const upload = a.waitForResponse(part("PUT"), wait);
  await a.context().setOffline(false);
  const sent = await upload;
  await expect(button(a, "Account and sync")).toContainText("Synced", wait);
  await logout(a);
  // browser.newPage creates a fresh context without A's cookies or IndexedDB.
  const b = await browser.newPage();
  const download = b.waitForResponse(r => part("GET")(r) && new URL(r.url()).searchParams.get("part") === new URL(sent.url()).searchParams.get("part"), wait);
  await login(b, false);
  const received = await download;
  assert.equal(new URL(received.url()).searchParams.get("part"), new URL(sent.url()).searchParams.get("part"));
  assert.deepEqual(await received.body(), sent.request().postDataBuffer());
  await logout(b);
  console.log("Offline recovery, fresh-context board and image download, and logout passed.");
} finally {
  await browser.close();
}
