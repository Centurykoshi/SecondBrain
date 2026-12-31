import { createStore } from "zustand/vanilla";
import { Local } from "../storage/local";
import {
  fonts,
  camera,
  settings,
  natural,
  newBoard,
  newPage,
  uid,
  middle,
  type Page,
  type Board,
  type Camera,
  type Shape,
  type TrailItem,
  type StoryFrame,
  type Settings,
  type Photo,
  type Style,
  type Tool,
} from "./model";
import { bounds, union, absolute, pathShape, Index, clones } from "./geometry";

import { patternFor } from "./appearance";

function surface(p: Settings) {
  const {paper, background, patternColor, patternSpacing, patternOpacity, patternSize} = p;
  return {paper, background, pattern: patternFor(p), patternColor, patternSpacing, patternOpacity, patternSize};
}

type Snapshot = { board: Board; page: string; ids: Set<string> };
type UI = {
  focusMode?: boolean;
  version: number;
  tool: Tool;
  popup: string;
  sidebar: boolean;
  space: boolean;
  zoom: number;
  edit?: Shape;
  editAppend?: boolean;
  editArea?: boolean;
  dark: boolean;
  showStyles: boolean;
  notice: string;
  sync: string;
  status: string;
};
function bind(s: Shape, get: (id: string) => Shape | undefined): Shape {
  if (s.kind !== "arrow" || !s.points || (!s.start && !s.end)) return s;
  const a = s.start && get(s.start),
    b = s.end && get(s.end);
  const at = (i: number) => absolute(s, s.points![i][0], s.points![i][1]);
  const p = a ? middle(a) : at(0),
    q = b ? middle(b) : at(1);
  const edge = (t: Shape | undefined | "", p: typeof q, q2: typeof q) => {
    if (!t) return p;
    const dx = q2.x - p.x,
      dy = q2.y - p.y,
      r = bounds(t),
      f = Math.min(
        0.48,
        r.w / 2 / Math.abs(dx || 0.001),
        r.h / 2 / Math.abs(dy || 0.001),
      );
    return { x: p.x + dx * f, y: p.y + dy * f };
  };
  const x = edge(a, p, q),
    y = edge(b, q, p);
  return pathShape(
    { ...s, start: a ? a.id : undefined, end: b ? b.id : undefined },
    [
      [x.x, x.y, 0.5],
      [y.x, y.y, 0.5],
    ],
  );
}
export function bindings(shapes: Shape[]) {
  const all = new Map(shapes.map((s) => [s.id, s]));
  return shapes.map((s) => bind(s, (id) => all.get(id)));
}
// An imported/older board can have noncanonical or chained bindings. Those
// must continue through the full simultaneous binding pass before optimizing.
function canonicalBinding(s: Shape, get: (id: string) => Shape | undefined) {
  if (s.kind !== "arrow" || (!s.start && !s.end)) return true;
  // Old imports permit one-point arrows. Indexing/opening them must never throw.
  if (!s.points || s.points.length < 2) return false;
  const targets = [s.start, s.end].filter((id): id is string => !!id);
  if (targets.some((id) => !get(id) || get(id)?.kind === "arrow")) return false;
  const next = bind(s, get);
  return (
    next.x === s.x &&
    next.y === s.y &&
    next.w === s.w &&
    next.h === s.h &&
    next.rotation === s.rotation &&
    next.flipX === s.flipX &&
    next.flipY === s.flipY &&
    next.start === s.start &&
    next.end === s.end &&
    JSON.stringify(next.points) === JSON.stringify(s.points)
  );
}
export class Document {
  ui = createStore<UI>(() => ({
    version: 0,
    tool: "select",
    popup: "",
    sidebar: false,
    space: false,
    zoom: 1,
    dark: false,
    showStyles: false,
    notice: "",
    sync: "Connecting…",
    status: "",
  }));
  board = newBoard();
  pid = this.board.pages[0].id;
  cameras: Record<string, Camera> = {};
  prefs = settings();
  index = new Index();
  ids = new Set<string>();
  byId = new Map<string, Shape>();
  // Reverse endpoint index: only arrows connected to a changed object need
  // recalculation. Shape arrays/snapshots stay immutable for undo and saving.
  private endpointArrows = new Map<string, Set<string>>();
  private incremental = true;
  past: Snapshot[] = [];
  future: Snapshot[] = [];
  clipboard: Shape[] = [];
  repo!: Local;
  ready = false;
  dirty = false;
  pending = false;
  saving?: Promise<void>;
  failed = "";
  busy = 0;
  batch = 0;
  messageTimer = 0;
  saveTimer = 0;
  systemDark = false;
  systemReduced = false;
  invalidate = (_full = true) => {
    void _full;
  };
  get reduce() {
    return this.prefs.reduced || this.systemReduced || !this.prefs.intensity;
  }
  get state() {
    return this.ui.getState();
  }
  get page() {
    return this.board.pages.find((p) => p.id === this.pid)!;
  }
  get shapes() {
    return this.page.shapes;
  }
  get selected() {
    return Array.from(this.ids)
      .map((id) => this.byId.get(id))
      .filter((s): s is Shape => !!s);
  }
  get movable() {
    return this.selected.filter((s) => !s.locked);
  }
  get style() {
    return this.selected[0] || this.prefs.style;
  }
  get cam() {
    return (this.cameras[this.pid] ??= camera());
  }
  get session() {
    return {
      cameras: { ...this.cameras },
      page: this.pid,
      settings: this.prefs,
    };
  }
  message(msg: string, persist = false) {
    clearTimeout(this.messageTimer);
    this.ui.setState({ notice: msg });
    if (msg && !persist)
      this.messageTimer = window.setTimeout(() => this.message(""), 3400);
  }
  warn = (msg: string) => {
    this.failed = msg;
    this.message(msg, true);
    this.ui.setState({ status: "Unsaved" });
  };
  toggleSidebar(sidebar = !this.state.sidebar) {
    this.ui.setState({ sidebar, popup: "", showStyles: false });
  }
  renameBoard(value: string) {
    const name = value.trim().slice(0, 150);
    if (!name || name === this.board.name) return;
    this.updateDetails({ name });
  }
  updateDetails(
    details: Partial<Pick<Board, "name" | "project" | "labelColor">>,
  ) {
    this.board = { ...this.board, ...details };
    for (const item of [...this.past, ...this.future])
      item.board = { ...item.board, ...details };
    this.refresh();
    this.schedule(true);
  }
  menu(popup: string) {
    this.ui.setState({
      popup: this.state.popup === popup ? "" : popup,
      showStyles: false,
    });
  }
  tool(tool: Tool) {
    this.select([]);
    this.ui.setState({ tool, popup: "", showStyles: false });
  }
  refresh() {
    this.ui.setState({
      version: this.state.version + 1,
      zoom: this.cam.zoom,
      dark:
        this.prefs.theme === "Dark" ||
        (this.prefs.theme === "System" && this.systemDark),
    });
    this.invalidate();
  }
  pref(p: Partial<Settings>) {
    this.prefs = { ...this.prefs, ...p };
    if (p.writingFont || "fontInMenus" in p) {
      if (p.writingFont) this.prefs.style = {...this.prefs.style, font: p.writingFont};
      try {
        localStorage.setItem("second-brain:fonts-v1", JSON.stringify({
          font: this.prefs.writingFont ?? "Koshi Ink", menus: !!this.prefs.fontInMenus,
        }));
      } catch {}
    }
    const paper = surface(this.prefs);
    const changed = Object.keys(paper).some(key => key in p);
    if (changed) this.board = {...this.board, surface: paper};
    this.refresh();
    this.schedule(changed);
  }
  schedule(doc = false) {
    if (!this.ready || this.repo?.volatile) return;
    this.dirty ||= doc;
    if (doc && !this.failed && !this.busy && this.state.status !== "Saving…")
      this.ui.setState({ status: "Saving…" });
    this.pending = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flush(), doc ? 55 : 200);
  }
  async flush() {
    clearTimeout(this.saveTimer);
    if (this.saving) {
      await this.saving;
      if (this.pending) await this.flush();
      return;
    }
    if (!this.pending || !this.ready) return;
    this.pending = false;
    const saveDoc = this.dirty;
    this.dirty = false;
    this.ui.setState({ status: "Saving…" });
    this.saving = (
      saveDoc
        ? this.repo.saveBoard(this.board, this.session)
        : this.repo.saveSession(this.board.id, this.session)
    )
      .then(() => {
        this.ui.setState({ status: this.failed ? "Unsaved" : this.dirty ? "Saving…" : "" });
      })
      .catch((err) => {
        this.dirty = true;
        this.warn(
          err.message?.includes("Another tab")
            ? err.message
            : "Unable to save. Check browser storage and download a backup.",
        );
      })
      .finally(() => {
        this.saving = undefined;
      });
    await this.saving;
  }
  async open(board?: Board, stillCurrent?: () => boolean) {
    await this.flush();
    if (stillCurrent && !stillCurrent()) throw Error("The active paper changed.");
    const saved = board && (await this.repo.session(board.id));
    // Linked-paper navigation must not replace a different paper chosen
    // while reading the destination session. Normal open callers are unchanged.
    if (stillCurrent && !stillCurrent()) throw Error("The active paper changed.");
    this.board = board || newBoard();
    this.pid =
      this.board.pages.find((p) => p.id === saved?.page && !p.deleted)?.id ||
      this.board.pages.find((p) => !p.deleted)!.id;
    this.cameras = saved?.cameras || {};
    this.prefs = { ...this.prefs, ...saved?.settings };
    // Explicitly clear absent optional fields when another device reset them.
    if (this.board.surface) Object.assign(this.prefs, surface({...settings(), ...this.board.surface}));
    let font = this.prefs.writingFont ?? "Koshi Ink";
    try {
      const choice = JSON.parse(localStorage.getItem("second-brain:fonts-v1") || "null");
      if (fonts.includes(choice?.font)) {
        font = choice.font;
        this.prefs.fontInMenus = choice.menus === true;
      }
    } catch {}
    this.prefs.writingFont = font;
    this.prefs.style = {...this.prefs.style, font};
    // Older saved sessions predate input stabilization and remain Off.
    if (saved && saved.settings?.stabilization === undefined) this.prefs.stabilization = 0;
    // Update the old factory preset once. Never change a photo already on a board.
    const old = saved?.settings;
    if (
      old &&
      !old.clipDefaults &&
      old.photo?.clip === "Horizontal wood" &&
      old.photo.size === 1 &&
      old.photo.place === "Center"
    ) {
      this.prefs.photo = { ...old.photo, clip: natural.clip };
    }
    this.past = [];
    this.future = [];
    this.ids = new Set();
    this.ready = true;
    if (!this.repo.volatile) this.failed = "";
    this.batch++;
    this.busy = 0;
    this.rebuild();
    this.tool("select");
    this.schedule(!board || (!saved && !this.repo.revisions.has(board.id)));
  }
  private trackArrow(s: Shape, add: boolean) {
    if (s.kind !== "arrow") return;
    for (const id of new Set([s.start, s.end])) {
      if (!id) continue;
      if (add) {
        const links = this.endpointArrows.get(id) || new Set<string>();
        links.add(s.id);
        this.endpointArrows.set(id, links);
      } else {
        const links = this.endpointArrows.get(id);
        links?.delete(s.id);
        if (!links?.size) this.endpointArrows.delete(id);
      }
    }
  }
  rebuild() {
    this.byId = new Map(this.shapes.map((s) => [s.id, s]));
    this.index.build(this.shapes);
    this.endpointArrows.clear();
    this.incremental = this.byId.size === this.shapes.length;
    this.shapes.forEach((s, i) => {
      this.incremental &&=
        s.z === i && canonicalBinding(s, (id) => this.byId.get(id));
      this.trackArrow(s, true);
    });
    this.ids = new Set(this.selected.map((s) => s.id));
    this.refresh();
  }
  private updateIndex(rows: Shape[]) {
    for (const s of rows) {
      const previous = this.byId.get(s.id);
      if (previous) this.trackArrow(previous, false);
      this.byId.set(s.id, s);
      this.trackArrow(s, true);
      this.index.upsert(s);
    }
    this.incremental &&= rows.every((s) =>
      canonicalBinding(s, (id) => this.byId.get(id)),
    );
    this.ids = new Set(this.selected.map((s) => s.id));
    this.refresh();
  }
  select(ids: string[]) {
    this.ids = new Set(ids);
    this.ui.setState({ version: this.state.version + 1 });
    this.invalidate(false);
  }
  snapshot(): Snapshot {
    return { board: this.board, page: this.pid, ids: this.ids };
  }
  lastChange = "";
  lastTime = 0;
  commit(
    pages: Page[],
    ids: string[] = Array.from(this.ids),
    pid = this.pid,
    merge = "",
    changed?: Shape[],
    changes: Partial<Pick<Board, "paperTrail" | "storyFrames">> = {},
  ) {
    if (!merge || this.lastChange !== merge || Date.now() - this.lastTime > 500)
      this.past.push(this.snapshot());
    this.lastChange = merge;
    this.lastTime = Date.now();
    if (this.past.length > 80) this.past.shift();
    this.future = [];
    this.board = { ...this.board, ...changes, pages };
    this.pid = pid;
    this.ids = new Set(ids);
    if (changed) this.updateIndex(changed);
    else this.rebuild();
    this.schedule(true);
  }
  setShapes(
    a: Shape[],
    ids?: string[],
    merge = "",
    changes: Partial<Pick<Board, "paperTrail" | "storyFrames">> = {},
  ) {
    const shapes = bindings(a.map((s, i) => (s.z === i ? s : { ...s, z: i })));
    this.commit(
      this.board.pages.map((p) => (p.id === this.pid ? { ...p, shapes } : p)),
      ids,
      this.pid,
      merge,
      undefined,
      changes,
    );
  }
  private commitChanged(
    shapes: Shape[],
    changed: Shape[],
    ids?: string[],
    merge = "",
  ) {
    this.commit(
      this.board.pages.map((p) => (p.id === this.pid ? { ...p, shapes } : p)),
      ids,
      this.pid,
      merge,
      changed,
    );
  }
  /** Keep inbox and placed shapes in one undo/redo step. */
  commitTrail(items: TrailItem[], rows?: Shape[]) {
    if (rows?.length)
      this.setShapes(
        [...this.shapes, ...rows],
        rows.map((s) => s.id),
        "",
        { paperTrail: items },
      );
    else
      this.commit(this.board.pages, Array.from(this.ids), this.pid, "", [], {
        paperTrail: items,
      });
  }
  commitStoryFrames(frames: StoryFrame[]) {
    this.commit(this.board.pages, Array.from(this.ids), this.pid, "", [], {
      storyFrames: frames,
    });
  }
  replace(rows: Shape[], merge = "") {
    const m = new Map(rows.map((s) => [s.id, s]));
    if (!m.size) return;
    const fallback = () =>
      this.setShapes(
        this.shapes.map((s) => m.get(s.id) || s),
        undefined,
        merge,
      );
    if (!this.incremental || m.size > Math.max(64, this.shapes.length / 5))
      return fallback();
    const changed = new Map<string, Shape>();
    for (const s of m.values()) {
      const old = this.byId.get(s.id);
      if (!old) continue;
      if ((s.kind === "arrow") !== (old.kind === "arrow")) return fallback();
      changed.set(s.id, s.z === old.z ? s : { ...s, z: old.z });
    }
    const get = (id: string) => changed.get(id) || this.byId.get(id);
    const arrows = new Set<string>();
    for (const s of changed.values()) {
      if (s.kind === "arrow") arrows.add(s.id);
      for (const id of this.endpointArrows.get(s.id) || []) arrows.add(id);
    }
    // Recalculate against the candidate positions, not other newly resolved
    // arrows. Chained bindings are kept on the existing full-pass path.
    const resolved = new Map<string, Shape>();
    for (const id of arrows) {
      const s = get(id)!;
      if (
        [s.start, s.end].some(
          (target) => target && (!get(target) || get(target)?.kind === "arrow"),
        )
      )
        return fallback();
      resolved.set(id, bind(s, get));
    }
    for (const [id, s] of resolved) changed.set(id, s);
    if (changed.size > Math.max(64, this.shapes.length / 5)) return fallback();
    const next = this.shapes.slice();
    for (const s of changed.values()) next[s.z] = s;
    this.commitChanged(next, [...changed.values()], undefined, merge);
  }
  add(rows: Shape[], select = true) {
    if (!rows.length) return;
    const ids = select ? rows.map((s) => s.id) : [];
    const fallback = () => this.setShapes([...this.shapes, ...rows], ids);
    if (!this.incremental || rows.length > Math.max(64, this.shapes.length / 5))
      return fallback();
    const added = new Map<string, Shape>();
    for (const [i, s] of rows.entries()) {
      if (this.byId.has(s.id) || added.has(s.id)) return fallback();
      added.set(s.id, { ...s, z: this.shapes.length + i });
    }
    const get = (id: string) => added.get(id) || this.byId.get(id);
    const changed = [...added.values()].map((s) => bind(s, get));
    if (changed.some((s) => !canonicalBinding(s, get))) return fallback();
    this.commitChanged([...this.shapes, ...changed], changed, ids);
  }
  undo(redo = false) {
    if (this.busy && !redo) {
      this.cancelBatch();
      return;
    }
    const prev = (redo ? this.future : this.past).pop();
    if (!prev) return;
    (redo ? this.past : this.future).push(this.snapshot());
    this.lastChange = "";
    this.board = {...prev.board, surface: this.board.surface};
    this.pid = prev.page;
    this.ids = prev.ids;
    this.rebuild();
    this.schedule(true);
  }
  cancelBatch() {
    this.batch++;
    this.busy = 0;
    this.ui.setState({ status: "" });
    this.message("Import canceled");
  }
  remove() {
    if (this.busy) {
      this.cancelBatch();
      return;
    }
    if (this.movable.length)
      this.setShapes(
        this.shapes.filter((s) => !this.ids.has(s.id) || s.locked),
        [],
      );
  }
  duplicate() {
    this.add(clones(this.selected));
  }
  change(p: Partial<Shape>, merge = "") {
    this.replace(
      this.movable.map((s) => ({ ...s, ...p })),
      merge + (merge ? [...this.ids].join() : ""),
    );
  }
  styleChange(p: Partial<Style>) {
    this.pref({ style: { ...this.prefs.style, ...p } });
    this.change(p, Object.keys(p)[0]);
  }
  photoChange(p: Partial<Photo>) {
    this.replace(
      this.movable
        .filter((s) => s.photo)
        .map((s) => ({ ...s, photo: { ...s.photo!, ...p } })),
      Object.keys(p)[0] + [...this.ids].join(),
    );
  }
  pageAction(action: string, id = this.pid, name = "") {
    const pages = this.board.pages.slice(),
      i = pages.findIndex((p) => p.id === id),
      p = pages[i];
    if (this.busy) this.cancelBatch();
    if (action === "open") {
      this.pid = id;
      this.ids = new Set();
      this.rebuild();
      this.schedule();
      this.menu("");
      return;
    }
    let next = this.pid;
    if (action === "new" || action === "copy") {
      const n = newPage(
        action === "copy"
          ? p.name.slice(0, 140) + " copy"
          : "Page " + (pages.length + 1),
      );
      if (action === "copy") n.shapes = clones(p.shapes, 0, 0);
      pages.splice(i + 1, 0, n);
      next = n.id;
    } else if (action === "up" || action === "down") {
      const dest = i + (action === "up" ? -1 : 1);
      if (dest < 0 || dest >= pages.length) return;
      pages.splice(i, 1);
      pages.splice(dest, 0, p);
    } else if (action === "rename" && name.trim())
      pages[i] = { ...p, name: name.trim().slice(0, 150) };
    else if (action === "trash" || action === "recover") {
      pages[i] = { ...p, deleted: action === "trash" };
      if (!pages.some((p) => !p.deleted)) pages.push(newPage());
      if (id === next) next = pages.find((p) => !p.deleted)!.id;
    } else return;
    this.commit(pages, [], next);
  }
  action(a: string) {
    this.menu("");
    const items = this.movable.sort((a, b) => a.z - b.z),
      rest = this.shapes.filter((s) => !this.ids.has(s.id) || s.locked);
    if (a === "Unlock") {
      this.replace(this.selected.map((s) => ({ ...s, locked: false })));
      return;
    }
    if (a === "Duplicate") return this.duplicate();
    if (a === "Delete") return this.remove();
    if (!items.length) return;
    if (a === "Group" || a === "Ungroup")
      return this.change({ group: a === "Group" ? uid() : undefined });
    if (a === "Lock") return this.change({ locked: true });
    if (a === "Front" || a === "Back")
      return this.setShapes(
        a === "Front" ? [...rest, ...items] : [...items, ...rest],
      );
    const r = union(items.map((s) => bounds(s))),
      horizontal = [
        "Left",
        "Right",
        "Center X",
        "Distribute X",
        "Flip X",
      ].includes(a);
    const k = horizontal ? "x" : "y",
      size = horizontal ? "w" : "h";
    items.sort((a, b) => bounds(a)[k] - bounds(b)[k]);
    const gap =
      (r[size] - items.reduce((n, s) => n + bounds(s)[size], 0)) /
      Math.max(1, items.length - 1);
    let edge = r[k];
    this.replace(
      items.map((s) => {
        const b = bounds(s);
        if (a.startsWith("Flip"))
          return {
            ...s,
            [k]: 2 * middle(r)[k] - s[k] - s[size],
            rotation: -s.rotation,
            [horizontal ? "flipX" : "flipY"]: horizontal ? !s.flipX : !s.flipY,
          };
        const to = a.startsWith("Distribute")
          ? edge
          : r[k] +
            (r[size] - b[size]) *
              (a === "Right" || a === "Bottom"
                ? 1
                : a.startsWith("Center")
                  ? 0.5
                  : 0);
        edge += gap + b[size];
        return { ...s, [k]: s[k] + to - b[k] };
      }),
    );
  }
}
