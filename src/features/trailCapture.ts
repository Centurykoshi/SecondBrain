import { normalizeReferenceUrl, type TrailInput } from "../editor/model";

const maxFiles = 8,
  maxFileBytes = 80_000_000,
  maxTotalBytes = 160_000_000,
  maxDataBytes = 16 * 1024 * 1024;
const media = /^image\/(png|jpeg|webp)$/i;
export type QuickEntry = { input: TrailInput; file?: File };
export type QuickBatch = { entries: QuickEntry[]; warning?: string };
export type QuickPayload = {
  files: File[];
  text?: string;
  uris?: string;
  html?: string;
};

function cleanLabel(s: string, fallback: string) {
  return (
    s
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, 120) || fallback
  );
}
export function imageLabel(name: string) {
  return cleanLabel(
    name.replace(/\.(png|jpe?g|webp)$/i, ""),
    "Image reference",
  );
}
export function linkLabel(source: string) {
  try {
    const url = new URL(source);
    const end = url.pathname.split("/").filter(Boolean).at(-1);
    return cleanLabel(
      end ? url.hostname + " · " + decodeURIComponent(end) : url.hostname,
      "Web link",
    );
  } catch {
    return "Web link";
  }
}
function asImage(file: File, source?: string): QuickEntry {
  if (
    !file.size ||
    file.size > maxFileBytes ||
    !(
      media.test(file.type) ||
      ((!file.type || file.type === "application/octet-stream") &&
        /\.(png|jpe?g|webp)$/i.test(file.name))
    )
  )
    throw Error("Use a JPEG, PNG or WebP image under 80 MB.");
  // OS drops sometimes label ordinary photos as octet-stream. Normalize only
  // a known extension; the existing media detector still verifies magic bytes.
  if (!file.type || file.type === "application/octet-stream") {
    const ext = file.name.split(".").at(-1)?.toLowerCase();
    const type =
      ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/" + ext;
    file = new File([file], file.name, {
      type,
      lastModified: file.lastModified,
    });
  }
  return {
    input: { kind: "image", title: imageLabel(file.name), note: "", source },
    file,
  };
}
function uriLines(s?: string) {
  if (s && s.length > 32768)
    throw Error("Too many web addresses. Drop up to eight links.");
  return (s || "").split(/\r?\n/).filter((x) => x.trim() && !x.startsWith("#"));
}
function asLink(source: string): QuickEntry {
  return {
    input: { kind: "link", title: linkLabel(source), note: "", source },
  };
}
function safeImageData(value: string) {
  if (value.length > Math.ceil((maxDataBytes * 4) / 3) + 128)
    throw Error(
      "Copied image exceeds 16 MB. Drop the original image file instead.",
    );
  const match =
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(
      value,
    );
  if (!match) return undefined;
  if (match[2].length > Math.ceil((maxDataBytes * 4) / 3) + 4)
    throw Error(
      "Copied image exceeds 16 MB. Drop the original image file instead.",
    );
  let decoded: string;
  try {
    decoded = atob(match[2]);
  } catch {
    throw Error("The copied image data is invalid.");
  }
  if (!decoded.length || decoded.length > maxDataBytes)
    throw Error("Copied image is empty or too large.");
  const bytes = Uint8Array.from(decoded, (x) => x.charCodeAt(0));
  const type = match[1].toLowerCase();
  return new File(
    [bytes],
    "Pasted image." + (type === "image/jpeg" ? "jpg" : type.split("/")[1]),
    { type },
  );
}
/** Inspect only an inert string, never parse HTML into DOM or request image URLs. */
function imageSource(html?: string) {
  if (!html) return undefined;
  if (html.length > Math.ceil((maxDataBytes * 4) / 3) + 4096)
    throw Error(
      "Copied image data is too large. Drop the original image file instead.",
    );
  const match = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(html);
  return (match?.[1] || match?.[2])?.replace(/&amp;/g, "&");
}
export function quickCapture(payload: QuickPayload): QuickBatch {
  const files = payload.files;
  const uriCandidates = uriLines(payload.uris);
  const source = uriCandidates.map(normalizeReferenceUrl).find(Boolean);
  if (files.length) {
    if (
      files.length > maxFiles ||
      files.reduce((n, f) => n + f.size, 0) > maxTotalBytes
    )
      throw Error("Drop up to eight images, totaling at most 160 MB.");
    const entries: QuickEntry[] = [];
    let skipped = 0;
    for (const file of files) {
      try {
        entries.push(asImage(file, files.length === 1 ? source : undefined));
      } catch {
        skipped++;
      }
    }
    if (!entries.length)
      throw Error("Use a JPEG, PNG or WebP image under 80 MB.");
    return {
      entries,
      warning: skipped
        ? skipped + " unsupported or oversized file(s) skipped."
        : undefined,
    };
  }
  const htmlSource = imageSource(payload.html);
  if (htmlSource?.startsWith("data:")) {
    const file = safeImageData(htmlSource);
    if (file) return { entries: [asImage(file, source)] };
    throw Error(
      "The copied image type isn't supported. Copy a JPEG, PNG or WebP image.",
    );
  }
  if (htmlSource) {
    const link = normalizeReferenceUrl(htmlSource) || source;
    if (link)
      return {
        entries: [asLink(link)],
        warning:
          "Image address saved as a link. Copy the image itself or drop a file to capture its pixels.",
      };
    throw Error(
      "The browser did not provide image bytes or a safe web address. Copy the image itself or drop a local file.",
    );
  }
  if (uriCandidates.length) {
    const links = Array.from(
      new Set(
        uriCandidates
          .map(normalizeReferenceUrl)
          .filter((x): x is string => !!x),
      ),
    );
    if (!links.length)
      throw Error("Use a valid http or https address without credentials.");
    if (links.length > maxFiles)
      throw Error("Drop up to eight links at a time.");
    return {
      entries: links.map(asLink),
      warning: links.some((url) =>
        /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(new URL(url).pathname),
      )
        ? "Image address saved as a link. Copy the image itself or drop a file to capture its pixels."
        : links.length < uriCandidates.length
          ? "Only valid, distinct web links were saved."
          : undefined,
    };
  }
  const raw = payload.text || "";
  if (raw.length > Math.ceil((maxDataBytes * 4) / 3) + 128)
    throw Error("Pasted content is too large.");
  const text = raw.trim();
  if (!text) throw Error("Paste or drop an image, text, or a web link.");
  const url = normalizeReferenceUrl(raw);
  if (url) return { entries: [asLink(url)] };
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(text)) {
    const file = safeImageData(raw);
    if (file) return { entries: [asImage(file)] };
    throw Error("The copied image data is invalid.");
  }
  if (/^(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:|file:|blob:)/i.test(text))
    throw Error("Use a valid http or https address without credentials.");
  if (text.length > 4000)
    throw Error("Paste text up to 4,000 characters at a time.");
  const lines = text.split(/\r?\n/),
    first = lines[0].trim();
  const separate = first.length <= 120 && !!first;
  return {
    entries: [
      {
        input: {
          kind: "note",
          title: separate ? cleanLabel(first, "Pasted text") : "Pasted text",
          note: separate ? lines.slice(1).join("\n").trim() : text,
        },
      },
    ],
  };
}
/** Snapshot the synchronous event payload before asynchronous image preparation. */
export function fromTransfer(data: DataTransfer): QuickPayload {
  let files = Array.from(data.files || []);
  if (!files.length)
    files = Array.from(data.items || [])
      .filter((i) => i.kind === "file")
      .map((i) => i.getAsFile())
      .filter((f): f is File => !!f);
  return {
    files,
    text: data.getData("text/plain"),
    uris: data.getData("text/uri-list"),
    html: data.getData("text/html"),
  };
}
/** Called exclusively by the user's Paste button; never read clipboard on mount. */
export async function fromClipboard(): Promise<QuickPayload> {
  const clipboard = navigator.clipboard;
  if (!clipboard)
    throw Error(
      "Clipboard access is unavailable. Focus the tray and use your device's Paste command.",
    );
  try {
    if (!clipboard.read) return { files: [], text: await clipboard.readText() };
    const items = await clipboard.read(),
      payload: QuickPayload = { files: [] };
    if (items.length > maxFiles)
      throw Error("Paste up to eight clipboard items at a time.");
    for (const item of items) {
      const image = item.types.find((t) => media.test(t));
      if (image) {
        const blob = await item.getType(image);
        payload.files.push(
          new File(
            [blob],
            "Pasted image." +
              (image === "image/jpeg" ? "jpg" : image.split("/")[1]),
            { type: image },
          ),
        );
        continue;
      }
      for (const [type, key] of [
        ["text/plain", "text"],
        ["text/uri-list", "uris"],
        ["text/html", "html"],
      ] as const) {
        if (item.types.includes(type)) {
          const blob = await item.getType(type);
          const limit =
            key === "html" ? Math.ceil((maxDataBytes * 4) / 3) + 4096 : 16000;
          if (blob.size > limit)
            throw Error(
              "Clipboard content is too large. Paste a smaller item.",
            );
          const value = await blob.text();
          payload[key] = [payload[key], value].filter(Boolean).join("\n");
        }
      }
    }
    return payload;
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError")
      throw Error(
        "Clipboard access was denied. Focus the tray and use Ctrl/Cmd+V or your device's Paste command.",
      );
    throw err;
  }
}
