import { RecycleBin } from "./RecycleBin";
import type { BinTarget } from "../storage/bin";
import { AccountButton, switchWorkspace } from "./AccountPanel";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import {
  NotebookPen,
  Folder,
  Plus,
  Ellipsis,
  FileText,
  Check,
  FolderPlus,
  Palette,
  Trash2,
  Search,
  SquarePen,
  Settings,
  FolderOpen,
  ImagePlus,
  Inbox,
  Archive,
  ChevronDown,
  X,
  Keyboard,
  HardDrive,
  PencilLine,
  SlidersHorizontal,
} from "lucide-react";
import { newBoard } from "../editor/model";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";

type Props = { e: Editor };
type Details = { project?: string; labelColor?: string; name?: string };
type Row = Details & { name: string; id: string; updated: number };
type PaperDraft = { project: string; name: string };
function bucket(t: number) {
  if (!t) return "Earlier";
  const d = new Date(),
    yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  if (t >= d.setHours(0, 0, 0, 0)) return "Today";
  if (t >= yesterday.getTime()) return "Yesterday";
  return "Earlier";
}

export function BoardName({ e }: Props) {
  const [edit, setEdit] = useState(false);
  if (edit)
    return (
      <input
        aria-label="Board name"
        className={s.titleField}
        autoFocus
        defaultValue={e.board.name}
        maxLength={150}
        onFocus={(ev) => ev.target.select()}
        onKeyDown={(ev) => {
          if (ev.key === "Enter") ev.currentTarget.blur();
          if (ev.key === "Escape") {
            ev.stopPropagation();
            ev.currentTarget.value = e.board.name;
            ev.currentTarget.blur();
          }
        }}
        onBlur={(ev) => {
          e.renameBoard(ev.target.value);
          setEdit(false);
        }}
      />
    );
  return (
    <button
      className={s.boardName}
      aria-label="Rename board"
      title={e.board.name + " · Rename"}
      onClick={() => setEdit(true)}
    >
      <span>{e.board.name}</span>
    </button>
  );
}

