import type { Editor } from "../editor/Editor";
import { shape, defaults, type Shape } from "../editor/model";
import { layout } from "../editor/render";
import { wordReveal } from "./wordReveal";
import { stillShowingDraft, restoreVoiceDraft, showVoiceDraft } from "./liveDraft";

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
type Segment = { final: string; interim: string; activity: number };
type Preview = { activity: number; full: string; tail: string };
type SegmentText = { final: string; tail: string };
const tokens = (text: string) => Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+/gu));
const prefix = (words: RegExpMatchArray[], start: RegExpMatchArray[]) =>
  start.length > 0 && start.length <= words.length &&
  start.every((word, i) => word[0].toLowerCase() === words[i][0].toLowerCase());

function append(confirmed: string, tail: string) {
  if (!confirmed || !tail) return confirmed || tail;
  return confirmed + (/^\s|^[,.;:!?।]/.test(tail) || /\s$/.test(confirmed) ? "" : " ") + tail;
}
// Interim spellings are provisional. Deduplicate only a whole, witnessed
// prefix, not a fuzzy overlap or text the model has already finalized.
function repeatsStart(next: string, prior: string) {
  return !!prior && (next === prior || prefix(tokens(next), tokens(prior)));
}
function appendPreview(prior: string, next: string) {
  return repeatsStart(next, prior) ? next : append(prior, next);
}
function clean(words: string) {
  const text = words.trim();
  return text === "[SILENCE]" ? "" : text;
}
function interimTail({ final, interim }: Segment) {
  if (!final || !interim) return interim;
  // Preview-only partials can be the current phrase or include the preceding
  // words. Preserve the known final, stripping only a clear full-word prefix.
  if (interim === final) return "";
  if (interim.startsWith(final) && /^\s|^[,.;:!?।]/.test(interim.slice(final.length)))
    return interim.slice(final.length).trimStart();
  const known = tokens(final), heard = tokens(interim);
  return prefix(heard, known)
    ? heard.length > known.length ? interim.slice(heard[known.length].index).trimStart() : ""
    : interim;
}

