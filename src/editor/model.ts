import { z } from "zod";
export const colors = [
  "#1d1d20",
  "#9da2a8",
  "#db79ed",
  "#a535b6",
  "#4255e7",
  "#4496e9",
  "#efa43f",
  "#e06413",
  "#078459",
  "#45a157",
  "#f66a69",
  "#d92c31",
];
export const clips = [
  "Wood binder",
  "Natural wood",
  "Dark wood",
  "Horizontal wood",
  "Silver paper clip",
  "Binder clip",
  "Masking tape",
  "Clear tape",
  "Pushpin",
  "None",
] as const;
export const papers = [
  "Off-white",
  "White",
  "Charcoal",
  "Dots",
  "Squares",
  "Notebook",
  "Custom",
] as const;
export const kinds = [
  "draw",
  "pencil",
  "highlighter",
  "outline",
  "line",
  "arrow",
  "rectangle",
  "rounded",
  "ellipse",
  "circle",
  "triangle",
  "polygon",
  "star",
  "diamond",
  "frame",
  "text",
  "note",
  "image",
] as const;
export type Kind = (typeof kinds)[number];
export type Tool = Kind | "select" | "hand" | "eraser" | "story";
const id = z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
    .refine((s) => !(s in Object.prototype)),
  color = z.string().regex(/^#[0-9a-f]{6}$/i),
  v = z.literal(1);
const num = z.number().min(-1e10).max(1e10),
  positive = z.number().positive().max(1e8),
  unit = z.number().min(0).max(1),
  flag = z.boolean();
const rect = z.object({ x: num, y: num, w: positive, h: positive });
export type Rect = z.infer<typeof rect>;
export type Pt = { x: number; y: number };
const photo = z.object({
  clip: z.enum(clips),
  place: z.enum(["Left", "Center", "Right"]),
  size: z.number().min(0.25).max(3),
  border: unit,
  shadow: flag,
  lift: flag,
  animate: flag,
  brightness: z.number().min(0).max(2),
  contrast: z.number().min(0).max(2),
  saturation: z.number().min(0).max(2),
  grayscale: unit,
  blur: z.number().min(0).max(40),
  crop: rect.refine(
    (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= 1.00001 && r.y + r.h <= 1.00001,
  ),
});
export const fonts = ["Koshi Ink", "Arial", "Georgia", "Verdana", "Trebuchet MS", "monospace", "cursive"] as const;
const style = z.object({
  color,
  opacity: unit,
  width: z.number().positive().max(100),
  fill: z.enum(["None", "White", "Solid", "Pattern"]),
  dash: z.enum(["Draw", "Dashed", "Dotted", "Solid"]),
  font: z.enum(fonts),
  fontSize: z.number().min(6).max(500),
  bold: flag,
  italic: flag,
  underline: flag,
  align: z.enum(["left", "center", "right"]),
  paper: color,
  shadow: flag,
  fit: flag,
  taper: unit,
  smooth: unit,
  pressure: flag,
});
export type Style = z.infer<typeof style>;
export type Photo = z.infer<typeof photo>;
export const defaults: Style = {
  color: colors[0],
  opacity: 1,
  width: 3,
  fill: "None",
  dash: "Draw",
  font: "Koshi Ink",
  fontSize: 24,
  bold: false,
  italic: false,
  underline: false,
  align: "left",
  paper: "#fff29c",
  shadow: true,
  fit: true,
  taper: 0,
  smooth: 0.5,
  pressure: true,
};
export const natural: Photo = {
  clip: "Masking tape",
  place: "Center",
  size: 1,
  border: 0,
  shadow: true,
  lift: false,
  animate: true,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  grayscale: 0,
  blur: 0,
  crop: { x: 0, y: 0, w: 1, h: 1 },
};
/** User-entered references are plain metadata, never fetched or embedded. */
export function normalizeReferenceUrl(value: string): string | undefined {
  if (/[\u0000-\u001f\u007f]/.test(value)) return;
  const input = value.trim();
  if (!input || input.length > 2048 || /[\u0000-\u0020\u007f]/.test(input))
    return;
  try {
    const url = new URL(input);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.href.length > 2048
    )
      return;
    return url.href;
  } catch {
    return;
  }
}
export const referenceSchema = z
  .object({
    id,
    title: z.string().trim().min(1).max(120),
    note: z.string().max(4000),
    source: z
      .string()
      .max(2048)
      .refine((url) => normalizeReferenceUrl(url) === url)
      .optional(),
    created: z.number().int().min(0).max(8640000000000000),
  })
  .strict();
export type Reference = z.infer<typeof referenceSchema>;
export const trailItemSchema = referenceSchema
  .extend({
    kind: z.enum(["note", "link", "image"]),
    asset: id.optional(),
  })
  .strict()
  .refine(
    (r) =>
      (r.kind === "image" ? !!r.asset : !r.asset) &&
      (r.kind !== "link" || !!r.source),
  );
export type TrailItem = z.infer<typeof trailItemSchema>;
export type TrailInput = {
  kind: TrailItem["kind"];
  title: string;
  note: string;
  source?: string;
};
const portalPreviewItemSchema = z
  .object({
    x: unit,
    y: unit,
    w: unit,
    h: unit,
    color,
    kind: z.enum(["image", "note", "ink", "shape"]),
  })
  .strict()
  .refine((r) => r.x + r.w <= 1.00001 && r.y + r.h <= 1.00001);
export const portalSchema = z
  .object({
    board: id,
    page: id,
    preview: z.array(portalPreviewItemSchema).max(24),
  })
  .strict();
export type Portal = z.infer<typeof portalSchema>;
const noteTape = z.object({
  enabled: flag,
  size: z.number().min(0.4).max(2),
}).strict();
export const defaultNoteTape = { enabled: true, size: 1.25 };
export const shapeSchema = rect
  .extend({
    ...style.shape,
    id,
    version: v,
    kind: z.enum(kinds),
    rotation: num,
    z: num,
    flipX: flag,
    flipY: flag,
    locked: flag,
    group: id.optional(),
    asset: id.optional(),
    reference: referenceSchema.optional(),
    portal: portalSchema.optional(),
    photo: photo.optional(),
    noteTape: noteTape.optional(),
    caption: flag.optional(),
    text: z.string().max(200000).optional(),
    points: z
      .array(z.tuple([num, num, unit]))
      .max(500000)
      .optional(),
    start: id.optional(),
    end: id.optional(),
  })
  .strict()
  .refine((s) => (s.kind === "image" ? !!s.asset && !!s.photo : !s.asset))
  .refine((s) => !s.portal || (s.kind === "note" && !s.reference && !s.photo))
  .refine(
    (s) =>
      !["draw", "pencil", "outline", "highlighter", "line", "arrow"].includes(
        s.kind,
      ) || !!s.points?.length,
  );
export type Shape = z.infer<typeof shapeSchema>;
export type Sample = [number, number, number];
const pageSchema = z
  .object({
    version: v,
    id,
    name: z.string().max(150),
    shapes: z.array(shapeSchema).max(50000),
    deleted: flag,
  })
  .strict();
export const storyFrameSchema = z
  .object({
    id,
    page: id,
    label: z.string().trim().min(1).max(120),
    rect: rect.strict(),
  })
  .strict();
export type StoryFrame = z.infer<typeof storyFrameSchema>;
export const boardSchema = z
  .object({
    version: v,
    id,
    name: z.string().max(150),
    project: z.string().trim().min(1).max(80).optional(),
    labelColor: color.optional(),
    surface: z.object({
      paper: z.enum(papers),
      background: color,
      pattern: z.enum(["Plain","Dots","Squares","Notebook"]),
      patternColor: color.optional(),
      patternSpacing: z.number().min(12).max(54).optional(),
      patternOpacity: z.number().min(4).max(100).optional(),
      patternSize: z.number().min(1).max(6).optional(),
    }).strict().optional(),
    paperTrail: z
      .array(trailItemSchema)
      .max(500)
      .refine((items) => new Set(items.map((r) => r.id)).size === items.length)
      .optional(),
    storyFrames: z
      .array(storyFrameSchema)
      .max(100)
      .refine(
        (frames) => new Set(frames.map((f) => f.id)).size === frames.length,
      )
      .optional(),
    pages: z.array(pageSchema).min(1).max(500),
  })
  .strict()
  .refine((b) => b.pages.some((p) => !p.deleted));
export type Page = z.infer<typeof pageSchema>;
export type Board = z.infer<typeof boardSchema>;
/** All referenced media, including captures not yet placed on a page. */
export function boardAssetIds(board: Board): Set<string> {
  return new Set([
    ...board.pages.flatMap((p) =>
      p.shapes.flatMap((s) => (s.asset ? [s.asset] : [])),
    ),
    ...(board.paperTrail ?? []).flatMap((r) => (r.asset ? [r.asset] : [])),
  ]);
}
/** A restored/copied board retains links between its own existing page IDs. */
export function reidentifyBoard(board: Board, next = uid()): Board {
  return {
    ...board,
    id: next,
    pages: board.pages.map((p) => ({
      ...p,
      shapes: p.shapes.map((s) =>
        s.portal?.board === board.id
          ? { ...s, portal: { ...s.portal, board: next } }
          : s,
      ),
    })),
  };
}
export type Camera = { version: 1; x: number; y: number; zoom: number };
export type Asset = {
  version: 1;
  id: string;
  w: number;
  h: number;
  file: Blob;
  thumb: Blob;
  original?: Blob;
  preview?: Blob;
};
export type Settings = {
  version: 1;
  theme: "System" | "Light" | "Dark";
  paper: (typeof papers)[number];
  background: string;
  accent?: string;
  pattern?: import("./appearance").Pattern;
  patternColor?: string;
  patternSpacing?: number;
  patternOpacity?: number;
  patternSize?: number;
  panelTint?: string;
  writingFont?: Style["font"];
  fontInMenus?: boolean;
  zoomSpeed: number;
  trackpad: boolean;
  snap: boolean;
  reduced: boolean;
  intensity: number;
  style: Style;
  /** Local preference; older sessions without it are equivalent to Off. */
  stabilization?: number;
  partial: boolean;
  photo: Photo;
  noteTape?: z.infer<typeof noteTape>;
  clipDefaults: 2;
  auto: boolean;
  angle: number;
  quality: boolean;
  original: boolean;
};
export type Session = {
  page: string;
  cameras: Record<string, Camera>;
  settings: Settings;
};
export const settings = (): Settings => ({
  version: 1,
  theme: "System",
  paper: "Off-white",
  background: "#fbf6ee",
  zoomSpeed: 1,
  trackpad: false,
  snap: true,
  reduced: false,
  intensity: 1,
  style: { ...defaults },
  stabilization: 0,
  partial: false,
  photo: { ...natural },
  clipDefaults: 2,
  auto: true,
  angle: 0,
  quality: false,
  original: false,
});
export const uid = (): string =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export const newPage = (name = "Page 1"): Page => ({
  version: 1,
  id: uid(),
  name,
  shapes: [],
  deleted: false,
});
export const newBoard = (name = "Untitled"): Board => ({
  id: uid(),
  version: 1,
  name,
  pages: [newPage()],
});
export const camera = (): Camera => ({ version: 1, x: 0, y: 0, zoom: 1 });
export const shape = (kind: Kind, r: Rect, st: Style, z = 0): Shape => ({
  ...st,
  ...(kind === "note" ? { noteTape: defaultNoteTape } : {}),
  ...r,
  id: uid(),
  version: 1,
  kind,
  z,
  rotation: 0,
  flipX: false,
  flipY: false,
  locked: false,
});
export const isInk = (s: Shape) =>
  ["draw", "outline", "highlighter", "pencil"].includes(s.kind);
export const isText = (s: Shape) => s.kind === "text" || s.kind === "note";
export const px = (s: Shape) =>
  s.width * (s.kind === "highlighter" ? 5 : s.kind === "pencil" ? 0.55 : 1);
export const middle = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
