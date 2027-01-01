import {baseColor,isDark,patternStyle} from "./appearance";
import { attachment, tapeBounds } from "./clip";
import { Document } from "./Document";
import {
  type Camera,
  type Pt,
  type Rect,
  type Shape,
  type Asset,
  type TrailInput,
  type Board,
  type Portal,
  type StoryFrame,
  type Tool,
  storyFrameSchema,
  portalSchema,
  normalizeReferenceUrl,
  referenceSchema,
  trailItemSchema,
  uid,
  middle,
  shape,
} from "./model";
import {
  world,
  union,
  expand,
  bounds,
  anchored,
  clamp,
  dist,
} from "./geometry";
import { paint, texture } from "./render";
import { Cache } from "../features/cache";
import { prepare } from "../features/prepare";
import { portalPreview } from "../features/portal";
import { availableStoryFrames, frameCamera } from "../features/storyboard";
import { boardFilename, chooseFile, filePicker, WhiteboardFile } from "../storage/whiteboardFile";
import { pack, restoreArchive } from "../storage/archive";
import {
  compose,
  copyImage,
  download,
  initial,
  renderExport,
  type Options,
} from "../features/export";
// Compare actual bytes in bounded chunks rather than creating second decoded copies.
async function sameBlob(a?: Blob, b?: Blob) {
  if (!a || !b) return a === b;
  if (a.size !== b.size || a.type !== b.type) return false;
  const step = 1024 * 1024;
  for (let i = 0; i < a.size; i += step) {
    const [left, right] = await Promise.all([
      a.slice(i, i + step).arrayBuffer(),
      b.slice(i, i + step).arrayBuffer(),
    ]).then((buffers) => buffers.map((buf) => new Uint8Array(buf)));
    if (left.some((value, index) => value !== right[index])) return false;
  }
  return true;
}
async function sameAsset(a: Asset, b: Asset) {
  return (
    a.w === b.w &&
    a.h === b.h &&
    (await sameBlob(a.file, b.file)) &&
    (await sameBlob(a.thumb, b.thumb)) &&
    (await sameBlob(a.original, b.original))
  );
}
export const handles = (r: Rect) => [
  { x: r.x, y: r.y },
  { x: r.x + r.w, y: r.y },
  { x: r.x + r.w, y: r.y + r.h },
  { x: r.x, y: r.y + r.h },
];
export class View extends Document {
  canvas!: HTMLCanvasElement;
  top!: HTMLCanvasElement;

  preview: HTMLCanvasElement | null = null;
  attachPreview = (node: HTMLCanvasElement | null) => {
    this.preview = node;
    this.invalidate();
  };
  cache!: Cache;
  frame = 0;
  full = true;
  w = 0;
  h = 0;
  dpr = 1;

