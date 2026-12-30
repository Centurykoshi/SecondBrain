import { test, expect } from "vitest";
import { tapeBounds } from "../../src/editor/clip";
import { absolute, bounds, hit } from "../../src/editor/geometry";
import { clips, defaults, natural, shape, shapeSchema } from "../../src/editor/model";
import {
  chord,
  commands,
  keysFor,
  readBindings,
  resolve,
  reserved,
} from "../../src/editor/shortcuts";

test("centered tape replaces legacy attachments, retains shape schema and respects hit/export bounds", () => {
  for (const [w, h] of [[480, 640], [850, 330], [300, 300], [850, 20]]) {
    for (const clip of clips) {
      for (const size of [0.4, 1, 2, 3]) {
        const photo = { ...natural, clip, place: "Left" as const, size };
        const r = tapeBounds(w, h, photo);
        expect(r.mid).toBe(w / 2);
        expect(r.mid - r.width / 2).toBeGreaterThanOrEqual(0);
        expect(r.mid + r.width / 2).toBeLessThanOrEqual(w);
        for (const rotation of [0, 1.3, Math.PI]) {
          const item = {
            ...shape("image", { x: 41, y: -50, w, h }, defaults),
            rotation,
            photo,
            asset: "legacy-image",
            flipX: true,
            flipY: true,
          };
          const dy = -r.height * 0.38;
          const grip = absolute(item, r.mid - dy * Math.sin(r.angle), r.y + dy * Math.cos(r.angle));
          if (clip !== "None") expect(hit(item, grip, 0)).toBe(true);
          expect(shapeSchema.parse(item).photo).toEqual(photo);
          const box = bounds(item, true);
          expect(grip.x).toBeGreaterThanOrEqual(box.x);
          expect(grip.y).toBeGreaterThanOrEqual(box.y);
          expect(grip.x).toBeLessThanOrEqual(box.x + box.w);
          expect(grip.y).toBeLessThanOrEqual(box.y + box.h);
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
