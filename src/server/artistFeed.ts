import type { Artwork } from "../features/artistSearch";

function decode(s: string) {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

// Treat descriptions as untrusted text. Never render the feed's HTML.
export function portfolio(xml: string, handle: string): Artwork[] {
  const works: Artwork[] = [];
  const seen = new Set<string>();
  for (const block of xml.split(/<item(?:\s[^>]*)?>/i).slice(1, 61)) {
    const item = block.split(/<\/item>/i, 1)[0];
    const link = decode(item.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "");
    if (
      !/^https:\/\/(?:www\.)?artstation\.com\/artwork\/[\w-]+\/?$/.test(link) &&
      !(
        link.startsWith("https://" + handle + ".artstation.com/projects/") &&
        /\/projects\/[\w-]+\/?$/.test(link)
      )
    )
      continue;
    const title =
      decode(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(
        0,
        110,
      ) || handle;
    for (const m of decode(item).matchAll(
      /<(?:img|media:content|media:thumbnail|enclosure)\b[^>]*?\s(?:src|url)=["']([^"']+)["']/gi,
    )) {
      const image = m[1];
      if (
        image.length > 1024 ||
        !/^https:\/\/(?:cdna?|cdnb|cdnb\d+|cdna\d+|cdna-static)\.artstation\.com\/p\/assets\/images\/[\w/.-]+\.(?:jpe?g|png|webp)(?:\?[\w=&.-]*)?$/i.test(
          image,
        ) ||
        image.includes("..")
      )
        continue;
      const id = image
        .split("?")[0]
        .replace(
          /\/(?:small|medium|large|original|4k|micro_square|smaller_square)\//,
          "/",
        );
      if (seen.has(id)) continue;
      seen.add(id);
      works.push({ image, title, link });
      if (works.length === 48) return works;
    }
  }
  return works;
}

export async function limited(response: Response, max: number) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > max
  )
    throw Error("Not available");
  const reader = response.body.getReader();
  const data: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) throw Error("Too large");
      data.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of data) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
