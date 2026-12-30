import { z } from "zod";
import { boardSchema } from "../editor/model";
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
const parts = z.array(digest).min(1).max(32);
export const media = z.object({
  id: z.string().regex(/^[\w-]{1,80}$/),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
  file: parts,
  thumb: parts,
  original: parts.optional(),
});
export type Media = z.infer<typeof media>;
export const documentSchema = z
  .object({ board: boardSchema, assets: z.array(media).max(20000) })
  .refine(({ board, assets }) => {
    const ids = new Set(assets.map((a) => a.id));
    return (
      ids.size === assets.length &&
      board.pages.every((page) =>
        page.shapes.every((s) => !s.asset || ids.has(s.asset)),
      )
    );
  });
export const allParts = (assets: Media[]) =>
  assets.flatMap((a) => [...a.file, ...a.thumb, ...(a.original ?? [])]);
