import { test, expect } from "vitest";
import { binderBounds } from "../../src/editor/clip";
import { absolute, bounds, hit } from "../../src/editor/geometry";
import { defaults, natural, shape } from "../../src/editor/model";
import {
  chord,
  commands,
  keysFor,
  readBindings,
  resolve,
  reserved,
} from "../../src/editor/shortcuts";

test("the binder sits on the page, includes the loop in hit tests and exports at every scale", () => {
  for (const [w, h] of [
    [480, 640],
    [850, 330],
    [300, 300],
  ]) {
    for (const place of ["Left", "Center", "Right"] as const) {
      for (const size of [0.4, 1, 2, 3]) {
        const photo = { ...natural, place, size };
        const r = binderBounds(w, h, photo);
        expect(r.mid - r.width / 2).toBeGreaterThanOrEqual(0);
        expect(r.mid + r.width / 2).toBeLessThanOrEqual(w);
        if (place === "Center") expect(r.mid).toBe(w / 2);
        for (const rotation of [0, 1.3, Math.PI]) {
          const item = {
            ...shape("image", { x: 41, y: -50, w, h }, defaults),
            rotation,
            photo,
            flipX: true,
          };
          const grip = absolute(item, r.mid, r.top + 1);
          expect(hit(item, grip, 0)).toBe(true);
          expect(
            hit(item, absolute(item, r.mid + r.width * 0.43, r.top + 1), 0),
          ).toBe(false);
          const box = bounds(item, true);
          expect(grip.x).toBeGreaterThan(box.x);
          expect(grip.y).toBeGreaterThan(box.y);
          expect(grip.x).toBeLessThan(box.x + box.w);
          expect(grip.y).toBeLessThan(box.y + box.h);
        }
      }
    }
  }
});

test("keyboard defaults are unambiguous including alternate keys", () => {
  const all = commands.flatMap(([id]) => keysFor({}, id));
  expect(new Set(all).size).toBe(all.length);
  expect(resolve({}, "Mod+Y")?.[0]).toBe("redo");
  expect(resolve({ redo: "B" }, "Mod+Y")).toBeUndefined();
  expect(resolve({ redo: "B" }, "B")?.[0]).toBe("redo");
  expect(resolve({ draw: "" }, "D")).toBeUndefined();
  expect(reserved("Mod+C")).toMatch(/clipboard/);
});
test("normalizes modifier keys, shifted number keys and question mark", () => {
  const event = {
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: true,
    key: "!",
    code: "Digit1",
  };
  expect(chord(event)).toBe("Shift+1");
  expect(chord({ ...event, key: "?", code: "Slash" })).toBe("Shift+/");
  expect(chord({ ...event, key: "z", code: "KeyZ", metaKey: true })).toBe(
    "Mod+Shift+Z",
  );
  expect(chord({ ...event, key: "z", code: "KeyZ", ctrlKey: true })).toBe(
    "Mod+Shift+Z",
  );
});
test("malformed shortcuts and clipboard assignments are ignored", () => {
  expect(readBindings("{")).toEqual({});
  expect(
    readBindings(
      JSON.stringify({
        missing: "B",
        undo: "Mod+C",
        redo: false,
        draw: "fake",
      }),
    ),
  ).toEqual({});
  expect(readBindings(JSON.stringify({ draw: "E", eraser: "" }))).toEqual({
    draw: "E",
    eraser: "",
  });
});
