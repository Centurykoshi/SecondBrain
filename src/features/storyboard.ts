import type { Board, Camera, Rect, StoryFrame } from "../editor/model";
import { clamp } from "../editor/numbers";
export function availableStoryFrames(board: Board): StoryFrame[] {
  const pages = new Set(board.pages.filter((p) => !p.deleted).map((p) => p.id));
  return (board.storyFrames || []).filter((f) => pages.has(f.page));
}
export function frameCamera(r: Rect, width: number, height: number): Camera {
  const padX = Math.max(16, Math.min(64, width * 0.1));
  const padY = Math.max(16, Math.min(64, height * 0.13));
  const zoom = clamp(
    Math.min(
      Math.max(1, width - padX * 2) / r.w,
      Math.max(1, height - padY * 2) / r.h,
    ),
    0.005,
    16,
  );
  return {
    version: 1,
    zoom,
    x: width / 2 - (r.x + r.w / 2) * zoom,
    y: height / 2 - (r.y + r.h / 2) * zoom,
  };
}
