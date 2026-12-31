import type { Editor } from "../editor/Editor";
import { shape, defaults, type Shape } from "../editor/model";
import { layout } from "../editor/render";
import { restoreVoiceDraft, showVoiceDraft } from "./liveDraft";

type Plan = { start: number; end: number; value: string; inserted: string };
class DictatedSpan {
  private last?: { start: number; inserted: string };
  plan(before: string, words: string, at = before.length): Plan | null {
    const start = this.last?.start ?? at, end = start + (this.last?.inserted.length ?? 0);
    if (start > before.length || (this.last && before.slice(start, end) !== this.last.inserted)) return null;
    const left = before.slice(0, start), right = before.slice(end);
    let inserted = words;
    if (left && !/\s$/.test(left) && !/^[,.;:!?।]/.test(words)) inserted = " " + inserted;
    if (/^\p{L}/u.test(right) && !/\s$/.test(inserted)) inserted += " ";
    return { start, end, inserted, value: left + inserted + right };
  }
  commit(plan: Plan) { this.last = { start: plan.start, inserted: plan.inserted }; }
}
function joinInterim(confirmed: string, interim: string) {
  if (!confirmed || interim.startsWith(confirmed)) return interim;
  return confirmed + (/^\s|^[,.;:!?।]/.test(interim) || /\s$/.test(confirmed) ? "" : " ") + interim;
}

// SMART finals replace the part authored through this connection, not the
// existing document. Provisional text is visible in the original editor or
// canvas paint only. It never enters the storage, export, undo or sync model.
export function liveDestination(e: Editor, target: Shape) {
  const board = e.board.id, page = e.pid, owner = Symbol();
  let span = new DictatedSpan();
  const draft = e.state.edit?.id === target.id && !e.byId.has(target.id);
  let caption: string | undefined, tentativeCaption: Shape | undefined;
  let created = false, final = "", native: HTMLTextAreaElement | undefined;
  const ctx = () => e.canvas.getContext("2d")!;
  const clear = () => {
    if (native) restoreVoiceDraft(native);
    native = undefined;
    e.setVoicePreview(owner, undefined);
  };
  function valid() {
    return e.board.id === board && e.pid === page &&
      (e.state.edit?.id ?? (e.ids.size === 1 ? e.selected[0]?.id : undefined)) === target.id;
  }
  function write(words: string, commit: boolean) {
    if (!valid()) return false;
    clear();
    const cleaned = words.trim();
    if (!cleaned || cleaned === "[SILENCE]") return true;
    if (commit && cleaned === final) return true;
    const current = e.byId.get(target.id);
    if (current?.locked || current?.portal) return false;
    const full = commit ? cleaned : joinInterim(final, cleaned);
    const id = caption ?? target.id;
    if (e.state.edit?.id === id && target.kind !== "image") {
      const area = e.top.parentElement?.querySelector<HTMLTextAreaElement>("textarea[data-voice-editor]");
      if (!area) return false;
      const plan = span.plan(area.value, full, area.selectionEnd);
      if (!plan) return false;
      if (!commit) {
        native = area;
        showVoiceDraft(area, plan.value, e.textEditMinimum * e.cam.zoom);
      } else {
        const blank = e.state.editArea && !area.value && e.state.edit && !e.byId.has(id);
        span.commit(plan); final = cleaned;
        if (blank) {
          created = true;
          e.finishText(e.state.edit!, plan.value);
        } else {
          area.setRangeText(plan.inserted, plan.start, plan.end, "end");
          area.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      return true;
    }
    if (target.kind === "image") {
      if (!current) return false;
      const old = caption ? e.byId.get(caption) : undefined;
      if (caption && (!old || old.locked)) return false;
      const { x, y, w, h, rotation } = current;
      const size = Math.min(42, Math.max(8, Math.min(w, h) * 0.073));
      tentativeCaption ??= shape("text", { x: x + w * 0.08, y, w: w * 0.84, h: 1 },
        { ...defaults, font: e.prefs.writingFont ?? defaults.font, color: "#ffffff", fontSize: size, bold: true, align: "center" });
      const row = { ...(old ?? tentativeCaption) };
      const plan = span.plan(row.text ?? "", full);
      if (!plan) return false;
      row.text = plan.value; row.caption = true;
      let height = layout(ctx(), row).h;
      while (height > h * 0.76 && row.fontSize > 6) {
        row.fontSize = Math.max(6, row.fontSize - 1);
        height = layout(ctx(), row).h;
      }
      row.h = height + 3;
      if (!old) {
        const offset = Math.max(0, h * 0.39 - row.h / 2);
        row.rotation = rotation;
        row.x = x + (w - row.w) / 2 - Math.sin(rotation) * offset;
        row.y = y + (h - row.h) / 2 + Math.cos(rotation) * offset;
      } else {
        row.y = old.y + (old.h - row.h) * Math.cos(rotation);
        row.x = old.x - (old.h - row.h) * Math.sin(rotation);
      }
      if (!commit) e.setVoicePreview(owner, row);
      else {
        span.commit(plan); final = cleaned;
        if (old) e.replace([row]);
        else { caption = row.id; e.setShapes([...e.shapes, row]); }
      }
      return true;
    }
    if (!current && (!draft || created || e.state.edit?.id !== target.id)) return false;
    const row = { ...(current ?? target) };
    const plan = span.plan(row.text ?? "", full);
    if (!plan) return false;
    row.text = plan.value;
    if (row.kind === "text") row.h = Math.max(row.h, layout(ctx(), row).h + 3);
    if (!commit) e.setVoicePreview(owner, row);
    else {
      span.commit(plan); final = cleaned;
      if (current) e.replace([row]);
      else { created = true; e.setShapes([...e.shapes, row], [row.id]); }
    }
    return true;
  }
  // SMART replacements are cumulative only within one connection.
  function restart() {
    clear();
    span = new DictatedSpan();
    final = "";
  }
  return { restart, interim: (words: string) => write(words, false), final: (words: string) => write(words, true), clear, valid };
}
