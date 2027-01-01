import { confirmedVoiceText } from "../features/liveDraft";
import { Cloud, type Account } from "../storage/cloud";
import {
  chord,
  keyLabel,
  keysFor,
  readBindings,
  resolve,
  storageKey,
  type Bindings,
  type Command,
} from "./shortcuts";
import { Local } from "../storage/local";
import { View, handles } from "./View";
import { previewSamples } from "./inkPreview";
import { stabilizationLevel, StrokeStabilizer } from "./stabilizer";
import {
  type Camera,
  type Pt,
  type Rect,
  type Shape,
  type Sample,
  type Tool,
  uid,
  isInk,
  isText,
  middle,
  shape,
} from "./model";
import {
  anchored,
  world,
  bounds,
  box,
  dist,
  expand,
  hit,
  rotate,
  local,
  pathShape,
  resize,
  split,
  clones,
  union,
} from "./geometry";
import { layout } from "./render";
import { copyImage } from "../features/export";
import { Cache } from "../features/cache";
type Gesture = {
  id: number;
  mode: Tool | "move" | "rotate" | "scale" | "marquee";
  p: Pt;
  start: Pt;
  cam: Camera;
  ids: Set<string>;
  original?: Rect;
  story?: Rect;
  handle: number;
  rows: Shape[];
  samples: Sample[];
  previewCount?: number;
  prediction?: Sample;
  stabilizer?: StrokeStabilizer;
  seed?: Shape;
  erased: Map<string, Shape[]>;
  shift: boolean;
  areaInput?: boolean;
  clickTarget?: Shape;
};

const sample = (p: Pt, e: PointerEvent): Sample => [
  p.x,
  p.y,
  e.pointerType === "pen" ? e.pressure : 0.5,
];
const angle = (p: Pt, c: Pt) => Math.atan2(p.y - c.y, p.x - c.x);
// Native dialogs own focus, key handling and clipboard operations.
const keyboardDialogs = [
  "palette",
  "account",
  "help",
  "settings",
  "searchAll",
  "savedViews",
  "photoView",
];
// Keep the exact drawing point visible against both light and dark artwork.
const nib = `<svg xmlns="http://www.w3.org/2000/svg" width="25" height="25" fill="none">
  <circle cx="12.5" cy="12.5" r="5.5" stroke="white" stroke-opacity=".92" stroke-width="2.6"/>
  <circle cx="12.5" cy="12.5" r="5.5" stroke="#262628" stroke-width="1.25"/>
</svg>`;
const outlinedCursor = `url("data:image/svg+xml,${encodeURIComponent(nib)}") 12 12, crosshair`;
export function drawingCursor(tool: Tool) {
  return tool === "pencil" || tool === "draw" ? outlinedCursor : "crosshair";
}

export class Editor extends View {
  cloud?: Cloud;
  private clipboardToken = "";
  photoMenu?: { x: number; y: number; photo: Shape };
  async copyPhoto(photo: Shape, token = uid()) {
    if (!photo.asset) return;
    if (typeof navigator.clipboard?.write !== "function" || typeof ClipboardItem === "undefined") {
      this.message("Clipboard unavailable. Open Full view and copy the image there.");
      return;
    }
    this.clipboard = [photo];
    this.clipboardToken = token;
    try {
      const file = this.repo.get(photo.asset).then(asset => {
        if (!asset) throw Error("Missing photo");
        return asset.file;
      });
      await copyImage(file, token);
      if (this.clipboardToken === token) this.message("Image copied");
    } catch {
      this.message("Could not copy. Check clipboard permissions or copy from Full view.");
    }
  }
  previewAsset = "";
  viewPhoto(asset: string) {
    this.previewAsset = asset;
    this.ui.setState({ popup: "photoView", showStyles: false });
  }
  constructor(
    readonly account?: Account,
    readonly accountsEnabled = false,
  ) {
    super();
  }

