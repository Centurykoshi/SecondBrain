export const retention = 30 * 86400000;
export type BinEntry = {
  key: string;
  kind: "folder" | "document";
  name: string;
  ids: string[];
  tint?: string;
  deleted: number;
};
export type BinTarget = Pick<BinEntry, "kind" | "name" | "ids" | "tint">;
export const binKey = "workspace-bin:v1";
