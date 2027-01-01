export type Artwork = { image: string; title: string; link: string };

export function artistSearch(input: string) {
  const name = input.trim().replace(/^@/, "").replace(/\s+/g, " ");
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
    alias || (/^[a-z0-9_-]{1,48}$/i.test(name) ? name.toLowerCase() : "");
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
