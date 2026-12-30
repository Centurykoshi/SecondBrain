import {
  useEffect,
  useState,
  useRef,
  useLayoutEffect,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Palette,
  X,
  Pipette,
  Copy,
  Bookmark,
  Pencil,
  Plus,
  Download,
} from "lucide-react";
import { extract, hex, type Swatch } from "../features/imagePalette";
import { bounds } from "../editor/geometry";
import { shape, uid, type Shape } from "../editor/model";
import type { Editor } from "../editor/Editor";
import s from "./ImagePalette.module.css";

const full = { x: 0, y: 0, w: 1, h: 1 };
const key = "image-palettes:v1";
function download(colors: string[]) {
  const c = document.createElement("canvas");
  const cols = Math.min(colors.length, 6);
  c.width = cols * 176;
  c.height = Math.ceil(colors.length / cols) * 180;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = "20px monospace";
  colors.forEach((color, i) => {
    const x = (i % cols) * 176,
      y = Math.floor(i / cols) * 180;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 176, 132);
    ctx.fillStyle = "#171719";
    ctx.fillText(color, x + 16, y + 164);
  });
  const link = document.createElement("a");
  link.href = c.toDataURL();
  link.download = "Second-Brain-palette.png";
  link.click();
}

export function ImagePalette({ e, item }: { e: Editor; item: Shape }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={s.launch} onClick={() => setOpen(true)}>
        <Palette size={16} />
        Extract colors
      </button>
      {open &&
        createPortal(
          <Picker e={e} item={item} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function Picker({
  e,
  item,
  close,
}: {
  e: Editor;
  item: Shape;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    image = useRef<HTMLImageElement>(null),
    start = useRef<{ x: number; y: number } | null>(null);
  const [src, setSrc] = useState(""),
    [ready, setReady] = useState(false),
    [error, fail] = useState("");
  const [region, setRegion] = useState(full),
    [draft, draw] = useState<typeof full | null>(null);
  const [count, setCount] = useState(6),
    [rows, setRows] = useState<Swatch[] | null>(null);
  const [picked, pick] = useState(""),
    [message, say] = useState(""),
    [dropper, setDropper] = useState(false);
  const [saved, save] = useState<string[][]>([]);
  const [library, showLibrary] = useState(false);
  const box = draft || region;
  const active = picked || rows?.[0]?.hex || "";
  const colors = rows?.map((r) => r.hex) || [];
  useLayoutEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    let alive = true,
      url = "";
    e.repo
      .get(item.asset!)
      .then((asset) => {
        if (!alive) return;
        if (!asset) throw Error();
        url = URL.createObjectURL(asset.file);
        setSrc(url);
      })
      .catch(() => {
        if (alive) fail("This image isn’t available on this device.");
      });
    if (!e.repo.volatile)
      void e.repo.db
        .then((db) => db.get("prefs", key))
        .then((list) => {
          if (alive && Array.isArray(list)) save(list);
        })
        .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [e, item.asset]);
  useEffect(() => {
    if (!ready || library) return;
    const img = image.current!;
    const w = img.naturalWidth * region.w,
      h = img.naturalHeight * region.h,
      scale = Math.min(1, 128 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      img,
      region.x * img.naturalWidth,
      region.y * img.naturalHeight,
      w,
      h,
      0,
      0,
      c.width,
      c.height,
    );
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    let worker: Worker | undefined;
    const fallback = () => setRows(extract(pixels, count));
    try {
      if (location.protocol === "file:") fallback();
      else {
        worker = new Worker(new URL("../workers/palette.ts", import.meta.url));
        worker.onmessage = (ev) => {
          setRows(ev.data);
          worker?.terminate();
        };
        worker.onerror = () => {
          worker?.terminate();
          fallback();
        };
        worker.postMessage({ pixels, count });
      }
    } catch {
      fallback();
    }
    return () => {
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      }
    };
  }, [region, count, ready, library]);
  function reset() {
    showLibrary(false);
    setRows(null);
    pick("");
    say("");
  }
  function point(ev: PointerEvent<HTMLDivElement>) {
    const r = ev.currentTarget.getBoundingClientRect();
    const unit = (n: number) => Math.max(0, Math.min(1, n));
    return {
      x: unit((ev.clientX - r.left) / r.width),
      y: unit((ev.clientY - r.top) / r.height),
    };
  }
  function rectangle(ev: PointerEvent<HTMLDivElement>) {
    const a = start.current!,
      b = point(ev);
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    };
  }
  function finish(ev: PointerEvent<HTMLDivElement>) {
    if (!start.current || !ev.isPrimary) return;
    const r = rectangle(ev),
      img = image.current!;
    start.current = null;
    draw(null);
    if (!dropper && r.w * img.width >= 4 && r.h * img.height >= 4) {
      reset();
      setRegion(r);
      return;
    }
    const pt = point(ev),
      c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(
      img,
      Math.min(img.naturalWidth - 1, Math.floor(pt.x * img.naturalWidth)),
      Math.min(img.naturalHeight - 1, Math.floor(pt.y * img.naturalHeight)),
      1,
      1,
      0,
      0,
      1,
      1,
    );
    const [red, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (!a) {
      say("Transparent pixel");
      return;
    }
    pick(hex(red, g, b));
    say("Picked from image");
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say("Copied " + value);
    } catch {
      say("Select the HEX code to copy it manually.");
    }
  }
  async function remember() {
    if (e.repo.volatile) {
      say("Local storage unavailable");
      return;
    }
    try {
      const db = await e.repo.db;
      const tx = db.transaction("prefs", "readwrite");
      const prior: string[][] = (await tx.store.get(key)) || [];
      const next = [colors, ...prior.filter((p) => p.join() !== colors.join())];
      await tx.store.put(next, key);
      await tx.done;
      save(next);
      say("Saved on this device");
    } catch {
      say("Unable to save on this device");
    }
  }
  function place() {
    const r = bounds(item),
      group = uid(),
      size = Math.min(r.w / colors.length, 64 / e.cam.zoom);
    const rows = colors.map((color, i) => ({
      ...shape(
        "rectangle",
        { x: r.x + i * size, y: r.y + r.h + 12 / e.cam.zoom, w: size, h: size },
        {
          ...e.prefs.style,
          color,
          width: 0.1,
          fill: "Solid",
          dash: "Solid",
          opacity: 1,
          shadow: false,
        },
      ),
      group,
    }));
    e.add(rows);
    close();
  }
  return (
    <dialog
      ref={dialog}
      className={s.modal}
      data-dark={e.state.dark}
      aria-label="Extract colors"
      onCancel={close}
      onKeyDown={(ev) => ev.stopPropagation()}
      onPointerDown={(ev) => ev.stopPropagation()}
      onClick={(ev) => {
        if (ev.target === dialog.current) close();
      }}
    >
      <div>
        <header>
          <Palette size={19} />
          <strong>Extract colors</strong>
          <button aria-label="Close color palette" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className={s.columns}>
          <section className={s.left}>
            <div className={s.preview}>
              {!ready && <span>{error || "Loading image…"}</span>}
              {src && (
                <div
                  className={s.image}
                  onPointerDown={(ev) => {
                    if (!ev.isPrimary || ev.button !== 0 || !ready) return;
                    ev.currentTarget.setPointerCapture(ev.pointerId);
                    start.current = point(ev);
                  }}
                  onPointerMove={(ev) => {
                    if (start.current && ev.isPrimary && !dropper)
                      draw(rectangle(ev));
                  }}
                  onPointerUp={finish}
                  onPointerCancel={() => {
                    start.current = null;
                    draw(null);
                  }}
                >
                  {/* Local object URL. Native image dimensions are needed for pixel picking. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    ref={image}
                    alt="Source photograph"
                    draggable={false}
                    src={src}
                    onLoad={() => setReady(true)}
                    onError={() => fail("Could not read this image.")}
                  />
                  {box !== full && (
                    <i
                      style={{
                        left: box.x * 100 + "%",
                        top: box.y * 100 + "%",
                        width: box.w * 100 + "%",
                        height: box.h * 100 + "%",
                      }}
                    />
                  )}
                </div>
              )}
            </div>
            <div className={s.row}>
              <button
                aria-pressed={dropper}
                onClick={() => setDropper(!dropper)}
              >
                <Pipette size={15} />
                Eyedropper
              </button>
              <button
                onClick={() => {
                  setDropper(false);
                  if (region !== full || library) {
                    reset();
                    setRegion(full);
                  }
                }}
              >
                Whole image
              </button>
            </div>
            <small>
              {dropper
                ? "Tap the source image to sample a pixel."
                : "Drag to select an area or tap to pick a color."}
            </small>
          </section>
          <section className={s.right}>
            <div className={s.row}>
              <strong>
                {library
                  ? "Saved palette"
                  : region === full
                    ? "Whole image"
                    : "Selected area"}
              </strong>
              <select
                aria-label="Number of colors"
                value={count}
                onChange={(ev) => {
                  reset();
                  setCount(Number(ev.target.value));
                }}
              >
                {Array.from({ length: 30 }, (_, i) => (
                  <option key={i} value={i + 3}>
                    {i + 3} colors
                  </option>
                ))}
              </select>
            </div>
            <div className={s.bar}>
              {rows?.map((r) => (
                <span
                  key={r.hex}
                  style={{ background: r.hex, flex: r.share || 1 }}
                />
              ))}
            </div>
            <div className={s.list}>
              {rows?.map((r) => (
                <button
                  key={r.hex}
                  aria-pressed={active === r.hex}
                  title="Select and copy HEX"
                  onClick={() => {
                    pick(r.hex);
                    void copy(r.hex);
                  }}
                >
                  <b style={{ background: r.hex }} />
                  {r.hex}
                  <small>
                    {library
                      ? ""
                      : r.share < 0.005
                        ? "<1%"
                        : Math.round(r.share * 100) + "%"}
                  </small>
                </button>
              ))}
              {!rows && !error && "Sampling…"}
              {rows?.length === 0 && "No visible pixels. Try another area."}
            </div>
            <div className={s.row}>
              <b style={{ background: active }} />
              <code>{active || "—"}</code>
              <button
                disabled={!active}
                aria-label="Copy selected HEX"
                onClick={() => void copy(active)}
              >
                <Copy size={15} />
              </button>
              <button
                className={s.primary}
                disabled={!active}
                onClick={() => {
                  e.tool("draw");
                  e.pref({ style: { ...e.prefs.style, color: active } });
                  close();
                }}
              >
                <Pencil size={14} />
                Use brush
              </button>
            </div>
            <div className={s.actions}>
              <button disabled={!colors.length} onClick={place}>
                <Plus size={16} />
                Add to paper
              </button>
              <button disabled={!colors.length} onClick={remember}>
                <Bookmark size={15} />
                Save
              </button>
              <button
                disabled={!colors.length}
                onClick={() => download(colors)}
              >
                <Download size={15} />
                PNG
              </button>
            </div>
            {saved.length > 0 && (
              <details>
                <summary>Saved on this device ({saved.length})</summary>
                <div className={s.saved}>
                  {saved.map((list, i) => (
                    <button
                      key={i}
                      aria-label={"Load palette " + (i + 1)}
                      onClick={() => {
                        showLibrary(true);
                        setRows(list.map((hex) => ({ hex, share: 0 })));
                        pick("");
                        say("");
                      }}
                    >
                      {list.map((color) => (
                        <span key={color} style={{ background: color }} />
                      ))}
                    </button>
                  ))}
                </div>
              </details>
            )}
            <small role="status">
              {message || "Select a swatch to copy its HEX code."}
            </small>
          </section>
        </div>
      </div>
    </dialog>
  );
}
