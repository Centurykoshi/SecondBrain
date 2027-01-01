export type Artwork = { image: string; title: string; link: string; thumb?: string; date?: number };

export function artistSearch(input: string) {
  const profile = input.trim().match(/^https?:\/\/(?:(?:www\.)?artstation\.com\/([\w-]+)|([\w-]+)\.artstation\.com)\/?(?:[?#].*)?$/i);
  const name = (profile?.[1] || profile?.[2] || input.trim()).replace(/^@/, "").replace(/\s+/g, " ");
  const key = name.toLowerCase().replace(/[\s.]+/g, "");
  const aliases: Record<string, string> = {
    guweiz: "guweiz",
    guwei: "guweiz",
    guwe: "guweiz",
    samdoesarts: "samdoesarts",
    samdoesart: "samdoesarts",
    samyang: "samdoesarts",
    wlop: "wlop",
  };
  const alias = Object.hasOwn(aliases, key) ? aliases[key] : "";
  const handle =
    alias || (/^[a-z0-9_-]{1,48}$/i.test(key) ? key : "");
  const query = alias || name;
  return {
    handle,
    google:
      "https://www.google.com/search?" +
      new URLSearchParams({ udm: "2", q: query + " artwork", safe: "active" }),
    portfolio: handle
      ? "https://www.artstation.com/" + handle
      : "https://www.artstation.com/search?" +
        new URLSearchParams({ q: name, sort_by: "relevance", type: "user" }),
  };
}

export function artworkId(image:string) {
  return image.split("?")[0].replace(/^https:\/\/[^/]+\.artstation\.com\//,"artstation/").replace(/\/(?:small|medium|large|original|4k|micro_square|smaller_square|large_square|small_square)\//,"/");
}
export function smallPreview(image:string) {
  return image.replace(/\/(?:medium|large|original|4k)\//,"/small/");
}

export async function referenceFile(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(200, bitmap.width);
    canvas.height = Math.max(1, Math.round(bitmap.height * canvas.width / bitmap.width));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Image conversion unavailable");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(Error("Conversion failed")), "image/webp", 0.92)
    );
    return new File([result], "reference." + result.type.split("/")[1], {type:result.type});
  } finally {
    bitmap.close();
  }
}