  transient: Shape[] = [];
  private voicePreview?: { owner: symbol; row: Shape; board: string; page: string };
  // Render only: this transient row never enters the board or spatial index.
  setVoicePreview(owner: symbol, row: Shape | undefined) {
    if (row) {
      this.voicePreview = { owner, row, board: this.board.id, page: this.pid };
    } else if (this.voicePreview?.owner === owner) this.voicePreview = undefined;
    else return;
    this.invalidate();
  }
  hidden = new Set<string>();
  marquee?: Rect;
  guides: { x?: number; y?: number } = {};
  story?: Rect;
  options = { ...initial };
  pointer?: Pt;
  arrivals = new Map<string, number>();
  pick = () => {};
  pickBackup = () => {};
  abort?: AbortController;
  stats = { paints: 0, visible: 0, paint: 0 };
  get center() {
    return { x: this.w / 2, y: this.h / 2 };
  }
  get viewport() {
    return {
      ...world(this.cam, { x: 0, y: 0 }),
      w: this.w / this.cam.zoom,
      h: this.h / this.cam.zoom,
    };
  }
  get selectedBox() {
    return this.ids.size
      ? union(this.selected.map((s) => bounds(s)))
      : undefined;
  }
  get rect() {
    return this.state.tool === "story" ? this.story : this.selectedBox;
  }
  get bg() {
    return baseColor(this.prefs,this.state.dark);
  }
  left = 0;
  xy = (event: MouseEvent) => ({
    x: event.clientX - this.left,
    y: event.clientY,
  });
  resizeView() {
    this.left = this.top.getBoundingClientRect().left;
    const w = this.top.clientWidth,
      h = this.top.clientHeight,
      dpr = devicePixelRatio;
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const walk = this.walking;
    if (walk && this.walkState)
      this.walkState.viewCamera = frameCamera(walk.frame.rect, w, h);
    // A canvas dimension assignment erases its bitmap, even for the same value.
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    for (const c of [this.canvas, this.top]) {
      if (c.width !== width) c.width = width;
      if (c.height !== height) c.height = height;
    }
    // Finish both layers in the same layout pass, before the browser paints.
    if (this.frame) cancelAnimationFrame(this.frame);
    this.full = true;
    this.draw();
  }
  override get cam() {
    const walk = this.walkState;
    return walk && walk.board === this.board.id ? walk.viewCamera : super.cam;
  }
  override get session() {
    const normal = super.session;
    const walk = this.walkState;
    return walk && walk.board === this.board.id
      ? { ...normal, page: walk.page }
      : normal;
  }
  camera(c: Camera) {
    this.cache?.interact();
    if (this.walkState?.board === this.board.id) {
      this.walkState.viewCamera = c;
      this.invalidate();
      return;
    }
    this.cameras[this.pid] = c;
    this.invalidate();
    this.schedule();
  }
  zoom(n: number, p = this.center) {
    this.camera(anchored(this.cam, p, n));
  }
  fit(sel = false, reset = false) {
    if (reset) {
      this.zoom(1 / this.cam.zoom);
      return;
    }
    const shapes = sel ? this.selected : this.shapes;
    if (!shapes.length) {
      this.camera(cameraDefault());
      return;
    }
    const r = union(shapes.map((s) => bounds(s, true))),
      w = this.w - (this.w > 700 ? 190 : 0),
      h = this.h - 135,
      z = clamp(Math.min((w - 50) / r.w, (h - 45) / r.h), 0.005, 16);
    this.camera({
      version: 1,
      x: w / 2 - middle(r).x * z,
      y: 50 + h / 2 - middle(r).y * z,
      zoom: z,
    });
  }
  request = (full = true) => {
    this.full ||= full;
    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  };
  motion = (s: Shape) => {
    const start = this.arrivals.get(s.id);
    if (start === undefined || this.reduce) return 1;
    const t = Math.min(
      1,
      (performance.now() - start) / clamp(200 * this.prefs.intensity, 150, 250),
    );
    if (t >= 1) this.arrivals.delete(s.id);
    else this.invalidate();
    return 1 - (1 - t) ** 3;
  };
  // Overscan dense views so a short pan can reuse the last composite.
  private overview?: HTMLCanvasElement;
  layer?: {
    image: HTMLCanvasElement;
    cam: Camera;
    page: Shape[];
    revision: number;
    bg: string;
    dpr: number;
  };
  protected prepareTransient() {}
  draw = () => {
    const start = performance.now();
    this.prepareTransient();
    this.frame = 0;
    const voice = this.voicePreview?.board === this.board.id &&
      this.voicePreview.page === this.pid ? this.voicePreview.row : undefined;
    const c = this.canvas.getContext("2d")!,
      a = this.top.getContext("2d")!,
      { zoom: z, x, y } = this.cam,
      d = this.dpr;
    const set = (ctx: CanvasRenderingContext2D) =>
      ctx.setTransform(d * z, 0, 0, d * z, d * x, d * y);
    const options = {
      z: z * d,
      clips: true,
      shadows: true,
      editing: this.state.edit?.id,
      motion: this.motion,
      dark: isDark(this.bg),
      image: (s: Shape) =>
        this.cache.image(
          s.asset!,
          // Give normal-sized references headroom to graduate from the
          // compressed preview. Keep the dense-board budget unchanged.
          (Math.max(s.w, s.h) * z * d * (s.reference && this.stats.visible <= 48 && Math.max(s.w,s.h)*z*d <= 256 ? 2 : 1)) /
            Math.max(
              0.001,
              Math.min(s.photo?.crop.w ?? 1, s.photo?.crop.h ?? 1),
            ),
          this.stats.visible > 450 &&
            Math.max(s.w, s.h) * z * d < 256 &&
            (s.photo?.crop.w ?? 1) >= 0.75 &&
            (s.photo?.crop.h ?? 1) >= 0.75,
          Math.hypot(
            (s.x + s.w / 2) * z + x - this.w / 2,
            (s.y + s.h / 2) * z + y - this.h / 2,
          ),
        ),
    };
    if (this.full) {
      this.full = false;
      c.resetTransform();
      c.fillStyle = this.bg;
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      set(c);
      const grid=patternStyle(this.prefs,this.bg);
      texture(c,this.viewport,grid.kind,z,grid);
      const l = this.layer,
        margin = 96;
      const reusable =
        l &&
        l.page === this.shapes &&
        l.revision === this.cache.revision &&
        l.bg === this.bg &&
        l.dpr === d &&
        l.cam.zoom === z &&
        Math.abs(l.cam.x - x) < margin &&
        Math.abs(l.cam.y - y) < margin &&
        !this.hidden.size &&
        !this.state.edit && !voice &&
        l.image.width === Math.ceil((this.w + margin * 2) * d) &&
        l.image.height === Math.ceil((this.h + margin * 2) * d);
      if (!reusable) {
        this.cache.begin();
        const shapes = this.index.query(expand(this.viewport, margin / z));
        this.stats.visible = shapes.length;
        this.layer = undefined;
        const dense =
          shapes.length > 350 && !this.hidden.size && !this.state.edit && !voice;
        let target = c;
        if (dense) {
          const image = (this.overview ??= document.createElement("canvas"));
          const width = Math.ceil((this.w + 2 * margin) * d),
            height = Math.ceil((this.h + 2 * margin) * d);
          if (image.width !== width) image.width = width;
          if (image.height !== height) image.height = height;
          target = image.getContext("2d")!;
          target.resetTransform();
          target.clearRect(0, 0, width, height);
          target.setTransform(
            d * z,
            0,
            0,
            d * z,
            d * (x + margin),
            d * (y + margin),
          );
          this.layer = {
            image,
            cam: this.cam,
            page: this.shapes,
            revision: this.cache.revision,
            bg: this.bg,
            dpr: d,
          };
        } else {
          this.overview = undefined;
        }
        for (const original of shapes) {
          const s = voice?.id === original.id ? voice : original;
          if (!this.hidden.has(s.id)) {
            if (
              s.photo &&
              Math.max(s.w, s.h) * z * d < 64 &&
              !s.rotation &&
              !s.flipX &&
              !s.flipY &&
              s.photo.crop.w === 1 &&
              s.photo.crop.h === 1 &&
              s.photo.brightness === 1 &&
              s.photo.saturation === 1 &&
              s.photo.contrast === 1 &&
              !s.photo.blur &&
              !s.photo.grayscale
            ) {
              const img = options.image(s);
              target.globalAlpha = s.opacity;
              if (img) target.drawImage(img, s.x, s.y, s.w, s.h);
              else {
                target.fillStyle = "#d5d8dc";
                target.fillRect(s.x, s.y, s.w, s.h);
              }
              target.globalAlpha = 1;
            } else paint(target, s, options);
          }
        }
        if (voice && !this.byId.has(voice.id)) paint(target, voice, options);
      }
      if (this.layer) {
        c.resetTransform();
        c.drawImage(
          this.layer.image,
          (x - this.layer.cam.x - margin) * d,
          (y - this.layer.cam.y - margin) * d,
        );
      }

      if (this.state.zoom !== z) this.ui.setState({ zoom: z });
    }
    a.resetTransform();
    a.clearRect(0, 0, this.top.width, this.top.height);
    set(a);
    for (const s of this.transient) paint(a, s, { ...options, drag: true });
    const story = this.state.tool === "story" && this.story;
    const r =
      story ||
      (this.transient.length && this.hidden.size
        ? union(this.transient.map((s) => bounds(s)))
        : this.selectedBox);
    a.strokeStyle = "#2d75e5";
    a.fillStyle = "#2d75e518";
    a.lineWidth = 1.4 / z;
    if (this.marquee) {
      const { x, y, w, h } = this.marquee;
      a.fillRect(x, y, w, h);
      a.strokeRect(x, y, w, h);
    }
    if (r && !this.state.edit) {
      if (story) {
        const v = this.viewport;
        a.fillStyle = "#171e304f";
        a.beginPath();
        a.rect(v.x, v.y, v.w, v.h);
        a.rect(r.x, r.y, r.w, r.h);
        a.fill("evenodd");
        a.lineWidth = 4 / z;
        const len = Math.min(25 / z, r.w * 0.25, r.h * 0.25);
        for (const p of handles(r)) {
          a.beginPath();
          a.moveTo(p.x, p.y + (p.y === r.y ? len : -len));
          a.lineTo(p.x, p.y);
          a.lineTo(p.x + (p.x === r.x ? len : -len), p.y);
          a.stroke();
        }
        if (this.preview) {
          const { c, z } = compose(this.preview, r, this.options, true);
          for (const s of this.index.query(r))
            paint(c, s, { ...this.options, z, image: options.image });
        }
      } else {
        a.strokeRect(r.x, r.y, r.w, r.h);
        a.fillStyle = "#fff";
        if (this.movable.length) {
          for (const p of handles(r)) {
            a.fillRect(p.x - 4 / z, p.y - 4 / z, 8 / z, 8 / z);
            a.strokeRect(p.x - 4 / z, p.y - 4 / z, 8 / z, 8 / z);
          }
          a.beginPath();
          const knob = this.rotationHandle(r);
          a.moveTo(knob.x, r.y);
          a.lineTo(knob.x, knob.y);
          a.stroke();
          a.beginPath();
          a.arc(knob.x, knob.y, 5 / z, 0, Math.PI * 2);
          a.fill();
          a.stroke();
        }
      }
    }
    const walk = this.walking;
    if (walk) {
      const v = this.viewport,
        r = walk.frame.rect;
      a.fillStyle = this.state.dark ? "#00000063" : "#24241b42";
      a.beginPath();
      a.rect(v.x, v.y, v.w, v.h);
      a.rect(r.x, r.y, r.w, r.h);
      a.fill("evenodd");
      a.strokeStyle = this.state.dark ? "#ffffff65" : "#3b352c55";
      a.lineWidth = 1 / z;
      a.strokeRect(r.x, r.y, r.w, r.h);
    }
    a.strokeStyle = "#e54a76";
    const v = this.viewport,
      g = this.guides;
    a.beginPath();
    if (g.x !== undefined) {
      a.moveTo(g.x, v.y);
      a.lineTo(g.x, v.y + v.h);
    }
    if (g.y !== undefined) {
      a.moveTo(v.x, g.y);
      a.lineTo(v.x + v.w, g.y);
    }
    a.stroke();
    this.cache.finish();
    this.cache.pump();
    this.stats.paints++;
    this.stats.paint = performance.now() - start;
  };
  rotationHandle(r: Rect) {
    const item = this.ids.size === 1 ? this.selected[0] : undefined;
    const mount = item && attachment(item);
    const tape =
      item && mount
        ? tapeBounds(item.w, item.h, mount)
        : undefined;
    const clearance = tape
      ? Math.max(
          0,
          tape.height / 2 +
            (tape.width * Math.abs(Math.sin(tape.angle))) / 2 -
            tape.y,
        )
      : 0;
    return { x: middle(r).x, y: r.y - clearance - 24 / this.cam.zoom };
  }
  handle(p: Pt, r = this.rect) {
    if (!r) return -1;
    if (
      this.state.tool !== "story" &&
      dist(p, this.rotationHandle(r)) < 10 / this.cam.zoom
    )
      return 4;
    return handles(r).findIndex((h) => dist(h, p) < 11 / this.cam.zoom);
  }
  override cancelBatch() {
    this.abort?.abort();
    super.cancelBatch();
  }
  async importFiles(files: File[], point = this.pointer || this.center, credit?: {title:string;source:string}, { keepGalleryOpen = false } = {}) {
    if (!files.length || !this.ready) return;
    if (this.busy) this.cancelBatch();
    const token = ++this.batch,
      abort = (this.abort = new AbortController()),
      p = world(this.cam, point),
      z = this.cam.zoom,
      rows: Shape[] = [],
      created: string[] = [];
    this.busy = files.length;
    if (keepGalleryOpen) {
      this.select([]);
      this.ui.setState({tool:"select",showStyles:false});
    } else this.tool("select");
    let x = p.x,
      y = p.y,
      rowH = 0;
    try {
      for (const [i, f] of files.entries()) {
        this.ui.setState({
          status:
            "Importing " + (i + 1) + " / " + files.length + " · Undo to cancel",
        });
        const a = await prepare(
          f,
          credit ? true : this.prefs.quality,
          this.prefs.original,
          abort.signal,
        );
        if (token !== this.batch) return;
        await this.repo.save(a);
        created.push(a.id);
        if (token !== this.batch) return;
        const factor =
          Math.min(
            1,
            Math.min(credit ? 200 : 510, this.w * 0.5) / a.w,
            Math.min(440, this.h * 0.61) / a.h,
          ) / z;
        const w = a.w * factor,
          h = a.h * factor;
        if (!i) {
          x -= w / 2;
          y -= h / 2;
        } else if (i % Math.ceil(Math.sqrt(files.length)) === 0) {
          x = rows[0].x;
          y += rowH + 32 / z;
          rowH = 0;
        }
        const s = shape(
          "image",
          { x, y, w, h },
          { ...this.prefs.style, opacity: 1 },
        );
        s.asset = a.id;
        if (credit) s.reference = referenceSchema.parse({
          id: uid(), title: credit.title, source: credit.source, note: "", created: Date.now(),
        });
        s.photo = {
          ...this.prefs.photo,
          clip: this.prefs.auto ? this.prefs.photo.clip : "None",
        };
        s.rotation = (this.prefs.angle * Math.PI) / 180;
        rows.push(s);
        rowH = Math.max(rowH, h);
        x += w + 28 / z;
      }
      this.arrivals.clear();
      this.add(rows);
      created.length = 0;
      for (const s of rows)
        if (s.photo?.animate) this.arrivals.set(s.id, performance.now());
      if (keepGalleryOpen) return true;
    } catch (err) {
      if (token === this.batch)
        this.message((err as Error).message + " Try importing again.");
    } finally {
      if (token === this.batch) {
        this.busy = 0;
        this.ui.setState({ status: "" });
      }
      for (const id of created) await this.repo.remove(id).catch(() => {});
    }
  }
  get trail() {
    return this.board.paperTrail ?? [];
  }
  /** Cached by immutable board snapshot: no repeated full-board scans per tray row. */
  private trailPresence?: { board: Board; ids: Set<string> };
  trailPlaced(id: string) {
    if (this.trailPresence?.board !== this.board) {
      const ids = new Set<string>();
      for (const page of this.board.pages)
        if (!page.deleted)
          for (const item of page.shapes)
            if (item.reference) ids.add(item.reference.id);
      this.trailPresence = { board: this.board, ids };
    }
    return this.trailPresence.ids.has(id);
  }
  async captureTrail(
    input: TrailInput,
    file?: File,
    signal = new AbortController().signal,
  ) {
    if (!this.ready || this.failed || this.repo.volatile)
      throw Error("Storage is unavailable. Save a backup before capturing.");
    if (this.trail.length >= 500)
      throw Error("This paper's tray is full (500 references).");
    const title = input.title.trim(),
      note = input.note.trim();
    if (!title || title.length > 120 || note.length > 4000)
      throw Error(
        "Enter a title up to 120 characters and a note up to 4,000 characters.",
      );
    const source = input.source?.trim()
      ? normalizeReferenceUrl(input.source)
      : undefined;
    if (
      (input.source?.trim() && !source) ||
      (input.source && /[\u0000-\u001f\u007f]/.test(input.source))
    )
      throw Error("Enter a valid http or https address without credentials.");
    if (input.kind === "link" && !source)
      throw Error("Enter the web address for this link.");
    const ref = referenceSchema.parse({
      id: uid(),
      title,
      note,
      source,
      created: Date.now(),
    });
    const boardId = this.board.id,
      repo = this.repo;
    const current = () =>
      !signal.aborted && this.board.id === boardId && this.repo === repo;
    let asset: string | undefined, created: string | undefined;
    try {
      if (input.kind === "image") {
        if (!file) throw Error("Choose a JPEG, PNG or WebP image.");
        const a = await prepare(
          file,
          this.prefs.quality,
          this.prefs.original,
          signal,
        );
        if (!current()) throw Error("Capture canceled.");
        // Repeated captures with identical stored bytes reuse one asset for this tray.
        for (const key of new Set(
          this.trail.flatMap((r) => (r.asset ? [r.asset] : [])),
        )) {
          const old = await repo.get(key);
          if (old && (await sameAsset(old, a))) {
            asset = key;
            break;
          }
          if (!current()) throw Error("Capture canceled.");
        }
        if (!asset) {
          await repo.save(a);
          created = asset = a.id;
        }
      }
      if (!current()) throw Error("Capture canceled.");
      if (this.trail.length >= 500)
        throw Error("This paper's tray is full (500 references).");
      const item = trailItemSchema.parse({ ...ref, kind: input.kind, asset });
      this.commitTrail([item, ...this.trail]);
      created = undefined;
    } finally {
      if (created) await repo.remove(created).catch(() => {});
    }
  }
  editTrail(id: string, input: Pick<TrailInput, "title" | "note" | "source">) {
    if (!this.ready || this.failed || this.repo.volatile)
      throw Error("Storage is unavailable.");
    const item = this.trail.find((r) => r.id === id);
    if (!item) throw Error("That reference is no longer available.");
    const raw = input.source || "";
    const source = raw.trim() ? normalizeReferenceUrl(raw) : undefined;
    if (
      (raw.trim() && !source) ||
      /[\u0000-\u001f\u007f]/.test(raw) ||
      (item.kind === "link" && !source)
    )
      throw Error("Enter a valid http or https address without credentials.");
    const ref = referenceSchema.parse({
      id: item.id,
      title: input.title.trim() || item.title,
      note: input.note.trim(),
      source,
      created: item.created,
    });
    const result = trailItemSchema.parse({ ...item, ...ref });
    const items = this.trail.map((r) => (r.id === id ? result : r));
    const changed: Shape[] = [];
    const pages = this.board.pages.map((p) => {
      if (!p.shapes.some((s) => s.reference?.id === id)) return p;
      return {
        ...p,
        shapes: p.shapes.map((s) => {
          if (s.reference?.id !== id) return s;
          // Update provenance only; placed note content may have been edited independently.
          const next = { ...s, reference: ref };
          if (p.id === this.pid) changed.push(next);
          return next;
        }),
      };
    });
    this.commit(pages, Array.from(this.ids), this.pid, "", changed, {
      paperTrail: items,
    });
  }
  removeTrail(id: string) {
    if (this.trail.some((r) => r.id === id))
      this.commitTrail(this.trail.filter((r) => r.id !== id));
  }
  async placeTrail(id: string, point?: Pt) {
    const row = await this.prepareTrailRow(id, point);
    if (!row || !this.ready || this.failed || this.repo.volatile ||
        this.trailPlaced(id) || !this.trail.some(item => item.id === id)) return false;
    this.ui.setState({ tool: "select", showStyles: false });
    this.commitTrail(this.trail, [row]);
    this.message("Reference added to this paper.");
    return true;
  }
  async placeTrailGrid(ids: string[]) {
    const board = this.board, page = this.pid, repo = this.repo;
    const valid = () => this.ready && !this.failed && !repo.volatile &&
      this.board === board && this.pid === page && this.repo === repo &&
      this.state.popup === "paperTrail";
    if (!valid() || ids.length < 2 || new Set(ids).size !== ids.length) return false;
    const rows: Shape[] = [];
    for (const id of ids) {
      const row = await this.prepareTrailRow(id);
      if (!row || !valid()) return false;
      rows.push(row);
    }
    const cols = Math.ceil(Math.sqrt(rows.length));
    const gap = 24 / this.cam.zoom;
    const cell = Math.max(...rows.map(r => Math.hypot(r.w, r.h))) + gap;
    const center = world(this.cam, { x: this.w / 2, y: this.h / 2 });
    rows.forEach((r, i) => {
      r.x = center.x + (i % cols - (cols - 1) / 2) * cell - r.w / 2;
      r.y = center.y + (Math.floor(i / cols) - (Math.ceil(rows.length / cols) - 1) / 2) * cell - r.h / 2;
    });
    this.ui.setState({ tool: "select", popup: "", showStyles: false });
    this.commitTrail(this.trail, rows);
    this.fit(true);
    return true;
  }
  private async prepareTrailRow(id: string, point?: Pt) {
    const item = this.trail.find((r) => r.id === id);
    if (
      !item ||
      this.trailPlaced(id) ||
      !this.ready ||
      this.failed ||
      this.repo.volatile
    )
      return false;
    const boardId = this.board.id,
      pageId = this.pid,
      repo = this.repo;
    const z = this.cam.zoom;
    const p = world(
      this.cam,
      point ?? {
        x: Math.max(100, (this.w - Math.min(310, this.w / 2)) / 2),
        y: this.h / 2,
      },
    );
    const reference = referenceSchema.parse({
      id: item.id,
      title: item.title,
      note: item.note,
      source: item.source,
      created: item.created,
    });
    let row: Shape;
    if (item.kind === "image") {
      const a = await repo.get(item.asset!);
      if (!a) {
        this.message("Reference image is missing. Restore a backup.");
        return false;
      }
      const factor =
        Math.min(
          1,
          Math.min(380, this.w * 0.43) / a.w,
          Math.min(320, this.h * 0.48) / a.h,
        ) / z;
      const w = a.w * factor,
        h = a.h * factor;
      row = shape(
        "image",
        { x: p.x - w / 2, y: p.y - h / 2, w, h },
        { ...this.prefs.style, opacity: 1 },
      );
      row.asset = a.id;
      row.photo = {
        ...this.prefs.photo,
        clip: this.prefs.auto ? this.prefs.photo.clip : "None",
      };
      row.rotation = (this.prefs.angle * Math.PI) / 180;
    } else {
      // A normal editable sticky note, not a new special canvas renderer.
      const w = Math.min(270, Math.max(140, this.w * 0.52)) / z;
      const h = Math.min(225, Math.max(140, this.h * 0.42)) / z;
      row = shape(
        "note",
        { x: p.x - w / 2, y: p.y - h / 2, w, h },
        {
          ...this.prefs.style,
          color: "#27251f",
          paper: "#fff4c5",
          opacity: 1,
          fontSize: Math.min(500, Math.max(6, 19 / z)),
          align: "left",
          fit: true,
        },
      );
      if (this.prefs.noteTape) row.noteTape = this.prefs.noteTape;
      row.text = [item.title, item.note, item.source]
        .filter(Boolean)
        .join("\n\n");
    }
    if (
      this.board.id !== boardId ||
      this.pid !== pageId ||
      this.repo !== repo ||
      !this.trail.some((r) => r.id === id) ||
      this.trailPlaced(id)
    )
      return false;
    row.reference = reference;
    return row;
  }
  private portalHistory: { board: string; page: string; camera: Camera }[] = [];
  private portalBusy = false;
  private portalHistoryRepo?: Document["repo"];
  private resetPortalOwner() {
    if (this.portalHistoryRepo !== this.repo) {
      this.portalHistoryRepo = this.repo;
      this.portalHistory = [];
    }
  }
  get portalNavigationReady() {
    return this.ready && !this.busy && !this.state.edit && !this.portalBusy;
  }
  get canReturnPortal() {
    return (
      this.portalHistoryRepo === this.repo && this.portalHistory.length > 0
    );
  }
  async createPortal(targetBoard: string, targetPage: string, label = "") {
    if (!this.ready || this.failed || this.repo.volatile)
      throw Error("Save this board before creating a link.");
    if (this.busy || this.state.edit || this.portalBusy)
      throw Error("Finish the current edit or import first.");
    const origin = this.board.id,
      originPage = this.pid,
      repo = this.repo;
    if (targetBoard === origin && targetPage === originPage)
      throw Error("Choose a different paper or page.");
    const target =
      targetBoard === origin ? this.board : await repo.getBoard(targetBoard);
    const page = target?.pages.find((p) => p.id === targetPage && !p.deleted);
    if (!target || !page) throw Error("That paper is unavailable.");
    if (
      this.board.id !== origin ||
      this.pid !== originPage ||
      repo !== this.repo ||
      this.busy ||
      this.state.edit ||
      this.portalBusy
    )
      throw Error("The active paper changed.");
    const metadata = portalSchema.parse({
      board: targetBoard,
      page: targetPage,
      preview: portalPreview(page),
    });
    const center = world(this.cam, this.center);
    const z = this.cam.zoom;
    const w = Math.max(160, Math.min(290, this.w * 0.64)) / z,
      h = Math.max(140, Math.min(220, this.h * 0.44)) / z;
    const row = shape(
      "note",
      { x: center.x - w / 2, y: center.y - h / 2, w, h },
      {
        ...this.prefs.style,
        paper: "#fffaf0",
        color: "#28352c",
        fontSize: Math.min(500, Math.max(6, 18 / z)),
        opacity: 1,
        align: "left",
      },
    );
    row.portal = metadata;
    row.text = (
      label.trim() ||
      (targetBoard === origin ? page.name : target.name + " · " + page.name)
    ).slice(0, 150);
    this.tool("select");
    this.add([row]);
    this.message("Linked paper added.");
  }
  private async navigatePortal(
    target: Pick<Portal, "board" | "page">,
    restore?: Camera,
  ): Promise<"opened" | "unavailable" | "blocked"> {
    if (this.portalBusy || !this.ready) return "blocked";
    if (this.busy || this.state.edit) {
      this.message("Finish the current edit or import first.");
      return "blocked";
    }
    const repo = this.repo,
      originBoard = this.board,
      origin = originBoard.id,
      originPage = this.pid;
    this.portalBusy = true;
    try {
      await this.flush();
      if (
        this.board !== originBoard ||
        this.pid !== originPage ||
        this.repo !== repo ||
        this.busy ||
        this.state.edit
      )
        throw Error("The active paper changed.");
      if (this.failed || repo.volatile)
        throw Error(
          "Save a backup before navigating. This paper has unsaved changes.",
        );
      const b =
        target.board === origin
          ? this.board
          : await repo.getBoard(target.board);
      if (
        this.board !== originBoard ||
        this.pid !== originPage ||
        this.repo !== repo ||
        this.busy ||
        this.state.edit
      )
        throw Error("The active paper changed.");
      if (!b?.pages.some((p) => p.id === target.page && !p.deleted)) {
        this.message("Linked paper is unavailable or was deleted.");
        return "unavailable";
      }
      if (target.board !== origin) {
        await this.open(b, () =>
          this.repo === repo && this.board === originBoard && this.pid === originPage &&
          !this.busy && !this.state.edit && !this.failed && !repo.volatile,
        );
      }
      if (
        this.repo !== repo ||
        this.board.id !== target.board ||
        !this.board.pages.some((p) => p.id === target.page && !p.deleted)
      )
        throw Error("The active paper changed.");
      this.pageAction("open", target.page);
      this.ui.setState({ popup: "", showStyles: false, tool: "select" });
      if (restore) this.camera({ ...restore });
      else this.fit();
      return "opened";
    } catch (err) {
      this.message(
        err instanceof Error ? err.message : "Could not open linked paper.",
      );
      return "blocked";
    } finally {
      this.portalBusy = false;
    }
  }
  async followPortal(portal: Portal) {
    this.resetPortalOwner();
    if (portal.board === this.board.id && portal.page === this.pid) {
      this.message("This link points to the current page.");
      return false;
    }
    const repo = this.repo;
    const returnTo = {
      board: this.board.id,
      page: this.pid,
      camera: { ...this.cam },
    };
    if (
      (await this.navigatePortal(portal)) !== "opened" ||
      this.repo !== repo ||
      this.portalHistoryRepo !== repo ||
      this.board.id !== portal.board ||
      this.pid !== portal.page
    )
      return false;
    this.portalHistory.push(returnTo);
    if (this.portalHistory.length > 32) this.portalHistory.shift();
    this.refresh();
    this.message("Opened linked paper.");
    return true;
  }
  async returnPortal() {
    this.resetPortalOwner();
    const target = this.portalHistory[this.portalHistory.length - 1];
    if (!target) return false;
    const repo = this.repo;
    const result = await this.navigatePortal(target, target.camera);
    if (
      repo !== this.repo ||
      this.portalHistoryRepo !== repo ||
      this.portalHistory[this.portalHistory.length - 1] !== target
    )
      return false;
    if (result !== "opened") {
      if (result === "unavailable") {
        this.portalHistory.pop();
        this.refresh();
        this.message(
          "Previous paper is unavailable. The saved return link was removed.",
        );
      }
      return false;
    }
    this.portalHistory.pop();
    this.refresh();
    this.message("Previous paper view restored.");
    return true;
  }
  linkedFile?: WhiteboardFile;
  get canLinkFile() { return !!filePicker(); }
  override schedule(doc = false) {
    super.schedule(doc);
    if (doc) this.linkedFile?.queue(this.board);
  }
  async toggleFileSave() {
    if (this.linkedFile) {
      const file = this.linkedFile;
      await file.flush();
      if (file === this.linkedFile) {
        this.linkedFile = undefined;
        this.refresh();
        this.message("File autosave stopped. Browser autosave stays on.");
      }
      return;
    }
    const id = this.board.id, repo = this.repo;
    try {
      const handle = await chooseFile(this.board.name);
      if (id !== this.board.id || repo !== this.repo || this.linkedFile) return;
      if (!handle.name.toLowerCase().endsWith(".paperboard"))
        throw Error("Choose a .paperboard file.");
      const file: WhiteboardFile = new WhiteboardFile(id, handle, repo, reason => {
        if (file === this.linkedFile) this.linkedFile = undefined;
        this.refresh();
        this.message("File autosave stopped. " + reason, true);
      });
      this.linkedFile = file;
      this.refresh();
      file.queue(this.board);
      await file.flush();
      if (file === this.linkedFile)
        this.message("Autosaving to " + handle.name + " while this paper is open.");
    } catch (err) {
      if ((err as Error).name !== "AbortError")
        this.message("Could not link the file. Use Save whiteboard to download a copy.");
    }
  }
  async saveShortcut() {
    const file = this.linkedFile;
    if (!file) return this.backup();
    file.queue(this.board);
    await file.flush();
    if (file === this.linkedFile) this.message("Saved " + file.handle.name);
  }
  async backup() {
    try {
      const board = this.board;
      download(await pack(board, this.repo), boardFilename(board.name));
    } catch (e) {
      this.message((e as Error).message);
    }
  }
  async restore(file: File) {
    try {
      const repo = this.repo, origin = this.board.id;
      const current = () => this.ready && this.repo === repo && this.board.id === origin
        && !this.failed && !repo.volatile && !this.dirty && !this.saving;
      await this.flush();
      if (!current()) return this.message("Save your current paper before importing.");
      const b = await restoreArchive(file, repo);
      await this.flush();
      if (!current()) return this.message("The active paper changed. Retry the import.");
      await this.open(b, current);
      this.fit();
      await this.flush();
      if (this.board.id === b.id && !this.failed) this.message("Imported and saved as a new editable paper.");
    } catch {
      this.message(
        "Unable to restore this backup. Check the file and available storage.",
      );
    }
  }
  private walkState?: {
    board: string;
    frame: string;
    page: string;
    camera: Camera;
    viewCamera: Camera;
    tool: Tool;
    ids: string[];
  };
  get storyFrames() {
    return this.board.storyFrames || [];
  }
  private walkCache?: { board: Board; frames: StoryFrame[] };
  get walkFrames() {
    if (this.walkCache?.board !== this.board)
      this.walkCache = {
        board: this.board,
        frames: availableStoryFrames(this.board),
      };
    return this.walkCache.frames;
  }
  get walking() {
    const walk = this.walkState;
    if (!walk || walk.board !== this.board.id) return undefined;
    const frames = this.walkFrames,
      index = frames.findIndex((f) => f.id === walk.frame);
    return index < 0 || frames[index].page !== this.pid
      ? undefined
      : { frame: frames[index], index, total: frames.length };
  }
  addStoryFrame(label = "") {
    if (!this.story) return false;
    if (this.storyFrames.length >= 100) {
      this.message("This storyboard already has 100 frames.");
      return false;
    }
    const parsed = storyFrameSchema.safeParse({
      id: uid(),
      page: this.pid,
      label:
        label.trim().slice(0, 120) || "Frame " + (this.storyFrames.length + 1),
      rect: { ...this.story },
    });
    if (!parsed.success) {
      this.message("Choose a valid Story Frame first.");
      return false;
    }
    this.commitStoryFrames([...this.storyFrames, parsed.data]);
    this.message("Frame added to storyboard.");
    return true;
  }
  changeStoryFrame(
    id: string,
    action: "rename" | "up" | "down" | "remove",
    label = "",
  ) {
    const frames = this.storyFrames.slice(),
      source = frames.findIndex((f) => f.id === id);
    if (source < 0) return;
    if (action === "rename") {
      const text = label.trim().slice(0, 120);
      if (!text || text === frames[source].label) return;
      frames[source] = { ...frames[source], label: text };
    } else if (action === "remove") frames.splice(source, 1);
    else {
      const dest = source + (action === "up" ? -1 : 1);
      if (dest < 0 || dest >= frames.length) return;
      frames.splice(dest, 0, frames.splice(source, 1)[0]);
    }
    this.commitStoryFrames(frames);
  }
  startWalk(id?: string) {
    if (!this.portalNavigationReady) {
      this.message("Finish the current edit or import first.");
      return false;
    }
    const frames = this.walkFrames,
      start = id ? frames.find((f) => f.id === id) : frames[0];
    if (!start) {
      this.message("Add a Story Frame to begin.");
      return false;
    }
    if (!this.walking)
      this.walkState = {
        board: this.board.id,
        frame: start.id,
        page: this.pid,
        camera: { ...this.cam },
        viewCamera: { ...this.cam },
        tool: this.state.tool,
        ids: [...this.ids],
      };
    this.showWalkFrame(start);
    return true;
  }
  private showWalkFrame(frame: StoryFrame) {
    if (!this.walkState || this.board.id !== this.walkState.board) return;
    this.walkState.frame = frame.id;
    super.tool("select");
    // Presentation state is transient. Do not visit via the persisted page action,
    // nor write fit cameras into the user's per-page editing camera map.
    this.pid = frame.page;
    this.walkState.viewCamera = frameCamera(frame.rect, this.w, this.h);
    this.ids = new Set();
    this.rebuild();
    this.refresh();
  }
  stepWalk(delta: number) {
    const walk = this.walking;
    if (!walk) return;
    const target = this.walkFrames[walk.index + delta];
    if (target) this.showWalkFrame(target);
  }
  stopWalk(restore = true) {
    const previous = this.walkState;
    this.walkState = undefined;
    if (!previous || this.board.id !== previous.board) return;
    if (
      restore &&
      this.board.pages.some((p) => p.id === previous.page && !p.deleted)
    ) {
      super.pageAction("open", previous.page);
      this.camera({ ...previous.camera });
      super.tool(previous.tool);
      this.select(previous.ids.filter((id) => this.byId.has(id)));
    }
    this.refresh();
  }
  override async open(board?: Board, stillCurrent?: () => boolean) {
    this.stopWalk();
    const file = this.linkedFile;
    if (file) await file.flush();
    await super.open(board, stillCurrent);
    if (file && this.linkedFile === file && file.id !== this.board.id) {
      this.linkedFile = undefined;
      this.refresh();
    }
  }
  override tool(tool: Tool) {
    if (this.walking) this.stopWalk();
    super.tool(tool);
  }
  override pageAction(action: string, id = this.pid, name = "") {
    // An explicit page action exits the presentation rather than accidentally editing the wrong frame.
    if (this.walking) this.stopWalk(false);
    super.pageAction(action, id, name);
  }
  async exportWalkFrame() {
    const walk = this.walking;
    if (!walk) return;
    try {
      const o = { ...this.options },
        r = walk.frame.rect;
      const result = await renderExport(r, o, this.index.query(r), this.repo);
      download(
        result,
        "Story-frame-" + (walk.index + 1) + "." + o.format.toLowerCase(),
      );
      this.message("Story frame exported.");
    } catch (e) {
      this.message((e as Error).message);
    }
  }
  async exportImage(mode: "copy" | "download" | "raw", story = false) {
    try {
      if (mode === "raw") {
        const a = await this.repo.get(this.selected[0].asset!);
        if (!a) throw Error("Missing photo");
        await copyImage(a.original || a.file);
      } else {
        const shapes = this.ids.size ? this.selected : this.shapes;
        if (!story && !shapes.length)
          throw Error("Add something to the board first.");
        const r = story
          ? this.story!
          : expand(union(shapes.map((s) => bounds(s, true))), 12);
        const scale = Math.min(2, 4096 / Math.max(r.w, r.h));
        const o = story
          ? { ...this.options }
          : {
              ...initial,
              width: Math.max(1, Math.round(r.w * scale)),
              height: Math.max(1, Math.round(r.h * scale)),
              background: this.bg,
              texture: patternStyle(this.prefs, this.bg).kind,
              patternStyle: patternStyle(this.prefs, this.bg),
            };
        if (mode === "copy") o.format = "PNG";
        const result = await renderExport(
          r,
          o,
          story
            ? this.index.query(r)
            : shapes.slice().sort((a, b) => a.z - b.z),
          this.repo,
        );
        if (mode === "copy") await copyImage(result);
        else
          download(
            result,
            (story ? "Story" : "Board") + "." + o.format.toLowerCase(),
          );
      }
      this.message(
        mode === "download" ? "Image exported" : "Copied to clipboard",
      );
    } catch (e) {
      this.message((e as Error).message);
    }
  }
  centerStory() {
    if (!this.story || !this.shapes.length) return;
    const center = middle(union(this.shapes.map((s) => bounds(s, true))));
    this.story = {
      ...this.story,
      x: center.x - this.story.w / 2,
      y: center.y - this.story.h / 2,
    };
    this.refresh();
  }
  setOptions(p: Partial<Options>) {
    this.options = { ...this.options, ...p };
    if (this.story && (p.width || p.height)) {
      const r = this.story,
        w = (r.h * this.options.width) / this.options.height;
      this.story = { ...r, x: r.x + (r.w - w) / 2, w };
    }
    this.refresh();
  }
}
function cameraDefault(): Camera {
  return { version: 1, zoom: 1, x: 0, y: 0 };
}
