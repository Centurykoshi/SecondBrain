import type { Board } from "../editor/model";
import type { AssetStore } from "./local";
import { pack } from "./archive";

export function boardFilename(title: string) {
  const base = title
    .replace(/[<>:"/\\|?*]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.paperboard$/i, "")
    .replace(/[. ]+$/, "");
  return (base || "Untitled") + ".paperboard";
}
type FilePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption: boolean;
}) => Promise<FileSystemFileHandle>;
export function filePicker() {
  return typeof window === "undefined"
    ? undefined
    : (window as Window & { showSaveFilePicker?: FilePicker })
        .showSaveFilePicker;
}
export function chooseFile(name: string) {
  return filePicker()!.call(window, {
    suggestedName: boardFilename(name),
    excludeAcceptAllOption: true,
    types: [
      {
        description: "Editable Second Brain whiteboard",
        accept: { "application/zip": [".paperboard"] },
      },
    ],
  });
}

// A handle belongs to exactly one paper. Only one writer can run at a time.
export class WhiteboardFile {
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private next?: Board;
  private stopped = false;
  private stamp?: string;
  constructor(
    readonly id: string,
    readonly handle: FileSystemFileHandle,
    private store: AssetStore,
    private failed: (reason: string) => void,
  ) {}
  get pending() {
    return !!this.next || !!this.running;
  }
  queue(board: Board) {
    if (this.stopped || board.id !== this.id) return;
    this.next = board;
    if (!this.timer && !this.running)
      this.timer = setTimeout(() => void this.flush(), 1800);
  }
  private async current() {
    const file = await this.handle.getFile();
    return file.size + ":" + file.lastModified;
  }
  private async write() {
    while (this.next && !this.stopped) {
      const board = this.next;
      this.next = undefined;
      const blob = await pack(board, this.store);
      if (this.stamp !== undefined && (await this.current()) !== this.stamp)
        throw Error("File changed elsewhere. Save a separate copy.");
      const writer = await this.handle.createWritable();
      try {
        await writer.write(blob);
        await writer.close();
      } catch (err) {
        await writer.abort().catch(() => {});
        throw err;
      }
      this.stamp = await this.current();
    }
  }
  async flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.running) await this.running;
    if (!this.next || this.stopped) return;
    this.running = this.write()
      .catch((err) => {
        this.stopped = true;
        this.next = undefined;
        this.failed(
          err instanceof Error ? err.message : "Check file permissions.",
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    await this.running;
    if (this.next) await this.flush();
  }
}
