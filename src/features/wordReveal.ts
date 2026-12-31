// The real transcript always advances immediately. Only the preview is paced.
export function wordReveal(paint: (text: string) => boolean) {
  let shown = "", goal = "", frame = 0, started = 0, last = 0;
  function reset(value = "") {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    shown = goal = value;
  }
  function step(now: number) {
    frame = 0;
    if (now - last >= 32 || now - started >= 220) {
      const tail = goal.slice(shown.length);
      const next = now - started >= 220 ? tail : /^\s*\S+/u.exec(tail)?.[0] ?? tail;
      shown += next;
      last = now;
      if (!paint(shown)) { reset(); return false; }
    }
    if (shown !== goal) frame = requestAnimationFrame(step);
    return true;
  }
  function update(value: string) {
    if (typeof requestAnimationFrame !== "function" ||
        (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) ||
        !value.startsWith(shown)) {
      reset(value);
      return paint(value);
    }
    goal = value;
    if (frame || shown === goal) return true;
    started = performance.now();
    last = started - 34;
    return step(started);
  }
  return { reset, update };
}
