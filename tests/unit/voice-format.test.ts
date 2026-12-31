import { expect, test, vi } from "vitest";
import { checkedFormat } from "../../src/server/dictation-format";
import { wordReveal } from "../../src/features/wordReveal";

test("formatting preserves names, code, numbers, language and negation", () => {
  expect(checkedFormat("hello नमस्ते", "Hello, नमस्ते!")).toBe("Hello, नमस्ते!");
  for (const [source, changed] of [
    ["do not send", "Do send."], ["3.14", "314"], ["File.ts", "file.TS"],
    ["क्या हुआ", "What happened?"], ["मैं ठीक हूँ", "मैं ठीक हू"], ["₹1,200", "₹1 200"],
    ["C++", "C"], ["open", "Here is the text. Open."],
  ]) expect(checkedFormat(source, changed)).toBe(source);
});

test("only appended words animate and stale frames stop after a correction", () => {
  const seen: string[] = [];
  let step: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { step = fn; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { step = undefined; });
  try {
    const view = wordReveal(text => { seen.push(text); return true; });
    view.update("Hello नमस्ते world");
    expect(seen).toEqual(["Hello"]);
    step?.(performance.now() + 40);
    expect(seen.at(-1)).toBe("Hello नमस्ते");
    view.update("Hi there");
    expect(seen.at(-1)).toBe("Hi there");
    expect(step).toBeUndefined();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    view.update("Hi there again");
    expect(seen.at(-1)).toBe("Hi there again");
  } finally { vi.unstubAllGlobals(); }
});
