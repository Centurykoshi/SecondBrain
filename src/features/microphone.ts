import { useSyncExternalStore } from "react";

const modeKey = "second-brain:voice-v1";
const prefsKey = "second-brain:microphone-v1";
export type Mode = "ask" | "on" | "off";
export const defaultsMic = {
  area: true, text: true, note: true, select: false, photo: false,
  live: true, animate: true, polish: true, keep: true, reconnect: true,
  noise: true, echo: true, gain: true, device: "", seconds: 30,
};
export type MicPrefs = typeof defaultsMic;
const initial = { ...defaultsMic, mode: "ask" as Mode };
let current: typeof initial | undefined;
const listeners = new Set<() => void>();
function read() {
  if (current) return current;
  const next = { ...initial };
  try {
    const mode = localStorage.getItem(modeKey);
    if (mode === "on" || mode === "off") next.mode = mode;
    const saved = JSON.parse(localStorage.getItem(prefsKey) || "{}");
    for (const k of Object.keys(defaultsMic) as (keyof MicPrefs)[]) {
      if (typeof saved?.[k] === typeof defaultsMic[k]) Object.assign(next, { [k]: saved[k] });
    }
    if (![10, 15, 30, 60, 120, 300].includes(next.seconds)) next.seconds = 30;
  } catch {}
  current = next;
  return next;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useMicrophone() {
  return useSyncExternalStore(subscribe, read, () => initial);
}
export function changeMic(values: Partial<typeof initial>) {
  current = { ...read(), ...values };
  const { mode, ...prefs } = current;
  try {
    localStorage.setItem(modeKey, mode);
    localStorage.setItem(prefsKey, JSON.stringify(prefs));
  } catch {}
  listeners.forEach(fn => fn());
}

export function autoStart(p: MicPrefs, kind: string, editing: boolean, area: boolean) {
  if (editing) return area ? p.area : kind === "note" ? p.note : p.text;
  return kind === "image" ? p.photo : p.select;
}
