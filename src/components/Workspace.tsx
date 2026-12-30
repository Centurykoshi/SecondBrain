"use client";
import { useLayoutEffect, useState, useRef } from "react";
import { useStore } from "zustand";
import {
  PanelLeft,
  LayoutGrid,
  ChevronRight,
  Undo2,
  Redo2,
  EllipsisVertical,
  MousePointer2,
  Hand,
  Pencil,
  Eraser,
  ArrowUpRight,
  Type,
  StickyNote,
  Image as Picture,
  Highlighter,
  ChevronUp,
  Palette,
} from "lucide-react";
import { WorkspaceSidebar, BoardName } from "./WorkspaceSidebar";
import { MotionConfig } from "motion/react";
import { Editor } from "../editor/Editor";
import { Panels, TextEdit } from "./Panels";
import s from "./Board.module.css";

const tools = [
  ["select", MousePointer2, "V"],
  ["hand", Hand, "H"],
  ["draw", Pencil, "D"],
  ["eraser", Eraser, "E"],
  ["arrow", ArrowUpRight, "A"],
  ["text", Type, "T"],
  ["note", StickyNote, "N"],
  ["image", Picture, "Ctrl / Cmd + U"],
  ["highlighter", Highlighter, "Shift + D"],
  ["more", ChevronUp, "M"],
] as const;
export default function Workspace() {
  const [e] = useState(() => new Editor());
  const u = useStore(e.ui);
  const canvas = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null);
  const photos = useRef<HTMLInputElement>(null),
    backup = useRef<HTMLInputElement>(null);
  useLayoutEffect(
    () =>
      e.mount(
        canvas.current!,
        overlay.current!,
        () => photos.current?.click(),
        () => backup.current?.click(),
      ),
    [e],
  );
  const { tool, popup, zoom, notice, status, dark, sidebar, showStyles } = u;
  useLayoutEffect(() => {
    e.resizeView();
  }, [e, sidebar]);

  return (
    <MotionConfig reducedMotion={e.reduce ? "always" : "user"}>
      <main
        style={{ "--workspace": e.bg } as React.CSSProperties}
        className={s.board + " " + (dark ? s.dark : "")}
        onPointerDown={(ev) => {
          if (
            !(ev.target as Element).closest(
              "[data-popup],button,canvas,textarea,input,select,aside",
            )
          )
            e.menu("");
        }}
      >
        {sidebar && <WorkspaceSidebar e={e} />}
        <section
          className={s.surface + " " + (sidebar ? s.shifted : "")}
          aria-label="Drawing workspace"
        >
          <canvas ref={canvas} aria-label="Board content" className={s.stage} />
          <canvas
            tabIndex={0}
            ref={overlay}
            aria-label="Infinite canvas"
            className={s.stage}
            style={{
              cursor:
                u.space || tool === "hand"
                  ? "grab"
                  : tool === "select"
                    ? "default"
                    : tool === "text"
                      ? "text"
                      : "crosshair",
            }}
          />
          {u.edit && <TextEdit e={e} key={u.edit.id} shape={u.edit} />}
          <div className={s.top}>
            <button
              aria-label="Toggle sidebar"
              aria-expanded={sidebar}
              title="Toggle sidebar (Ctrl / Cmd + \)"
              onClick={() => e.toggleSidebar()}
            >
              <PanelLeft />
            </button>
            <BoardName e={e} />
            <span className={s.separator}>/</span>
            <button
              className={s.page}
              title="Pages"
              aria-label="Pages"
              aria-pressed={popup === "pages"}
              onClick={() => e.menu("pages")}
            >
              <span>{e.page.name}</span>
            </button>
            <button
              aria-label="Actions"
              title="Object actions"
              aria-pressed={popup === "actions"}
              onClick={() => e.menu("actions")}
            >
              <LayoutGrid />
            </button>
            <button
              aria-label="Menu"
              title="Open workspace"
              aria-expanded={sidebar}
              onClick={() => e.toggleSidebar()}
            >
              <EllipsisVertical />
            </button>
            {(e.past.length > 0 || e.future.length > 0 || e.busy > 0) && (
              <div className={s.history}>
                <button
                  aria-label="Undo"
                  title="Undo (Ctrl / Cmd + Z)"
                  disabled={!e.past.length && !e.busy}
                  onClick={() => e.undo()}
                >
                  <Undo2 />
                </button>
                <button
                  aria-label="Redo"
                  title="Redo (Ctrl / Cmd + Shift + Z)"
                  disabled={!e.future.length}
                  onClick={() => e.undo(true)}
                >
                  <Redo2 />
                </button>
              </div>
            )}
          </div>
          <button
            className={s.share + " " + s.blue}
            title="Share from this device"
            onClick={() => e.menu("share")}
          >
            Share
          </button>
          <button
            className={s.toggle}
            aria-label="Styles"
            aria-pressed={showStyles}
            onClick={() =>
              e.ui.setState({ showStyles: !showStyles, popup: "" })
            }
          >
            <Palette />
          </button>
          <div className={s.zoom}>
            <button
              aria-label="Zoom options"
              aria-pressed={popup === "zoom"}
              title="Zoom options"
              onClick={() => e.menu("zoom")}
            >
              {+(zoom * 100).toFixed(1)}%<ChevronRight />
            </button>
          </div>
          <nav className={s.tools} aria-label="Tools">
            {tools.map(([id, Icon, key]) => (
              <button
                key={id}
                aria-label={id}
                aria-pressed={
                  tool === id ||
                  (id === "more" &&
                    (popup === "more" || !tools.some((t) => t[0] === tool)))
                }
                title={id[0].toUpperCase() + id.slice(1) + " (" + key + ")"}
                onClick={() =>
                  id === "more"
                    ? e.menu("more")
                    : id === "image"
                      ? e.pick()
                      : e.tool(id)
                }
              >
                <Icon />
              </button>
            ))}
          </nav>
          <button
            aria-label="Help"
            title="Keyboard shortcuts (?)"
            className={s.help}
            onClick={() => e.menu("help")}
          >
            ?
          </button>
          <Panels e={e} />
          <input
            hidden
            ref={photos}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(a) => {
              e.importFiles(Array.from(a.target.files || []));
              a.target.value = "";
            }}
          />
          <input
            hidden
            ref={backup}
            type="file"
            accept=".zip,.paperboard"
            onChange={(a) => {
              const file = a.target.files?.[0];
              if (file) e.restore(file);
              a.target.value = "";
            }}
          />
          {status && (
            <div className={s.status} role="status">
              {status}
            </div>
          )}
          {notice && (
            <div
              role="alert"
              className={s.notice}
              onClick={() => e.message("")}
            >
              {notice}
            </div>
          )}
        </section>
      </main>
    </MotionConfig>
  );
}
