import { test, expect, vi } from "vitest";
import { Cache } from "../../src/features/cache";
test("evict least recent bitmap and close it", () => {
  const c = new Cache(
    { get: vi.fn(), remove: vi.fn(), save: vi.fn() },
    vi.fn(),
    vi.fn(),
    800,
  );
  const bitmap = () => ({ width: 10, height: 10, close: vi.fn() });
  const a = bitmap(),
    b = bitmap();
  c.put("a", a);
  c.put("b", b);
  c.use("a");
  c.put("c", bitmap());
  expect(b.close).toHaveBeenCalledOnce();
  expect(c.bytes).toBe(800);
  expect(c.evictions).toBe(1);
});

import { decodeOptions, resolutionFor } from "../../src/features/cache";
const bitmap = (width = 256, height = 192) => ({
  width,
  height,
  close: vi.fn(),
});
const idle = (c: Cache) =>
  vi.waitFor(() => {
    expect(c.running).toBe(0);
    expect(c.queue.size).toBe(0);
  });

test("display LOD retains high zoom, preserves aspect and never enlarges small sources", () => {
  expect([
    resolutionFor(200, true),
    resolutionFor(240),
    resolutionFor(400),
    resolutionFor(1100),
    resolutionFor(3000),
  ]).toEqual([64, 256, 768, 1600, 3200]);
  expect(decodeOptions(3200, 2400, 1600)).toEqual({
    resizeWidth: 1600,
    resizeQuality: "medium",
  });
  expect(decodeOptions(2400, 3200, 768)).toEqual({
    resizeHeight: 768,
    resizeQuality: "medium",
  });
  expect(decodeOptions(3200, 2400, 3200)).toEqual({});
  expect(decodeOptions(300, 200, 768)).toEqual({});
});

test("visible fallback stays pinned and optional upgrades cannot churn cache budget", () => {
  const render = vi.fn(),
    c = new Cache(
      { get: vi.fn(), save: vi.fn(), remove: vi.fn() },
      render,
      vi.fn(),
      1600,
    );
  const a = bitmap(10, 10),
    b = bitmap(10, 10),
    high = bitmap(15, 10),
    rejected = bitmap(15, 10);
  ["a:256", "a:768", "b:256", "b:768"].forEach((k) => c.desired.add(k));
  expect(c.put("a:256", a)).toBe(true);
  expect(c.put("b:256", b)).toBe(true);
  expect(c.put("a:768", high)).toBe(true);
  expect(c.put("b:768", rejected)).toBe(false);
  expect(rejected.close).toHaveBeenCalledOnce();
  expect(c.image("b", 500)).toBe(b);
  expect(c.queue.size).toBe(0);
  c.desired.add("c:256");
  expect(c.put("c:256", bitmap(10, 10))).toBe(true);
  expect(high.close).toHaveBeenCalledOnce();
  expect(a.close).not.toHaveBeenCalled();
  expect(b.close).not.toHaveBeenCalled();
  expect(c.bytes).toBe(1200);
  c.begin();
  c.image("b", 500);
  c.image("c", 200);
  c.finish();
  expect(render).toHaveBeenCalledOnce();
  c.image("b", 500);
  expect(c.queue.has("b:768")).toBe(true);
  c.close();
});

