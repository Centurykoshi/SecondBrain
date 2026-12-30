import { AccountButton } from "./AccountPanel";
import { useEffect, useState, useRef } from "react";
import { motion } from "motion/react";
import {
  PanelsLeftBottom,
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
  ChevronsUpDown,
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

export function WorkspaceSidebar({ e }: Props) {
  const [rows, setRows] = useState<Row[]>([]),
    [query, filter] = useState(""),
    [mode, setMode] = useState<"browse" | "search" | "manage">("browse"),
    [collapsed, fold] = useState(false);
  const [busy, markBusy] = useState(false);
  const [opened] = useState(() => Date.now());
  const [tints, setTints] = useState<Record<string, string>>({});
  const [palette, setPalette] = useState("");
  const [problem, report] = useState("");
  const [moving, setMoving] = useState("");
  const submitting = useRef(false);
  const cancelledProject = useRef(false);
  const folderVersion = useRef(0);
  const projectInput = useRef<HTMLInputElement>(null);
  const paperInput = useRef<HTMLInputElement>(null);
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
    const selected = all.find((b) => b.id === moving);
    if (!(await saveFolder(project, "create"))) return;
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
      if (!(ev.target as Element).closest("[data-organize]")) show("");
      if (!(ev.target as Element).closest("[data-project]")) setPalette("");
    };
    document.addEventListener("pointerdown", dismiss);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, []);
  useEffect(() => {
    let live = true;
    const version = folderVersion.current;
    void e
      .flush()
      .then(async () =>
        Promise.all([
          e.repo.listBoards(),
          (await e.repo.db).get("prefs", "projects:v1"),
          (await e.repo.db).get("prefs", "folderTints:v1"),
        ]),
      )
      .then(([saved, projects, colors]) => {
        if (live) {
          setRows(saved);
          if (version === folderVersion.current) {
            setFolders(projects || []);
            setTints(colors || {});
          }
        }
      })
      .catch(() => {
        if (live) e.message("This browser cannot list saved boards.");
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
    if (key === id) {
      closeSmall(wasMobile);
      setMode("browse");
      return;
    }
    markBusy(true);
    try {
      await e.flush();
      if (e.failed || e.repo.volatile) {
        e.message(
          "Save a backup before switching. This board has unsaved changes.",
        );
        return;
      }
      const board = await e.repo.getBoard(key);
      if (!board) throw Error("Board unavailable");
      await e.open(board);
      await e.flush();
      setMode("browse");
      filter("");
      fold(false);
      closeSmall(wasMobile);
    } catch {
      e.message("Could not open that board. Check local storage.");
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
    const repo = e.repo;
    let saved = false;
    try {
      await e.flush();
      if (e.repo !== repo) return;
      if (e.failed || repo.volatile) {
        e.message(
          "Save a backup before creating a paper. This board has unsaved changes.",
        );
        return;
      }
      const board = newBoard(title);
      if (draft.project) board.project = draft.project;
      // Without a session, the repo saves this paper without changing the
      // active board. CloudRepository also queues its normal sync.
      await repo.saveBoard(board);
      saved = true;
      if (e.repo !== repo) return;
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
      if (activate) {
        await e.open(board);
        await e.flush();
        setMode("browse");
        filter("");
        fold(false);
        closeSmall(wasMobile);
      }
    } catch {
      e.message(
        saved
          ? "Paper saved, but it could not be opened."
          : "Could not create this paper. Try again.",
      );
    } finally {
      paperSubmitting.current = false;
      if (activate) markBusy(false);
    }
  }
  async function change(row: Row, details: Details) {
    if (busy || !e.ready) return;
    markBusy(true);
    try {
      if (row.id === e.board.id) {
        e.updateDetails(details);
        await e.flush();
      } else {
        const board = await e.repo.getBoard(row.id);
        if (!board) throw Error();
        await e.repo.saveBoard({ ...board, ...details });
      }
      refresh((v) => v + 1);
      if (details.project) hide((h) => h.filter((x) => x !== details.project));
    } catch {
      e.message("Could not update this paper. Try again.");
    } finally {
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
      edit(b.id);
    };
    return (
      <div key={b.id} data-organize="" className={s.entry}>
        {editing === b.id ? (
          <input
            className={s.rename}
            autoFocus
            aria-label="Rename paper"
            defaultValue={b.name}
            maxLength={150}
            onFocus={(ev) => ev.target.select()}
            onKeyDown={(ev) => {
              if (ev.nativeEvent.isComposing) return;
              if (ev.key === "Escape") {
                ev.stopPropagation();
                ev.currentTarget.value = b.name;
                ev.currentTarget.blur();
              }
              if (ev.key === "Enter") ev.currentTarget.blur();
            }}
            onBlur={(ev) => {
              edit("");
              const value = ev.target.value.trim();
              if (value && value !== b.name) void change(b, { name: value });
            }}
          />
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
                const wasMobile = mobile();
                if (!ev.detail || matchMedia("(pointer:coarse)").matches)
                  void switchTo(b.id, wasMobile);
                else
                  timer.current = window.setTimeout(
                    () => void switchTo(b.id, wasMobile),
                    300,
                  );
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
              onClick={() => {
                clearTimeout(timer.current);
                create("");
                show(open ? "" : b.id);
              }}
            >
              <Ellipsis />
            </button>
          </div>
        )}
        {open && (
          <div
            className={s.organize}
            ref={(node) => {
              if (node && !creating) node.scrollIntoView({ block: "nearest" });
            }}
          >
            <button onClick={rename}>
              <PencilLine />
              Rename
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
      <button
        className={s.scrim}
        onClick={() => e.toggleSidebar(false)}
        aria-label="Dismiss workspace"
      />
      <motion.aside
        aria-label="Workspace sidebar"
        data-popup=""
        className={s.sidebar}
        initial={{ x: -48, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: e.reduce ? 0 : 0.16, ease: "easeOut" }}
        onKeyDown={(ev) => {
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
          <span className={s.logo}>
            <PanelsLeftBottom />
          </span>
          <strong>Second Brain</strong>
          <button
            onClick={() => make()}
            aria-label="Create board"
            title="Create board"
          >
            <SquarePen />
          </button>
          <button
            className={s.closeRail}
            aria-label="Close sidebar"
            onClick={() => e.toggleSidebar(false)}
          >
            <X />
          </button>
        </div>
        <button
          className={s.workspaceLabel}
          aria-expanded={!collapsed}
          onClick={() => fold(!collapsed)}
        >
          My workspace <ChevronsUpDown />
        </button>
        <div className={s.rule} />
        <div className={s.railTools}>
          {mode === "search" ? (
            <div className={s.find}>
              <Search />
              <input
                autoFocus
                type="search"
                value={query}
                placeholder="Search boards"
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
              title={e.hint("searchAll", "Find anything")}
              onClick={() => {
                menu("searchAll");
                fold(false);
              }}
            >
              <Search />
              Search…
            </button>
          )}
          <button onClick={() => make()}>
            <SquarePen />
            New file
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
                Restore backup
              </button>
              <button onClick={() => void e.backup()}>
                <Archive />
                Save backup
              </button>
              <button onClick={() => menu("actions")}>
                <PencilLine />
                Object actions
              </button>
            </div>
          )}
        </div>
        <div className={s.rule} />
        <div className={s.files} aria-label="Recent boards">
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
                    <div className={s.fileLine}>
                      <button
                        aria-expanded={expanded}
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
                      <button
                        aria-label={"Project color for " + f}
                        title="Project color"
                        aria-expanded={palette === f}
                        onClick={() => setPalette(palette === f ? "" : f)}
                      >
                        <Palette />
                      </button>
                      <button
                        aria-label={"New paper in " + f}
                        title="New paper"
                        onClick={() => make(f)}
                      >
                        <Plus />
                      </button>
                    </div>
                    {palette === f && (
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
                        {!all.some((b) => b.project === f) && (
                          <button onClick={() => void saveFolder(f, "remove")}>
                            <Trash2 />
                            Remove empty project
                          </button>
                        )}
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
              {!items.length && <p>No matching boards</p>}
            </>
          )}
        </div>
        <div className={s.rule} />
        <footer>
          <button aria-label="Settings" onClick={() => menu("settings")}>
            <Settings />
            Settings
          </button>
          <button onClick={() => menu("help")}>
            <Keyboard />
            Keyboard shortcuts
          </button>
          {e.accountsEnabled ? (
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