// SMART finals replace the part authored through this connection, not the
// existing document. Provisional text stays in the original editor or
// canvas preview unless the user deliberately stops with an unresolved draft.
export function liveDestination(e: Editor, target: Shape, promote?: () => void, animate = true) {
  const board = e.board.id, page = e.pid, owner = Symbol();
  const span = new DictatedSpan();
  const draft = e.state.edit?.id === target.id && !e.byId.has(target.id);
  let caption: string | undefined, tentativeCaption: Shape | undefined;
  let created = false, native: HTMLTextAreaElement | undefined;
  const earlier: SegmentText[] = [];
  let current: Segment = { final: "", interim: "", activity: 0 };
  let olderPreviews: Preview[] = [];
  const draftTail = () => olderPreviews.reduce(
    (acc, preview) => appendPreview(acc, preview.tail), ""
  );
  const pending = () => appendPreview(draftTail(), interimTail(current));
  const text = (withDraft: boolean) => {
    const segments = [...earlier, { final: current.final, tail: withDraft ? pending() : "" }];
    return segments.reduce((value, segment, i) => {
      let tail = withDraft ? segment.tail : "";
      const next = segments[i + 1];
      // A fresh connection can hear the old pending words again. Preserve
      // confirmed speech from both connections, but only one copy of a draft.
      if (tail && next && repeatsStart(append(next.final, next.tail), tail)) tail = "";
      return append(value, append(segment.final, tail));
    }, "");
  };
  const ctx = () => e.canvas.getContext("2d")!;
  const erase = () => {
    if (native) restoreVoiceDraft(native);
    native = undefined;
    e.setVoicePreview(owner, undefined);
  };
  function valid() {
    return e.board.id === board && e.pid === page &&
      (e.state.edit?.id ?? (e.ids.size === 1 ? e.selected[0]?.id : undefined)) === target.id;
  }
  function write(full: string, commit: boolean) {
    if (!valid()) return false;
    erase();
    if (!full) return true;
    const current = e.byId.get(target.id);
    if (current?.locked || current?.portal) return false;
    const id = caption ?? target.id;
    if (e.state.edit?.id === id && target.kind !== "image") {
      const area = e.top.parentElement?.querySelector<HTMLTextAreaElement>("textarea[data-voice-editor]");
      if (!area) return false;
      const plan = span.plan(area.value, full, area.selectionEnd);
      if (!plan) return false;
      if (!commit) {
        native = area;
        showVoiceDraft(area, plan.value, e.textEditMinimum * Number(area.dataset.layoutUnits || 1));
      } else {
        const blank = e.state.editArea && !area.value && e.state.edit && !e.byId.has(id);
        span.commit(plan);
        if (blank) {
          created = true;
          promote?.();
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
        span.commit(plan);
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
      span.commit(plan);
      if (current) e.replace([row]);
      else { created = true; e.setShapes([...e.shapes, row], [row.id]); }
    }
    return true;
  }
  const reveal = wordReveal(value => {
    if (native && !stillShowingDraft(native)) return false;
    return write(value, false);
  });
  function clear() {
    reveal.reset();
    erase();
  }
  function interim(words: string, activity = 0) {
    if (!valid()) return false;
    if (native && !stillShowingDraft(native)) clear();
    const heard = clean(words);
    if (!heard || (heard === current.interim && activity === current.activity)) return true;
    const prior = current;
    const count = olderPreviews.length;
    const boundary = prior.activity < activity ? interimTail(prior) : "";
    if (boundary) {
      // A local pause separates hypotheses. Keep the earlier one only as
      // a draft; same-utterance updates still replace their previous draft.
      olderPreviews.push({ activity: prior.activity, full: append(prior.final, pending()), tail: boundary });
    }
    current = { ...prior, interim: heard, activity };
    if (animate ? reveal.update(text(true)) : write(text(true), false)) return true;
    olderPreviews.length = count;
    current = prior;
    return false;
  }
  function final(words: string, endedActivity?: number) {
    if (!valid()) return false;
    const accepted = clean(words);
    // A replay of the previous final is not an acknowledgement of the live
    // preview after it. Do not even clear the preview for this no-op.
    if (!accepted || accepted === current.final) return true;
    const prior = current;
    const olderValue = olderPreviews.find((entry) => entry.activity === endedActivity)?.full;
    const olderWords = tokens(olderValue ?? ""), finalizedWords = tokens(accepted);
    // The API supplies no turn ID. Preserve a later preview only when we
    // recognize this as the exact words already seen for an earlier pause.
    const older = endedActivity !== undefined && endedActivity < prior.activity &&
      olderWords.length === finalizedWords.length && prefix(finalizedWords, olderWords);
    current = { ...prior, final: accepted, interim: older ? prior.interim : "" };
    const confirmed = text(false);
    reveal.reset(confirmed);
    if (!write(confirmed, true)) { current = prior; return false; }
    olderPreviews = older ? olderPreviews
      .filter((entry) => entry.activity > endedActivity)
      .map((entry) => ({
        ...entry, tail: interimTail({ final: accepted, interim: entry.full, activity: entry.activity }),
      })) : [];
    const preview = text(true);
    return preview === confirmed || (animate ? reveal.update(preview) : write(preview, false));
  }
  function restart() {
    // Keep received drafts visibly attached to this destination across the
    // one fresh connection, but don't save speculative words on reconnect.
    const tail = pending();
    if (current.final || tail) earlier.push({ final: current.final, tail });
    current = { final: "", interim: "", activity: 0 };
    olderPreviews = [];
  }
  function finishDraft(): "none" | "saved" | "conflict" {
    const preview = text(true);
    if (preview === text(false)) return "none";
    reveal.reset(preview);
    return write(preview, true) ? "saved" : "conflict";
  }
  function format(source: string, value: string) {
    if (!valid() || !value || value === source || text(false) !== source || text(true) !== source) return false;
    reveal.reset(value);
    return write(value, true);
  }
  return { source: () => text(false), format, restart, interim, final, finishDraft, hasDraft: () => text(true) !== text(false), clear, valid };
}
