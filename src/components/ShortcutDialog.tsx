import { useLayoutEffect, useRef, useState } from "react";
import { Keyboard, RotateCcw, Search, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import {
  chord,
  commands,
  groups,
  keyLabel,
  keysFor,
  reserved,
  resolve,
  type Bindings,
  type Command,
} from "../editor/shortcuts";
import s from "./Board.module.css";

const modifiers = ["Mod", "Alt", "Shift"];
const available = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  "Space",
  "Backspace",
  "Delete",
  "Enter",
  ..."-=[]\\;',./`",
  ...Array.from({ length: 12 }, (_, i) => "F" + (i + 1)),
];

function KeyChoice({ mac, on }: { mac: boolean; on: (key: string) => void }) {
  const [mods, setMods] = useState<string[]>([]);
  return (
    <div className={s.keyChoice}>
      {modifiers.map((m) => (
        <button
          key={m}
          aria-pressed={mods.includes(m)}
          onClick={() =>
            setMods(
              mods.includes(m) ? mods.filter((v) => v !== m) : [...mods, m],
            )
          }
        >
          {m === "Mod"
            ? mac
              ? "⌘"
              : "Ctrl"
            : m === "Alt" && mac
              ? "Option"
              : m}
        </button>
      ))}
      <select
        aria-label="Choose key"
        value=""
        onChange={(ev) =>
          on(
            [
              ...modifiers.filter((m) => mods.includes(m)),
              ev.target.value,
            ].join("+"),
          )
        }
      >
        <option value="" disabled>
          Choose key
        </option>
        {available.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </div>
  );
}

export function ShortcutDialog({ e }: { e: Editor }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [record, setRecord] = useState<Command>();
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<{
    message: string;
    next: Bindings;
  }>();
  const [confirmReset, setConfirmReset] = useState(false);
  const [status, setStatus] = useState("Select an action to change its keys.");
  const current = e.shortcuts;
  const dirty = Object.keys(current).length > 0;
  const term = search.toLowerCase().trim();
  const active = commands.find(([id]) => id === record);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    if (record)
      dialog.current
        ?.querySelector("[data-recording]")
        ?.scrollIntoView({ block: "nearest" });
  }, [record]);
  function listen(id?: Command) {
    setRecord(id);
    setError("");
    setConflict(undefined);
    setConfirmReset(false);
  }
  function apply(next: Bindings, message: string) {
    setStatus(
      e.updateBindings(next)
        ? message
        : "Storage unavailable. Changes last until reload.",
    );
    listen();
  }
  function change(id: Command, key?: string) {
    if (key && reserved(key)) {
      setConflict(undefined);
      setError(reserved(key));
      return;
    }
    const next = { ...current };
    if (key === undefined || key === keysFor({}, id)[0]) delete next[id];
    else next[id] = key;
    const conflicts = new Set<string>();
    for (const k of keysFor(next, id)) {
      const taken = resolve(current, k);
      if (taken && taken[0] !== id) {
        conflicts.add(taken[1]);
        next[taken[0]] = "";
      }
    }
    if (conflicts.size) {
      listen(id);
      setConflict({
        next,
        message:
          keysFor(next, id)
            .map((k) => keyLabel(k, e.mac))
            .join(" / ") +
          " is already used by " +
          [...conflicts].join(", ") +
          ". Reassigning clears the previous binding.",
      });
      return;
    }
    apply(
      next,
      key === undefined
        ? "Shortcut reset."
        : key
          ? "Shortcut saved."
          : "Shortcut cleared.",
    );
  }
  const fixed = [
    ["Copy", "Mod+C"],
    ["Cut", "Mod+X"],
    ["Paste", "Mod+V"],
    ["Finish text", "Mod+Enter"],
    ["Nudge", "Arrow keys"],
    ["Nudge 10 px", "Shift+Arrows"],
    ["Cancel or close", "Esc"],
  ];
  const sections = Object.entries(groups)
    .map(([title, rows]) => ({
      title,
      rows: rows.filter(([id, label]) =>
        [title, label, ...keysFor(current, id).map((k) => keyLabel(k, e.mac))]
          .join(" ")
          .toLowerCase()
          .includes(term),
      ),
    }))
    .filter((group) => group.rows.length);
  const shown = fixed.filter(([label, k]) =>
    (label + " " + keyLabel(k, e.mac)).toLowerCase().includes(term),
  );
  return (
    <dialog
      ref={dialog}
      data-popup=""
      aria-labelledby="shortcuts-title"
      className={s.shortcuts}
      onPointerDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          const r = ev.currentTarget.getBoundingClientRect();
          if (
            ev.clientX < r.left ||
            ev.clientX > r.right ||
            ev.clientY < r.top ||
            ev.clientY > r.bottom
          )
            e.menu("");
        }
      }}
      onCancel={(ev) => {
        ev.preventDefault();
        if (record || confirmReset) listen();
        else e.menu("");
      }}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.nativeEvent.isComposing || ev.nativeEvent.keyCode === 229) return;
        if (ev.key === "Escape") {
          ev.preventDefault();
          if (record || confirmReset) listen();
          else e.menu("");
          return;
        }
        if (
          !record ||
          ev.key === "Tab" ||
          (ev.key === "Enter" && !(ev.target instanceof HTMLButtonElement && ev.target.hasAttribute("data-recording"))) ||
          ev.target instanceof HTMLSelectElement
        )
          return;
        if (
          ev.key === " " &&
          ev.target instanceof HTMLButtonElement &&
          ev.target.matches(":focus-visible") &&
          !ev.target.hasAttribute("data-recording")
        )
          return;
        ev.preventDefault();
        if (ev.repeat || ["Control", "Alt", "Meta", "Shift"].includes(ev.key))
          return;
        const key = chord(ev, e.mac);
        if (key) change(record, key);
        else setError("Use a letter, number, symbol or function key.");
      }}
    >
      <header>
        <Keyboard />
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <button aria-label="Close shortcuts" onClick={() => e.menu("")}>
          <X />
        </button>
      </header>
      <div className={s.shortcutSearch}>
        <Search />
        <input
          type="search"
          placeholder="Search actions or keys"
          aria-label="Search shortcuts"
          value={search}
          onFocus={() => listen()}
          onChange={(ev) => {
            listen();
            setSearch(ev.target.value);
          }}
        />
      </div>
      <div className={s.keyList} key={term}>
        {sections.map(({ title, rows }) => (
          <section key={title}>
            <h3>{title}</h3>
            {rows.map(([id, label]) => {
              const key = e.shortcut(id);
              const editing = record === id;
              return (
                <div key={id} className={s.keyRow} data-active={editing}>
                  <button
                    aria-label={"Change " + label + " shortcut"}
                    data-recording={editing ? "" : undefined}
                    aria-pressed={editing}
                    onClick={(ev) => {
                      ev.currentTarget.focus();
                      listen(editing ? undefined : id);
                    }}
                  >
                    <span>{label}</span>
                    {editing ? (
                      <strong>Press keys…</strong>
                    ) : key ? (
                      <kbd>{key}</kbd>
                    ) : (
                      <small>Set key</small>
                    )}
                  </button>
                  {current[id] !== undefined && (
                    <button
                      aria-label={"Reset " + label + " shortcut"}
                      title="Reset to default"
                      onClick={() => change(id)}
                    >
                      <RotateCcw />
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        {shown.length > 0 && (
          <section>
            <h3>Fixed shortcuts</h3>
            {shown.map(([label, k]) => (
              <div className={s.fixedKey} key={label}>
                {label}
                <kbd>{keyLabel(k, e.mac)}</kbd>
              </div>
            ))}
          </section>
        )}
        {!sections.length && !shown.length && <p>No shortcuts found</p>}
      </div>
      <footer>
        {active && record ? (
          <>
            <div className={s.keysLine}>
              <b>{active[1]}</b>
              {conflict ? (
                <button
                  className={s.blue}
                  onClick={() => apply(conflict.next, "Shortcut reassigned.")}
                >
                  Reassign
                </button>
              ) : (
                e.shortcut(record) && (
                  <button onClick={() => change(record, "")}>Clear</button>
                )
              )}
              <button onClick={() => listen()}>Cancel</button>
            </div>
            <p role="status">
              {conflict?.message ||
                error ||
                "Press a shortcut or choose keys below. Esc cancels."}
            </p>
            <KeyChoice key={record} mac={e.mac} on={(k) => change(record, k)} />
          </>
        ) : confirmReset ? (
          <div className={s.keysLine}>
            <b>Reset all shortcuts?</b>
            <button onClick={() => listen()}>Cancel</button>
            <button
              className={s.blue}
              onClick={() => apply({}, "Defaults restored.")}
            >
              Reset
            </button>
          </div>
        ) : (
          <div className={s.keysLine}>
            <p role="status">{status}</p>
            <button disabled={!dirty} onClick={() => setConfirmReset(true)}>
              <RotateCcw />
              Reset all
            </button>
          </div>
        )}
      </footer>
    </dialog>
  );
}
