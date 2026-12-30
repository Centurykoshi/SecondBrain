import {
  boardAssetIds,
  uid,
  type Asset,
  type Board,
  type Session,
} from "../editor/model";
import { Local } from "./local";

const historyKey = "device-copies:v1";
type History = Record<string, { id: string; revision: number }>;
type Snapshot = { board: Board; revision: number; session?: Session };

const intentKey = "secondbrain.login-import:v1";

// Only the tab that completed a sign-in can start a transfer. A normal
// account visit or a shared callback link must never upload local work.
export function recordLogin(account?: string) {
  sessionStorage.setItem(
    intentKey,
    JSON.stringify({ account, at: Date.now() }),
  );
}

export async function importOnLogin(account: Local) {
  const raw = sessionStorage.getItem(intentKey);
  if (!raw || !account.owner) return 0;
  const intent = JSON.parse(raw);
  if (!intent.account) {
    if (
      new URL(location.href).searchParams.get("signedIn") !== "google" ||
      !Number.isFinite(intent.at) ||
      Date.now() - intent.at > 30 * 60 * 1000
    ) {
      sessionStorage.removeItem(intentKey);
      return 0;
    }
    recordLogin(account.owner);
  } else if (intent.account !== account.owner) {
    sessionStorage.removeItem(intentKey);
    return 0;
  }
  const count = await copyDevicePapers(account);
  sessionStorage.removeItem(intentKey);
  return count;
}

// Reserve source IDs in guest preferences only. Commit all copies and the
// per-account revision map in one transaction, including images and sessions.
export async function copyDevicePapers(account: Local) {
  if (!account.owner || account.volatile)
    throw Error("Account storage is unavailable.");
  const local = new Local(() => {});
  const source = await local.db;
  try {
    const target = await account.db;
    const history: History = (await target.get("prefs", historyKey)) || {};
    const papers: Snapshot[] = [];
    const assets = new Map<string, Asset>();
    const list = await local.journal();
    const latest = await local.latest();
    const projects: string[] = (await source.get("prefs", "projects:v1")) || [];
    const first = list[0];
    // A new browser creates an empty starter paper even before the first edit.
    if (
      !projects.length &&
      list.length === 1 &&
      first.board.name === "Untitled" &&
      !first.board.project &&
      !first.board.labelColor &&
      first.board.pages.length === 1 &&
      !first.board.storyFrames?.length &&
      !first.board.paperTrail?.length &&
      first.board.pages[0].name === "Page 1" &&
      !first.board.pages[0].shapes.length &&
      !first.lists?.[0]?.length
    )
      return 0;

    // Serialize first ownership across tabs. Other accounts on this browser
    // must not silently inherit already claimed device papers or folder names.
    const claim = source.transaction("prefs", "readwrite");
    const owners: Record<string, string> =
      (await claim.store.get("device-owners:v1")) || {};
    for (const { board } of list) owners["p:" + board.id] ??= account.owner;
    for (const name of projects) owners["f:" + name] ??= account.owner;
    await claim.store.put(owners, "device-owners:v1");
    await claim.done;
    const folders = projects.filter(
      (name) => owners["f:" + name] === account.owner,
    );
    for (const {
      board: { id },
      revision,
    } of list) {
      if (
        owners["p:" + id] !== account.owner ||
        history["#" + id]?.revision === revision
      )
        continue;
      const board = await local.getBoard(id);
      if (!board || local.revisions.get(id) !== revision)
        throw Error("A local paper changed. Try again.");
      for (const key of boardAssetIds(board)) {
        if (assets.has(key)) continue;
        const asset = await local.get(key);
        if (!asset)
          throw Error("A local image is missing. No papers were copied.");
        assets.set(key, asset);
      }
      papers.push({ board, revision, session: await local.session(id) });
    }
    const colors: Record<string, string> =
      (await source.get("prefs", "folderTints:v1")) || {};
    const tx = target.transaction(
      ["prefs", "boards", "shapes", "assets"],
      "readwrite",
    );
    const prefs = tx.objectStore("prefs");
    const current: History = (await prefs.get(historyKey)) || {};
    if (JSON.stringify(history) !== JSON.stringify(current)) {
      await tx.done;
      throw Error("Another tab copied papers. Reopen this panel.");
    }
    const names: string[] = (await prefs.get("projects:v1")) || [];
    const tints: Record<string, string> =
      (await prefs.get("folderTints:v1")) || {};
    const writes: Promise<unknown>[] = [];
    const media = new Map<string, string>();
    for (const [old, asset] of assets) {
      const id = uid();
      media.set(old, id);
      writes.push(tx.objectStore("assets").add({ ...asset, id }, id));
    }
    for (const { board, revision } of papers)
      current["#" + board.id] = { id: uid(), revision };
    for (const { board, session } of papers) {
      const id = current["#" + board.id].id;
      const lists = board.pages.map((page) =>
        page.shapes.map((shape) => {
          if (shape.asset) shape.asset = media.get(shape.asset)!;
          if (shape.portal)
            shape.portal.board =
              current["#" + shape.portal.board]?.id ?? shape.portal.board;
          writes.push(tx.objectStore("shapes").add(shape, [id, shape.id]));
          return shape.id;
        }),
      );
      for (const item of board.paperTrail ?? [])
        if (item.asset) item.asset = media.get(item.asset)!;
      writes.push(
        tx.objectStore("boards").add(
          {
            board: {
              ...board,
              id,
              pages: board.pages.map((p) => ({ ...p, shapes: [] })),
            },
            revision: 1,
            cloud: 0,
            pending: true,
            updated: Date.now(),
            lists,
          },
          id,
        ),
      );
      if (session) writes.push(prefs.put(session, id));
    }
    for (const folder of folders) {
      if (!names.includes(folder)) names.push(folder);
      if (colors["#" + folder]) tints["#" + folder] ??= colors["#" + folder];
    }
    const selected = papers.find((p) => p.board.id === latest) ?? papers[0];
    if (selected)
      writes.push(prefs.put(current["#" + selected.board.id].id, "last"));
    await Promise.all([
      ...writes,
      prefs.put(current, historyKey),
      prefs.put(names, "projects:v1"),
      prefs.put(tints, "folderTints:v1"),
      tx.done,
    ]);
    return papers.length;
  } finally {
    source.close();
  }
}
