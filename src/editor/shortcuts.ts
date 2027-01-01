// One registry supplies the editor, recorder and menu hints. Mod is Command
// on Mac and Ctrl elsewhere. Additional keys are alternate factory bindings.
export const groups = {
  Tools: [
    ["select", "Select", "V"],
    ["hand", "Hand", "H"],
    ["draw", "Draw", "D"],
    ["pencil", "Pencil", "P"],
    ["highlighter", "Highlighter", "Shift+D"],
    ["eraser", "Eraser", "E"],
    ["holdErase", "Temporary eraser (hold)", "Shift+E"],
    ["focusMode", "Focus mode", "Shift+F"],
    ["arrow", "Arrow", "A"],
    ["text", "Text", "T"],
    ["note", "Note", "N"],
    ["image", "Import images", "Mod+U"],
    ["more", "More tools", "M"],
  ],
  Shapes: [
    ["line", "Line", "L"],
    ["rectangle", "Rectangle", "R"],
    ["rounded", "Rounded rectangle"],
    ["ellipse", "Ellipse", "O"],
    ["circle", "Circle"],
    ["triangle", "Triangle"],
    ["polygon", "Polygon"],
    ["star", "Star"],
    ["diamond", "Diamond"],
    ["outline", "Outline"],
    ["frame", "Frame", "F"],
    ["story", "Story Frame", "S"],
  ],
  Editing: [
    ["undo", "Undo", "Mod+Z"],
    ["redo", "Redo", "Mod+Shift+Z", "Mod+Y"],
    ["selectAll", "Select all", "Mod+A"],
    ["editText", "Edit selected text", "Enter"],
    ["duplicate", "Duplicate", "Mod+D"],
    ["delete", "Delete", "Delete", "Backspace"],
    ["group", "Group", "Mod+G"],
    ["ungroup", "Ungroup", "Mod+Shift+G"],
    ["flipX", "Flip horizontally"],
    ["flipY", "Flip vertically"],
    ["lock", "Lock"],
    ["unlock", "Unlock"],
    ["front", "Bring to front"],
    ["back", "Send to back"],
  ],
  View: [
    ["pan", "Pan while held", "Space"],
    ["fit", "Fit to content", "Shift+1"],
    ["fitSelection", "Zoom to selection", "Shift+2"],
    ["zoomIn", "Zoom in", "=", "Shift+=", "Mod+=", "Mod+Shift+="],
    ["zoomOut", "Zoom out", "-", "Mod+-"],
    ["resetZoom", "Reset zoom", "0", "Mod+0"],
    ["sidebar", "Toggle sidebar", "Mod+\\"],
    ["styles", "Toggle styles"],
    ["pages", "Pages"],
    ["savedViews", "Saved views"],
  ],
  Workspace: [
    ["help", "Keyboard shortcuts", "Shift+/"],
    ["palette", "Command palette", "Mod+K"],
    ["searchAll", "Find anything", "Mod+F"],
    ["paperTrail", "Artist search"],
    ["paperPortal", "Link a paper"],
    ["followPortal", "Open linked paper"],
    ["returnPortal", "Back to previous paper view"],
    ["storyboard", "Storyboard Walk"],
    ["startWalk", "Start storyboard walk"],
    ["previousStoryFrame", "Previous storyboard frame"],
    ["nextStoryFrame", "Next storyboard frame"],
    ["stopStoryWalk", "Exit storyboard walk"],
    ["exportWalk", "Export storyboard frame"],
    ["settings", "Settings"],
    ["backup", "Save backup", "Mod+S"],
    ["export", "Export PNG"],
    ["copyImage", "Copy as image"],
  ],
} as const;

export type Command = (typeof groups)[keyof typeof groups][number][0];
export type Bindings = Partial<Record<Command, string>>;
export const commands: readonly (readonly [Command, string, ...string[]])[] =
  Object.values(groups).flat();
const defaults = new Map(commands.map((row) => [row[0], row.slice(2)]));
export const storageKey = "secondbrain.shortcuts.v1";
export function keysFor(changes: Bindings, id: Command): string[] {
  const key = changes[id];
  if (key !== undefined) return key ? [key] : [];
  return defaults.get(id)!;
}

