import type { Settings } from "./model";
export const patterns = ["Plain", "Dots", "Squares", "Notebook"] as const;
export type Pattern = (typeof patterns)[number];
export const patternFor = (p: Settings): Pattern =>
  p.pattern ??
  (p.paper === "Dots" || p.paper === "Squares" || p.paper === "Notebook"
    ? p.paper
    : "Plain");
const channel = (color: string, i: number) =>
  parseInt(color.slice(i, i + 2), 16);
export function mix(from: string, to: string, t: number) {
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(channel(from, i) * (1 - t) + channel(to, i) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function isDark(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = channel(color, i) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.19;
}
export function baseColor(p: Settings, dark: boolean) {
  return p.paper === "Custom"
    ? p.background
    : p.paper === "White"
      ? "#ffffff"
      : p.paper === "Charcoal" || dark
        ? "#202124"
        : "#f8f3e9";
}
export function patternStyle(p: Settings, bg: string) {
  const kind = patternFor(p),
    dark = isDark(bg);
  const color = p.patternColor ?? (kind === "Notebook" ? (dark ? "#abd4ff" : "#3869a5") : dark ? "#d6e0f6" : "#334560");
  const opacity = p.patternOpacity ?? (kind === "Dots" ? 32 : kind === "Notebook" ? 29 : 22);
  return {
    kind,
    color,
    opacity,
    ink: mix(bg, color, opacity / 100),
    margin: mix(bg, dark ? "#f4a69e" : "#c45555", Math.min(.85,opacity / 75)),
    spacing: p.patternSpacing ?? (kind === "Notebook" ? 32 : 20),
    size: p.patternSize ?? 2,
  };
}
export function chrome(p: Settings, dark: boolean) {
  const bg = baseColor(p, dark);
  const tone = p.panelTint ?? bg;
  // Use the canvas hue but keep the selected light/dark interface legible.
  const surface = mix(dark ? "#202125" : "#ffffff", tone, dark ? 0.23 : 0.26);
  const ink = dark ? "#f6f7fa" : "#191b21";
  // A fine single-stroke face needs a little more text contrast, only
  // when the user enables Koshi Ink menus. Keep other themes/roles as-is.
  const monolineMenus = p.fontInMenus && (p.writingFont ?? "Koshi Ink") === "Koshi Ink";
  const muted = mix(surface, ink, monolineMenus ? 0.9 : 0.72);
  return {
    "--workspace": bg,
    "--blue": p.accent,
    "--chrome": surface,
    "--ink": ink,
    "--muted": muted,
    "--soft": mix(surface, ink, 0.064),
    "--panel-line": mix(surface, ink, 0.12),
    "--flat": mix(surface, ink, 0.09),
    "--light": mix(surface, "#ffffff", dark ? 0.065 : 0.48),
    "--paper": mix(surface, ink, 0.028),
    "--canvas-ink": isDark(bg) ? "#f6f7fa" : "#1a1b20",
    "--canvas-bg": bg,
    "--canvas-control": mix(bg, isDark(bg) ? "#fffdfb" : "#101010", 0.09),
  };
}
