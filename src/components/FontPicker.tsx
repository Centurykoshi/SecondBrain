import { useId, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { fonts, type Style } from "../editor/model";
import s from "./FontPicker.module.css";

type Face = Style["font"];
// Keep the serialized font key compatible with saved boards and backups.
const displayName = (face: Face) => face === "Koshi Ink" ? "Centuries Handwriting" : face;
const previewStyle = (face: Face): CSSProperties => face === "Koshi Ink"
  ? { fontFamily: '"Koshi Ink", Arial, sans-serif', fontSynthesis: "none" }
  : { fontFamily: face };
export function FontPicker({
  value,
  on,
  compact = false,
}: {
  value: Face;
  on: (font: Face) => void;
  compact?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId(),
    label = compact ? "Font" : "Default font";
  function show() {
    const menu = list.current!,
      rect = trigger.current!.getBoundingClientRect();
    const width = Math.min(innerWidth - 24, Math.max(282, rect.width));
    const below = innerHeight - rect.bottom - 14,
      above = rect.top - 14;
    const up = below < 325 && above > below;
    Object.assign(menu.style, {
      width: width + "px",
      left:
        Math.max(12, Math.min(rect.right - width, innerWidth - width - 12)) +
        "px",
      top: up ? "auto" : rect.bottom + 6 + "px",
      bottom: up ? innerHeight - rect.top + 6 + "px" : "auto",
      maxHeight: Math.min(346, up ? above : below) + "px",
    });
    menu.showPopover();
    menu
      .querySelector<HTMLElement>("[aria-selected=true]")
      ?.focus({ preventScroll: true });
  }
  return (
    <div className={s.field} data-compact={compact}>
      <span>{label}</span>
      <button
        type="button"
        className={s.trigger}
        ref={trigger}
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => (open ? list.current?.hidePopover() : show())}
        onKeyDown={(ev) => {
          if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            show();
          }
        }}
      >
        <span style={previewStyle(value)}>{displayName(value)}</span>
        <ChevronsUpDown />
      </button>
      <div
        popover="auto"
        id={id}
        ref={list}
        className={s.faces}
        role="listbox"
        aria-label={label + " choices"}
        onToggle={(ev) => setOpen(ev.currentTarget.matches(":popover-open"))}
        onKeyDown={(ev) => {
          const options = Array.from(list.current!.querySelectorAll("button"));
          const i = options.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            ev.key === "Home"
              ? 0
              : ev.key === "End"
                ? options.length - 1
                : ev.key === "ArrowUp"
                  ? (i + options.length - 1) % options.length
                  : ev.key === "ArrowDown"
                    ? (i + 1) % options.length
                    : -1;
          if (next >= 0) {
            ev.preventDefault();
            ev.stopPropagation();
            options[next].focus();
          }
          if (ev.key === "Escape" || ev.key === "Tab") {
            ev.stopPropagation();
            list.current?.hidePopover();
            trigger.current?.focus();
            if (ev.key === "Escape") ev.preventDefault();
          }
        }}
      >
        {fonts.map((face) => (
          <button
            type="button"
            role="option"
            key={face}
            aria-label={displayName(face)}
            aria-selected={face === value}
            tabIndex={-1}
            onClick={() => {
              list.current?.hidePopover();
              trigger.current?.focus({ preventScroll: true });
              on(face);
            }}
          >
            <span style={previewStyle(face)}>Aa</span>
            {displayName(face)}
            {face === value && <Check />}
          </button>
        ))}
      </div>
    </div>
  );
}
