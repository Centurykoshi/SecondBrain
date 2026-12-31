import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { settings } from "../../src/editor/model";
import { chrome } from "../../src/editor/appearance";

test("same Koshi Ink family embeds exact recovered Monoline TTF", () => {
  const css = readFileSync(new URL("../../src/app/ink.css", import.meta.url), "utf8");
  expect(css).toContain("font-family:'Koshi Ink'");
  const base64 = css.match(/data:font\/ttf;base64,([A-Za-z0-9+/=]+)/)?.[1];
  expect(base64).toBeTruthy();
  const bytes = Buffer.from(base64!, "base64");
  expect(bytes.length).toBe(18964);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe("4681303939be4b2ae9e6c1db571c1bb49c5e2d00c493c6dc79e04351b7f49e86");
});
test("monoline menu contrast is opt-in and alternate fonts retain unchanged chrome", () => {
  const p = settings();
  expect(p.style.font).toBe("Koshi Ink");
  expect(p.fontInMenus).not.toBe(true);
  const unchanged = chrome(p, false);
  const active = chrome({...p, writingFont:"Koshi Ink", fontInMenus:true}, false);
  const other = chrome({...p, writingFont:"Georgia", fontInMenus:true}, false);
  expect(active["--muted"]).not.toBe(unchanged["--muted"]);
  expect(other["--muted"]).toBe(unchanged["--muted"]);
});
