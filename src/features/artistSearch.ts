export type Artwork = { image: string; title: string; link: string; author?: string; thumb?: string; date?: number };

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

// Older ArtStation crops can include a timestamp that the full asset omits.
export function fullAssetPath(url: string) {
  return url.replace(/\/\d{14}\/(?=(?:large|medium|small|original|4k)\/)/, "/");
}
export function artworkId(image:string) {
  return image.split("?")[0].replace(/^https:\/\/[^/]+\.artstation\.com\//,"artstation/").replace(/\/(?:small|medium|large|original|4k|micro_square|smaller_square|large_square|small_square)\//,"/");
}
export function smallPreview(image:string) {
  return image.replace(/\/(?:medium|large|original|4k)\//,"/small/");
}