test("interactive decode sizes change without rewriting full/original assets", async () => {
  const file = new Blob(["full"]),
    thumb = new Blob(["thumb"]);
  const store = {
    get: vi.fn().mockResolvedValue({ w: 3200, h: 2400, file, thumb }),
    remove: vi.fn(),
    save: vi.fn(),
  };
  const decoder = vi.fn(async (input: Blob, opts?: ImageBitmapOptions) =>
    bitmap(
      input === thumb ? 256 : (opts?.resizeWidth ?? 3200),
      input === thumb ? 192 : (opts?.resizeWidth ?? 3200) * 0.75,
    ),
  );
  vi.stubGlobal("createImageBitmap", decoder);
  try {
    const c = new Cache(store, vi.fn(), vi.fn());
    c.image("img", 1100);
    c.pump();
    await idle(c);
    c.image("img", 1100);
    c.pump();
    await idle(c);
    expect(decoder.mock.calls).toEqual([
      [thumb, {}],
      [file, { resizeWidth: 1600, resizeQuality: "medium" }],
    ]);
    expect(c.entries.get("img:1600")?.width).toBe(1600);
    c.image("img", 2200);
    c.pump();
    await idle(c);
    expect(c.entries.get("img:3200")?.width).toBe(3200);
    expect(store.save).not.toHaveBeenCalled();
    c.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("failed optional resize maintains the valid fallback; dense unsupported resize uses stored thumbnail", async () => {
  const file = new Blob(["source"]),
    thumb = new Blob(["thumb"]),
    small = bitmap();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (input: Blob, opts?: ImageBitmapOptions) => {
      if (input === file || opts?.resizeWidth === 64)
        throw Error("unsupported");
      return small;
    }),
  );
  try {
    const store = {
        get: vi.fn().mockResolvedValue({ w: 3200, h: 2400, file, thumb }),
        save: vi.fn(),
        remove: vi.fn(),
      },
      warn = vi.fn(),
      c = new Cache(store, vi.fn(), warn);
    c.image("img", 1100);
    c.pump();
    await idle(c);
    c.image("img", 1100);
    c.pump();
    await idle(c);
    expect(c.image("img", 1100)).toBe(small);
    expect(c.missing.has("img")).toBe(false);
    expect(c.queue.size).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    c.close();
    const dense = new Cache(store, vi.fn(), warn);
    dense.image("img", 40, true);
    dense.pump();
    await idle(dense);
    expect(dense.image("img", 40, true)).toBe(small);
    expect(dense.missing.has("img")).toBe(false);
    dense.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("quality waits while interacting, thumbnails first, then two nearest jobs", async () => {
  const ids = ["far", "near", "middle"],
    order: string[] = [],
    full = new Map(ids.map((id) => [id, new Blob([id])])),
    thumb = new Blob(["thumb"]);
  let active = 0,
    peak = 0,
    thumbCount = 0;
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (input: Blob) => {
      if (input === thumb) thumbCount++;
      else {
        order.push(await input.text());
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
      }
      return input === thumb ? bitmap() : bitmap(768, 576);
    }),
  );
  try {
    const c = new Cache(
      {
        get: vi.fn(async (id: string) => ({
          id,
          version: 1 as const,
          w: 1600,
          h: 1200,
          file: full.get(id)!,
          thumb,
        })),
        remove: vi.fn(),
        save: vi.fn(),
      },
      vi.fn(),
      vi.fn(),
    );
    const draw = () => {
      c.begin();
      ids.forEach((id, i) => c.image(id, 700, false, [1000, 5, 100][i]));
      c.finish();
      c.pump();
    };
    draw();
    await idle(c);
    expect(thumbCount).toBe(3);
    expect(order).toEqual([]);
    c.interact();
    draw();
    expect(c.running).toBe(0);
    expect(c.queue.size).toBe(3);
    await idle(c);
    expect(new Set(order.slice(0, 2))).toEqual(new Set(["near", "middle"]));
    expect(order.at(-1)).toBe("far");
    expect(peak).toBe(2);
    c.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

test.each([true, false])(
  "legacy preview uses only valid dimensions and never writes derived asset (%s)",
  async (valid) => {
    const file = new Blob(["source"]),
      preview = new Blob(["legacy"]),
      thumb = new Blob(["thumb"]),
      legacy = valid ? bitmap(768, 576) : bitmap(120, 120);
    const decoder = vi.fn(async (input: Blob) =>
      input === preview
        ? legacy
        : input === thumb
          ? bitmap()
          : bitmap(768, 576),
    );
    vi.stubGlobal("createImageBitmap", decoder);
    try {
      const store = {
          get: vi
            .fn()
            .mockResolvedValue({ w: 3200, h: 2400, file, preview, thumb }),
          save: vi.fn(),
          remove: vi.fn(),
        },
        c = new Cache(store, vi.fn(), vi.fn());
      c.image("img", 500);
      c.pump();
      await idle(c);
      c.image("img", 500);
      c.pump();
      await idle(c);
      expect(decoder.mock.calls).toEqual(
        valid
          ? [[thumb, {}], [preview]]
          : [
              [thumb, {}],
              [preview],
              [file, { resizeWidth: 768, resizeQuality: "medium" }],
            ],
      );
      expect(legacy.close).toHaveBeenCalledTimes(valid ? 0 : 1);
      expect(c.image("img", 500)?.width).toBe(768);
      expect(store.save).not.toHaveBeenCalled();
      c.close();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

test.each([false, true])(
  "stale decode after viewport exit or owner close is disposed and cannot resurrect an entry (%s)",
  async (close) => {
    const thumb = new Blob(["thumb"]),
      file = new Blob(["raw"]),
      late = bitmap();
    let started!: () => void, release!: () => void;
    const arrived = new Promise<void>((r) => (started = r)),
      resume = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        started();
        await resume;
        return late;
      }),
    );
    try {
      const warn = vi.fn(),
        store = {
          get: vi.fn().mockResolvedValue({ w: 1600, h: 1200, file, thumb }),
          save: vi.fn(),
          remove: vi.fn(),
        },
        c = new Cache(store, vi.fn(), warn);
      c.image("img", 500);
      c.pump();
      await arrived;
      if (close) c.close();
      else {
        c.begin();
        c.finish();
      }
      release();
      await idle(c);
      expect(late.close).toHaveBeenCalledOnce();
      expect(c.entries.size).toBe(0);
      expect(c.bytes).toBe(0);
      expect(store.save).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      if (!close) c.close();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

test("optional quality asset lookup failure blocks only its tier and leaves a cached thumbnail visible", async () => {
  const thumb = new Blob(["thumb"]),
    file = new Blob(["file"]),
    small = bitmap();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => small),
  );
  try {
    const store = {
        get: vi
          .fn()
          .mockResolvedValueOnce({ w: 1600, h: 1200, file, thumb })
          .mockRejectedValueOnce(Error("temporary read failure")),
        save: vi.fn(),
        remove: vi.fn(),
      },
      warn = vi.fn(),
      c = new Cache(store, vi.fn(), warn);
    c.image("img", 500);
    c.pump();
    await idle(c);
    c.image("img", 500);
    c.pump();
    await idle(c);
    expect(c.image("img", 500)).toBe(small);
    expect(c.missing.has("img")).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    expect(c.queue.size).toBe(0);
    c.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("late failed thumbnail lookup outside current viewport cannot poison a future view", async () => {
  let started!: () => void, release!: () => void;
  const arrived = new Promise<void>((r) => (started = r)),
    resume = new Promise<void>((r) => (release = r)),
    thumb = new Blob(["tiny"]),
    file = new Blob(["file"]),
    small = bitmap();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => small),
  );
  try {
    const store = {
        get: vi
          .fn()
          .mockImplementationOnce(async () => {
            started();
            await resume;
            throw Error("temporary stale read");
          })
          .mockResolvedValue({ w: 1600, h: 1200, file, thumb }),
        save: vi.fn(),
        remove: vi.fn(),
      },
      warn = vi.fn(),
      c = new Cache(store, vi.fn(), warn);
    c.image("img", 500);
    c.pump();
    await arrived;
    c.begin();
    c.finish();
    release();
    await idle(c);
    expect(c.missing.has("img")).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    c.begin();
    c.image("img", 500);
    c.finish();
    c.pump();
    await idle(c);
    expect(c.image("img", 500)).toBe(small);
    c.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("zoom/crop upgrade keeps the existing sharp intermediate instead of dropping to the thumbnail under pressure", () => {
  const c = new Cache(
      { get: vi.fn(), save: vi.fn(), remove: vi.fn() },
      vi.fn(),
      vi.fn(),
      1200,
    ),
    thumb = bitmap(5, 5),
    medium = bitmap(15, 10),
    high = bitmap(30, 15);
  expect(c.put("img:256", thumb)).toBe(true);
  expect(c.put("img:1600", medium)).toBe(true);
  expect(c.image("img", 2200)).toBe(medium);
  expect(c.desired.has("img:1600")).toBe(true);
  expect(c.put("img:3200", high)).toBe(false);
  expect(high.close).toHaveBeenCalledOnce();
  expect(c.image("img", 2200)).toBe(medium);
  expect(thumb.close).not.toHaveBeenCalled();
  expect(medium.close).not.toHaveBeenCalled();
  expect(c.bytes).toBeLessThanOrEqual(c.budget);
  c.close();
});
