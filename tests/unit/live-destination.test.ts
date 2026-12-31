import { describe, expect, it } from "vitest";
import type { Editor } from "../../src/editor/Editor";
import { defaults, shape, type Shape } from "../../src/editor/model";
import { liveDestination } from "../../src/features/liveDestination";

function selectedNote() {
  const note = shape("note", { x: 0, y: 0, w: 160, h: 100 }, defaults);
  note.text = "My note:";
  let preview: Shape | undefined, selected = true, saves = 0;
  const byId = new Map([[note.id, note]]);
  const editor = {
    board: { id: "board" }, pid: "page", state: {}, byId,
    get ids() { return new Set(selected ? [note.id] : []); },
    get selected() { return selected ? [byId.get(note.id)] : []; },
    setVoicePreview(_owner: symbol, row?: Shape) { preview = row; },
    replace(rows: Shape[]) { for (const row of rows) byId.set(row.id, row); saves++; },
  };
  return {
    dictation: liveDestination(editor as unknown as Editor, note),
    confirmed: () => byId.get(note.id)?.text,
    preview: () => preview?.text,
    saves: () => saves,
    deselect: () => { selected = false; },
    edit: (text: string) => { byId.set(note.id, { ...byId.get(note.id)!, text }); },
    lock: () => { byId.set(note.id, { ...byId.get(note.id)!, locked: true }); },
  };
}

describe("SMART speech in a selected destination", () => {
  it("preserves separate received drafts across pauses without treating them as saved until Stop", () => {
    const n = selectedNote();
    n.dictation.interim("First", 1);
    n.dictation.interim("First thought", 1);
    n.dictation.interim("Second thought", 2);
    n.dictation.interim("Third thought", 3);
    expect(n.confirmed()).toBe("My note:");
    expect(n.preview()).toBe("My note: First thought Second thought Third thought");
    expect(n.dictation.finishDraft()).toBe("saved");
    expect(n.confirmed()).toBe("My note: First thought Second thought Third thought");
    expect(n.saves()).toBe(1);
  });

  it("uses a cumulative repeat once and discards guesses after a different authoritative final", () => {
    const n = selectedNote();
    n.dictation.interim("The blue folder", 1);
    n.dictation.interim("The blue folder is beside the window", 2);
    expect(n.preview()).toBe("My note: The blue folder is beside the window");
    n.dictation.final("I found the red folder in the drawer.", 1);
    expect(n.confirmed()).toBe("My note: I found the red folder in the drawer.");
    expect(n.dictation.finishDraft()).toBe("none");
    expect(n.saves()).toBe(1);
  });

  it("keeps newer draft through an evidenced older final, then only the authoritative cumulative text", () => {
    const n = selectedNote();
    n.dictation.interim("Open the blue folder", 1);
    n.dictation.interim("Find the notes", 2);
    n.dictation.interim("Copy the number", 3);
    n.dictation.final("Open the blue folder.", 1);
    n.dictation.final("Open the blue folder."); // a delayed replay, not a new final
    expect(n.confirmed()).toBe("My note: Open the blue folder.");
    expect(n.preview()).toBe("My note: Open the blue folder. Find the notes Copy the number");
    n.dictation.final("Open the blue folder, find the notes, and copy the number.", 2);
    expect(n.preview()).toBeUndefined();
    expect(n.confirmed()).toBe("My note: Open the blue folder, find the notes, and copy the number.");
    expect(n.dictation.finishDraft()).toBe("none");
    expect(n.saves()).toBe(2);
  });

  it("does not copy an older phrase twice when a later draft was cumulative", () => {
    const n = selectedNote();
    n.dictation.interim("Open the blue folder", 1);
    n.dictation.interim("Open the blue folder and find the notes", 2);
    n.dictation.interim("Copy the number", 3);
    n.dictation.final("Open the blue folder.", 1);
    expect(n.preview()).toBe("My note: Open the blue folder. and find the notes Copy the number");
    expect(n.dictation.finishDraft()).toBe("saved");
    expect(n.confirmed()).toBe("My note: Open the blue folder. and find the notes Copy the number");
  });

  it("retains received words on reconnect without committing a repeated interim twice", () => {
    const n = selectedNote();
    n.dictation.final("Confirmed.", 1);
    n.dictation.interim("Open the window", 2);
    n.dictation.restart();
    n.dictation.interim("Open the window near the door", 1);
    expect(n.confirmed()).toBe("My note: Confirmed.");
    expect(n.preview()).toBe("My note: Confirmed. Open the window near the door");
    expect(n.dictation.finishDraft()).toBe("saved");
    expect(n.confirmed()).toBe("My note: Confirmed. Open the window near the door");
    expect(n.saves()).toBe(2);
  });

  it.each(["deselect", "lock", "edit"] as const)("does not write a recovered draft after %s", (action) => {
    const n = selectedNote();
    n.dictation.final("Confirmed.", 1);
    n.dictation.interim("Speculation", 2);
    if (action === "edit") n.edit("Manually replaced.");
    else n[action]();
    expect(n.dictation.finishDraft()).toBe("conflict");
    expect(n.confirmed()).toBe(action === "edit" ? "Manually replaced." : "My note: Confirmed.");
    expect(n.saves()).toBe(1);
  });
});
