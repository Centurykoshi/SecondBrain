import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { z } from "zod";
import {
  type Board,
  type Asset,
  boardSchema,
  boardAssetIds,
  reidentifyBoard,
  uid,
} from "../editor/model";
import { detect } from "../features/media";
import type { AssetStore } from "./local";
const references = boardAssetIds;
const limit = 320 * 1024 * 1024;
const manifest = z
  .object({
    version: z.literal(1),
    assets: z.array(z.string().regex(/^[\w-]{1,80}$/)).max(20000),
  })
  .strict();
export async function pack(board: Board, store: AssetStore) {
  const assets = [...references(board)];
  const data: Record<string, Uint8Array> = {
    "manifest.json": strToU8(JSON.stringify({ version: 1, assets })),
    "board.json": strToU8(JSON.stringify(board)),
  };
  let total = data["board.json"].length;
  if (total > 64000000) throw Error("Board exceeds the 64 MB document limit.");
  for (const id of assets) {
    const a = await store.get(id);
    if (!a) throw Error("Missing photo. Cannot make a complete backup.");
    for (const key of ["file", "thumb", "original"] as const) {
      const blob = a[key];
      if (blob) {
        total += blob.size;
        if (total > limit - 4000000) throw Error("Backup exceeds 320 MiB.");
        data["assets/" + id + "/" + key] = new Uint8Array(
          await blob.arrayBuffer(),
        );
      }
    }
  }
  return new Blob([new Uint8Array(zipSync(data, { level: 0 }))], {
    type: "application/zip",
  });
}
export function unpack(bytes: Uint8Array) {
  if (bytes.length > limit) throw Error("Archive too large.");
  const seen = new Set<string>();
  let total = 0;
  const files = unzipSync(bytes, {
    filter(f) {
      total += f.originalSize;
      if (
        f.compression !== 0 ||
        total > limit ||
        f.originalSize !== f.size ||
        seen.has(f.name) ||
        !/^(board\.json|manifest\.json|assets\/[\w-]{1,80}\/(file|thumb|original))$/.test(
          f.name,
        )
      )
        throw Error("Unsafe archive entry.");
      seen.add(f.name);
      return true;
    },
  });
  if (
    !files["board.json"] ||
    !files["manifest.json"] ||
    files["board.json"].length > 64000000 ||
    files["manifest.json"].length > 2000000
  )
    throw Error("Invalid backup.");
  const { assets } = manifest.parse(
    JSON.parse(strFromU8(files["manifest.json"])),
  );
  const board = boardSchema.parse(JSON.parse(strFromU8(files["board.json"])));
  const refs = references(board),
    ids = new Set<string>();
  if (
    refs.size !== assets.length ||
    new Set(assets).size !== assets.length ||
    assets.some((k) => !refs.has(k)) ||
    Object.keys(files).some(
      (k) => k.startsWith("assets/") && !refs.has(k.split("/")[1]),
    )
  )
    throw Error("Invalid media references.");
  for (const p of board.pages) {
    const present = new Set(p.shapes.map((s) => s.id));
    for (const item of [p, ...p.shapes]) {
      if (ids.has(item.id)) throw Error("Duplicate ID.");
      ids.add(item.id);
    }
    for (const s of p.shapes)
      if ((s.start && !present.has(s.start)) || (s.end && !present.has(s.end)))
        throw Error("Broken binding.");
  }
  return { assets, board, files };
}
export async function restoreArchive(file: Blob, store: AssetStore) {
  if (file.size > limit) throw Error("Archive too large.");
  const { assets, board, files } = unpack(
    new Uint8Array(await file.arrayBuffer()),
  );
  const map = new Map<string, string>();
  try {
    for (const key of assets) {
      const read = async (k: string) => {
        const data = files["assets/" + key + "/" + k];
        if (!data) throw Error("Missing photo in archive.");
        const blob = new Blob([new Uint8Array(data)]),
          type = await detect(blob);
        const img = await createImageBitmap(blob);
        const { width: w, height: h } = img;
        img.close();
        if (
          !w ||
          !h ||
          w * h > 64000000 ||
          (k === "thumb" && Math.max(w, h) > 256)
        )
          throw Error("Invalid dimensions.");
        return { blob: blob.slice(0, blob.size, type), w, h };
      };
      const { blob: media, w, h } = await read("file");
      const a: Asset = {
        version: 1,
        id: uid(),
        w,
        h,
        file: media,
        thumb: (await read("thumb")).blob,
        original: files["assets/" + key + "/original"]
          ? (await read("original")).blob
          : undefined,
      };
      await store.save(a);
      map.set(key, a.id);
    }
  } catch (error) {
    await Promise.all([...map.values()].map((id) => store.remove(id)));
    throw error;
  }
  board.name = board.name.slice(0, 135) + " (restored)";
  for (const p of board.pages)
    for (const s of p.shapes) if (s.asset) s.asset = map.get(s.asset)!;
  for (const ref of board.paperTrail ?? [])
    if (ref.asset) ref.asset = map.get(ref.asset)!;
  return reidentifyBoard(board);
}
