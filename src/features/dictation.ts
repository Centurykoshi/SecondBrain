import { Activity } from "./voiceAudio";
import type { Editor } from "../editor/Editor";
import { shape, defaults, type Shape } from "../editor/model";
import { layout } from "../editor/render";

export function wave(frames: Int16Array[]) {
  const length = frames.reduce((total, frame) => total + frame.byteLength, 0);
  const bytes = new ArrayBuffer(44 + length),
    data = new DataView(bytes);
  const tag = (offset: number, value: string) =>
    new Uint8Array(bytes, offset, value.length).set(
      new TextEncoder().encode(value),
    );
  tag(0, "RIFF");
  data.setUint32(4, 36 + length, true);
  tag(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, 16000, true);
  data.setUint32(28, 32000, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  tag(36, "data");
  data.setUint32(40, length, true);
  const out = new Int16Array(bytes, 44);
  let offset = 0;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return bytes;
}

// Keep 240 ms before speech so that initial consonants survive the gate.
export function phrases(send: (frames: Int16Array[]) => void) {
  const activity = new Activity();
  let frames: Int16Array[] = [],
    speech = 0,
    quiet = 0;
  function flush() {
    const ready = speech >= 6 ? frames : undefined;
    frames = [];
    speech = quiet = 0;
    activity.end();
    if (ready) send(ready);
  }
  return {
    flush,
    push(frame: Int16Array) {
      frames.push(frame);
      if (activity.detect(frame)) {
        speech++;
        quiet = 0;
      } else quiet++;
      if (!speech && frames.length > 12) frames.shift();
      if (
        (quiet >= activity.pauseFrames && speech) ||
        frames.length >= 700 ||
        (frames.length >= 420 && quiet >= 12)
      )
        flush();
    },
  };
}

function append(before: string, words: string) {
  return before && !/\s$/.test(before) && !/^[,.;:!?।]/.test(words)
    ? " " + words
    : words;
}

export function destination(e: Editor, target: Shape, promote?: () => void) {
  const board = e.board.id,
    page = e.pid;
  let caption: string | undefined;
  const draft = e.state.edit?.id === target.id && !e.byId.has(target.id);
  let created = false;
  return (words: string) => {
    if (!words || e.board.id !== board || e.pid !== page) return;
    const current = e.byId.get(target.id);
    if (current?.locked || current?.portal) return;
    const id = caption ?? target.id;
    if (e.state.edit?.id === id) {
      const area = e.top.parentElement?.querySelector<HTMLTextAreaElement>(
        "textarea[data-voice-editor]",
      );
      if (!area) return;
      // Commit the first dictated phrase as an editable, autosaved canvas
      // object. Later phrases keep targeting this ID, even after focus moves.
      if (e.state.editArea && !area.value && e.state.edit) {
        created = true;
        promote?.();
        e.finishText(e.state.edit, words);
        return;
      }
      // An editor opened by double-click initially selects its whole text.
      const at = area.selectionEnd;
      const insert =
        append(area.value.slice(0, at), words) +
        (area.value.slice(at).match(/^\p{L}/u) ? " " : "");
      area.setRangeText(insert, at, at, "end");
      area.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const ctx = e.canvas.getContext("2d")!;
    if (target.kind === "image") {
      if (!current) return;
      const old = caption ? e.byId.get(caption) : undefined;
      if (caption && (!old || old.locked)) return;
      const { x, y, w, h, rotation } = current;
      const size = Math.min(42, Math.max(8, Math.min(w, h) * 0.073));
      const row = old
        ? { ...old }
        : shape(
            "text",
            { x: x + w * 0.08, y, w: w * 0.84, h: 1 },
            {
              ...defaults, font: e.prefs.writingFont ?? defaults.font,
              color: "#ffffff",
              fontSize: size,
              bold: true,
              align: "center",
            },
          );
      row.text = (row.text ?? "") + append(row.text ?? "", words);
      row.caption = true;
      let height = layout(ctx, row).h;
      while (height > h * 0.76 && row.fontSize > 6) {
        row.fontSize = Math.max(6, row.fontSize - 1);
        height = layout(ctx, row).h;
      }
      row.h = height + 3;
      if (!old) {
        const offset = Math.max(0, h * 0.39 - row.h / 2);
        row.rotation = rotation;
        row.x = x + (w - row.w) / 2 - Math.sin(rotation) * offset;
        row.y = y + (h - row.h) / 2 + Math.cos(rotation) * offset;
        caption = row.id;
        e.setShapes([...e.shapes, row]);
      } else {
        row.y = old.y + (old.h - row.h) * Math.cos(rotation);
        row.x = old.x - (old.h - row.h) * Math.sin(rotation);
        e.replace([row]);
      }
      return;
    }
    if (!current && (!draft || created)) return;
    const row = { ...(current ?? target) };
    row.text = (row.text ?? "") + append(row.text ?? "", words);
    if (row.kind === "text") row.h = Math.max(row.h, layout(ctx, row).h + 3);
    if (current) e.replace([row]);
    else {
      e.setShapes([...e.shapes, row]);
      created = true;
    }
  };
}
