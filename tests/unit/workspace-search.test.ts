import { describe, it, expect } from "vitest";
import {
  tokens,
  rankResult,
  snippet,
  findWorkspace,
  WorkspaceSearchIndex,
  type SearchResult,
} from "../../src/features/workspaceSearch";
import { newBoard, shape, defaults } from "../../src/editor/model";
import type { Local } from "../../src/storage/local";

describe("workspace search", () => {
  it("deduplicates normalized search tokens and ranks direct names", () => {
    expect(tokens("Ｆｉｌｍ  Study film")).toEqual(["film", "study"]);
    expect(
      rankResult("Film Study", "Projects", ["film", "study"], "paper"),
    ).toBeGreaterThan(rankResult("Study", "Film", ["film", "study"], "paper"));
    expect(rankResult("Reference", "Film study", ["film"], "note")).toBe(-1);
    expect(
      rankResult("Street notes", "Film study", ["film"], "paper"),
    ).toBeGreaterThanOrEqual(0);
  });
  it("returns bounded note snippets surrounding a match", () => {
    const long = "a".repeat(190) + " harbor lights " + "b".repeat(200);
    const result = snippet(long, ["harbor"]);
    expect(result).toContain("harbor lights");
    expect(result).toMatch(/^….*…$/);
    expect(result.length).toBeLessThanOrEqual(142);
  });
  it("shows current unsaved content only when storage is unavailable", async () => {
    const b = newBoard("Study");
    b.project = "Film";
    b.pages[0].shapes.push({
      ...shape("note", { x: 0, y: 0, w: 100, h: 100 }, defaults),
      text: "harbor lights",
    });
    const trash = {
      ...b.pages[0],
      id: "trash",
      name: "Deleted page",
      deleted: true,
    };
    b.pages.push(trash);
    const stub = { volatile: true } as Local;
    const result = await findWorkspace(stub, b, "harbor");
    expect(result.partial).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      kind: "note",
      page: b.pages[0].id,
      shape: b.pages[0].shapes[0].id,
    });
    const inProject = await findWorkspace(stub, b, "", { within: "Film" });
    expect(inProject.results.map((r) => r.kind)).toEqual(["paper"]);
  });
});

describe("dialog text projection", () => {
  const owner = {} as Local,
    other = {} as Local;
  const board = newBoard("Cached paper");
  const entry: SearchResult = {
    kind: "note",
    title: "original landmark",
    context: "Cached paper",
    board: board.id,
    page: board.pages[0].id,
    key: "shape:cached:landmark",
    shape: "landmark",
  };
  it("invalidates changed and deleted paper revisions and workspace identity", () => {
    const index = new WorkspaceSearchIndex();
    const meta = { board, revision: 1, updated: 10 };
    index.reconcile(owner, "current", [meta]);
    const writer = index.writer(meta);
    writer.add(entry);
    writer.save();
    expect(index.get(meta)).toEqual([entry]);
    const newer = { ...meta, revision: 2, updated: 20 };
    index.reconcile(owner, "current", [newer]);
    expect(index.get(meta)).toBeUndefined();
    const replace = index.writer(newer);
    replace.add(entry);
    replace.save();
    index.reconcile(other, "current", [newer]);
    expect(index.get(newer)).toBeUndefined();
    const third = index.writer(newer);
    third.add(entry);
    third.save();
    index.reconcile(other, board.id, [newer]);
    expect(index.get(newer)).toBeUndefined();
    index.reconcile(owner, "current", [meta]);
    const removed = index.writer(meta);
    removed.add(entry);
    removed.save();
    index.reconcile(owner, "current", []);
    expect(index.get(meta)).toBeUndefined();
  });
  it("ignores obsolete writers and lookups after a later workspace reconciliation", () => {
    const index = new WorkspaceSearchIndex();
    const meta = { board, revision: 1, updated: 10 };
    const obsolete = index.reconcile(owner, "current", [meta]);
    const old = index.writer(meta, obsolete);
    old.add(entry);
    const fresh = index.reconcile(other, "current", [meta]);
    const current = index.writer(meta, fresh);
    const updated = { ...entry, title: "different workspace" };
    current.add(updated);
    current.save();
    old.save();
    expect(index.get(meta, obsolete)).toBeUndefined();
    expect(index.get(meta, fresh)).toEqual([updated]);
  });
  it("does not memoize legacy or over-budget partial projections", () => {
    const index = new WorkspaceSearchIndex();
    const meta = { board, revision: 1 };
    index.reconcile(owner, "current", [meta]);
    const large = index.writer(meta);
    large.add(entry);
    large.add({ ...entry, title: "a".repeat(4000001) });
    large.save();
    expect(index.get(meta)).toBeUndefined();
    const legacy = index.writer({ board });
    legacy.add(entry);
    legacy.save();
    expect(index.get({ board })).toBeUndefined();
  });
});
