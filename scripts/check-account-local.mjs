// Local-only account smoke. Build first, then CHROMIUM_PATH=... node scripts/check-account-local.mjs.
// Uses a fresh in-memory PGlite socket, fake credentials, local Next runtime,
// and a synthetic intercepted OAuth provider response. No production access.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";

const host = "127.0.0.1",
  dbPort = 3196;
const db = await PGlite.create();
const socket = new PGLiteSocketServer({
  db,
  host,
  port: dbPort,
  maxConnections: 5,
});
await db.exec(await readFile("db/schema.sql", "utf8"));
await socket.start();
await mkdir("evidence", { recursive: true });
const syntheticSecret = randomUUID() + randomUUID();
const email = "local-qa-" + randomUUID() + "@example.invalid";
const password = randomUUID() + "qa!";
const guestTitle = "Guest-only test " + randomUUID().slice(0, 8);
const cloudTitle = "Private cloud test " + randomUUID().slice(0, 8);
let browser, child;
const button = (p, name) => p.getByRole("button", { name, exact: true });
const slow = { timeout: 45000 };
const provider = "https://accounts.google.com";

async function start(port, google) {
  const base = "http://" + host + ":" + port;
  // Explicitly override **all** account/media connection settings. Even a
  // local developer's inherited production env cannot reach real storage.
  child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-p",
      String(port),
      "-H",
      host,
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL:
          "postgresql://postgres:postgres@" + host + ":" + dbPort + "/postgres",
        BETTER_AUTH_URL: base,
        BETTER_AUTH_SECRET: syntheticSecret,
        GOOGLE_CLIENT_ID: google
          ? "1234567890-local-test.apps.googleusercontent.com"
          : "",
        GOOGLE_CLIENT_SECRET: google
          ? "synthetic-not-a-real-client-secret"
          : "",
        R2_ACCOUNT_ID: "",
        R2_BUCKET: "",
        R2_ACCESS_KEY_ID: "",
        R2_SECRET_ACCESS_KEY: "",
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  // Do not emit framework auth debug logs or tokens. Failed startup is
  // identified by response status, exit code and bounded wait.
  child.stderr.resume();
  for (let tries = 0; tries < 100; tries++) {
    const r = await fetch(base).catch(() => null);
    if (r?.ok) return base;
    if (child.exitCode !== null)
      throw Error("Local Next server exited: " + child.exitCode);
    await wait(250);
  }
  throw Error("Local Next server did not begin serving.");
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  await exited;
  child = undefined;
}
async function newContext(base, viewport = { width: 1180, height: 820 }) {
  const phone = viewport.width < 500;
  const context = await browser.newContext({
    viewport,
    isMobile: phone,
    hasTouch: phone,
  });
  // All non-loopback page requests are blocked; Google is intercepted in
  // the specific OAuth test. No real account requests leave this browser.
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    return route.abort();
  });
  return context;
}
async function sidebar(page) {
  if (!(await button(page, "Settings").isVisible()))
    await button(page, "Toggle sidebar").click();
}
async function rename(page, title) {
  await button(page, "Rename board").click();
  const field = page.getByRole("textbox", { name: "Board name" });
  await field.fill(title);
  await field.press("Enter");
  await expect(button(page, "Rename board")).toContainText(title, slow);
}
async function openAccount(page, signedIn = false) {
  await sidebar(page);
  await button(page, signedIn ? "Account and sync" : "Sign in").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible(slow);
  return dialog;
}
async function checkFormLayout(dialog) {
  const geometry = await dialog.evaluate((node) => {
    const field = (name) => node.querySelector('[name="' + name + '"]');
    const email = field("email").getBoundingClientRect();
    const password = field("password").getBoundingClientRect();
    const checkbox = field("copy").getBoundingClientRect();
    const copyText = field("copy")
      .closest("label")
      .querySelector("span")
      .getBoundingClientRect();
    return {
      x: Math.abs(email.left - password.left),
      width: Math.abs(email.width - password.width),
      gap: copyText.left - checkbox.right,
    };
  });
  assert(
    geometry.x <= 1 && geometry.width <= 1,
    "Email and password fields must align: " + JSON.stringify(geometry),
  );
  assert(
    geometry.gap >= 0 && geometry.gap <= 16,
    "Copy checkbox text must stay next to the control: " +
      JSON.stringify(geometry),
  );
}
async function login(page, dialog, create = false) {
  await dialog.locator('[name="email"]').fill(email);
  await dialog.locator('[name="password"]').fill(password);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  const navigation = page.waitForEvent("domcontentloaded", slow);
  await button(dialog, create ? "Create account" : "Sign in").click();
  await navigation;
  await sidebar(page);
  await expect(button(page, "Account and sync")).toContainText(email, slow);
}
async function logout(page) {
  const dialog = await openAccount(page, true);
  const navigation = page.waitForEvent("domcontentloaded", slow);
  await button(dialog, "Sign out").click();
  await navigation;
  await sidebar(page);
  await expect(button(page, "Sign in")).toBeVisible(slow);
}
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox"],
  });
  let base = await start(3197, false);
  const context = await newContext(base);
  const page = await context.newPage();
  await page.goto(base);
  await expect(button(page, "Rename board")).toBeVisible(slow);
  await rename(page, guestTitle);
  let dialog = await openAccount(page);
  const emailField = dialog.locator('[name="email"]'),
    pass = dialog.locator('[name="password"]');
  await expect(emailField).toBeFocused();
  await expect(button(dialog, "Continue with Google")).toBeDisabled();
  await expect(
    dialog.getByText("Google sign-in is not set up yet."),
  ).toBeVisible();
  await checkFormLayout(dialog);
  await page.screenshot({ path: "evidence/account-sign-in-desktop.png" });
  await pass.fill(password);
  await button(dialog, "Show password").click();
  await expect(pass).toHaveAttribute("type", "text");
  await button(dialog, "Hide password").click();
  await expect(pass).toHaveAttribute("type", "password");
  await emailField.fill(email);
  await button(dialog, "Create account").click();
  await expect(dialog.getByRole("heading")).toHaveText("Create an account");
  await expect(emailField).toHaveValue(email);
  await expect(pass).toHaveValue("");
  await expect(pass).toHaveAttribute("autocomplete", "new-password");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button(page, "Sign in")).toBeFocused();
  dialog = await openAccount(page);
  await button(dialog, "Create account").click();
  await login(page, dialog, true);
  await expect(page.getByText(guestTitle, { exact: true })).toHaveCount(
    0,
    slow,
  );
  await rename(page, cloudTitle);
  await expect(button(page, "Account and sync")).toContainText("Synced", slow);
  // This is a synthetic local account ID; check workspace header isolation.
  const owners = await db.query('select id from "user" where email=$1', [
    email,
  ]);
  const owner = owners.rows[0].id;
  assert.equal(
    (
      await page.request.get(base + "/api/sync", {
        headers: { "x-workspace": "another-local-account" },
      })
    ).status(),
    401,
  );
  assert.equal(
    (
      await page.request.get(base + "/api/sync", {
        headers: { "x-workspace": owner },
      })
    ).status(),
    200,
  );
  dialog = await openAccount(page, true);
  await expect(dialog.getByText(email, { exact: true })).toBeVisible();
  await button(dialog, "Sync now").click();
  await expect(button(dialog, "Sync now")).toBeEnabled(slow);
  await button(dialog, "Close account").click();
  await logout(page);
  await expect(button(page, "Rename board")).toContainText(guestTitle, slow);
  await expect(page.getByText(cloudTitle, { exact: true })).toHaveCount(0);
  dialog = await openAccount(page);
  await dialog.locator('[name="email"]').fill(email);
  await dialog.locator('[name="password"]').fill("wrong-local-password");
  await button(dialog, "Sign in").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Email or password did not match.",
    slow,
  );
  await login(page, dialog);
  await expect(button(page, "Rename board")).toContainText(cloudTitle, slow);
  await logout(page);
  await expect(button(page, "Rename board")).toContainText(guestTitle, slow);
  assert.equal(
    (
      await page.request.post(base + "/api/auth/sign-in/social", {
        headers: { origin: base },
        data: { provider: "google" },
      })
    ).status(),
    404,
  );
  assert.equal(
    (await page.request.get(base + "/api/auth/callback/google")).status(),
    404,
  );
  assert.equal(
    (
      await page.request.post(base + "/api/auth/sign-in/email", {
        headers: { origin: "https://foreign.invalid" },
        data: { email, password },
      })
    ).status(),
    403,
  );
  console.log(
    "Real local email signup, signin, logout, wrong password, sync and guest/account boundaries passed.",
  );
  await context.close();

  const mobile = await newContext(base, { width: 390, height: 844 });
  const phone = await mobile.newPage();
  await phone.goto(base);
  await expect(button(phone, "Rename board")).toBeVisible(slow);
  const mobileDialog = await openAccount(phone);
  await button(mobileDialog, "Create account").click();
  const bounds = await mobileDialog.boundingBox();
  assert(bounds.width <= 390 && bounds.height <= 844);
  await expect(
    mobileDialog.getByText("Use at least 10 characters."),
  ).toBeVisible();
  await checkFormLayout(mobileDialog);
  await phone.screenshot({ path: "evidence/account-create-mobile.png" });
  await button(mobileDialog, "Continue without an account").tap();
  await expect(mobileDialog).toBeHidden();
  await mobile.close();
  await stop();

  // New runtime with deliberately fake Google credentials. The tested flow
  // obtains its authorize URL from the real local Better Auth endpoint; the
  // external navigation itself is intercepted without contacting Google.
  base = await start(3198, true);
  const googleContext = await newContext(base);
  let external;
  await googleContext.route(provider + "/**", async (route) => {
    external = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<title>Synthetic OAuth provider</title><p>Intercepted locally; no Google request.</p>",
    });
  });
  const g = await googleContext.newPage();
  await g.goto(base);
  await expect(button(g, "Rename board")).toBeVisible(slow);
  await rename(g, "Google guest remains local");
  const googleDialog = await openAccount(g);
  await expect(button(googleDialog, "Continue with Google")).toBeEnabled();
  await checkFormLayout(googleDialog);
  await g.screenshot({
    path: "evidence/account-google-configured-synthetic.png",
  });
  const headers = { origin: base };
  assert.equal(
    (
      await g.request.post(base + "/api/auth/sign-in/social", {
        headers: { origin: "https://foreign.invalid" },
        data: { provider: "google" },
      })
    ).status(),
    403,
  );
  assert.equal(
    (
      await g.request.post(base + "/api/auth/sign-in/social", {
        headers,
        data: { provider: "other" },
      })
    ).status(),
    400,
  );
  assert.equal(
    (
      await g.request.post(base + "/api/auth/sign-in/social", {
        headers,
        data: { provider: "google", callbackURL: "https://foreign.invalid" },
      })
    ).status(),
    400,
  );
  assert.equal(
    (await g.request.get(base + "/api/auth/callback/not-google")).status(),
    404,
  );
  await Promise.all([
    g.waitForURL(provider + "/**", slow),
    button(googleDialog, "Continue with Google").click(),
  ]);
  assert.equal(external.origin, provider);
  assert.equal(external.pathname, "/o/oauth2/v2/auth");
  assert.equal(
    external.searchParams.get("redirect_uri"),
    base + "/api/auth/callback/google",
  );
  assert(external.searchParams.get("state"));
  assert(external.searchParams.get("code_challenge"));
  assert.equal(external.searchParams.get("code_challenge_method"), "S256");
  const callback = new URL(base + "/api/auth/callback/google");
  callback.searchParams.set("error", "access_denied");
  callback.searchParams.set("state", external.searchParams.get("state"));
  await g.goto(callback.href);
  const returned = g.getByRole("dialog");
  await expect(returned.getByRole("alert")).toContainText(
    "Google sign-in was not completed.",
    slow,
  );
  await expect(g).toHaveURL(base + "/", slow);
  await button(returned, "Continue without an account").click();
  await expect(button(g, "Rename board")).toContainText(
    "Google guest remains local",
    slow,
  );
  assert.equal(
    (
      await g.request.get(base + "/api/sync", {
        headers: { "x-workspace": owner },
      })
    ).status(),
    401,
  );
  const wrong = await g.request.post(base + "/api/auth/sign-in/email", {
    headers,
    data: { email, password: "incorrect-local-password" },
    maxRedirects: 0,
  });
  assert.equal(wrong.status(), 401);
  const signed = await g.request.post(base + "/api/auth/sign-in/email", {
    headers,
    data: { email, password },
  });
  assert.equal(signed.status(), 200);
  const alreadySignedIn = await g.request.post(
    base + "/api/auth/sign-in/social",
    {
      headers,
      data: { provider: "google" },
    },
  );
  assert.equal(alreadySignedIn.status(), 409);
  assert.equal(
    (
      await g.request.post(base + "/api/auth/sign-out", { headers, data: {} })
    ).status(),
    200,
  );
  const users = await db.query('select count(*)::int as count from "user"');
  assert.equal(users.rows[0].count, 1);
  console.log(
    "Local Google readiness: exact origin/provider, fixed authorize redirect, real PKCE/state, safe synthetic canceled callback, no Google account or request.",
  );
  await googleContext.close();
} finally {
  await browser?.close();
  await stop();
  await socket.stop();
  await db.close();
}
