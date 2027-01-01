import type { Rect, Shape } from "../editor/model";
import { paint, texture } from "../editor/render";
import type { AssetStore } from "../storage/local";
export const formats = {
  "Instagram Story": [1080, 1920],
  Portrait: [1080, 1350],
  Square: [1080, 1080],
  Wallpaper: [1920, 1080],
  Custom: [1080, 1920],
};
export const initial = {
  preset: "Instagram Story",
  width: 1080,
  height: 1920,
  background: "#ffffff",
  transparent: false,
  texture: "Plain",
  margin: 0,
  padding: 0,
  radius: 0,
  center: true,
  clips: true,
  shadows: true,
  format: "PNG",
};
export type Options = typeof initial & {
  patternStyle?: ReturnType<typeof import("../editor/appearance").patternStyle>;
};
export function compose(
  canvas: HTMLCanvasElement,
  r: Rect,
  o: Options,
  preview = false,
) {
  const k = preview ? Math.min(1, 360 / Math.max(o.width, o.height)) : 1;
  canvas.width = Math.round(o.width * k);
  canvas.height = Math.round(o.height * k);
  const c = canvas.getContext("2d")!;
  c.scale(k, k);
  if (o.format === "JPEG") {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, o.width, o.height);
  }
  const m = Math.min(o.margin, Math.min(o.width, o.height) * 0.45),
    pad = Math.min(o.padding, Math.min(o.width, o.height) * 0.47 - m);
  c.beginPath();
  c.roundRect(m, m, o.width - 2 * m, o.height - 2 * m, o.radius);
  c.clip();
  if (!o.transparent) {
    c.fillStyle = o.background;
    c.fillRect(0, 0, o.width, o.height);
  }
  const gap = m + pad,
    z = Math.min((o.width - gap * 2) / r.w, (o.height - gap * 2) / r.h);
  c.translate(
    o.center ? (o.width - z * r.w) / 2 : gap,
    o.center ? (o.height - z * r.h) / 2 : gap,
  );
  c.scale(z, z);
  c.translate(-r.x, -r.y);
  c.beginPath();
  c.rect(r.x, r.y, r.w, r.h);
  c.clip();
  texture(c, r, o.texture, z, o.patternStyle, false);
  return { c, z: z * k };
}
export function blob(canvas: HTMLCanvasElement, format = "PNG") {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("Could not encode image."))),
      "image/" + format.toLowerCase(),
      0.94,
    ),
  );
}
export function download(b: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(b);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
export async function renderExport(
  r: Rect,
  o: Options,
  shapes: Shape[],
  store: AssetStore,
) {
  if (o.width * o.height > 32000000)
    throw Error("Choose dimensions under 32 MP.");
  await document.fonts.ready;
  const canvas = document.createElement("canvas"),
    { c, z } = compose(canvas, r, o);
  const pool = new Map<string, ImageBitmap>();
  try {
    for (const s of shapes) {
      if (s.asset && !pool.has(s.asset)) {
        const a = await store.get(s.asset);
        if (!a) throw Error("Missing photograph. Restore your backup first.");
        if (pool.size >= 3) {
          const [key, img] = pool.entries().next().value!;
          img.close();
          pool.delete(key);
        }
        pool.set(s.asset, await createImageBitmap(a.original || a.file));
      }
      paint(c, s, { ...o, z, image: (s) => pool.get(s.asset!) });
    }
    return await blob(canvas, o.format);
  } finally {
    pool.forEach((i) => i.close());
  }
}
async function asPng(b: Blob) {
  if (b.type !== "image/png") {
    const img = await createImageBitmap(b);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")!.drawImage(img, 0, 0);
    img.close();
    b = await blob(c);
  }
  return b;
}

// Give rich-text destinations a real image too. Keep the marker local to this
// copy so a different tab cannot accidentally paste its own previous selection.
async function imageHtml(file: Blob, token: string) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return new Blob(['<img data-paperboard-local="' + token + '" src="' + url + '" alt="Photo">'],
    { type: "text/html" });
}

export async function copyImage(source: Blob | Promise<Blob>, token?: string) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw Error("Clipboard unavailable. Use Download instead.");
  // Start the write under user activation, even when IndexedDB is still reading.
  const file = Promise.resolve(source);
  const formats: Record<string, Promise<Blob>> = { "image/png": file.then(asPng) };
  if (token) formats["text/html"] = file.then(b => imageHtml(b, token));
  await navigator.clipboard.write([new ClipboardItem(formats)]);
}
