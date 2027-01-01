import { useLayoutEffect, useRef, useState } from "react";
import { Minimize2, X, ZoomIn } from "lucide-react";
import type { Editor } from "../editor/Editor";
import s from "./PhotoViewer.module.css";

export function PhotoViewer({ e, asset }: { e: Editor; asset: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [actual, setActual] = useState(false);
  const [size, setSize] = useState("");
  useLayoutEffect(() => {
    const node = dialog.current!;
    let disposed = false;
    let objectUrl = "";
    node.showModal();
    void e.repo.get(asset).then(row => {
      if (disposed) return;
      if (!row) throw Error("Missing photograph");
      objectUrl = URL.createObjectURL(row.original || row.file);
      setUrl(objectUrl);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      node.close();
      e.top?.focus({ preventScroll: true });
    };
  }, [e, asset]);
  useLayoutEffect(() => {
    const view = stage.current;
    if (view && actual) {
      view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2;
      view.scrollTop = (view.scrollHeight - view.clientHeight) / 2;
    }
  }, [actual]);
  const close = () => e.menu("");
  return (
    <dialog ref={dialog} data-popup="" className={s.viewer} aria-label="Full image"
      onCancel={event => { event.preventDefault(); close(); }}>
      <header>
        <span role="status">{failed ? "Image unavailable" : size || "Loading image…"}</span>
        {size && <button onClick={()=>setActual(!actual)}>
          {actual ? <Minimize2/> : <ZoomIn/>}{actual ? "Fit" : "100%"}
        </button>}
        <button aria-label="Close full view" onClick={close}><X/></button>
      </header>
      <div ref={stage} className={s.stage} data-actual={actual}
        onClick={ev => { if (ev.target === ev.currentTarget) close(); }}>
        {url && !failed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Full-size photograph" draggable={false}
            onClick={()=>setActual(!actual)}
            onLoad={({currentTarget: img})=>setSize(img.naturalWidth+" × "+img.naturalHeight)}
            onError={()=>setFailed(true)}/>
        )}
      </div>
    </dialog>
  );
}
