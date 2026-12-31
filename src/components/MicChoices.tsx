import { useId, useRef, useState } from "react";
import { Check, ChevronDown, Mic, AudioLines } from "lucide-react";
import { useMicrophone, changeMic } from "../features/microphone";
import s from "./MicChoices.module.css";

export function MicChoices({devices}: {devices: MediaDeviceInfo[]}) {
  const {device, seconds} = useMicrophone();
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const inputs = [{key:"", name:"System default"}, ...devices.map((d,i) => ({
    key:d.deviceId, name:d.label || "Microphone " + (i+1),
  }))];
  const current = inputs.find(i => i.key === device)?.name;
  function close() {
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  function show() {
    setOpen(true);
    requestAnimationFrame(() => {
      const selected = list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
        list.current?.querySelector<HTMLElement>('[role="option"]');
      selected?.focus({preventScroll:true});
      selected?.scrollIntoView({block:"nearest"});
    });
  }
  return <div className={s.choices}>
    <div className={s.device} onBlur={ev => {
      if (!ev.currentTarget.contains(ev.relatedTarget)) setOpen(false);
    }} onKeyDown={ev => {
      if (ev.key === "Escape" && open) {
        ev.stopPropagation(); ev.preventDefault(); close(); return;
      }
      if (!["ArrowUp","ArrowDown","Home","End"].includes(ev.key)) return;
      ev.preventDefault(); ev.stopPropagation();
      if (!open) return show();
      const items = Array.from(list.current!.querySelectorAll("button"));
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = ev.key === "Home" ? 0 : ev.key === "End" ? items.length-1 :
        (i + (ev.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }}>
      <span className={s.title}>Input device</span>
      <button ref={trigger} type="button" className={s.trigger} aria-haspopup="listbox"
        aria-expanded={open} aria-controls={id} onClick={() => open ? close() : show()}>
        <Mic aria-hidden="true" /><span>{current ?? "Unavailable device"}</span><ChevronDown aria-hidden="true"/>
      </button>
      <div ref={list} id={id} hidden={!open} className={s.list} role="listbox" aria-label="Input device">
        {inputs.map(item => <button type="button" key={item.key} role="option" tabIndex={-1}
          aria-selected={item.key === device} onClick={() => { changeMic({device:item.key}); close(); }}>
          {item.key ? <Mic aria-hidden="true"/> : <AudioLines aria-hidden="true"/>}
          <span>{item.name}</span>{item.key === device && <Check aria-hidden="true"/>}
        </button>)}
      </div>
      {(!current || !devices.length) && <small>{!current ? "Reconnect the microphone or choose another input." :
        "Allow microphone access to see available inputs."}</small>}
    </div>
    <div className={s.timeout}>
      <span className={s.title}>Pause after silence</span>
      <div role="radiogroup" aria-label="Pause after silence" className={s.track}>
        {[10,15,30,60,120,300].map(n => <label key={n}>
          <input type="radio" name={id+"-silence"} checked={seconds === n}
            aria-label={n < 60 ? n+" seconds" : n === 60 ? "1 minute" : n/60+" minutes"}
            onChange={()=>changeMic({seconds:n})}/>
          <span>{n < 60 ? n+" s" : n/60+" min"}</span>
        </label>)}
      </div>
    </div>
  </div>;
}
