import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { importOnLogin, recordLogin } from "../../src/storage/devicePapers";
import type { Local } from "../../src/storage/local";

const readGuest = vi.hoisted(() => vi.fn());
vi.mock("../../src/storage/local", () => ({
  Local: class {
    db = Promise.resolve({ get: async () => undefined, close() {} });
    journal = readGuest;
  },
}));
const account = {
  owner: "first",
  db: Promise.resolve({ get: async () => undefined }),
} as unknown as Local;
const callback = "https://example.org/?signedIn=google";
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("location", { href: callback });
  readGuest.mockReset().mockRejectedValue(Error("storage unavailable"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("requires a login from this tab even on the callback URL", async () => {
  expect(await importOnLogin(account)).toBe(0);
  expect(readGuest).not.toHaveBeenCalled();
});
it("ties email sign-in to the authenticated account", async () => {
  recordLogin("other");
  expect(await importOnLogin(account)).toBe(0);
  expect(readGuest).not.toHaveBeenCalled();
  recordLogin("first");
  await expect(importOnLogin(account)).rejects.toThrow("storage unavailable");
});
it("does not import after a canceled or expired Google sign-in", async () => {
  recordLogin();
  location.href = "https://example.org/?authError=google";
  expect(await importOnLogin(account)).toBe(0);
  vi.useFakeTimers();
  recordLogin();
  location.href = callback;
  vi.setSystemTime(Date.now() + 31 * 60000);
  expect(await importOnLogin(account)).toBe(0);
  expect(readGuest).not.toHaveBeenCalled();
});
it("binds a failed Google import to the same account for retry", async () => {
  recordLogin();
  await expect(importOnLogin(account)).rejects.toThrow("storage unavailable");
  location.href = "https://example.org/";
  await expect(importOnLogin(account)).rejects.toThrow("storage unavailable");
  expect(await importOnLogin({ ...account, owner: "other" } as Local)).toBe(0);
  expect(readGuest).toHaveBeenCalledTimes(2);
});
