import { expect, test, vi } from "vitest";
import { quickCapture, fromClipboard } from "../../src/features/trailCapture";
import { View } from "../../src/editor/View";
import { defaults, shape, type TrailItem } from "../../src/editor/model";
const fake = (name: string, type = "image/png") =>
  new File(["bytes"], name, { type });
test("file or clipboard image wins over duplicate text/HTML, mixed unsupported items are reported", () => {
  const r = quickCapture({
    files: [fake("color study.png"), fake("unsupported.svg", "image/svg+xml")],
    text: "https://example.com/a",
    uris: "https://example.com/a",
    html: '<img src="https://example.com/a">',
  });
  expect(r.entries.length).toBe(1);
  expect(r.entries[0].input).toEqual({
    kind: "image",
    title: "color study",
    note: "",
    source: undefined,
  });
  expect(r.warning).toContain("skipped");
  expect(
    quickCapture({ files: [fake("generic.jpg", "application/octet-stream")] })
      .entries[0].file?.type,
  ).toBe("image/jpeg");
  expect(() =>
    quickCapture({
      files: Array.from({ length: 9 }, (_, i) => fake(i + ".png")),
    }),
  ).toThrow("eight");
  expect(() =>
    quickCapture({ files: [fake("unsafe.svg", "image/svg+xml")] }),
  ).toThrow("JPEG");
});
test("quick text and canonical single or multi links, raw controls and unsafe URL schemes rejected", () => {
  expect(
    quickCapture({ files: [], text: "First idea\nSecond line" }).entries[0]
      .input,
  ).toEqual({ kind: "note", title: "First idea", note: "Second line" });
  expect(
    quickCapture({ files: [], text: " HTTPS://EXAMPLE.com/photo " }).entries[0]
      .input,
  ).toMatchObject({ kind: "link", source: "https://example.com/photo" });
  for (const text of [
    "https://example.com/\r",
    "https://user:secret@example.com",
    "javascript:alert(1)",
    "file:///secret",
    "blob:https://example.com/test",
  ])
    expect(() => quickCapture({ files: [], text })).toThrow();
  expect(
    quickCapture({
      files: [],
      uris: "#comment\r\nhttps://example.com/a\r\nhttps://example.com/b\r\nhttps://example.com/a",
    }).entries,
  ).toHaveLength(2);
  expect(() => quickCapture({ files: [], text: "x".repeat(4001) })).toThrow(
    "4,000",
  );
});
test("browser-dropped URL or inert HTML image fallback never claims fetched bytes; data image is local file", async () => {
  const remote = quickCapture({
    files: [],
    html: '<img src="https://example.com/art.png"><iframe src="https://evil.example"></iframe>',
  });
  expect(remote.entries[0].input).toMatchObject({
    kind: "link",
    source: "https://example.com/art.png",
  });
  expect(remote.entries[0].file).toBeUndefined();
  expect(remote.warning).toContain("address saved");
  const data = quickCapture({
    files: [],
    html: '<img src="data:image/png;base64,YWJj">',
  }).entries[0];
  expect(data.input.kind).toBe("image");
  expect(await data.file!.text()).toBe("abc");
  expect(() =>
    quickCapture({
      files: [],
      html: '<img src="data:image/svg+xml;base64,YWJj">',
    }),
  ).toThrow();
  expect(() =>
    quickCapture({
      files: [],
      html: '<img src="https://user:secret@example.com">',
    }),
  ).toThrow();
});
test("editing optional reference data is undoable without replacing user-edited placed note", () => {
  const e = new View();
  e.ready = true;
  e.repo = { volatile: false } as unknown as View["repo"];
  vi.spyOn(e, "schedule").mockImplementation(() => {});
  const r: TrailItem = {
    id: "capture",
    kind: "note",
    title: "Initial",
    note: "",
    created: 1,
  };
  const row = shape("note", { x: 10, y: 20, w: 100, h: 100 }, defaults);
  row.text = "The user's unrelated canvas edit.";
  row.reference = {
    id: r.id,
    title: r.title,
    note: r.note,
    created: r.created,
  };
  e.commitTrail([r], [row]);
  e.editTrail(r.id, {
    title: "",
    note: "Optional context",
    source: "https://example.com",
  });
  expect(e.trail[0]).toMatchObject({
    title: "Initial",
    note: "Optional context",
    source: "https://example.com/",
  });
  expect(e.shapes[0].text).toBe(row.text);
  expect(e.shapes[0].reference?.note).toBe("Optional context");
  e.undo();
  expect(e.trail[0].note).toBe("");
  expect(e.shapes[0].text).toBe(row.text);
  e.undo(true);
  expect(e.trail[0].note).toBe("Optional context");
});

test("explicit clipboard permission denial tells the user to use normal paste", async () => {
  vi.stubGlobal("navigator", {
    clipboard: {
      read: vi.fn(async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      }),
    },
  });
  try {
    await expect(fromClipboard()).rejects.toThrow("Ctrl/Cmd+V");
  } finally {
    vi.unstubAllGlobals();
  }
});
