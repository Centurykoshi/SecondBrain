import { uid, type Asset } from "../editor/model";
export async function detect(file: Blob) {
  const a = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const str = String.fromCharCode(...a);
  const type =
    a[0] === 255 && a[1] === 216 && a[2] === 255
      ? "image/jpeg"
      : str.startsWith("\x89PNG\r\n\x1a\n")
        ? "image/png"
        : str.startsWith("RIFF") && str.slice(8, 12) === "WEBP"
          ? "image/webp"
          : "";
  if (!type || file.size > 80000000 || (file.type && file.type !== type))
    throw Error("Choose a valid JPEG, PNG or WebP under 80 MB.");
  return type;
}
export async function encode(img: ImageBitmap, limit: number, bytes: number) {
  const long = Math.max(img.width, img.height);
  let size = Math.min(long, limit);
  for (let pass = 0; pass < 14; pass++) {
    const w = Math.max(1, Math.round((img.width * size) / long)),
      h = Math.max(1, Math.round((img.height * size) / long));
    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(w, h)
        : document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")! as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    c.imageSmoothingQuality = "high";
    c.drawImage(img, 0, 0, w, h);
    for (const quality of [0.91, 0.81, 0.72, 0.61]) {
      const file =
        "convertToBlob" in canvas
          ? await canvas.convertToBlob({ type: "image/webp", quality })
          : await new Promise<Blob>((resolve, reject) =>
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(Error("Encoding failed"))),
                "image/webp",
                quality,
              ),
            );
      if (file.type !== "image/webp")
        throw Error("This browser cannot encode WebP.");
      if (file.size <= bytes) return { file, w, h };
    }
    size *= 0.79;
  }
  throw Error("Could not compress this image.");
}
export async function processImage(
  file: Blob,
  quality: boolean,
  original: boolean,
): Promise<Asset> {
  const type = await detect(file);
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if (
      !img.width ||
      !img.height ||
      img.width * img.height > 64000000 ||
      Math.max(img.width, img.height) > 32000
    )
      throw Error("Image dimensions exceed the 64 MP limit.");
    const max = quality ? 3200 : 1600,
      bytes = quality ? 1250000 : 200000;
    const result =
      file.size <= bytes && Math.max(img.width, img.height) <= max
        ? { file: file.slice(0, file.size, type), w: img.width, h: img.height }
        : await encode(img, max, bytes);
    const thumb = (await encode(img, 256, 20000)).file;
    return {
      id: uid(),
      version: 1,
      ...result,
      thumb,
      original: original ? file : undefined,
    };
  } finally {
    img.close();
  }
}