export function WorkspaceSidebar({ e, deviceMode }: Props & {deviceMode?:boolean}) {
  const [rows, setRows] = useState<Row[]>([]),
    [query, filter] = useState(""),
    [mode, setMode] = useState<"browse" | "search" | "manage">("browse"),
    [collapsed, fold] = useState(false);
  const [bin, setBin] = useState<BinTarget | "list" | null>(null);
  const [busy, markBusy] = useState(false);
  const [opened] = useState(() => Date.now());
  const [tints, setTints] = useState<Record<string, string>>({});
  const [palette, setPalette] = useState("");
  const [problem, report] = useState("");
  const [renaming, setRenaming] = useState("");
  const [moving, setMoving] = useState("");
  const submitting = useRef(false);
  const cancelledProject = useRef(false);
  const folderVersion = useRef(0);
  const projectInput = useRef<HTMLInputElement>(null);
  const paperInput = useRef<HTMLInputElement>(null);
  const paperOptions = useRef<HTMLDivElement>(null);
  const [railNode, setRailNode] = useState<HTMLElement | null>(null);
  const keyboardOptions = useRef(false);
  const renamePending = useRef<Promise<void> | null>(null);
  const renameOwner = useRef<{ repo: Editor["repo"]; id: string } | null>(null);
  const [paperDraft, setPaperDraft] = useState<PaperDraft | null>(null);
  const paperDraftRef = useRef<PaperDraft | null>(null);
  const paperSubmitting = useRef(false);
  function updatePaperDraft(draft: PaperDraft | null) {
    paperDraftRef.current = draft;
    setPaperDraft(draft);
  }
  function cancelPaper() {
    if (!paperSubmitting.current) updatePaperDraft(null);
  }
  function beginProject(board = "") {
    if (submitting.current) return;
    if (creating) {
      projectInput.current?.focus();
      return;
    }
    const used = new Set(projects.map((f) => f.toLowerCase()));
    let project = "Untitled project";
    for (let i = 2; used.has(project.toLowerCase()); i++)
      project = "Untitled project " + i;
    cancelledProject.current = false;
    report("");
    setMoving(board);
    setPalette("");
    show("");
    create(project);
    setMode("browse");
    fold(false);
    requestAnimationFrame(() => {
      projectInput.current?.focus();
      projectInput.current?.select();
    });
  }
  function cancelProject() {
    if (submitting.current) return;
    cancelledProject.current = true;
    create("");
    setMoving("");
    report("");
  }
  async function finishProject(value: string, useDefault = false) {
    if (!creating || cancelledProject.current || submitting.current) return;
    const project = value.trim() || (useDefault ? creating : "");
    if (!project) {
      report("Enter a project name.");
      return;
    }
    const selected = all.find((b) => b.id === moving), repo = e.repo;
    if (!(await saveFolder(project, "create")) || repo !== e.repo || !e.ready) return;
    create("");
    setMoving("");
    show("");
    filter("");
    hide((prev) => prev.filter((f) => f !== project));
    if (selected) await change(selected, { project });
  }
  const [folders, setFolders] = useState<string[]>([]);
  const [hidden, hide] = useState<string[]>([]);
  const [editing, edit] = useState("");
  const [options, show] = useState("");
  const [creating, create] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const [revision, refresh] = useState(0);
  const sync = e.state.sync;
  const id = e.board.id,
    name = e.board.name;
  useEffect(() => {
    const dismiss = (ev: PointerEvent) => {
      const paper = (ev.target as Element).closest<HTMLElement>("[data-paper-entry]");
      show((current) => paper?.dataset.paperEntry === current ? current : "");
      if (!(ev.target as Element).closest("[data-project]")) setPalette("");
    };
    document.addEventListener("pointerdown", dismiss);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, []);
  function paperEntry(key: string) {
    return railNode && Array.from(railNode.querySelectorAll<HTMLElement>("[data-paper-entry]:not([data-paper-options])"))
      .find((node) => node.dataset.paperEntry === key);
  }
  // Keep paper actions over the list, anchored to the row, without moving
  // surrounding items. Scroll/resize repositions or dismisses an offscreen row.
  useLayoutEffect(() => {
    const panel = paperOptions.current, rail = railNode;
    const entry = rail && Array.from(rail.querySelectorAll<HTMLElement>("[data-paper-entry]:not([data-paper-options])"))
      .find((node) => node.dataset.paperEntry === options);
    const list = entry?.closest<HTMLElement>("[data-paper-list]");
    if (!panel || !entry || !list || !rail) return;
    const position = () => {
      const row = entry.getBoundingClientRect();
      const visible = list.getBoundingClientRect();
      if (row.bottom <= visible.top || row.top >= visible.bottom) {
        show("");
        return;
      }
      const bounds = rail.getBoundingClientRect();
      const below = Math.max(0, bounds.bottom - row.bottom - 8);
      const above = Math.max(0, row.top - bounds.top - 8);
      panel.style.left = `${row.left - bounds.left + rail.scrollLeft + 2}px`;
      panel.style.width = `${Math.max(0, row.width - 4)}px`;
      panel.style.maxHeight = "none";
      const naturalHeight = panel.scrollHeight;
      const up = naturalHeight > below && above > below;
      const height = Math.min(naturalHeight, up ? above : below);
      panel.style.maxHeight = `${height}px`;
      panel.style.top = `${(up ? row.top - height - 3 : row.bottom + 3) - bounds.top + rail.scrollTop}px`;
    };
    position();
    if (keyboardOptions.current) {
      keyboardOptions.current = false;
      panel.querySelector<HTMLButtonElement>("button")?.focus();
    }
    const observer = new ResizeObserver(position);
    observer.observe(list);
    observer.observe(entry);
    observer.observe(rail);
    list.addEventListener("scroll", position, { passive: true });
    rail.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", position);
      rail.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [options, railNode]);
  useEffect(() => {
    let live = true;
    const version = folderVersion.current, repo = e.repo;
    const current = () => live && e.repo === repo && e.ready;
    void e
      .flush()
      .then(async () => current() ? Promise.all([
          repo.listBoards(),
          (await repo.db).get("prefs", "projects:v1"),
          (await repo.db).get("prefs", "folderTints:v1"),
        ]) : undefined)
      .then((result) => {
        if (current() && result) {
          const [saved, projects, colors] = result;
          setRows(saved);
          if (version === folderVersion.current) {
            setFolders(projects || []);
            setTints(colors || {});
          }
        }
      })
      .catch(() => {
        if (current()) e.message("This browser cannot list saved boards.");
      });
    return () => {
      live = false;
    };
  }, [e, id, name, sync, revision]);
  const all: Row[] = [
    {
      id,
      name,
      updated: opened,
      project: e.board.project,
      labelColor: e.board.labelColor,
    },
    ...rows.filter((r) => r.id !== id),
  ];
  const projects = Array.from(
    new Set([
      ...folders,
      ...all.flatMap((b) => (b.project ? [b.project] : [])),
    ]),
  );
  const items = all.filter(
    (r) =>
      mode !== "search" ||
      (r.name + " " + (r.project || ""))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const mobile = () => matchMedia("(max-width: 819px)").matches;
  function closeSmall(wasMobile = mobile()) {
    if (wasMobile && mobile()) e.toggleSidebar(false);
  }
  function menu(k: string) {
    closeSmall();
    e.menu(k);
  }
  async function switchTo(key: string, wasMobile = mobile()) {
    if (busy || !e.ready) return;
    show("");
    const repo = e.repo, source = e.board.id;
    const current = () => e.repo === repo && e.ready;
    const origin = () => current() && e.board.id === source;
    if (key === id) {
      await renamePending.current;
      if (!origin()) return;
      closeSmall(wasMobile);
      setMode("browse");
      return;
    }
    markBusy(true);
    try {
      await renamePending.current;
      if (!origin()) return;
      await e.flush();
      if (!origin()) return;
      if (e.failed || repo.volatile) {
        e.message("Save a backup before switching. This board has unsaved changes.");
        return;
      }
      const originBoard = e.board, originPage = e.pid;
      const stillCurrent = () => origin() && e.board === originBoard && e.pid === originPage;
      const board = await repo.getBoard(key);
      if (!stillCurrent()) return;
      if (!board) throw Error("Board unavailable");
      await e.open(board, stillCurrent);
      if (!current() || e.board.id !== key) return;
      await e.flush();
      if (!current() || e.board.id !== key) return;
      setMode("browse");
      filter("");
      fold(false);
      closeSmall(wasMobile);
    } catch {
      if (origin()) e.message("Could not open that board. Check local storage.");
    } finally {
      markBusy(false);
    }
  }
  const make = (project = "") => {
    if (paperSubmitting.current || submitting.current || busy || !e.ready)
      return;
    if (paperDraftRef.current) {
      paperInput.current?.focus();
      return;
    }
    const used = new Set(
      all
        .filter((b) => (b.project || "") === project)
        .map((b) => b.name.toLowerCase()),
    );
    let paper = "Untitled";
    for (let i = 2; used.has(paper.toLowerCase()); i++) paper = "Untitled " + i;
    show("");
    create("");
    setPalette("");
    report("");
    updatePaperDraft({ project, name: paper });
    hide((h) => h.filter((x) => x !== project));
    setMode("browse");
    filter("");
    fold(false);
  };
  async function finishPaper(value: string, activate: boolean) {
    const draft = paperDraftRef.current;
    if (!draft || paperSubmitting.current || !e.ready || (activate && busy))
      return;
    const title = value.trim() || (activate ? "" : draft.name);
    if (!title) {
      e.message("Enter a paper name.");
      return;
    }
    const wasMobile = mobile();
    paperSubmitting.current = true;
    if (activate) markBusy(true);
    const repo = e.repo, source = e.board.id;
    const current = () => e.repo === repo && e.ready;
    const origin = () => current() && e.board.id === source;
    let saved = false;
    try {
      await renamePending.current;
      if (!current()) return;
      await e.flush();
      if (!current()) return;
      if (e.failed || repo.volatile) {
        e.message(
          "Save a backup before creating a paper. This board has unsaved changes.",
        );
        return;
      }
      const originBoard = e.board, originPage = e.pid;
      const stillCurrent = () => origin() && e.board === originBoard && e.pid === originPage;
      const board = newBoard(title);
      if (draft.project) board.project = draft.project;
      // Without a session, the repo saves this paper without changing the
      // active board. CloudRepository also queues its normal sync.
      await repo.saveBoard(board);
      saved = true;
      if (!current()) return;
      updatePaperDraft(null);
      setRows((prev) => [
        {
          id: board.id,
          name: board.name,
          project: board.project,
          updated: Date.now(),
        },
        ...prev,
      ]);
      refresh((v) => v + 1);
      if (activate && stillCurrent()) {
        await e.open(board, stillCurrent);
        if (!current() || e.board.id !== board.id) return;
        await e.flush();
        if (!current() || e.board.id !== board.id) return;
        setMode("browse");
        filter("");
        fold(false);
        closeSmall(wasMobile);
      }
    } catch {
      if (current()) e.message(
        saved ? "Paper saved, but it could not be opened." : "Could not create this paper. Try again.",
      );
    } finally {
      paperSubmitting.current = false;
      if (activate) markBusy(false);
    }
  }
  async function change(row: Row, details: Details) {
    if (busy || !e.ready) return;
    markBusy(true);
    const repo = e.repo;
    const current = () => e.repo === repo && e.ready;
    try {
      await renamePending.current;
      if (!current()) return;
      if (row.id === e.board.id) {
        e.updateDetails(details);
        await e.flush();
      } else {
        const board = await repo.getBoard(row.id);
        if (!current()) return;
        if (!board) throw Error();
        if (row.id === e.board.id) {
          e.updateDetails(details);
          await e.flush();
        } else await repo.saveBoard({ ...board, ...details });
      }
      if (!current()) return;
      refresh((v) => v + 1);
      if (details.project) hide((h) => h.filter((x) => x !== details.project));
    } catch {
      if (current()) e.message("Could not update this paper. Try again.");
    } finally {
      markBusy(false);
    }
  }
  function renamePaper(row: Row, title: string) {
    const previous = renamePending.current;
    const repo = e.repo;
    const current = () => repo === e.repo && e.ready;
    const task = (async () => {
      try {
        await previous;
        if (!current()) return;
        await e.flush();
        if (!current()) return;
        if (e.failed || repo.volatile) {
          e.message("Save a backup before renaming. This board has unsaved changes.");
          return;
        }
        if (row.id === e.board.id) {
          e.updateDetails({ name: title });
          await e.flush();
        } else {
          const board = await repo.getBoard(row.id);
          if (!current()) return;
          if (!board) throw Error();
          if (row.id === e.board.id) {
            e.updateDetails({ name: title });
            await e.flush();
          } else await repo.saveBoard({ ...board, name: title });
        }
        if (current()) refresh((v) => v + 1);
      } catch {
        if (current()) e.message("Could not rename this paper. Try again.");
      }
    })();
    renamePending.current = task;
    void task.finally(() => {
      if (renamePending.current === task) renamePending.current = null;
    });
  }
  async function renameFolder(from: string, raw: string) {
    if (submitting.current || busy) return;
    const to = raw.trim();
    if (to === from) { setRenaming(""); return; }
    if (!to) { report("Enter a project name."); return; }
    const repo = e.repo, active = e.board.id;
    submitting.current = true;
    markBusy(true);
    report("");
    try {
      await renamePending.current;
      await e.flush();
      if (repo !== e.repo || active !== e.board.id || e.failed || !e.ready)
        throw Error("Save the active paper before renaming.");
      const { next, colors } = await repo.renameProject(from, to, active);
      if (repo !== e.repo) return;
      if (e.board.project === from) e.updateDetails({ project: to });
      if (paperDraftRef.current?.project === from)
        updatePaperDraft({ ...paperDraftRef.current, project: to });
      folderVersion.current++;
      setRows(old => old.map(row => row.project === from ? { ...row, project: to } : row));
      setFolders(next);
      setTints(colors);
      hide(old => old.map(n => n === from ? to : n));
      setRenaming("");
      refresh(n => n + 1);
      if (e.cloud) void e.cloud.sync();
    } catch (err) {
      report(err instanceof Error ? err.message : "Could not rename project.");
    } finally {
      submitting.current = false;
      markBusy(false);
    }
  }
  async function saveFolder(
    project: string,
    action: "create" | "remove" | "tint",
    color = "",
  ) {
    if (submitting.current) return false;
    submitting.current = true;
    report("");
    try {
      const db = await e.repo.db;
      const tx = db.transaction("prefs", "readwrite");
      const names: string[] = (await tx.store.get("projects:v1")) || [];
      const colors: Record<string, string> =
        (await tx.store.get("folderTints:v1")) || {};
      if (
        action === "create" &&
        [...projects, ...names].some(
          (f) => f.toLowerCase() === project.toLowerCase(),
        )
      ) {
        report("Choose a different project name.");
        return false;
      }
      const next =
        action === "remove"
          ? names.filter((f) => f !== project)
          : Array.from(new Set([project, ...names]));
      if (action === "remove" || !color) delete colors["#" + project];
      else colors["#" + project] = color;
      await tx.store.put(next, "projects:v1");
      await tx.store.put(colors, "folderTints:v1");
      await tx.done;
      folderVersion.current++;
      setFolders(next);
      setTints(colors);
      setPalette("");
      return true;
    } catch {
      report(
        "Couldn’t save this project. Check browser storage and try again.",
      );
      return false;
    } finally {
      submitting.current = false;
    }
  }
  function row(b: Row) {
    const open = options === b.id;
    const rename = () => {
      clearTimeout(timer.current);
      show("");
      renameOwner.current = { repo: e.repo, id: b.id };
      edit(b.id);
    };
    return (
      <div key={b.id} data-organize="" data-paper-entry={b.id} className={s.entry}>
        {editing === b.id ? (
          <div className={s.fileLine} data-active={b.id === id}>
            <div className={s.projectNameDraft}>
              <FileText style={{ color: b.labelColor, fill: b.labelColor ? b.labelColor + "25" : undefined }} />
              <input
                className={s.paperRename}
                autoFocus
                aria-label="Rename paper"
                defaultValue={b.name}
                maxLength={150}
                style={{ color: b.labelColor, fontWeight: b.id === id ? 600 : undefined }}
                onFocus={(ev) => ev.currentTarget.select()}
                onKeyDown={(ev) => {
                  if (ev.nativeEvent.isComposing || ev.nativeEvent.keyCode === 229) return;
                  if (ev.key !== "Escape" && ev.key !== "Enter") return;
                  ev.preventDefault();
                  ev.stopPropagation();
                  if (ev.key === "Escape") ev.currentTarget.value = b.name;
                  const entry = ev.currentTarget.closest<HTMLElement>("[data-paper-entry]");
                  ev.currentTarget.blur();
                  requestAnimationFrame(() => entry?.querySelector<HTMLButtonElement>("button")?.focus());
                }}
                onBlur={(ev) => {
                  edit("");
                  const owner = renameOwner.current;
                  renameOwner.current = null;
                  const title = ev.currentTarget.value.trim();
                  if (owner?.id === b.id && owner.repo === e.repo && e.ready && title && title !== b.name)
                    renamePaper(b, title);
                }}
              />
            </div>
            <button type="button" aria-label="Paper options while renaming" disabled><Ellipsis /></button>
          </div>
        ) : (
          <div className={s.fileLine} data-active={b.id === id}>
            <button
              aria-current={b.id === id ? "page" : undefined}
              title={b.name}
              onDoubleClick={rename}
              onKeyDown={(ev) => {
                if (ev.key === "F2") {
                  ev.preventDefault();
                  rename();
                }
              }}
              onClick={(ev) => {
                clearTimeout(timer.current);
                if (ev.detail > 1) return;
                const wasMobile = mobile(), repo = e.repo, source = e.board.id;
                const openPaper = () => {
                  if (e.repo === repo && e.ready && e.board.id === source)
                    void switchTo(b.id, wasMobile);
                };
                if (!ev.detail || matchMedia("(pointer:coarse)").matches)
                  openPaper();
                else timer.current = window.setTimeout(openPaper, 300);
              }}
            >
              <FileText
                style={{
                  color: b.labelColor,
                  fill: b.labelColor ? b.labelColor + "25" : undefined,
                }}
              />
              <span style={{ color: b.labelColor }}>{b.name}</span>
            </button>
            <button
              aria-label={"Options for " + b.name}
              aria-expanded={open}
              aria-controls={open ? `paper-options-${b.id}` : undefined}
              onClick={(ev) => {
                clearTimeout(timer.current);
                create("");
                keyboardOptions.current = !open && ev.detail === 0;
                show(open ? "" : b.id);
              }}
            >
              <Ellipsis />
            </button>
          </div>
        )}
        {open && railNode && createPortal(
          <div
            className={`${s.files} ${s.paperOptions}`}
            data-paper-entry={b.id}
            data-paper-options=""
            id={`paper-options-${b.id}`}
            role="group"
            aria-label={`Options for ${b.name}`}
            ref={paperOptions}
          >
            <div className={s.organize}>
            <button onClick={rename}>
              <PencilLine />
              Rename
            </button>
            <button disabled={busy} onClick={()=>{show(""); setBin({kind:"document",name:b.name,ids:[b.id]})}}>
              <Trash2 /> Delete document
            </button>
            <div className={s.swatches} aria-label="Paper color">
              {Object.entries({
                Default: "",
                Red: "#c54d47",
                Amber: "#ad690b",
                Green: "#218256",
                Blue: "#3676ca",
                Purple: "#8955c4",
                Pink: "#c34684",
              }).map(([label, c]) => (
                <button
                  key={label}
                  title={label}
                  aria-label={label}
                  aria-pressed={(b.labelColor || "") === c}
                  style={{ backgroundColor: c || "var(--muted)" }}
                  onClick={() => void change(b, { labelColor: c || undefined })}
                >
                  {(b.labelColor || "") === c && <Check />}
                </button>
              ))}
            </div>
            <label>
              Move to
              <select
                aria-label="Move to project"
                value={b.project || ""}
                onChange={(ev) => {
                  if (ev.target.selectedIndex === projects.length + 1) {
                    beginProject(b.id);
                    return;
                  }
                  void change(b, { project: ev.target.value || undefined });
                  show("");
                }}
              >
                <option value="">No project</option>
                {projects.map((f) => (
                  <option key={f}>{f}</option>
                ))}
                <option value=":new:">New project…</option>
              </select>
            </label>
            </div>
          </div>, railNode
        )}
      </div>
    );
  }
  const paperRow = paperDraft && (
    <div className={s.fileLine} data-active="true" data-organize="">
      <div className={s.projectNameDraft}>
        <FileText />
        <input
          autoFocus
          maxLength={150}
          name="name"
          ref={paperInput}
          aria-label="New board name"
          defaultValue={paperDraft.name}
          onFocus={(ev) => ev.currentTarget.select()}
          onKeyDown={(ev) => {
            if (ev.nativeEvent.isComposing) return;
            if (ev.key === "Enter") {
              ev.preventDefault();
              ev.stopPropagation();
              if (!ev.repeat) void finishPaper(ev.currentTarget.value, true);
            } else if (ev.key === "Escape") {
              ev.preventDefault();
              ev.stopPropagation();
              cancelPaper();
            }
          }}
          onBlur={(ev) => void finishPaper(ev.currentTarget.value, false)}
        />
      </div>
      <button type="button" aria-label="New paper options" disabled>
        <Ellipsis />
      </button>
    </div>
  );
  const loose = items.filter((b) => !b.project);
  return (
    <>
      {bin && createPortal(<RecycleBin e={e} target={bin==="list"?undefined:bin}
        close={()=>setBin(null)} changed={()=>{refresh(n=>n+1);setPalette("");filter("");}} />,document.body)}
      <button
        className={s.scrim}
        onClick={() => e.toggleSidebar(false)}
        aria-label="Dismiss workspace"
      />
      <motion.aside
        aria-label="Workspace sidebar"
        ref={setRailNode}
        data-popup=""
        className={s.sidebar}
        initial={{ x: -48, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: e.reduce ? 0 : 0.16, ease: "easeOut" }}
        onKeyDown={(ev) => {
          if (ev.nativeEvent.isComposing || ev.nativeEvent.keyCode === 229) return;
          if (ev.key === "Escape" && options) {
            ev.stopPropagation();
            const entry = paperEntry(options);
            show("");
            requestAnimationFrame(() => entry?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus());
            return;
          }
          if (ev.key === "Escape" && paperDraftRef.current) {
            ev.stopPropagation();
            cancelPaper();
            return;
          }
          if (ev.key === "Escape" && (creating || options || palette)) {
            setPalette("");
            report("");
            ev.stopPropagation();
            cancelProject();
            show("");
            return;
          }
          if (ev.key === "Escape" && mode !== "browse") {
            ev.stopPropagation();
            setMode("browse");
            filter("");
          }
        }}
      >
        <div className={s.brandLine}>
          <NotebookPen className={s.logo} aria-hidden="true" />
          <strong>Second Brain</strong>
          <button
            className={s.closeRail}
            aria-label="Close sidebar"
            onClick={() => e.toggleSidebar(false)}
          >
            <X />
          </button>
        </div>
        <div className={s.railTools}>
          {mode === "search" ? (
            <div className={s.find}>
              <Search />
              <input
                autoFocus
                type="search"
                value={query}
                placeholder="Search papers"
                aria-label="Search boards"
                onChange={(ev) => filter(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" && items[0])
                    void switchTo(items[0].id);
                }}
              />
              <button
                aria-label="Close search"
                onClick={() => {
                  setMode("browse");
                  filter("");
                }}
              >
                <X />
              </button>
            </div>
          ) : (
            <button
              className={s.searchButton}
              aria-label="Search…"
              title={e.hint("searchAll", "Find anything")}
              onClick={() => {
                menu("searchAll");
                fold(false);
              }}
            >
              <Search />
              Search…
              {e.shortcut("searchAll") && <kbd aria-hidden="true">{e.shortcut("searchAll")}</kbd>}
            </button>
          )}
          <button onClick={() => make()}>
            <SquarePen />
            New paper
          </button>
          <button
            aria-expanded={e.state.popup === "paperTrail"}
            title={e.hint("paperTrail", "Paper Trail")}
            onClick={() => menu("paperTrail")}
          >
            <Inbox />
            Paper Trail
          </button>
          <button
            aria-expanded={mode === "manage"}
            onClick={() => setMode(mode === "manage" ? "browse" : "manage")}
          >
            <SlidersHorizontal />
            Manage <ChevronDown className={s.trailing} />
          </button>
          {mode === "manage" && (
            <div className={s.management}>
              <button
                onClick={() => {
                  closeSmall();
                  e.pick();
                }}
              >
                <ImagePlus />
                Import images
              </button>
              <button
                onClick={() => {
                  closeSmall();
                  e.pickBackup();
                }}
              >
                <FolderOpen />
                Import whiteboard
              </button>
              <button onClick={() => void e.backup()}>
                <Archive />
                Save whiteboard
              </button>
              {e.canLinkFile && (
                <button title={e.linkedFile?.handle.name || "Choose a .paperboard file to update while this paper is open"}
                  onClick={() => void e.toggleFileSave()}>
                  <HardDrive />
                  {e.linkedFile ? "Stop file autosave" : "Autosave to file…"}
                </button>
              )}
              <button onClick={() => menu("actions")}>
                <PencilLine />
                Object actions
              </button>
            </div>
          )}
        </div>
        <div className={s.rule} />
        <button
          className={s.workspaceLabel}
          aria-expanded={!collapsed}
          onClick={() => fold(!collapsed)}
        >
          {deviceMode ? "On this device" : "My workspace"} <ChevronDown className={s.trailing} />
        </button>
        <div className={s.files} aria-label="Recent boards" data-paper-list="">
          {!collapsed && (
            <>
              <div className={s.projectsTitle}>
                <h3>Projects</h3>
                <button
                  title="New project"
                  aria-label="New project"
                  onClick={() => beginProject()}
                >
                  <FolderPlus />
                </button>
              </div>
              {problem && <p role="alert">{problem}</p>}
              {creating && (
                <div className={s.fileLine} data-active="true" data-project="">
                  <div className={s.projectNameDraft}>
                    <FolderOpen className={s.folderIcon} />
                    <input
                      autoFocus
                      maxLength={80}
                      ref={projectInput}
                      name="project"
                      defaultValue={creating}
                      aria-label="Project name"
                      onFocus={(ev) => ev.currentTarget.select()}
                      onKeyDown={(ev) => {
                        if (ev.nativeEvent.isComposing) return;
                        if (ev.key === "Enter") {
                          ev.preventDefault();
                          ev.stopPropagation();
                          if (!ev.repeat)
                            void finishProject(ev.currentTarget.value);
                        } else if (ev.key === "Escape") {
                          ev.preventDefault();
                          ev.stopPropagation();
                          cancelProject();
                        }
                      }}
                      onBlur={(ev) =>
                        void finishProject(ev.currentTarget.value, true)
                      }
                    />
                    <small>0</small>
                  </div>
                  <button type="button" aria-label="Project color" disabled>
                    <Palette />
                  </button>
                  <button type="button" aria-label="New paper" disabled>
                    <Plus />
                  </button>
                </div>
              )}
              {projects.map((f) => {
                const members = items.filter((b) => b.project === f);
                if (
                  mode === "search" &&
                  !members.length &&
                  !f.toLowerCase().includes(query.toLowerCase())
                )
                  return null;
                const tint = tints["#" + f];
                const expanded = mode === "search" || !hidden.includes(f);
                return (
                  <div
                    key={f}
                    data-project=""
                    style={{ "--folder": tint } as React.CSSProperties}
                  >
                    {renaming === f ? (
                      <form className={s.fileLine} onSubmit={ev => {
                        ev.preventDefault();
                        void renameFolder(f, String(new FormData(ev.currentTarget).get("folder")));
                      }}>
                        <div className={s.projectNameDraft}>
                          <FolderOpen className={s.folderIcon} />
                          <input autoFocus name="folder" aria-label="Rename project" maxLength={80}
                            defaultValue={f} onFocus={ev => ev.currentTarget.select()}
                            onKeyDown={ev => {
                              if (ev.key !== "Escape" || ev.nativeEvent.isComposing) return;
                              ev.stopPropagation(); setRenaming(""); report("");
                            }} />
                        </div>
                        <button disabled={busy} type="submit" aria-label="Save project name"><Check /></button>
                        <button disabled={busy} type="button" aria-label="Cancel rename"
                          onClick={() => { setRenaming(""); report(""); }}><X /></button>
                      </form>
                    ) : (
                    <div className={s.fileLine}>
                      <button
                        aria-expanded={expanded}
                        onDoubleClick={() => { if (!busy) setRenaming(f); }}
                        onClick={() =>
                          hide(
                            expanded
                              ? [...hidden, f]
                              : hidden.filter((x) => x !== f),
                          )
                        }
                      >
                        {expanded ? (
                          <FolderOpen className={s.folderIcon} />
                        ) : (
                          <Folder className={s.folderIcon} />
                        )}
                        <span>{f}</span>
                        <small>{members.length}</small>
                      </button>
                      <button aria-label={"Rename project " + f} title="Rename project" disabled={busy}
                        onClick={() => { report(""); setPalette(""); setRenaming(f); }}>
                        <PencilLine />
                      </button>
                      <button
                        aria-label={"Folder options for " + f}
                        title="Folder options and color"
                        aria-expanded={palette === f}
                        onClick={() => setPalette(palette === f ? "" : f)}
                      >
                        <Ellipsis />
                      </button>
                      <button
                        aria-label={"New paper in " + f}
                        title="New paper"
                        onClick={() => make(f)}
                      >
                        <Plus />
                      </button>
                    </div>
                    )}
                    {palette === f && renaming !== f && (
                      <div className={s.organize}>
                        <div className={s.swatches}>
                          {Object.entries({
                            Ink: "",
                            Terracotta: "#bb6047",
                            Ochre: "#b47a23",
                            Sage: "#498367",
                            Lagoon: "#22798c",
                            Iris: "#7762bd",
                            Mulberry: "#ad5080",
                          }).map(([label, c]) => (
                            <button
                              key={label}
                              aria-label={label + " folder"}
                              title={label}
                              aria-pressed={(tint || "") === c}
                              style={{ backgroundColor: c || "var(--muted)" }}
                              onClick={() => void saveFolder(f, "tint", c)}
                            >
                              {(tint || "") === c && <Check />}
                            </button>
                          ))}
                        </div>
                        <form
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            void saveFolder(
                              f,
                              "tint",
                              String(
                                new FormData(ev.currentTarget).get("tint"),
                              ),
                            );
                          }}
                        >
                          <label>
                            Custom
                            <input
                              name="tint"
                              type="color"
                              defaultValue={tint || "#498367"}
                            />
                            <button
                              type="submit"
                              aria-label="Apply folder color"
                            >
                              <Check />
                            </button>
                          </label>
                        </form>
                        <button disabled={busy} onClick={()=>{
                          setPalette("");
                          setBin({kind:"folder",name:f,tint,ids:all.filter(b=>b.project===f).map(b=>b.id)});
                        }}>
                          <Trash2 /> Delete folder
                        </button>
                      </div>
                    )}
                    {expanded && (
                      <div className={s.members}>
                        {paperDraft?.project === f ? (
                          paperRow
                        ) : !members.length && mode !== "search" ? (
                          <button onClick={() => make(f)}>
                            <Plus />
                            Add first paper
                          </button>
                        ) : null}
                        {members.map(row)}
                      </div>
                    )}
                  </div>
                );
              })}
              {paperDraft && !paperDraft.project && (
                <div>
                  <h3>Today</h3>
                  {paperRow}
                </div>
              )}
              {loose.map((b, i) => (
                <div key={b.id}>
                  {(i
                    ? bucket(loose[i - 1].updated) !== bucket(b.updated)
                    : !paperDraft ||
                      !!paperDraft.project ||
                      bucket(b.updated) !== "Today") && (
                    <h3>{bucket(b.updated)}</h3>
                  )}
                  {row(b)}
                </div>
              ))}
              {!items.length && <p>No matching papers</p>}
            </>
          )}
        </div>
        <div className={s.rule} />
        <footer>
          <button disabled={busy} title="Restore deleted items" onClick={() => {
            show("");
            setPalette("");
            setBin("list");
          }}>
            <Trash2 /> Bin
          </button>
          <div className={s.footerTools}>
          <button aria-label="Settings" onClick={() => menu("settings")}>
            <Settings />
            Settings
          </button>
          <button aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => menu("help")}>
            <Keyboard />
          </button>
          </div>
          {e.cloud && (
            <button disabled={busy} onClick={()=>void switchWorkspace(e,true)}>
              <HardDrive /> On this device
            </button>
          )}
          {deviceMode ? (
            <button className={s.accountButton} onClick={()=>void switchWorkspace(e,false)}>
              <NotebookPen /> Back to my account
            </button>
          ) : e.accountsEnabled ? (
            <AccountButton e={e} />
          ) : (
            <div className={s.localLine}>
              <HardDrive />
              {e.failed ? "Unsaved changes" : "On this device"}
            </div>
          )}
        </footer>
      </motion.aside>
    </>
  );
}
