import type { Editor } from "../editor/Editor";
import type { Local } from "../storage/local";
import type { Rect, Shape } from "../editor/model";
import { bounds } from "../editor/geometry";
import { uid } from "../editor/model";

export type SavedView = {
  id: string;
  name: string;
  page: string;
  x: number;
  y: number;
  zoom: number;
};
const MAX_VIEWS = 100;
const viewKey = (board: string) => "savedViews:v1:" + board;
const coordinate = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  Math.abs(value) <= 1e10;
const isID = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[\w-]{1,80}$/.test(value) &&
  !(value in Object.prototype);
export function parseSavedViews(raw: unknown): SavedView[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_VIEWS)
    throw Error("Saved views could not be read.");
  const ids = new Set<string>();
  for (const r of raw as SavedView[]) {
    if (
      !r ||
      typeof r !== "object" ||
      !isID(r.id) ||
      ids.has(r.id) ||
      !isID(r.page) ||
      typeof r.name !== "string" ||
      !r.name.trim() ||
      r.name.length > 80 ||
      !coordinate(r.x) ||
      !coordinate(r.y) ||
      typeof r.zoom !== "number" ||
      !Number.isFinite(r.zoom) ||
      r.zoom < 0.005 ||
      r.zoom > 64
    )
      throw Error("Saved views could not be read.");
    ids.add(r.id);
  }
  return raw as SavedView[];
}

/** Local-only per-board preferences in the current guest/account repository.
 * No schema, document, cloud or archive mutation. */
export async function readSavedViews(repo: Local, board: string) {
  if (repo.volatile) throw Error("Browser storage is unavailable.");
  return parseSavedViews(await (await repo.db).get("prefs", viewKey(board)));
}
async function update(
  repo: Local,
  board: string,
  transform: (old: SavedView[]) => SavedView[],
) {
  if (repo.volatile) throw Error("Browser storage is unavailable.");
  const tx = (await repo.db).transaction("prefs", "readwrite");
  const old = parseSavedViews(await tx.store.get(viewKey(board)));
  const next = parseSavedViews(transform(old));
  await tx.store.put(next, viewKey(board));
  await tx.done;
  return next;
}
function uniqueName(old: SavedView[]) {
  const names = new Set(old.map((r) => r.name.toLowerCase()));
  let i = 1;
  while (names.has("view " + i)) i++;
  return "View " + i;
}
function checkName(name: string, old: SavedView[], except = "") {
  const value = name.trim().slice(0, 80);
  if (!value) throw Error("Enter a name for this view.");
  if (
    old.some(
      (r) => r.id !== except && r.name.toLowerCase() === value.toLowerCase(),
    )
  )
    throw Error("A saved view already has that name.");
  return value;
}
export async function addSavedView(
  repo: Local,
  board: string,
  page: string,
  viewport: Rect,
  zoom: number,
  name: string,
) {
  return update(repo, board, (old) => {
    if (old.length >= MAX_VIEWS)
      throw Error("Remove a saved view before adding another.");
    return [
      ...old,
      {
        id: uid(),
        name: name.trim() ? checkName(name, old) : uniqueName(old),
        page,
        x: viewport.x + viewport.w / 2,
        y: viewport.y + viewport.h / 2,
        zoom,
      },
    ];
  });
}
export function renameSavedView(
  repo: Local,
  board: string,
  id: string,
  name: string,
) {
  return update(repo, board, (old) => {
    if (!old.some((r) => r.id === id))
      throw Error("This saved view was removed.");
    return old.map((r) =>
      r.id === id ? { ...r, name: checkName(name, old, id) } : r,
    );
  });
}
export function removeSavedView(repo: Local, board: string, id: string) {
  return update(repo, board, (old) => old.filter((r) => r.id !== id));
}

export function cameraForView(
  view: Pick<SavedView, "x" | "y" | "zoom">,
  w: number,
  h: number,
) {
  return {
    version: 1 as const,
    x: w / 2 - view.x * view.zoom,
    y: h / 2 - view.y * view.zoom,
    zoom: view.zoom,
  };
}
export function jumpToView(
  e: Editor,
  view: Pick<SavedView, "page" | "x" | "y" | "zoom">,
) {
  if (!e.ready || e.busy)
    throw Error("Finish your image import before changing views.");
  if (!e.board.pages.some((p) => p.id === view.page && !p.deleted))
    throw Error("This page is in the trash. Restore it to use this view.");
  if (view.page !== e.pid) e.pageAction("open", view.page);
  e.tool("select");
  e.camera(cameraForView(view, e.w, e.h));
  e.menu("");
  requestAnimationFrame(() => e.top?.focus({ preventScroll: true }));
}

export const MAP_WIDTH = 480;
export const MAP_HEIGHT = 172;
export type MapLayout = {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  marks: Rect[];
  count: number;
};
export function overviewLayout(
  shapes: readonly Shape[],
  viewport: Rect,
): MapLayout {
  let left = viewport.x,
    top = viewport.y,
    right = viewport.x + viewport.w,
    bottom = viewport.y + viewport.h;
  const marks: Rect[] = [];
  const stride = Math.max(1, Math.ceil(shapes.length / 800));
  for (let i = 0; i < shapes.length; i++) {
    const r = bounds(shapes[i], true);
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) continue;
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
    if (i % stride === 0) marks.push(r);
  }
  const w = Math.max(1, right - left),
    h = Math.max(1, bottom - top);
  const scale = Math.min((MAP_WIDTH - 20) / w, (MAP_HEIGHT - 20) / h);
  return {
    x: left,
    y: top,
    w,
    h,
    scale,
    offsetX: (MAP_WIDTH - w * scale) / 2,
    offsetY: (MAP_HEIGHT - h * scale) / 2,
    marks,
    count: shapes.length,
  };
}
export function mapToWorld(layout: MapLayout, x: number, y: number) {
  return {
    x:
      layout.x +
      Math.min(layout.w, Math.max(0, (x - layout.offsetX) / layout.scale)),
    y:
      layout.y +
      Math.min(layout.h, Math.max(0, (y - layout.offsetY) / layout.scale)),
  };
}