export function resolve(changes: Bindings, key: string) {
  return commands.find(([id]) => keysFor(changes, id).includes(key));
}

const unshifted: Record<string, string> = {
  "~": "`",
  "!": "1",
  "@": "2",
  "#": "3",
  $: "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  _: "-",
  "+": "=",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "<": ",",
  ">": ".",
  "?": "/",
};
type KeyEvent = Pick<
  KeyboardEvent,
  "code" | "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;
export function chord(ev: KeyEvent, mac?: boolean) {
  // The labeled primary modifier is Command on Apple keyboards and Ctrl
  // elsewhere. Do not steal a chord using the platform's other system modifier.
  if (mac !== undefined && (mac ? ev.ctrlKey : ev.metaKey)) return "";
  const mod =
    mac === undefined
      ? ev.ctrlKey || ev.metaKey
      : mac
        ? ev.metaKey
        : ev.ctrlKey;
  let key = ev.key;
  if (key === " ") key = "Space";
  if (ev.code === "NumpadAdd") key = "=";
  const shifted = Object.hasOwn(unshifted, key);
  // Option can produce a character unrelated to the labeled key on macOS.
  if (ev.altKey && /^Key[A-Z]$/.test(ev.code)) key = ev.code.slice(3);
  else if (shifted) key = unshifted[key];
  else if (ev.shiftKey && /^Digit[12]$/.test(ev.code)) key = ev.code.slice(5);
  if (key.length === 1) key = key.toUpperCase();
  else if (!/^(Space|Backspace|Delete|Enter|F([1-9]|1[0-9]|2[0-4]))$/.test(key))
    return "";
  return (
    (mod ? "Mod+" : "") +
    (ev.altKey ? "Alt+" : "") +
    (ev.shiftKey || shifted ? "Shift+" : "") +
    key
  );
}

export function reserved(key: string) {
  if (["Mod+C", "Mod+V", "Mod+X"].includes(key))
    return "That shortcut is reserved for the clipboard.";
  if (/^(Mod\+(Shift\+)?(T|W|N|L|R|Q|Tab)|Alt\+F4|F5|F11|F12)$/.test(key))
    return "That shortcut belongs to your browser. Try another key.";
  return "";
}

export function readBindings(saved: string | null): Bindings {
  if (!saved) return {};
  try {
    const raw = JSON.parse(saved),
      out: Bindings = {};
    for (const [id] of commands) {
      const value = raw?.[id];
      if (
        typeof value === "string" &&
        !reserved(value) &&
        (value === "" ||
          /^(Mod\+)?(Alt\+)?(Shift\+)?(Space|Backspace|Delete|Enter|F([1-9]|1[0-9]|2[0-4])|[^+\s])$/u.test(
            value,
          ))
      )
        out[id] = value;
    }
    // Apply valid overrides before defaults, even after a registry update.
    const used = new Set<string>();
    for (const [id] of commands) {
      const key = out[id];
      if (key && used.has(key)) out[id] = "";
      else if (key) used.add(key);
    }
    // Before this release, untouched Search used Mod+K. Users who chose a
    // different explicit action on the new factory Mod+F keep it. Preserve
    // their old factory search key only if nobody else uses it; otherwise
    // show Search as unassigned so they can choose. Explicit Search values
    // (including a cleared key) always win and are never migrated.
    if (out.searchAll === undefined && used.has("Mod+F")) {
      const previous = "Mod+K";
      const taken = commands.some(
        ([id]) => id !== "searchAll" && (id !== "palette" || out.palette !== undefined) && keysFor(out, id).includes(previous),
      );
      out.searchAll = taken ? "" : previous;
      if (!taken) used.add(previous);
    }
    for (const [id] of commands)
      if (out[id] === undefined && keysFor(out, id).some((k) => used.has(k)))
        out[id] = "";
    return out;
  } catch {
    return {};
  }
}

export function keyLabel(key: string, mac: boolean) {
  if (key === "Shift+/") return "?";
  if (key === "Shift+=") return "+";
  return key
    .replace("Mod+", mac ? "⌘+" : "Ctrl+")
    .replace("Alt+", mac ? "Option+" : "Alt+")
    .replaceAll("+", " + ");
}
