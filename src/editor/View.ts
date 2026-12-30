import { binderBounds } from "./clip";
import { Document } from "./Document";
import {
  type Camera,
  type Pt,
  type Rect,
  type Shape,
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
import { pack, restoreArchive } from "../storage/archive";
import {
  compose,
  copyImage,
  download,
  initial,
  renderExport,
  type Options,
} from "../features/export";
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
    return this.prefs.paper === "Custom"
      ? this.prefs.background
      : this.prefs.paper === "White"
        ? "#ffffff"
        : this.prefs.paper === "Charcoal" || this.state.dark
          ? "#202124"
          : "#f8f9fb";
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
  camera(c: Camera) {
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
  layer?: {
    image: HTMLCanvasElement;
    cam: Camera;
    page: Shape[];
    revision: number;
    bg: string;
    dpr: number;
  };
  draw = () => {
    const start = performance.now();
    this.frame = 0;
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
      dark: this.bg === "#202124",
      image: (s: Shape) =>
        this.cache.image(
          s.asset!,
          Math.max(s.w, s.h) * z * d,
          this.stats.visible > 450 && Math.max(s.w, s.h) * z * d < 256,
        ),
    };
    if (this.full) {
      this.full = false;
      c.resetTransform();
      c.fillStyle = this.bg;
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      set(c);
      texture(c, this.viewport, this.prefs.paper, z);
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
        !this.state.edit &&
        l.image.width === Math.ceil((this.w + margin * 2) * d) &&
        l.image.height === Math.ceil((this.h + margin * 2) * d);
      if (!reusable) {
        this.cache.begin();
        const shapes = this.index.query(expand(this.viewport, margin / z));
        this.stats.visible = shapes.length;
        this.layer = undefined;
        const dense =
          shapes.length > 350 && !this.hidden.size && !this.state.edit;
        let target = c;
        if (dense) {
          const image = document.createElement("canvas");
          image.width = Math.ceil((this.w + 2 * margin) * d);
          image.height = Math.ceil((this.h + 2 * margin) * d);
          target = image.getContext("2d")!;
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
        }
        for (const s of shapes)
          if (!this.hidden.has(s.id)) {
            if (
              s.photo &&
              Math.max(s.w, s.h) * z * d < 64 &&
              !s.rotation &&
              !s.flipX &&
              !s.flipY &&
              s.photo.crop.w === 1 &&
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
        const one = this.hidden.size ? this.transient[0] : this.selected[0];
        if (
          this.ids.size === 1 &&
          one?.photo?.clip === "Wood binder" &&
          !one.rotation &&
          !one.flipY
        ) {
          const { mid, width } = binderBounds(r.w, r.h, one.photo);
          const cx = r.x + (one.flipX ? r.w - mid : mid);
          a.beginPath();
          a.moveTo(cx - width / 2, r.y);
          a.lineTo(r.x, r.y);
          a.lineTo(r.x, r.y + r.h);
          a.lineTo(r.x + r.w, r.y + r.h);
          a.lineTo(r.x + r.w, r.y);
          a.lineTo(cx + width / 2, r.y);
          a.stroke();
        } else a.strokeRect(r.x, r.y, r.w, r.h);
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
    this.cache.pump();
    this.stats.paints++;
    this.stats.paint = performance.now() - start;
  };
  rotationHandle(r: Rect) {
    const item = this.ids.size === 1 ? this.selected[0] : undefined;
    const p = item?.photo;
    let x = middle(r).x;
    if (p?.clip === "Wood binder") {
      const right = (p.place === "Right") !== item!.flipX;
      x = r.x + r.w * (right ? 0.13 : 0.87);
    }
    return { x, y: r.y - 24 / this.cam.zoom };
  }
  handle(p: Pt) {
    const r = this.rect;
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
  async importFiles(files: File[], point = this.pointer || this.center) {
    if (!files.length || !this.ready) return;
    if (this.busy) this.cancelBatch();
    const token = ++this.batch,
      abort = (this.abort = new AbortController()),
      p = world(this.cam, point),
      z = this.cam.zoom,
      rows: Shape[] = [],
      created: string[] = [];
    this.busy = files.length;
    this.tool("select");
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
          this.prefs.quality,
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
            Math.min(510, this.w * 0.5) / a.w,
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
  async backup() {
    try {
      download(await pack(this.board, this.repo), "Board.paperboard");
    } catch (e) {
      this.message((e as Error).message);
    }
  }
  async restore(file: File) {
    try {
      const b = await restoreArchive(file, this.repo);
      await this.open(b);
      this.fit();
      this.message("Restored as a new local board");
    } catch {
      this.message(
        "Unable to restore this backup. Check the file and available storage.",
      );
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