  shortcuts: Bindings = {};
  mac = false;
  panKey = "";
  eraseKey = "";
  shortcut(id: Command) {
    if (id === "zoomIn" && this.shortcuts.zoomIn === undefined) return "+";
    return keyLabel(keysFor(this.shortcuts, id)[0] || "", this.mac);
  }
  hint(id: Command, name: string) {
    const key = this.shortcut(id);
    return key ? name + " (" + key + ")" : name;
  }
  updateBindings(next: Bindings) {
    this.shortcuts = next;
    this.ui.setState({ version: this.state.version + 1 });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  }
  gesture?: Gesture;
  touches = new Map<number, Pt>();
  pinch?: { cam: Camera; distance: number; mid: Pt };
  generation = 0;
  mount(
    canvas: HTMLCanvasElement,
    top: HTMLCanvasElement,

    pick: () => void,
    pickBackup: () => void,
  ) {
    const gen = ++this.generation;
    this.mac = /Mac|iPad|iPhone/.test(navigator.platform);
    try {
      this.shortcuts = readBindings(localStorage.getItem(storageKey));
    } catch {
      /* Session only */
    }
    this.canvas = canvas;
    this.top = top;

    this.pick = pick;
    this.pickBackup = pickBackup;
    const controller = new AbortController(),
      opt = { signal: controller.signal };
    const dark = matchMedia("(prefers-color-scheme:dark)"),
      reduced = matchMedia("(prefers-reduced-motion:reduce)");
    const env = () => {
      this.systemDark = dark.matches;
      this.systemReduced = reduced.matches;
      this.refresh();
    };
    const cloud = (this.cloud = this.account
      ? new Cloud(this.account, this.warn, (sync) => this.ui.setState({ sync }))
      : undefined);
    this.repo = cloud ?? new Local(this.warn);
    if (cloud) {
      const sync = () => {
        if (this.ready) void cloud.sync();
      };
      window.addEventListener("online", sync, opt);
      window.addEventListener("focus", sync, opt);
    } else {
      const clean = () => { if (this.ready) void this.repo.binItems().catch(() => {}); };
      window.addEventListener("focus", clean, opt);
      const timer = window.setInterval(clean, 3600000);
      controller.signal.addEventListener("abort", () => clearInterval(timer));
    }
    window.addEventListener(
      "storage",
      (ev) => {
        if (ev.key === "sb-session-change")
          void this.flush().finally(() => location.reload());
      },
      opt,
    );
    this.cache = new Cache(
      this.repo,
      () => this.invalidate(),
      (m) => this.message(m),
    );
    this.invalidate = this.request;
    env();
    this.resizeView();

    dark.addEventListener("change", env, opt);
    reduced.addEventListener("change", env, opt);
    const repo = this.repo;
    void (async () => {
      try {
        if (!cloud) await repo.binItems();
        const key = cloud ? undefined : await repo.latest();
        const b = cloud
          ? await cloud.start()
          : key
            ? await repo.getBoard(key)
            : undefined;
        if (gen === this.generation) {
          await this.open(b);
          if (cloud) {
            await this.flush();
            if (cloud.importMessage) this.message(cloud.importMessage, cloud.importMessage.includes("incomplete"));
            void cloud.sync();
          }
        }
      } catch {
        if (gen === this.generation) {
          this.ready = true;
          if (cloud) {
            this.message(
              "Could not open your cloud board. Reload to retry or create a new board. Your guest boards are unchanged.",
              true,
            );
            return;
          }
          this.repo.volatile = true;
          this.warn(
            "Browser storage unavailable. Changes may be lost. Export before leaving.",
          );
        }
      }
    })();
    // Blank destinations are never pointer targets. Cancel at the next
    // deliberate pointer action before its normal canvas/tool/board handler.
    document.addEventListener("pointerdown", (ev) => {
      if (!(ev.target instanceof Element && ev.target.closest("[data-voice-control]")))
        this.dismissEmptyArea();
    }, { ...opt, capture: true });
    top.addEventListener("pointerdown", this.down, opt);
    top.addEventListener("pointermove", this.move, opt);
    top.addEventListener("pointerup", this.up, opt);
    top.addEventListener("lostpointercapture", this.cancelPointer, opt);
    top.addEventListener("pointercancel", this.cancelPointer, opt);
    // Browser Copy image targets the transparent input canvas. Use the
    // photograph hit at this point, independent of the current selection.
    top.addEventListener("contextmenu", (ev) => {
      if (!this.ready || this.walking || this.state.edit) return;
      const photo = this.index.pick(world(this.cam, this.xy(ev)), 4 / this.cam.zoom);
      if (photo?.kind !== "image" || !photo.asset) return;
      ev.preventDefault();
      this.photoMenu = { x: ev.clientX, y: ev.clientY, photo };
      this.ui.setState({ popup: "photoMenu", showStyles: false, version: this.state.version + 1 });
    }, opt);
    top.addEventListener(
      "dblclick",
      (ev) => {
        if (this.walking || this.state.tool !== "select") return;
        const p = world(this.cam, this.xy(ev)),
          s = this.index.pick(p, 4 / this.cam.zoom);
        if (s?.portal) {
          void this.followPortal(s.portal);
          return;
        }
        if (s?.kind === "image" && s.asset) {
          this.viewPhoto(s.asset);
          return;
        }
        if (!s && this.insideSelection(p, this.rect)) return;
        if (!s || (isText(s) && !s.locked))
          this.edit(s || this.newText(p, false), false, false, s ? local(s, p) : undefined);
      },
      opt,
    );
    top.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        if (this.walking || (this.state.edit && !this.dismissEmptyArea())) return;
        const d = ev.deltaMode === 1 ? 16 : 1;
        if (
          ev.ctrlKey ||
          ev.metaKey ||
          (!this.prefs.trackpad && !ev.shiftKey && !ev.deltaX)
        )
          this.zoom(
            Math.exp(
              -ev.deltaY *
                d *
                (ev.ctrlKey ? 0.009 : 0.002) *
                this.prefs.zoomSpeed,
            ),
            this.xy(ev),
          );
        else
          this.camera({
            ...this.cam,
            x: this.cam.x - (ev.shiftKey ? ev.deltaY : ev.deltaX) * d,
            y: this.cam.y - (ev.shiftKey ? 0 : ev.deltaY) * d,
          });
      },
      { ...opt, passive: false },
    );
    window.addEventListener(
      "resize",
      () => {
        this.resizeView();
      },
      opt,
    );
    window.addEventListener(
      "storage",
      (ev) => {
        if (ev.key === storageKey || ev.key === null) {
          this.shortcuts = readBindings(ev.newValue);
          this.ui.setState({ version: this.state.version + 1 });
        }
      },
      opt,
    );
    window.addEventListener("keydown", this.key, opt);
    window.addEventListener(
      "keyup",
      (ev) => {
        if (this.eraseKey === (ev.code || ev.key)) this.eraseKey = "";
        if (this.panKey && this.panKey === (ev.code || ev.key)) {
          this.panKey = "";
          this.ui.setState({ space: false });
        }
      },
      opt,
    );
    window.addEventListener(
      "blur",
      () => {
        this.cancel();
        this.eraseKey = "";
        this.panKey = "";
        this.ui.setState({ space: false });
      },
      opt,
    );
    window.addEventListener(
      "paste",
      (ev) => {
        if (!ev.clipboardData || this.walking) return;
        const c = ev.clipboardData,
          files = Array.from(c.files.length ? c.files : Array.from(c.items ?? [])
            .map(item => item.getAsFile()).filter((f): f is File => !!f)),
          txt = c.getData("text/plain"),
          localShapes = this.clipboard.length && this.clipboardToken &&
            (c.getData("application/x-paperboard") === this.clipboardToken ||
              c.getData("text/html").includes('data-paperboard-local="' + this.clipboardToken + '"'));
        if (this.typing(ev)) {
          // Area text stays native for plain text. File or app-shape paste
          // retains the pre-existing canvas import/clone workflow.
          const target = ev.target;
          if (!this.state.editArea || !this.state.edit ||
              !(target instanceof HTMLTextAreaElement) ||
              target.dataset.areaInput !== "true" ||
              (!files.length && !localShapes)) return;
          ev.preventDefault();
          this.finishText(this.state.edit, target.value, !target.value.trim());
          this.top.focus({ preventScroll: true });
        }
        if (files.length && !localShapes) {
          ev.preventDefault();
          void this.importFiles(files);
          return;
        }
        if (localShapes) {
          ev.preventDefault();
          const r = union(this.clipboard),
            p = world(this.cam, this.pointer || this.center);
          this.tool("select");
          this.add(
            clones(this.clipboard, p.x - middle(r).x, p.y - middle(r).y),
          );
        } else if (txt) {
          ev.preventDefault();
          const s = this.newText(
            world(this.cam, this.pointer || this.center),
            false,
          );
          this.finishText(s, txt);
        }
      },
      opt,
    );
    const copy = (ev: ClipboardEvent) => {
      if (this.typing(ev) || !this.ids.size) return;
      ev.preventDefault();
      this.clipboard = this.selected;
      const token = this.clipboardToken = uid();
      ev.clipboardData?.setData("application/x-paperboard", token);
      ev.clipboardData?.setData(
        "text/html",
        '<span data-paperboard-local="' + token + '">Paperboard selection</span>',
      );
      ev.clipboardData?.setData(
        "text/plain",
        this.selected.map((s) => s.text || "").join("\n"),
      );
      const photo = this.clipboard.length === 1 ? this.clipboard[0] : undefined;
      if (photo?.kind === "image" && photo.asset) {
        void this.copyPhoto(photo, token);
      }
      if (ev.type === "cut") this.remove();
    };
    window.addEventListener("copy", copy, opt);
    window.addEventListener("cut", copy, opt);
    top.addEventListener("dragover", (ev) => ev.preventDefault(), opt);
    top.addEventListener(
      "drop",
      (ev) => {
        ev.preventDefault();
        if (this.walking) return;
        const trailId = ev.dataTransfer?.getData(
          "application/x-secondbrain-trail",
        );
        if (trailId) {
          void this.placeTrail(trailId, this.xy(ev)).catch(() =>
            this.message("Could not place this reference. Try again."),
          );
          return;
        }
        const files = Array.from(ev.dataTransfer?.files || []);
        if (files.some(file => /\.(paperboard|zip)$/i.test(file.name))) {
          if (files.length !== 1) this.message("Drop one whiteboard at a time.");
          else void this.restore(files[0]);
          return;
        }
        void this.importFiles(files, this.xy(ev));
      },
      opt,
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) {
          void this.flush();
          void this.linkedFile?.flush();
        }
      },
      opt,
    );
    window.addEventListener("pagehide", () => {
      void this.flush();
      void this.linkedFile?.flush();
    }, opt);
    window.addEventListener("beforeunload", ev => {
      if (!this.linkedFile?.pending) return;
      void this.linkedFile.flush();
      ev.preventDefault();
      ev.returnValue = true;
    }, opt);
    if (new URLSearchParams(location.search).has("profile"))
      Object.assign(window, { paperboard: this });
    return () => {
      this.generation++;
      cloud?.stop();
      controller.abort();
      this.cache.close();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.abort?.abort();
      void this.flush();
      void repo.db.then((db) => db.close()).catch(() => {});
    };
  }
  override styleChange(p: Partial<import("./model").Style>) {
    this.pref({ style: { ...this.prefs.style, ...p } });
    const rows = this.movable.map((s) => {
      const next = { ...s, ...p };
      if (s.kind === "text")
        next.h = Math.max(this.textMinimumHeight(s), layout(this.canvas.getContext("2d")!, next).h + 3);
      return next;
    });
    this.replace(rows, Object.keys(p)[0] + [...this.ids].join());
  }
  typing(ev: Event) {
    if (keyboardDialogs.includes(this.state.popup)) return true;
    return (
      ev.target instanceof Element &&
      !!ev.target.closest(
        "input,select,textarea,[contenteditable]:not([contenteditable=false]),[role=textbox]",
      )
    );
  }
  // A blank marquee's native destination is intentionally invisible.
  // It must not capture a regular canvas command or wheel gesture.
  private emptyAreaInput(target?: EventTarget | null) {
    if (!this.state.editArea || !this.state.edit) return false;
    const input = target === undefined
      ? this.top?.parentElement?.querySelector("textarea[data-area-input][data-area-pending]")
      : target;
    return input instanceof HTMLTextAreaElement &&
      input.dataset.areaInput === "true" &&
      input.dataset.areaPending === "true" && !input.value.trim() &&
      input.dataset.areaComposing !== "true";
  }
  private dismissEmptyArea(target?: EventTarget | null) {
    if (!this.emptyAreaInput(target)) return false;
    const draft = this.state.edit;
    if (!draft) return false;
    this.finishText(draft, "", true);
    return true;
  }
  override tool(tool: Tool) {
    this.dismissEmptyArea();
    super.tool(tool);
  }
  key = (ev: KeyboardEvent) => {
    if (
      ev.defaultPrevented ||
      ev.isComposing ||
      ev.keyCode === 229 ||
      keyboardDialogs.includes(this.state.popup)
    )
      return;
    const k = ev.key.toLowerCase();
    if (this.walking) {
      if (this.typing(ev)) return;
      // Bare Enter is assignable, but focused controls must retain their own
      // keyboard activation regardless of which canvas command owns the key.
      if (
        k === "enter" &&
        !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey &&
        ev.target instanceof Element &&
        ev.target.closest("button,a[href],summary,[role=button],[role=link],[role=menuitem],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch]")
      )
        return;
      if (
        ev.code === "Space" &&
        ev.target instanceof HTMLButtonElement &&
        ev.target.matches(":focus-visible")
      )
        return;
      if (k === "escape") {
        ev.preventDefault();
        this.stopWalk();
        return;
      }
      if (
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey && !ev.shiftKey &&
        (k === "arrowleft" || k === "arrowright")
      ) {
        ev.preventDefault();
        this.stepWalk(k === "arrowleft" ? -1 : 1);
        return;
      }
      const action = resolve(this.shortcuts, chord(ev, this.mac))?.[0];
      if (
        action === "previousStoryFrame" ||
        action === "nextStoryFrame" ||
        action === "stopStoryWalk" ||
        action === "exportWalk"
      ) {
        ev.preventDefault();
        if (
          ev.repeat &&
          (action === "exportWalk" || action === "stopStoryWalk")
        )
          return;
        if (action === "stopStoryWalk") this.stopWalk();
        else if (action === "exportWalk") void this.exportWalkFrame();
        else this.stepWalk(action === "previousStoryFrame" ? -1 : 1);
      }
      return;
    }
    if (k === "escape") {
      if (this.state.edit) return;
      this.cancel();
      if (this.state.popup || this.state.showStyles) this.menu("");
      else if (this.state.focusMode) this.ui.setState({ focusMode: false });
      else if (this.state.sidebar) this.toggleSidebar(false);
      else this.tool("select");
      return;
    }
    // A first physical key that matches a canvas shortcut keeps that
    // shortcut; direct OS insertion, ordinary paste, IME and unbound text
    // keys still reach the native pending destination. Once text exists,
    // the normal native editing isolation remains in force.
    const blankMatch = this.emptyAreaInput(ev.target)
      ? resolve(this.shortcuts, chord(ev, this.mac)) : undefined;
    // Playback-only aliases are inert outside a walk, including while an
    // invisible blank-area native destination is waiting for its first text.
    const matchesBlankCommand = !!blankMatch &&
      !["previousStoryFrame", "nextStoryFrame", "stopStoryWalk", "exportWalk"].includes(blankMatch[0]);
    const blankCommand = matchesBlankCommand && this.dismissEmptyArea(ev.target);
    if (blankCommand) this.top.focus({ preventScroll: true });
    if (!blankCommand && this.typing(ev)) return;
    const target = blankCommand ? this.top : ev.target;
    // Bare Enter is assignable, but focused controls must retain their own
    // keyboard activation regardless of which canvas command owns the key.
    if (
      k === "enter" &&
      !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey &&
      target instanceof Element &&
      target.closest("button,a[href],summary,[role=button],[role=link],[role=menuitem],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch]")
    )
      return;
    // A portal card has a contextual default Enter action on the canvas.
    // Explicit user bindings (including a cleared follow binding) take
    // precedence, and neither native controls nor an active editor is stolen.
    if (
      k === "enter" &&
      !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey &&
      target === this.top && !this.state.popup &&
      this.portalNavigationReady &&
      this.selected.length === 1 && this.selected[0].portal &&
      this.shortcuts.followPortal === undefined &&
      !Object.values(this.shortcuts).includes("Enter") &&
      !ev.repeat
    ) {
      ev.preventDefault();
      void this.followPortal(this.selected[0].portal);
      return;
    }
    if (
      ev.code === "Space" &&
      target instanceof HTMLButtonElement &&
      target.matches(":focus-visible")
    )
      return;
    if (
      k.startsWith("arrow") &&
      !ev.metaKey &&
      !ev.ctrlKey &&
      !ev.altKey &&
      this.ids.size
    ) {
      ev.preventDefault();
      const n = (ev.shiftKey ? 10 : 1) / this.cam.zoom;
      this.replace(
        this.movable.map((s) => ({
          ...s,
          x: s.x + (k === "arrowleft" ? -n : k === "arrowright" ? n : 0),
          y: s.y + (k === "arrowup" ? -n : k === "arrowdown" ? n : 0),
        })),
        "nudge",
      );
      return;
    }
    const key = chord(ev, this.mac);
    if (!key) return;
    const match = resolve(this.shortcuts, key);
    if (!match) return;
    if (["previousStoryFrame", "nextStoryFrame", "stopStoryWalk", "exportWalk"].includes(match[0])) return;
    const [id, label] = match;
    if (["searchAll", "savedViews", "paperTrail", "paperPortal", "followPortal", "returnPortal", "storyboard", "startWalk"].includes(id)) {
      // Browser Find stays native while the document isn't ready, text is
      // being edited or another action is busy. Only handle workspace keys.
      if (!this.ready || this.state.edit || this.busy) return;
      if (
        target instanceof Element &&
        target !== document.body &&
        target !== document.documentElement &&
        !this.top.closest("main")?.contains(target)
      )
        return;
    }
    if (["paperPortal", "storyboard", "startWalk"].includes(id) && !this.portalNavigationReady) return;
    if (id === "startWalk" && !this.walkFrames.length) return;
    if (id === "followPortal" &&
        (!this.portalNavigationReady || target !== this.top || this.state.popup ||
         this.selected.length !== 1 || !this.selected[0].portal)) return;
    if (id === "returnPortal" && (!this.portalNavigationReady || !this.canReturnPortal || this.state.popup)) return;
    // Enter (or its user-assigned shortcut) is contextual: only a selected
    // editable text/note on the focused canvas. Native inputs retain Enter.
    if (id === "editText" && (target !== this.top || this.state.popup || !this.canEditSelectedText)) return;
    ev.preventDefault();
    if (ev.repeat && !["zoomIn", "zoomOut", "undo", "redo"].includes(id))
      return;
    this.runCommand(id, label, ev.code || ev.key);
  };
  runCommand(id: Command, label: string, key = "") {
    switch (id) {
      case "palette":
        if (this.ready && !this.gesture) this.menu("palette");
        break;
      case "holdErase":
        this.eraseKey = key;
        break;
      case "focusMode":
        this.ui.setState({ focusMode: !this.state.focusMode, popup: "", showStyles: false });
        break;
      case "pan":
        this.panKey = key;
        this.ui.setState({ space: true });
        break;
      case "undo":
      case "redo":
        this.cancel();
        this.undo(id === "redo");
        break;
      case "selectAll":
        this.tool("select");
        this.select(this.shapes.map((s) => s.id));
        break;
      case "editText":
        this.editSelectedText();
        break;
      case "duplicate":
        this.duplicate();
        break;
      case "delete":
        this.remove();
        break;
      case "lock":
      case "unlock":
      case "group":
      case "ungroup":
        this.action(label);
        break;
      case "flipX":
        this.action("Flip X");
        break;
      case "flipY":
        this.action("Flip Y");
        break;
      case "front":
        this.action("Front");
        break;
      case "back":
        this.action("Back");
        break;
      case "image":
        this.pick();
        break;
      case "backup":
        void this.saveShortcut();
        break;
      case "export":
        void this.exportImage("download");
        break;
      case "copyImage":
        void this.exportImage("copy");
        break;
      case "zoomIn":
        this.zoom(1.25);
        break;
      case "zoomOut":
        this.zoom(0.8);
        break;
      case "resetZoom":
        this.zoom(1 / this.cam.zoom);
        break;
      case "fit":
      case "fitSelection":
        this.fit(id === "fitSelection");
        break;
      case "sidebar":
        this.toggleSidebar();
        break;
      case "styles":
        this.ui.setState({ showStyles: !this.state.showStyles, popup: "" });
        break;
      case "searchAll":
      case "savedViews":
        this.menu(id);
        break;
      case "followPortal":
        if (this.ready && this.selected.length === 1 && this.selected[0].portal)
          void this.followPortal(this.selected[0].portal);
        break;
      case "returnPortal":
        if (this.ready && this.canReturnPortal) void this.returnPortal();
        break;
      case "startWalk":
        if (this.ready && this.walkFrames.length) this.startWalk();
        break;
      case "previousStoryFrame":
      case "nextStoryFrame":
      case "stopStoryWalk":
      case "exportWalk":
        break; // Only resolved during an active read-only walk above.
      case "storyboard":
      case "paperPortal":
      case "paperTrail":
        if (this.ready) {
          if (this.state.sidebar && matchMedia("(max-width: 819px)").matches)
            this.toggleSidebar(false);
          this.menu(id);
        }
        break;
      case "help":
      case "more":
      case "pages":
      case "settings":
        this.menu(id);
        break;
      default:
        this.tool(id);
    }
  }
  newText(p: Pt, note: boolean, area?: Rect) {
    // Text and its wrapping box use board units. The camera scales both
    // during painting and editing, regardless of the zoom at creation.
    const style = this.prefs.style;
    const created = shape(
      note ? "note" : "text",
      area || {
        x: p.x - (note ? 100 : 0),
        y: p.y - (note ? 100 : 0),
        w: note ? 200 : 275,
        h: note ? 200 : Math.max(40, style.fontSize * 1.25 + 3),
      },
      {
        ...style,
        align: note ? "center" : style.align,
      },
    );
    if (note && this.prefs.noteTape) created.noteTape = this.prefs.noteTape;
    return created;
  }
  get canEditSelectedText() {
    const s = this.selected[0];
    return this.ready && !this.busy && !this.state.edit && this.ids.size === 1 && !!s && !s.locked && isText(s);
  }
  editSelectedText() {
    if (!this.canEditSelectedText) return;
    // The explicit edit action appends naturally; double-click keeps its
    // existing select-all behavior for replacing the whole text.
    this.edit(this.selected[0], true);
  }
  private textMinimumHeight(s: Shape) {
    if (s.kind !== "text") return 0;
    const natural = layout(this.canvas.getContext("2d")!, s).h + 3;
    return s.h > natural + 0.01 ? s.h : 0;
  }
  textEditMinimum = 0;
  editPoint?: Pt;
  edit(s: Shape, append = false, area = false, point?: Pt) {
    this.editPoint = point;
    this.tool("select");
    this.textEditMinimum = area ? s.h : this.byId.has(s.id) ? this.textMinimumHeight(s) : 0;
    if (!area) this.select([s.id]);
    this.ui.setState({ edit: s, editAppend: append, editArea: area });
    this.invalidate();
  }
  finishText(s: Shape, text: string, cancel = false) {
    if (this.state.edit?.id === s.id) {
      const input = this.top?.parentElement?.querySelector<HTMLTextAreaElement>("textarea[data-voice-editor]");
      if (input) text = confirmedVoiceText(input, text);
    }
    const minimum = this.textEditMinimum;
    this.textEditMinimum = 0;
    this.ui.setState({ edit: undefined, editAppend: false, editArea: false });
    if (!cancel && (s.kind === "note" || text.trim())) {
      let row = { ...s, text };
      if (s.kind === "text")
        row = { ...row, h: Math.max(minimum, layout(this.canvas.getContext("2d")!, row).h + 3) };
      if (this.byId.has(row.id)) this.replace([row]);
      else this.add([row]);
    } else if (!cancel && this.byId.has(s.id)) this.remove();
    else this.select([]);
    this.invalidate();
  }
  group(s: Shape) {
    return s.group
      ? this.shapes.filter((t) => t.group === s.group).map((t) => t.id)
      : [s.id];
  }
  private insideSelection(p: Pt, r: Rect | undefined) {
    if (!r || p.x < r.x || p.y < r.y || p.x > r.x + r.w || p.y > r.y + r.h)
      return false;
    for (const id of this.ids) {
      const row = this.byId.get(id);
      if (row && !row.locked) return true;
    }
    return false;
  }
  down = (e: PointerEvent) => {
    if (!this.ready || e.button > 1 || this.walking) return;
    this.cache?.interact();
    if (this.state.popup || this.state.showStyles) {
      this.menu("");
      return;
    }
    e.preventDefault();
    this.top.focus({ preventScroll: true });
    const start = (this.pointer = this.xy(e)),
      p = world(this.cam, start),
      tool = e.button === 1 || this.state.space ? "hand" : this.eraseKey ? "eraser" : this.state.tool;
    this.top.setPointerCapture(e.pointerId);
    this.touches.set(e.pointerId, start);
    if (this.touches.size === 2) {
      this.reset(true);
      const [a, b] = [...this.touches.values()];
      this.pinch = {
        cam: this.cam,
        distance: dist(a, b) || 1,
        mid: middle(box(a, b)),
      };
      return;
    }
    if (this.touches.size > 1) return;
    const rect = this.rect,
      h = this.handle(p, rect),
      g: Gesture = {
        id: e.pointerId,
        mode: tool,
        cam: this.cam,
        p,
        start,
        ids: this.ids,
        original: rect,
        story: this.story,
        handle: h,
        rows: [],
        samples: [],
        erased: new Map(),
        shift: e.shiftKey,
        areaInput: !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey,
      };
    this.gesture = g;
    if (tool === "hand") return;
    if (tool === "story") {
      if (h !== -1) g.mode = "scale";
      else if (
        this.story &&
        p.x >= this.story.x &&
        p.y >= this.story.y &&
        p.x <= this.story.x + this.story.w &&
        p.y <= this.story.y + this.story.h
      )
        g.mode = "move";
      else this.story = undefined;
      this.invalidate();
      return;
    }
    const target = this.index.pick(p, 4 / this.cam.zoom);
    if (tool === "select") {
      if (h >= 0 && this.movable.length) {
        g.mode = h === 4 ? "rotate" : "scale";
        g.rows = this.movable;
        return;
      }
      // The visible box is a drag surface, including gaps between pen strokes.
      // Defer switching to an overlapping object until a click is confirmed.
      if (!e.shiftKey && this.insideSelection(p, rect)) {
        g.mode = "move";
        g.rows = this.movable;
        if (target && !this.ids.has(target.id)) g.clickTarget = target;
        return;
      }
      if (target) {
        const ids = this.group(target);
        this.select(
          e.shiftKey
            ? this.ids.has(target.id)
              ? [...this.ids].filter((k) => !ids.includes(k))
              : [...this.ids, ...ids]
            : this.ids.has(target.id)
              ? [...this.ids]
              : ids,
        );
        g.mode = "move";
        g.rows = this.movable;
        g.original = this.selectedBox;
      } else {
        g.mode = "marquee";
        if (!e.shiftKey) this.select([]);
      }
    } else if (tool === "text" || tool === "note") {
      this.gesture = undefined;
      this.edit(this.newText(p, tool === "note"));
    } else if (tool === "eraser") this.erase(g, p);
    else {
      const seed = (g.seed = shape(
        tool,
        { ...p, w: 1, h: 1 },
        this.prefs.style,
      ));
      if (tool === "arrow" && target && target.kind !== "arrow")
        seed.start = target.id;
      g.samples = [sample(p, e)];
      if (isInk(seed)) {
        const level = stabilizationLevel(this.prefs.stabilization);
        if (level)
          g.stabilizer = new StrokeStabilizer(
            g.samples[0],
            level,
            g.cam.zoom,
            e.timeStamp,
          );
        this.transient = [pathShape(seed, g.samples)];
        g.previewCount = g.samples.length;
      }
      this.invalidate(false);
    }
  };
  erase(g: Gesture, p: Pt) {
    const t = 9 / this.cam.zoom;
    for (const s of this.index.query(expand({ ...p, w: 0.01, h: 0.01 }, t))) {
      if (s.locked) continue;
      const rows = g.erased.get(s.id) || [s];
      if (!rows.some((a) => hit(a, p, t))) continue;
      g.erased.set(
        s.id,
        rows.flatMap((a) =>
          hit(a, p, t)
            ? this.prefs.partial
              ? split(a, p, t + a.width / 2)
              : []
            : [a],
        ),
      );
      this.hidden.add(s.id);
    }
    this.transient = Array.from(g.erased.values()).flat();
    this.invalidate();
  }
  snap(r: Rect, dx: number, dy: number) {
    this.guides = {};
    const dist = 5 / this.cam.zoom,
      m = { ...r, x: r.x + dx, y: r.y + dy };
    let x = dist,
      y = dist;
    const coords = (r: Rect) => [
      [r.x, r.x + r.w / 2, r.x + r.w],
      [r.y, r.y + r.h / 2, r.y + r.h],
    ];
    const [mx, my] = coords(m);
    for (const s of this.index
      .query(expand(m, 70 / this.cam.zoom))
      .slice(-100)) {
      if (this.ids.has(s.id)) continue;
      const [ax, ay] = coords(bounds(s));
      for (const v of ax)
        for (const u of mx)
          if (Math.abs(v - u) < Math.abs(x)) {
            x = v - u;
            this.guides.x = v;
          }
      for (const v of ay)
        for (const u of my)
          if (Math.abs(v - u) < Math.abs(y)) {
            y = v - u;
            this.guides.y = v;
          }
    }
    return [dx + (x === dist ? 0 : x), dy + (y === dist ? 0 : y)];
  }
  move = (e: PointerEvent) => {
    const a = (this.pointer = this.xy(e));
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, a);
    if (this.pinch && this.touches.size === 2) {
      const [u, v] = [...this.touches.values()],
        p = this.pinch,
        m = middle(box(u, v)),
        c = anchored(p.cam, p.mid, dist(u, v) / p.distance);
      this.camera({ ...c, x: c.x + m.x - p.mid.x, y: c.y + m.y - p.mid.y });
      return;
    }
    const g = this.gesture;
    if (g && g.id === e.pointerId) this.cache?.interact();
    if (
      g &&
      g.id === e.pointerId &&
      e.isTrusted &&
      !this.top.hasPointerCapture(e.pointerId)
    ) {
      this.cancel();
      return;
    }
    if (!g || g.id !== e.pointerId) {
      const point = world(this.cam, a), rect = this.rect;
      const h = this.handle(point, rect);
      this.top.style.cursor =
        this.state.space || this.state.tool === "hand"
          ? "grab"
          : h === 4
            ? "grab"
            : h >= 0
              ? h % 2
                ? "nesw-resize"
                : "nwse-resize"
              : this.state.tool === "select"
                ? !e.shiftKey && this.insideSelection(point, rect) ? "move" : "default"
                : this.state.tool === "text"
                  ? "text"
                  : drawingCursor(this.state.tool);
      return;
    }
    if (g.mode === "hand") {
      this.camera({
        ...g.cam,
        x: g.cam.x + a.x - g.start.x,
        y: g.cam.y + a.y - g.start.y,
      });
      return;
    }
    const p = world(g.cam, a),
      r = g.original,
      story = this.state.tool === "story";
    let dx = p.x - g.p.x,
      dy = p.y - g.p.y;
    if (g.mode === "eraser") {
      const prev = g.samples.at(-1),
        x = prev?.[0] ?? g.p.x,
        y = prev?.[1] ?? g.p.y;
      const count = Math.min(
        150,
        Math.max(
          1,
          Math.ceil((Math.hypot(x - p.x, y - p.y) * this.cam.zoom) / 7),
        ),
      );
      for (let i = 1; i <= count; i++)
        this.erase(g, {
          x: x + ((p.x - x) * i) / count,
          y: y + ((p.y - y) * i) / count,
        });
      g.samples = [sample(p, e)];
      return;
    }
    if (g.mode === "marquee") {
      this.marquee = box(g.p, p);
    } else if (g.mode === "story" || (story && g.mode === "scale" && r)) {
      const origin = g.mode === "scale" ? handles(r!)[(g.handle + 2) % 4] : g.p;
      const ratio = this.options.width / this.options.height,
        h = Math.max(
          1,
          Math.abs(p.y - origin.y),
          Math.abs(p.x - origin.x) / ratio,
        );
      const show = !this.story;
      this.story = box(origin, {
        x: origin.x + Math.sign(p.x - origin.x || 1) * h * ratio,
        y: origin.y + Math.sign(p.y - origin.y || 1) * h,
      });
      if (show) this.refresh();
    } else if (r && ["move", "scale", "rotate"].includes(g.mode)) {
      if (dist(g.start, a) < 2) return;
      if (story) {
        this.story = { ...r, x: r.x + dx, y: r.y + dy };
      } else {
        if (!g.rows.length) return;
        const center = middle(r);
        if (g.mode === "move") {
          if (this.prefs.snap && !e.ctrlKey && !e.metaKey)
            [dx, dy] = this.snap(r, dx, dy);
          this.transient = g.rows.map((s) => ({
            ...s,
            x: s.x + dx,
            y: s.y + dy,
          }));
        } else if (g.mode === "rotate") {
          let delta = angle(p, center) - angle(g.p, center);
          if (e.shiftKey)
            delta = (Math.round((delta * 12) / Math.PI) * Math.PI) / 12;
          this.transient = g.rows.map((s) => {
            const c = rotate(middle(s), center, delta);
            return {
              ...s,
              x: c.x - s.w / 2,
              y: c.y - s.h / 2,
              rotation: s.rotation + delta,
            };
          });
        } else {
          const anchor = handles(r)[(g.handle + 2) % 4];
          let next = box(anchor, p);
          if (
            e.shiftKey ||
            (g.rows.some((s) => s.photo || s.kind === "circle") && !e.altKey)
          ) {
            const k = Math.max(next.w / r.w, next.h / r.h);
            next = box(anchor, {
              x: anchor.x + Math.sign(p.x - anchor.x || 1) * r.w * k,
              y: anchor.y + Math.sign(p.y - anchor.y || 1) * r.h * k,
            });
          }
          this.transient = g.rows.map((s) => resize(s, r, next));
        }
        const first = !this.hidden.size;
        if (first) this.hidden = new Set(g.rows.map((s) => s.id));
        this.invalidate(first);
        return;
      }
    } else if (g.seed) {
      const s = g.seed;
      if (isInk(s)) {
        const samples = e.getCoalescedEvents?.() || [];
        for (const ev of samples.length ? samples : [e]) {
          const raw = sample(world(g.cam, this.xy(ev)), ev);
          g.samples.push(raw);
          g.stabilizer?.push(raw, ev.timeStamp);
        }
        // A single short pen forecast is display-only. Never save it as ink.
        g.prediction = undefined;
        if (e.pointerType === "pen" && !g.stabilizer && e.isTrusted) {
          const next = e.getPredictedEvents?.()[0];
          if (next && next.timeStamp - e.timeStamp <= 16) {
            const guess = sample(world(g.cam, this.xy(next)), next);
            const last = g.samples[g.samples.length - 1];
            if (Math.hypot(guess[0] - last[0], guess[1] - last[1]) * g.cam.zoom <= 8)
              g.prediction = guess;
          }
        }
        // Keep raw coalesced events; rebuild the transient path at most once
        // per display frame, rather than once for every pointer event.
      } else if (s.kind === "line" || s.kind === "arrow") {
        const end = this.index.pick(p, 6 / this.cam.zoom);
        this.transient = [
          pathShape(
            {
              ...s,
              end:
                s.kind === "arrow" &&
                end?.kind !== "arrow" &&
                end?.id !== s.start
                  ? end?.id
                  : undefined,
            },
            [g.samples[0], sample(p, e)],
          ),
        ];
      } else {
        const n = Math.max(Math.abs(dx), Math.abs(dy));
        this.transient = [
          {
            ...s,
            ...box(
              g.p,
              s.kind === "circle" || e.shiftKey
                ? {
                    x: g.p.x + Math.sign(dx || 1) * n,
                    y: g.p.y + Math.sign(dy || 1) * n,
                  }
                : p,
            ),
          },
        ];
      }
    }
    this.invalidate(false);
  };
  protected override prepareTransient() {
    const g = this.gesture;
    if (!g?.seed || !isInk(g.seed) || g.previewCount === g.samples.length)
      return;
    const points = previewSamples(g.stabilizer?.points ?? g.samples, g.cam.zoom);
    this.transient = [pathShape(g.seed, g.prediction ? [...points, g.prediction] : points)];
    g.previewCount = g.samples.length;
  }
  up = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    if (this.pinch) {
      this.pinch = undefined;
      return;
    }
    const g = this.gesture;
    if (!g || g.id !== e.pointerId) return;
    if (g.mode === "marquee" && this.marquee) {
      const m = this.marquee;
      // The spatial index includes shadow and tape padding. Marquee input
      // and object selection must use the same unpadded intersection test.
      const candidates = this.index.query(m).filter((s) => {
        const b = bounds(s);
        return b.x <= m.x + m.w && b.y <= m.y + m.h &&
          b.x + b.w >= m.x && b.y + b.h >= m.y;
      });
      // Keep ordinary object marquees untouched, including partial overlaps.
      // Only a deliberate, unmodified, completely blank rectangle is input.
      if (g.areaInput && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
          !candidates.length && m.w * g.cam.zoom >= 12 && m.h * g.cam.zoom >= 12) {
        const area = this.newText(m, false, m);
        this.reset(false);
        this.edit(area, false, true);
        return;
      }
      const ids = candidates.flatMap((s) => this.group(s));
      this.select(g.shift ? [...g.ids, ...ids] : ids);
    } else if (g.mode === "eraser" && g.erased.size)
      this.setShapes(this.shapes.flatMap((s) => g.erased.get(s.id) || [s]));
    else if (g.seed) {
      const ink = isInk(g.seed);
      if (ink) {
        // Off retains every original point exactly. Opt-in stabilization commits
        // all pressure samples on its adjusted path, never the bounded preview.
        // Both work when pointerup arrives before the next animation frame.
        this.transient = [
          pathShape(g.seed, g.stabilizer?.finish(g.samples) ?? g.samples),
        ];
      } else {
        this.ui.setState({ tool: "select" });
        if (!this.transient.length) {
          const s = g.seed,
            n = 110 / this.cam.zoom;
          this.transient = [
            s.kind === "arrow" || s.kind === "line"
              ? pathShape(s, [
                  [s.x, s.y, 0.5],
                  [s.x + n, s.y, 0.5],
                ])
              : { ...s, x: s.x - n / 2, y: s.y - n / 2, w: n, h: n },
          ];
        }
      }
      this.add(this.transient, !ink);
    } else if (this.transient.length) {
      if (g.mode === "scale" && this.transient.length === 1 && this.transient[0].kind === "text") {
        const row = this.transient[0];
        this.transient = [{ ...row, h: Math.max(row.h, layout(this.canvas.getContext("2d")!, row).h + 3) }];
      }
      this.replace(this.transient);
    } else if (g.clickTarget && dist(g.start, this.xy(e)) < 2) {
      this.select(this.group(g.clickTarget));
    }
    if (this.state.tool === "story" && this.story) this.refresh();
    this.reset(false);
  };
  reset(revert: boolean) {
    const g = this.gesture;
    if (g && revert) {
      this.story = g.story;
      this.camera(g.cam);
      this.select([...g.ids]);
    }
    this.gesture = undefined;
    this.transient = [];
    this.hidden.clear();
    this.guides = {};
    this.marquee = undefined;
    this.invalidate();
  }
  cancelPointer = (e: PointerEvent) => {
    if (this.touches.has(e.pointerId)) this.cancel();
  };
  cancel() {
    if (this.pinch) this.camera(this.pinch.cam);
    this.pinch = undefined;
    this.touches.clear();
    this.reset(true);
  }
}
