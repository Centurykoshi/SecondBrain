import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { settings } from "../../src/editor/model";
import { chrome } from "../../src/editor/appearance";

test("legacy board font key embeds Centuries Handwriting", () => {
  const css = readFileSync(new URL("../../src/app/ink.css", import.meta.url), "utf8");
  expect(css).toContain("font-family:'Koshi Ink'");
  const base64 = css.match(/data:font\/ttf;base64,([A-Za-z0-9+/=]+)/)?.[1];
  expect(base64).toBeTruthy();
  const bytes = Buffer.from(base64!, "base64");
  expect(bytes.length).toBe(24308);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe("6067ebf0ea0122da5ef45d34f39b07d331f234055e783068a8d0bded43e36955");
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
